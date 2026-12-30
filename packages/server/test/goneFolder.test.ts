import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { folderThere, goneFolder, lastBranch, restoreFolder } from '../src/goneFolder';

const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, stdio: 'pipe' }).toString();
const line = (branch: string) => `${JSON.stringify({ type: 'user', gitBranch: branch, cwd: 'x' })}\n`;

function repoWithWorktree() {
  const repo = mkdtempSync(join(tmpdir(), 'ab-gone-'));
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'config', 'user.email', 't@example.com');
  git(repo, 'config', 'user.name', 't');
  writeFileSync(join(repo, 'a.txt'), 'a');
  git(repo, 'add', '.');
  git(repo, 'commit', '-q', '-m', 'a');
  const wt = join(repo, '.claude', 'worktrees', 'feature-x');
  mkdirSync(join(repo, '.claude', 'worktrees'), { recursive: true });
  git(repo, 'worktree', 'add', '-q', '-b', '522-feature-x', wt);
  const transcript = join(repo, 't.jsonl');
  writeFileSync(transcript, line('main') + line('522-feature-x'));
  return { repo, wt, transcript };
}

describe('a session whose folder is gone', () => {
  it('the branch it was last on comes from the end of its transcript; nothing that reads as an option', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ab-gone-'));
    const f = join(dir, 't.jsonl');
    writeFileSync(f, line('a') + line('feat/b-2'));
    expect(await lastBranch(f)).toBe('feat/b-2');
    for (const bad of ['--upload-pack=x', 'HEAD', 'a..b', '']) {
      writeFileSync(f, line(bad));
      expect(await lastBranch(f)).toBeNull();
    }
    expect(await lastBranch(join(dir, 'none.jsonl'))).toBeNull();
  });

  it('a removed worktree whose branch is still there is made again, in the same place', async () => {
    const { repo, wt, transcript } = repoWithWorktree();
    // removed by hand (still on git's list) and removed by git: both come back
    rmSync(wt, { recursive: true, force: true });
    expect(folderThere(wt)).toBe(false);
    const g = await goneFolder(wt, transcript);
    expect(g).toMatchObject({ cwd: wt, branch: '522-feature-x', canRestore: true });
    expect(g.repo?.replace(/\\/g, '/').toLowerCase()).toBe(git(repo, 'rev-parse', '--show-toplevel').trim().toLowerCase());
    expect(await restoreFolder(g)).toBeNull();
    expect(folderThere(wt)).toBe(true);
    expect(git(wt, 'rev-parse', '--abbrev-ref', 'HEAD').trim()).toBe('522-feature-x');
    // there already: nothing to do
    expect(await restoreFolder(g)).toBeNull();
  }, 30000);

  it('says why not: its branch deleted, no transcript, not in a repository', async () => {
    const { repo, wt, transcript } = repoWithWorktree();
    git(repo, 'worktree', 'remove', '--force', wt);
    git(repo, 'branch', '-D', '522-feature-x');
    const g = await goneFolder(wt, transcript);
    expect(g.canRestore).toBe(false);
    expect(g.why).toMatch(/522-feature-x.*no longer/);
    expect(await restoreFolder(g)).toMatch(/no longer/);
    expect((await goneFolder(wt, null)).why).toMatch(/which branch/);
    const lone = join(mkdtempSync(join(tmpdir(), 'ab-gone-')), 'was', 'here');
    expect(await goneFolder(lone, transcript)).toMatchObject({ canRestore: false, branch: '522-feature-x' });
  }, 30000);
});
