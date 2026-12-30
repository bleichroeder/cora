import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import { journalDir } from '../src/journal';
import { startServer, type Running } from '../src/server';

let dir: string;
let srv: Running | undefined;
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'cora-e2e-journal-'))));
afterEach(async () => {
  await srv?.close();
  srv = undefined;
  rmSync(dir, { recursive: true, force: true });
});

const UI = { cookie: 'ab_session=u', origin: 'http://127.0.0.1:4317' };
const H = { 'x-cora-token': 'hooktok', accept: 'application/json, text/event-stream', 'content-type': 'application/json' };

describe("a throwaway Cora's journal", () => {
  it('is kept where its config says (under its root), never in your Documents', async () => {
    const own = join(dir, 'journal');
    const cfg = loadConfig({ dataDir: join(dir, 'home'), dbPath: ':memory:', hookToken: 'hooktok', uiToken: 'u', journalDir: own });
    expect(cfg.journalDir).toBe(own);
    srv = await startServer(cfg, { tail: false, listen: false, ci: false, security: false });
    expect((await srv.app.inject({ url: '/api/journal', headers: UI })).json()).toEqual({ dir: own });
    // a session's entry: written under the root
    const now = Date.now();
    srv.store.upsertSession({ id: 'sess-e2e-0001', cwd: dir, state: 'idle', startedAt: now, lastTs: now } as never);
    const r = await srv.app.inject({ method: 'POST', url: '/mcp', headers: { ...H, 'x-cora-session': 'sess-e2e-0001' }, payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'journal', arguments: { text: 'Checked the Library.', kind: 'done' } } } });
    expect(r.statusCode).toBe(200);
    const files = (readdirSync(own, { recursive: true }) as string[]).filter((f) => f.endsWith('.md'));
    expect(files).toHaveLength(1);
    expect(relative(dir, join(own, files[0])).startsWith('..')).toBe(false);
  });

  it('unset: the usual Documents\\Cora\\Journal', () => {
    const cfg = loadConfig({ dataDir: join(dir, 'home'), dbPath: ':memory:', hookToken: 'hooktok', uiToken: 'u' });
    expect(cfg.journalDir).toBeUndefined();
    expect(journalDir()).toMatch(/Cora[\\/]Journal$/);
    expect(existsSync(join(dir, 'journal'))).toBe(false);
  });
});

describe('journal recall', () => {
  const call = (sid: string, text: string) => srv!.app.inject({ method: 'POST', url: '/mcp', headers: { ...H, 'x-cora-session': sid }, payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'journal', arguments: { text, kind: 'decision' } } } });
  const prompt = async (sid: string, cwd: string) => {
    const r = await srv!.app.inject({ method: 'POST', url: '/hook/UserPromptSubmit', headers: { 'x-cora-token': 'hooktok' }, payload: { session_id: sid, cwd, prompt: 'carry on', prompt_id: `p-${sid}-${Math.random()}` } });
    return r.statusCode === 200 ? String(r.json().hookSpecificOutput?.additionalContext ?? '') : '';
  };

  it("a new session's first prompt carries what another session recorded in the same repo: once, not to its writer, not in another repo, not when turned off", async () => {
    const repo = join(dir, 'api');
    srv = await startServer(loadConfig({ dataDir: join(dir, 'home'), dbPath: ':memory:', hookToken: 'hooktok', uiToken: 'u', journalDir: join(dir, 'journal') }), { tail: false, listen: false, ci: false, security: false });
    const now = Date.now();
    const start = (id: string, cwd: string, startedAt = now) => srv!.store.upsertSession({ id, cwd, state: 'idle', startedAt, lastTs: now } as never);
    start('sess-old-0001', repo);
    expect((await call('sess-old-0001', 'Decided to keep the cache key per tenant.')).statusCode).toBe(200);

    start('sess-new-0001', repo);
    const first = await prompt('sess-new-0001', repo);
    expect(first).toContain('earlier sessions in this repo (api)');
    expect(first).toContain('(decision): Decided to keep the cache key per tenant.');
    expect(await prompt('sess-new-0001', repo)).not.toContain('earlier sessions');

    expect(await prompt('sess-old-0001', repo)).not.toContain('earlier sessions');
    start('sess-web-0001', join(dir, 'web'));
    expect(await prompt('sess-web-0001', join(dir, 'web'))).not.toContain('earlier sessions');
    // a session that was already running when Cora first heard a prompt of it (after a restart) is not new
    start('sess-long-0001', repo, now - 2 * 60 * 60 * 1000);
    expect(await prompt('sess-long-0001', repo)).not.toContain('earlier sessions');

    expect((await srv.app.inject({ method: 'POST', url: '/api/settings', headers: { ...UI, 'content-type': 'application/json' }, payload: { journal: { recall: false } } })).statusCode).toBe(200);
    start('sess-new-0002', repo);
    expect(await prompt('sess-new-0002', repo)).not.toContain('earlier sessions');
  });
});
