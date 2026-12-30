import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { agentWorktree, agentWorktreeDiff } from '../src/agentWorktree';

// a real repo: a main checkout with two commits, and a worktree on its own branch cut from the first of them's child
let dir: string;
let repo: string;
let wt: string;
const g = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], { cwd, stdio: 'pipe' }).toString();

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'ab-awt-'));
  repo = join(dir, 'repo');
  wt = join(dir, 'wt');
  mkdirSync(repo);
  g(repo, 'init', '-q', '-b', 'main');
  writeFileSync(join(repo, 'a.txt'), 'one\ntwo\n');
  writeFileSync(join(repo, 'old.txt'), 'x\n');
  g(repo, 'add', '-A');
  g(repo, 'commit', '-q', '-m', 'first');
  g(repo, 'worktree', 'add', '-q', '-b', 'worktree-agent-x', wt);
  // the checkout moves on after the agent was started: not the agent's work
  writeFileSync(join(repo, 'later.txt'), 'later\n');
  g(repo, 'add', '-A');
  g(repo, 'commit', '-q', '-m', 'later, in the checkout');
  // the agent: a commit, an uncommitted edit, a new file
  writeFileSync(join(wt, 'a.txt'), 'one\ntwo\nthree\n');
  g(wt, 'rm', '-q', 'old.txt');
  g(wt, 'commit', '-q', '-am', 'agent: add three');
  writeFileSync(join(wt, 'a.txt'), 'one\ntwo\nthree\nfour\n');
  mkdirSync(join(wt, 'src'));
  writeFileSync(join(wt, 'src', 'new.ts'), 'export const n = 1;\nexport const m = 2;\n');
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("an agent's worktree", () => {
  it('lists its own commits and every file that differs from where it branched, committed or not; never what the checkout did since', async () => {
    const r = await agentWorktree({ path: wt, branch: 'worktree-agent-x' });
    expect(r.state).toBe('present');
    expect(r.commits.map((c) => c.subject)).toEqual(['agent: add three']);
    expect(r.files).toEqual([
      { path: 'a.txt', status: 'M', add: 2, del: 0 },
      { path: 'old.txt', status: 'D', add: 0, del: 1 },
      { path: 'src/new.ts', status: '??', add: 2, del: 0 },
    ]);
    expect(r.uncommitted).toBe(2);
    expect(r.base).toMatch(/^[0-9a-f]{9}$/);
  });

  it("gives one file's patch against the same base (an untracked file whole), and no file outside the worktree", async () => {
    const a = await agentWorktreeDiff({ path: wt }, 'a.txt');
    expect('patch' in a && a.patch).toContain('+three\n+four');
    const n = await agentWorktreeDiff({ path: wt }, 'src\\new.ts');
    expect('patch' in n && n.patch).toContain('+export const n = 1;');
    for (const bad of ['../repo/a.txt', join(repo, 'a.txt'), '', '--output=x', 'src/../../repo/a.txt']) expect(await agentWorktreeDiff({ path: wt }, bad)).toHaveProperty('error');
  });

  it('removed by Claude Code: what its branch still holds, asked of the repo; with no branch left, nothing', async () => {
    const other = join(dir, 'wt2');
    g(repo, 'worktree', 'add', '-q', '-b', 'worktree-agent-y', other);
    writeFileSync(join(other, 'b.txt'), 'b\n');
    g(other, 'add', '-A');
    g(other, 'commit', '-q', '-m', 'agent: b');
    g(repo, 'worktree', 'remove', '--force', other);
    const r = await agentWorktree({ path: other, branch: 'worktree-agent-y' }, repo);
    expect(r).toMatchObject({ state: 'gone', commits: [{ subject: 'agent: b' }], files: [{ path: 'b.txt', status: 'A', add: 1, del: 0 }], uncommitted: 0 });
    const d = await agentWorktreeDiff({ path: other, branch: 'worktree-agent-y' }, 'b.txt', repo);
    expect('patch' in d && d.patch).toContain('+b');
    expect(await agentWorktree({ path: other, branch: 'no-such-branch' }, repo)).toMatchObject({ state: 'gone', commits: [], files: [] });
    expect(await agentWorktree({ path: other, branch: '--upload-pack=x' }, repo)).toMatchObject({ state: 'gone', commits: [] });
    expect(await agentWorktree({ path: join(dir, 'never') })).toMatchObject({ state: 'gone' });
  });
});
