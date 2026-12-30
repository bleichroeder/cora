import { execFile } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import type { AgentWorktree, WorktreeFile } from '@cora/shared';

/**
 * What an agent did in the worktree Claude Code gave it (Agent with isolation: 'worktree'): read from git, never
 * changed. The base is where its branch left the checkout it was started from, so the list is the agent's own work:
 * its commits, and every file that differs from that point, committed or not.
 */

const MAX_COMMITS = 30;
const MAX_FILES = 200;
const MAX_PATCH = 400_000;

const git = (cwd: string, args: string[]) =>
  new Promise<{ code: number; out: string }>((res) =>
    execFile('git', ['-c', 'core.quotepath=off', ...args], { cwd, maxBuffer: 32 << 20, timeout: 8000, windowsHide: true }, (err, stdout) =>
      res({ code: err ? ((err as { code?: number }).code ?? 1) : 0, out: String(stdout ?? '') }),
    ),
  );
const slash = (p: string) => p.replace(/\\/g, '/');
const safeRef = (s: string) => /^[\w./-]+$/.test(s) && !s.startsWith('-');

/** The repo's main checkout (the first worktree git lists) and its HEAD, from anywhere in the repo. */
async function mainCheckout(from: string): Promise<{ path: string; head: string } | null> {
  const r = await git(from, ['worktree', 'list', '--porcelain']);
  if (r.code !== 0) return null;
  const path = r.out.match(/^worktree (.+)$/m)?.[1]?.trim();
  const head = r.out.match(/^HEAD ([0-9a-f]{7,64})$/m)?.[1];
  return path && head ? { path, head } : null;
}

const commitsOf = (out: string) =>
  out
    .split('\n')
    .filter(Boolean)
    .map((l) => ({ hash: l.slice(0, l.indexOf('\t')), subject: l.slice(l.indexOf('\t') + 1) }))
    .filter((c) => c.hash);

/**
 * `repoHint`: a folder of the same repo that still exists (the session's), for when the worktree itself is gone and
 * only its branch can be asked about.
 */
export async function agentWorktree(wt: { path: string; branch?: string }, repoHint?: string): Promise<AgentWorktree> {
  const gone: AgentWorktree = { path: wt.path, ...(wt.branch ? { branch: wt.branch } : {}), state: 'gone', commits: [], files: [], uncommitted: 0 };
  const here = existsSync(wt.path) && statSync(wt.path).isDirectory() && (await git(wt.path, ['rev-parse', '--is-inside-work-tree'])).code === 0;
  if (!here) {
    // removed by Claude Code: what its branch still holds, if it is still there
    if (!wt.branch || !safeRef(wt.branch) || !repoHint || !existsSync(repoHint)) return gone;
    const main = await mainCheckout(repoHint);
    if (!main || (await git(main.path, ['rev-parse', '--verify', '--quiet', `refs/heads/${wt.branch}`])).code !== 0) return gone;
    const base = (await git(main.path, ['merge-base', main.head, wt.branch])).out.trim();
    if (!base) return gone;
    const log = commitsOf((await git(main.path, ['log', `--max-count=${MAX_COMMITS + 1}`, '--format=%h%x09%s', `${base}..${wt.branch}`])).out);
    const files = numstat((await git(main.path, ['diff', '--numstat', '-M', base, wt.branch])).out, nameStatus((await git(main.path, ['diff', '--name-status', '-M', base, wt.branch])).out));
    return { ...gone, base: base.slice(0, 9), ...cut(log, files) };
  }
  const main = await mainCheckout(wt.path);
  const head = (await git(wt.path, ['rev-parse', 'HEAD'])).out.trim();
  const base = main && head ? (await git(wt.path, ['merge-base', main.head, head])).out.trim() || head : head;
  if (!base) return { ...gone, state: 'present' };
  const [log, num, names, status] = await Promise.all([
    git(wt.path, ['log', `--max-count=${MAX_COMMITS + 1}`, '--format=%h%x09%s', `${base}..HEAD`]),
    git(wt.path, ['diff', '--numstat', '-M', base]),
    git(wt.path, ['diff', '--name-status', '-M', base]),
    git(wt.path, ['status', '--porcelain=v1', '-uall']),
  ]);
  const files = numstat(num.out, nameStatus(names.out));
  const known = new Set(files.map((f) => f.path));
  let uncommitted = 0;
  for (const l of status.out.split('\n')) {
    if (l.length < 4) continue;
    uncommitted++;
    if (l.slice(0, 2) !== '??') continue;
    const p = slash(l.slice(3).replace(/^"|"$/g, ''));
    if (known.has(p)) continue;
    files.push({ path: p, status: '??', add: linesOf(join(wt.path, p)), del: 0 });
  }
  const branch = wt.branch ?? ((await git(wt.path, ['branch', '--show-current'])).out.trim() || undefined);
  return { path: wt.path, ...(branch ? { branch } : {}), state: 'present', base: base.slice(0, 9), ...cut(commitsOf(log.out), files), uncommitted };
}

function cut(commits: AgentWorktree['commits'], files: WorktreeFile[]): Pick<AgentWorktree, 'commits' | 'files' | 'more'> {
  files.sort((a, b) => a.path.localeCompare(b.path));
  const more = { ...(commits.length > MAX_COMMITS ? { commits: commits.length - MAX_COMMITS } : {}), ...(files.length > MAX_FILES ? { files: files.length - MAX_FILES } : {}) };
  // one more commit than shown was asked for: "more" is then "at least one more"
  return { commits: commits.slice(0, MAX_COMMITS), files: files.slice(0, MAX_FILES), ...(Object.keys(more).length ? { more } : {}) };
}

function nameStatus(out: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const l of out.split('\n')) {
    const parts = l.split('\t');
    if (parts.length >= 2) m.set(slash(parts.at(-1)!), parts[0][0]);
  }
  return m;
}

function numstat(out: string, status: Map<string, string>): WorktreeFile[] {
  const files: WorktreeFile[] = [];
  for (const l of out.split('\n')) {
    const m = l.match(/^(\d+|-)\t(\d+|-)\t(.+)$/);
    if (!m) continue;
    // a rename reads "old => new" or "dir/{old => new}/file": the new name is what name-status calls it
    let p = slash(m[3]);
    if (p.includes(' => ')) p = p.includes('{') ? p.replace(/\{[^{}]* => ([^{}]*)\}/, '$1').replace(/\/\//g, '/') : p.split(' => ')[1];
    files.push({ path: p, status: status.get(p) ?? 'M', add: m[1] === '-' ? 0 : Number(m[1]), del: m[2] === '-' ? 0 : Number(m[2]), ...(m[1] === '-' ? { binary: true } : {}) });
  }
  return files;
}

function linesOf(file: string): number {
  try {
    if (statSync(file).size > 2_000_000) return 0;
    const t = readFileSync(file, 'utf8');
    return t.includes('\u0000') ? 0 : t.split('\n').length - (t.endsWith('\n') ? 1 : 0);
  } catch {
    return 0;
  }
}

/** One file's change in an agent's worktree, as a patch: against the same base the list uses. */
export async function agentWorktreeDiff(wt: { path: string; branch?: string }, file: string, repoHint?: string): Promise<{ patch: string; cut?: boolean } | { error: string }> {
  const rel = slash(file);
  if (!rel || isAbsolute(rel) || rel.split('/').includes('..') || rel.startsWith('-')) return { error: 'not a file of this worktree' };
  const fit = (patch: string) => (patch.length > MAX_PATCH ? { patch: patch.slice(0, MAX_PATCH), cut: true } : { patch });
  const here = existsSync(wt.path) && (await git(wt.path, ['rev-parse', '--is-inside-work-tree'])).code === 0;
  if (!here) {
    if (!wt.branch || !safeRef(wt.branch) || !repoHint || !existsSync(repoHint)) return { error: 'the worktree is gone' };
    const main = await mainCheckout(repoHint);
    const base = main ? (await git(main.path, ['merge-base', main.head, wt.branch])).out.trim() : '';
    if (!main || !base) return { error: 'the worktree is gone' };
    return fit((await git(main.path, ['diff', '-M', base, wt.branch, '--', rel])).out);
  }
  const inside = relative(wt.path, join(wt.path, rel));
  if (inside.startsWith('..') || isAbsolute(inside)) return { error: 'not a file of this worktree' };
  const main = await mainCheckout(wt.path);
  const head = (await git(wt.path, ['rev-parse', 'HEAD'])).out.trim();
  const base = main && head ? (await git(wt.path, ['merge-base', main.head, head])).out.trim() || head : head;
  const tracked = (await git(wt.path, ['ls-files', '--error-unmatch', '--', rel])).code === 0;
  const inBase = base ? (await git(wt.path, ['cat-file', '-e', `${base}:${rel}`])).code === 0 : false;
  const r = tracked || inBase ? await git(wt.path, ['diff', '-M', base, '--', rel]) : await git(wt.path, ['diff', '--no-index', '--', process.platform === 'win32' ? 'NUL' : '/dev/null', rel]);
  return fit(r.out);
}
