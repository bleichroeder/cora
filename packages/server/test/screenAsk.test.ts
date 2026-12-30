import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { choiceShown } from '@cora/shared';
import { loadConfig } from '../src/config';
import { ASK_SETTLE_MS } from '../src/pty';
import { startServer, type Running } from '../src/server';

let srv: Running;
afterEach(async () => void (await srv?.close()));
const H = { cookie: 'ab_session=uitok', origin: 'http://127.0.0.1:4317' };
const ESC = String.fromCharCode(27);
const RULE = '─'.repeat(60);
const dialog = (second = 'No, and tell Claude what to do differently (esc)') => ['● Bash(docker push registry/app)', RULE, ' Bash command', '', '   docker push registry/app', '   Push the image', '', ' Do you want to proceed?', ' ❯ 1. Yes', `   2. ${second}`, ''];
const working = ['● Bash(docker push registry/app)', '  ⎿  Running…', '', '✻ Pushing… (3s · esc to interrupt)', RULE, '❯ ', RULE];

describe('a choice read off the screen (choiceShown)', () => {
  it('what it asks (under the rule above it) and its numbered answers', () => {
    expect(choiceShown(dialog())).toEqual({ text: ['Bash command', '', 'docker push registry/app', 'Push the image', '', 'Do you want to proceed?'], options: [{ n: 1, label: 'Yes', on: true }, { n: 2, label: 'No, and tell Claude what to do differently (esc)' }] });
  });
  it('drawn in a box: without its edges', () => {
    expect(choiceShown(['╭──────────────────────╮', '│ Do you want to proceed? │', '│ ❯ 1. Yes                │', '│   2. No                 │', '╰──────────────────────╯'])).toEqual({ text: ['Do you want to proceed?'], options: [{ n: 1, label: 'Yes', on: true }, { n: 2, label: 'No' }] });
  });
  it('none while nothing is asked; answers without numbers are shown as it shows them, and left to the terminal', () => {
    expect(choiceShown(working)).toBeNull();
  });
});

/** A hosted Claude Code showing a permission prompt Cora wasn't told of; "1" answers it. */
async function hosted(o: { midTurn: boolean }) {
  const writes: string[] = [];
  let draw: (d: string) => void = () => {};
  let screen = dialog();
  const paint = () => draw(`${ESC}[2J${ESC}[H${screen.join(String.fromCharCode(13, 10))}`);
  const spawn = () => ({
    onData: (cb: (d: string) => void) => void (draw = cb),
    onExit() {},
    write: (d: string) => {
      writes.push(d);
      if (d === '1' || d === ESC) (screen = working), setTimeout(paint, 5);
    },
    resize() {},
    kill() {},
  });
  const cwd = mkdtempSync(join(tmpdir(), 'ab-ask-'));
  srv = await startServer(loadConfig({ dataDir: mkdtempSync(join(tmpdir(), 'ab-askd-')), dbPath: ':memory:', hookToken: 'hooktok', uiToken: 'uitok', clientDir: join(tmpdir(), 'nope-client') }), { tail: false, listen: false, spawn });
  const { terminalId, sessionId } = (await srv.app.inject({ method: 'POST', url: '/api/terminals', headers: H, payload: { mode: 'new', cwd } })).json();
  if (o.midTurn) await srv.app.inject({ method: 'POST', url: '/hook/UserPromptSubmit', headers: { 'x-cora-token': 'hooktok' }, payload: { session_id: sessionId, cwd, prompt: 'push it', prompt_id: 'p1' } });
  const show = async (lines: string[]) => {
    screen = lines;
    paint();
    await new Promise((res) => setTimeout(res, 20));
  };
  await show(dialog());
  const info = () => srv.ptys!.list().find((t) => t.terminalId === terminalId)!;
  const session = () => srv.store.getSession(sessionId)!;
  const choose = (payload: object) => srv.app.inject({ method: 'POST', url: `/api/terminals/${terminalId}/choose`, headers: H, payload });
  return { writes, info, session, choose, show };
}

describe("a prompt waiting in a session's terminal that Cora wasn't told of", () => {
  it('is said once it has stayed up (not at a glimpse), and the session needs you', async () => {
    const { info, session } = await hosted({ midTurn: true });
    const t0 = Date.now();
    srv.ptys!.scanStatus(t0);
    expect(info().asks).toBeUndefined();
    srv.ptys!.scanStatus(t0 + ASK_SETTLE_MS + 1);
    expect(info().asks?.options.map((x) => x.label)).toEqual(['Yes', 'No, and tell Claude what to do differently (esc)']);
    expect(session().state).toBe('needs-you');
    expect(session().needsYou).toBe(1);
  });
  it('answered from Cora: the key of the answer picked, and it stops needing you', async () => {
    const { writes, info, session, choose } = await hosted({ midTurn: true });
    srv.ptys!.scanStatus(Date.now() + ASK_SETTLE_MS + 1);
    writes.length = 0;
    expect((await choose({ n: 1, label: 'Yes', on: true })).json()).toEqual({ ok: true });
    expect(writes).toEqual(['1']);
    await new Promise((res) => setTimeout(res, 30));
    srv.ptys!.scanStatus();
    expect(info().asks).toBeUndefined();
    expect(session().needsYou).toBe(0);
    expect((await choose({ n: 1, label: 'Yes', on: true })).statusCode).toBe(409);
  });
  it("what's asked changed since you looked: nothing is pressed", async () => {
    const { writes, choose, show } = await hosted({ midTurn: true });
    srv.ptys!.scanStatus(Date.now() + ASK_SETTLE_MS + 1);
    await show(dialog("Yes, and don't ask again for docker push"));
    writes.length = 0;
    const r = await choose({ n: 2, label: 'No, and tell Claude what to do differently (esc)' });
    expect(r.statusCode).toBe(409);
    expect(writes).toEqual([]);
    expect((await choose({ cancel: true })).json()).toEqual({ ok: true });
    expect(writes).toEqual([ESC]);
  });
  it("a picker you opened yourself (it isn't mid-turn) isn't one", async () => {
    const { info, session } = await hosted({ midTurn: false });
    srv.ptys!.scanStatus(Date.now() + ASK_SETTLE_MS + 1);
    expect(info().asks).toBeUndefined();
    expect(session()?.needsYou ?? 0).toBe(0);
  });
});
