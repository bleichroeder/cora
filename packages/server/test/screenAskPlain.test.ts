import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { choiceOpen, choiceShown } from '@cora/shared';
import { loadConfig } from '../src/config';
import { ASK_SETTLE_MS } from '../src/pty';
import { startServer, type Running } from '../src/server';

let srv: Running;
afterEach(async () => void (await srv?.close()));
const H = { cookie: 'ab_session=uitok', origin: 'http://127.0.0.1:4317' };
const ESC = String.fromCharCode(27);
const RULE = '─'.repeat(100);
// Claude Code's own confirmation for publishing a plugin, as it sat unseen in a session (2026-11-13): its answers have
// no numbers, the mark is a plain >, and nothing says "Enter to confirm"
const publish = (on: 'yes' | 'no' = 'no') => [
  'Publish plugin(C:\\gitlab\\ops-agent\\plugin)',
  '',
  RULE,
  ' Publish acme-ops 0.2.2 to Acme?',
  '',
  '  Folder: C:\\GitLab\\ops-agent\\plugin',
  '  Sends 10 files, 42.6KB',
  '  Sends .mcp.json: keys and tokens written in it go with it',
  '',
  '  .claude-plugin/plugin.json (701 bytes)',
  '  .mcp.json (398 bytes)',
  '  (ctrl+o to see every file)',
  '',
  on === 'yes' ? '  > Yes, publish' : '    Yes, publish',
  on === 'no' ? '  > No' : '    No',
  '',
];
const working = ['● Publish plugin', '  ⎿  Publishing…', '', '✻ Publishing… (3s · esc to interrupt)', RULE, '❯ ', RULE];

describe('a choice whose answers have no numbers and no confirm footer', () => {
  it('is a choice (nothing may be typed into it), read with its answers and which one is marked', () => {
    expect(choiceOpen(publish())).toBe(true);
    const c = choiceShown(publish())!;
    expect(c.options).toEqual([{ n: 0, label: 'Yes, publish' }, { n: 0, label: 'No', on: true }]);
    expect(c.text[0]).toBe('Publish acme-ops 0.2.2 to Acme?');
    expect(c.text.at(-1)).toBe('(ctrl+o to see every file)');
    expect(choiceShown(publish('yes'))!.options[0]).toEqual({ n: 0, label: 'Yes, publish', on: true });
  });
  it("isn't seen in a working screen, an input box with a draft of two lines, or prose", () => {
    expect(choiceOpen(working)).toBe(false);
    expect(choiceOpen(['x', RULE, '❯ first line', '  second line', RULE, '  ? for shortcuts'])).toBe(false);
    expect(choiceOpen(['● Here is the quote:', '  > one', '    two', '    three', '    four', '    five', '    six', '    seven'])).toBe(false);
    expect(choiceOpen(['just', 'some', 'lines'])).toBe(false);
  });
  it('the trust question (a footer under its answers) reads the same way', () => {
    expect(choiceShown([RULE, ' Trust it?', '', ' ❯ No, exit', '   Yes, I trust this folder', '', ' Enter to confirm · Esc to cancel'])).toEqual({ text: ['Trust it?'], options: [{ n: 0, label: 'No, exit', on: true }, { n: 0, label: 'Yes, I trust this folder' }] });
  });
});

describe('answered from Cora: the mark moved to the answer picked, then confirmed', () => {
  async function hosted() {
    const writes: string[] = [];
    let draw: (d: string) => void = () => {};
    let on: 'yes' | 'no' | 'done' = 'no';
    const paint = () => draw(`${ESC}[2J${ESC}[H${(on === 'done' ? working : publish(on)).join(String.fromCharCode(13, 10))}`);
    const spawn = () => ({
      onData: (cb: (d: string) => void) => void (draw = cb),
      onExit() {},
      write: (d: string) => {
        writes.push(d);
        if (d === `${ESC}[A` && on === 'no') on = 'yes';
        else if (d === `${ESC}[B` && on === 'yes') on = 'no';
        else if (d === '\r' && on !== 'done') on = 'done';
        else return;
        setTimeout(paint, 5);
      },
      resize() {},
      kill() {},
    });
    const cwd = mkdtempSync(join(tmpdir(), 'ab-askp-'));
    srv = await startServer(loadConfig({ dataDir: mkdtempSync(join(tmpdir(), 'ab-askpd-')), dbPath: ':memory:', hookToken: 'hooktok', uiToken: 'uitok', clientDir: join(tmpdir(), 'nope-client') }), { tail: false, listen: false, spawn });
    const { terminalId, sessionId } = (await srv.app.inject({ method: 'POST', url: '/api/terminals', headers: H, payload: { mode: 'new', cwd } })).json();
    await srv.app.inject({ method: 'POST', url: '/hook/UserPromptSubmit', headers: { 'x-cora-token': 'hooktok' }, payload: { session_id: sessionId, cwd, prompt: 'publish it', prompt_id: 'p1' } });
    paint();
    await new Promise((res) => setTimeout(res, 20));
    srv.ptys!.scanStatus();
    srv.ptys!.scanStatus(Date.now() + ASK_SETTLE_MS + 1);
    const info = () => srv.ptys!.list().find((t) => t.terminalId === terminalId)!;
    const choose = (payload: object) => srv.app.inject({ method: 'POST', url: `/api/terminals/${terminalId}/choose`, headers: H, payload });
    return { writes, info, choose, session: () => srv.store.getSession(sessionId)! };
  }
  it('the session needs you, with its answers', async () => {
    const { info, session } = await hosted();
    expect(info().asks?.options.map((o) => o.label)).toEqual(['Yes, publish', 'No']);
    expect(session().state).toBe('needs-you');
  });
  it('Yes: Up to it, then Enter (never Enter while the mark is on another answer)', async () => {
    const { writes, choose } = await hosted();
    writes.length = 0;
    expect((await choose({ n: 0, label: 'Yes, publish' })).json()).toEqual({ ok: true });
    expect(writes).toEqual([`${ESC}[A`, '\r']);
  });
  it('No, already marked: Enter alone; an answer that is not there: nothing pressed', async () => {
    const { writes, choose } = await hosted();
    writes.length = 0;
    expect((await choose({ n: 0, label: 'Yes, delete it' })).statusCode).toBe(409);
    expect(writes).toEqual([]);
    expect((await choose({ n: 0, label: 'No' })).json()).toEqual({ ok: true });
    expect(writes).toEqual(['\r']);
  });
});
