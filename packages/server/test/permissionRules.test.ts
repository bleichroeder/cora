import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import { claudeConfigDir, permissionRules, readRulesFile, repoRootOf } from '../src/permissionRules';
import { startServer, type Running } from '../src/server';

const tmp = () => mkdtempSync(join(tmpdir(), 'cora-rules-'));
const write = (path: string, body: unknown) => {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, typeof body === 'string' ? body : JSON.stringify(body));
  return path;
};
/** A home folder with a Claude Code folder in it, and nothing to move it. */
const where = (home = tmp()) => ({ home, env: {} });

describe("Claude Code's folder", () => {
  it('is ~/.claude, unless CLAUDE_CONFIG_DIR moves it', () => {
    const home = tmp();
    expect(claudeConfigDir({ home, env: {} })).toBe(join(home, '.claude'));
    const moved = tmp();
    expect(claudeConfigDir({ home, env: { CLAUDE_CONFIG_DIR: moved } })).toBe(moved);
    expect(permissionRules(undefined, { home, env: { CLAUDE_CONFIG_DIR: moved } }).files[0].path).toBe(join(moved, 'settings.json'));
  });
});

describe('one settings file', () => {
  it('a missing file has no rules and does not exist', () => {
    const path = join(tmp(), '.claude', 'settings.json');
    expect(readRulesFile('userSettings', path)).toEqual({ destination: 'userSettings', path, exists: false, allow: [], ask: [], deny: [] });
  });

  it('reads all three lists as written', () => {
    const path = write(join(tmp(), 'settings.json'), { model: 'opus', permissions: { allow: ['Bash(npm run test:*)', 'Read'], ask: ['Bash(git push:*)'], deny: ['Read(./.env)'], defaultMode: 'acceptEdits' } });
    expect(readRulesFile('localSettings', path)).toEqual({ destination: 'localSettings', path, exists: true, allow: ['Bash(npm run test:*)', 'Read'], ask: ['Bash(git push:*)'], deny: ['Read(./.env)'] });
  });

  it('invalid JSON and JSON that is not an object exist, with a problem and no rules', () => {
    for (const body of ['{ "permissions": { "allow": [', '', '[]', '"text"', 'null', '7']) {
      const path = write(join(tmp(), 'settings.json'), body);
      expect(readRulesFile('userSettings', path)).toEqual({ destination: 'userSettings', path, exists: true, allow: [], ask: [], deny: [], problem: 'invalid' });
    }
  });

  it('wrong shapes inside a valid file give no rules and no problem', () => {
    for (const permissions of [undefined, null, 'allow', 3, ['Bash'], { allow: 'Bash', ask: { 0: 'Read' }, deny: null }]) {
      const path = write(join(tmp(), 'settings.json'), { permissions });
      expect(readRulesFile('projectSettings', path)).toEqual({ destination: 'projectSettings', path, exists: true, allow: [], ask: [], deny: [] });
    }
  });

  it('keeps only the strings of a list, once each', () => {
    const path = write(join(tmp(), 'settings.json'), { permissions: { allow: ['Read', 3, null, { toolName: 'Bash' }, '', '  ', ['Edit'], 'Read', 'Edit', 'x'.repeat(2001)] } });
    expect(readRulesFile('userSettings', path).allow).toEqual(['Read', 'Edit']);
  });

  it('a byte order mark does not make a file invalid', () => {
    const path = write(join(tmp(), 'settings.json'), '\uFEFF' + JSON.stringify({ permissions: { deny: ['WebFetch'] } }));
    expect(readRulesFile('userSettings', path)).toMatchObject({ exists: true, deny: ['WebFetch'] });
    expect(readRulesFile('userSettings', path).problem).toBeUndefined();
  });

  it('caps a list, and says how many rules it left out', () => {
    const path = write(join(tmp(), 'settings.json'), { permissions: { allow: Array.from({ length: 520 }, (_, i) => `Bash(cmd${i}:*)`), deny: ['Read'] } });
    const f = readRulesFile('userSettings', path);
    expect(f.allow).toHaveLength(500);
    expect(f.allow[499]).toBe('Bash(cmd499:*)');
    expect(f).toMatchObject({ deny: ['Read'], more: 20 });
  });

  it('a file too large to be a settings file, or a folder by that name, is not read', () => {
    const big = write(join(tmp(), 'settings.json'), `{"permissions":{"allow":["Read"]},"pad":"${'x'.repeat(2 * 1024 * 1024)}"}`);
    expect(readRulesFile('userSettings', big)).toMatchObject({ exists: true, allow: [], problem: 'unreadable' });
    const dir = join(tmp(), 'settings.json');
    mkdirSync(dir);
    expect(readRulesFile('userSettings', dir)).toMatchObject({ exists: false, allow: [] });
  });
});

describe('the repo a folder is in', () => {
  it('the nearest folder above with .git or .claude, from a nested cwd', () => {
    const o = where();
    const repo = join(tmp(), 'repo');
    mkdirSync(join(repo, '.git'), { recursive: true });
    const deep = join(repo, 'packages', 'server', 'src');
    mkdirSync(deep, { recursive: true });
    expect(repoRootOf(deep, o)).toBe(repo);
    expect(repoRootOf(repo, o)).toBe(repo);
    // a package with its own .claude is nearer than the repo
    mkdirSync(join(repo, 'packages', 'server', '.claude'));
    expect(repoRootOf(deep, o)).toBe(join(repo, 'packages', 'server'));
    expect(repoRootOf(join(repo, 'packages'), o)).toBe(repo);
  });

  it("a worktree's .git is a file, and still marks it", () => {
    const wt = join(tmp(), 'main', '.claude', 'worktrees', 'feature');
    mkdirSync(join(wt, 'src'), { recursive: true });
    writeFileSync(join(wt, '.git'), 'gitdir: elsewhere');
    expect(repoRootOf(join(wt, 'src'), where())).toBe(wt);
  });

  it("the user's own Claude Code folder does not make their home a repo", () => {
    const home = tmp();
    mkdirSync(join(home, '.claude'));
    const cwd = join(home, 'notes', 'today');
    mkdirSync(cwd, { recursive: true });
    // the temp folder is under the real home, which may be a repo or hold a .claude: nothing above this home is seen
    const o = { ...where(home), exists: (p: string) => p.startsWith(home) && existsSync(p) };
    // nothing above marks a repo: the folder itself
    expect(repoRootOf(cwd, o)).toBe(cwd);
    // with a repo below home, that repo
    mkdirSync(join(home, 'notes', '.git'));
    expect(repoRootOf(cwd, o)).toBe(join(home, 'notes'));
  });
});

describe('the settings files that apply', () => {
  it('without a folder: only the user settings', () => {
    const home = tmp();
    const user = write(join(home, '.claude', 'settings.json'), { permissions: { allow: ['Read'] } });
    expect(permissionRules(undefined, where(home))).toEqual({ files: [{ destination: 'userSettings', path: user, exists: true, allow: ['Read'], ask: [], deny: [] }] });
    // a folder that is not a full path is not looked for
    expect(permissionRules('repo', where(home)).files).toHaveLength(1);
  });

  it('with a nested cwd: the user settings, then the repo shared and local files', () => {
    const home = tmp();
    const repo = join(tmp(), 'repo');
    mkdirSync(join(repo, '.git'), { recursive: true });
    const cwd = join(repo, 'a', 'b');
    mkdirSync(cwd, { recursive: true });
    const local = write(join(repo, '.claude', 'settings.local.json'), { permissions: { allow: ['Bash(npm test:*)'], deny: ['Bash(rm:*)'] } });
    const r = permissionRules(cwd, where(home));
    expect(r.repoRoot).toBe(repo);
    expect(r.files).toEqual([
      { destination: 'userSettings', path: join(home, '.claude', 'settings.json'), exists: false, allow: [], ask: [], deny: [] },
      { destination: 'projectSettings', path: join(repo, '.claude', 'settings.json'), exists: false, allow: [], ask: [], deny: [] },
      { destination: 'localSettings', path: local, exists: true, allow: ['Bash(npm test:*)'], ask: [], deny: ['Bash(rm:*)'] },
    ]);
  });

  it("a session in the home folder itself, a repo: the user's settings file is listed once", () => {
    const home = tmp();
    mkdirSync(join(home, '.git'));
    write(join(home, '.claude', 'settings.json'), { permissions: { allow: ['Read'] } });
    const r = permissionRules(home, where(home));
    expect(r.files.map((f) => f.destination)).toEqual(['userSettings', 'localSettings']);
  });
});

describe('GET /api/permission-rules', () => {
  let srv: Running;
  const before = process.env.CLAUDE_CONFIG_DIR;
  afterEach(async () => {
    await srv?.close();
    if (before === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = before;
  });

  it("needs a sign-in; gives the user's rules, and a session's repo files with them", async () => {
    const config = tmp();
    process.env.CLAUDE_CONFIG_DIR = config;
    write(join(config, 'settings.json'), { permissions: { allow: ['Read'], ask: ['Bash(git push:*)'] } });
    const repo = join(tmp(), 'repo');
    mkdirSync(join(repo, '.git'), { recursive: true });
    mkdirSync(join(repo, 'src'));
    write(join(repo, '.claude', 'settings.json'), { permissions: { deny: ['Read(./.env)'] } });

    srv = await startServer(loadConfig({ dataDir: tmp(), dbPath: ':memory:', hookToken: 'hooktok', uiToken: 'uitok', clientDir: join(tmpdir(), 'nope-client') }), { tail: false, listen: false });
    expect((await srv.app.inject({ url: '/api/permission-rules' })).statusCode).toBe(401);
    const cookie = String((await srv.app.inject({ url: '/auth?key=uitok' })).headers['set-cookie']).split(';')[0];

    const user = await srv.app.inject({ url: '/api/permission-rules', headers: { cookie } });
    expect(user.json()).toEqual({ files: [{ destination: 'userSettings', path: join(config, 'settings.json'), exists: true, allow: ['Read'], ask: ['Bash(git push:*)'], deny: [] }] });

    srv.store.upsertSession({ id: 's1', cwd: join(repo, 'src') });
    const mine = (await srv.app.inject({ url: '/api/permission-rules?sessionId=s1', headers: { cookie } })).json();
    expect(mine.repoRoot).toBe(repo);
    expect(mine.files.map((f: { destination: string }) => f.destination)).toEqual(['userSettings', 'projectSettings', 'localSettings']);
    expect(mine.files[1]).toMatchObject({ exists: true, deny: ['Read(./.env)'] });
    expect(mine.files[2]).toMatchObject({ exists: false, path: join(repo, '.claude', 'settings.local.json') });

    expect((await srv.app.inject({ url: '/api/permission-rules?sessionId=nope', headers: { cookie } })).statusCode).toBe(404);
  });
});
