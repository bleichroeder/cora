import { existsSync, statSync } from 'node:fs';
import { open, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { GoneFolder } from '@cora/shared';
import { realGit, type Git } from './worktrees';

/** Is the folder there? */
export const folderThere = (p: string): boolean => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/** The branch a session was last on, from the end of its transcript (Claude Code writes it on every line). */
export async function lastBranch(transcript: string): Promise<string | null> {
  const f = await open(transcript, 'r').catch(() => null);
  if (!f) return null;
  try {
    const { size } = await f.stat();
    const n = Math.min(size, 256 * 1024);
    const buf = Buffer.alloc(n);
    await f.read(buf, 0, n, size - n);
    const all = [...buf.toString('utf8').matchAll(/"gitBranch":"((?:[^"\\]|\\.)*)"/g)];
    const b = all.length ? all[all.length - 1][1] : '';
    // a branch's name, and nothing that reads as an option or a revision expression
    return b && b !== 'HEAD' && /^[\w][\w./-]{0,200}$/.test(b) && !b.includes('..') ? b : null;
  } finally {
    await f.close();
  }
}

/** A session's transcript, wherever Claude Code filed it. */
export async function transcriptOf(projectsDir: string, sessionId: string): Promise<string | null> {
  for (const slug of await readdir(projectsDir).catch(() => [] as string[])) {
    const p = join(projectsDir, slug, `${sessionId}.jsonl`);
    if (existsSync(p)) return p;
  }
  return null;
}

/** What is known of a folder that is gone: the repo it was a worktree of, the branch it was on, and whether it can be made again. */
export async function goneFolder(cwd: string, transcript: string | null, git: Git = realGit): Promise<GoneFolder> {
  // the nearest folder above it that is still there: inside the repo, when it was one of its worktrees
  let up = dirname(cwd);
  while (!folderThere(up) && dirname(up) !== up) up = dirname(up);
  const top = folderThere(up) ? await git(up, ['rev-parse', '--show-toplevel']) : { ok: false, out: '' };
  const repo = top.ok ? top.out.trim() : '';
  const branch = transcript ? await lastBranch(transcript) : null;
  if (!repo) return { cwd, canRestore: false, ...(branch ? { branch } : {}), why: 'It was not inside a git repository that is still here.' };
  if (!branch) return { cwd, repo, canRestore: false, why: 'Cora cannot tell which branch it was on.' };
  const has = await git(repo, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]);
  if (!has.ok) return { cwd, repo, branch, canRestore: false, why: `Its branch (${branch}) is no longer in the repository.` };
  return { cwd, repo, branch, canRestore: true };
}

/** Make the worktree again, where it was, on the branch it was on. Null when done; else why not. */
export async function restoreFolder(g: GoneFolder, git: Git = realGit): Promise<string | null> {
  if (!g.canRestore || !g.repo || !g.branch) return g.why ?? 'It cannot be made again.';
  if (folderThere(g.cwd)) return null;
  // (a worktree whose folder was deleted by hand is still on git's list until pruned)
  await git(g.repo, ['worktree', 'prune']);
  const r = await git(g.repo, ['worktree', 'add', g.cwd, g.branch], { ask: true });
  if (r.ok && folderThere(g.cwd)) return null;
  const said = (r.err ?? '').trim().split(/\r?\n/).filter(Boolean).pop() ?? '';
  return /already (checked out|used by worktree)/i.test(said) ? `Its branch (${g.branch}) is open in another worktree: ${said.replace(/^fatal:\s*/, '')}` : said.replace(/^fatal:\s*/, '') || 'git could not make the worktree.';
}
