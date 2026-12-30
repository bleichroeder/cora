import type { WaitingOn } from '@cora/shared';
import { standingFacts, type Fact, type GitStanding } from './standing';

/**
 * A project at a glance (components/board/ProjectOverview.tsx): its sessions in the order they need you, each with
 * where its work stands, and its repositories with the branches its sessions work on and how far each has got. Made
 * of what Cora already reads (lib/standing): nothing is asked of the sessions. Pure.
 */
export type OvSession = { id: string; state: string; waiting?: WaitingOn | null; lastTs?: number; turnAt?: number | null };

export type MemberKind = 'needs' | 'asked' | 'working' | 'open' | 'rest' | 'ended';
export type MemberRow = { id: string; kind: MemberKind; /** since when it is in that state, when known */ since?: number; ask?: string; said?: string; facts: Fact[] };

const ORDER: MemberKind[] = ['needs', 'asked', 'working', 'open', 'rest', 'ended'];
const NONE = { done: 0, total: 0, open: [] as string[] };

/** A project's sessions, the ones that need you first: needing an answer, asked you something (longest wait first), working, resting with work not finished, the rest, ended. */
export function memberRows(sessions: OvSession[], git: Record<string, GitStanding | undefined>): MemberRow[] {
  const rows = sessions.map((s, i): MemberRow & { i: number } => {
    const facts = s.state === 'ended' ? [] : standingFacts({ git: git[s.id] ?? null, tasks: NONE, planWaiting: false, state: 'working' });
    const open = facts.some((f) => f.tone === 'warn' || f.tone === 'bad');
    const w = s.state === 'idle' ? s.waiting : null;
    const kind: MemberKind = s.state === 'ended' ? 'ended' : s.state === 'needs-you' ? 'needs' : w?.ask ? 'asked' : s.state === 'working' || s.state === 'thinking' ? 'working' : open ? 'open' : 'rest';
    const since = kind === 'asked' ? w!.since : kind === 'working' ? (s.turnAt ?? undefined) : kind === 'rest' || kind === 'open' ? w?.since : undefined;
    return { id: s.id, kind, ...(since ? { since } : {}), ...(w?.ask ? { ask: w.ask } : {}), ...(w?.said && w.said !== w.ask ? { said: w.said } : {}), facts, i };
  });
  return rows
    .sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || (a.kind === 'asked' ? (a.since ?? 0) - (b.since ?? 0) : a.i - b.i))
    .map(({ i: _i, ...r }) => r);
}

export type Tally = { needs: number; asked: number; working: number; open: number; rest: number; ended: number };
export const tally = (rows: MemberRow[]): Tally => rows.reduce((t, r) => ((t[r.kind] += 1), t), { needs: 0, asked: 0, working: 0, open: 0, rest: 0, ended: 0 });

export type BranchRow = {
  branch: string;
  sessions: string[];
  uncommitted: number;
  /** commits the remote lacks; null: the branch is not on the remote; undefined: the repository has no remote */
  unpushed?: number | null;
  /** commits the main branch lacks (0: all of it is there); undefined: this is the main branch, or there is none */
  ahead?: number;
  /** other branches that hold its last commit */
  heldBy: string[];
  last?: { hash: string; subject: string; at: number };
  /** nothing of it is left to do: committed, pushed (or no remote), and in the main branch or it is the main branch */
  settled: boolean;
};
export type RepoRow = { root: string; name: string; base?: string; branches: BranchRow[] };

const baseName = (p: string) => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p;

/** The project's repositories, each with the branches its sessions are on: unfinished branches first. Sessions that share a folder count its uncommitted files once. */
export function repoRows(ids: string[], git: Record<string, GitStanding | undefined>): RepoRow[] {
  const repos = new Map<string, { row: RepoRow; folders: Map<string, Set<string>> }>();
  for (const id of ids) {
    const g = git[id];
    if (!g?.repo) continue;
    const key = (g.shared || g.root || '').toLowerCase().replace(/\\/g, '/');
    if (!key) continue;
    let r = repos.get(key);
    if (!r) repos.set(key, (r = { row: { root: g.shared || g.root!, name: baseName(g.shared || g.root!), branches: [] }, folders: new Map() }));
    if (g.base && !r.row.base) r.row.base = g.base.name;
    const name = g.branch ?? '(detached)';
    let b = r.row.branches.find((x) => x.branch === name);
    if (!b) r.row.branches.push((b = { branch: name, sessions: [], uncommitted: 0, heldBy: [], settled: false }));
    b.sessions.push(id);
    // (two sessions in one folder see the same files: counted once per folder)
    const seen = r.folders.get(name) ?? new Set<string>();
    const folder = (g.root ?? '').toLowerCase();
    if (!seen.has(folder)) (seen.add(folder), (b.uncommitted += g.uncommitted));
    r.folders.set(name, seen);
    if (g.remote) b.unpushed = g.upstream ? Math.max(b.unpushed ?? 0, g.upstream.ahead) : b.unpushed === undefined ? null : b.unpushed;
    if (g.base) b.ahead = Math.max(b.ahead ?? 0, g.base.ahead);
    for (const h of g.heldBy) if (!b.heldBy.includes(h)) b.heldBy.push(h);
    if (g.last && (!b.last || g.last.at > b.last.at)) b.last = g.last;
  }
  const out = [...repos.values()].map(({ row }) => {
    for (const b of row.branches) b.settled = !b.uncommitted && !b.unpushed && b.unpushed !== null && (b.ahead === undefined || b.ahead === 0 || b.heldBy.length > 0);
    row.branches.sort((a, b) => Number(a.settled) - Number(b.settled) || (b.last?.at ?? 0) - (a.last?.at ?? 0));
    // (the main branch's own name, when a session is on it and no other branch says)
    return row;
  });
  return out.sort((a, b) => Number(a.branches.every((x) => x.settled)) - Number(b.branches.every((x) => x.settled)) || a.name.localeCompare(b.name));
}

const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** A branch's state in a few words, what is not finished first. */
export function branchWords(b: BranchRow, base?: string): Array<{ text: string; tone: 'ok' | 'warn' | 'quiet' }> {
  const out: Array<{ text: string; tone: 'ok' | 'warn' | 'quiet' }> = [];
  if (b.uncommitted) out.push({ text: `${n(b.uncommitted, 'file')} uncommitted`, tone: 'warn' });
  if (b.unpushed === null) out.push({ text: 'not pushed', tone: 'warn' });
  else if (b.unpushed) out.push({ text: `${n(b.unpushed, 'commit')} not pushed`, tone: 'warn' });
  else if (b.unpushed === 0) out.push({ text: 'pushed', tone: 'ok' });
  if (b.heldBy.length) out.push({ text: `in ${b.heldBy.slice(0, 2).join(', ')}`, tone: 'ok' });
  else if (b.ahead) out.push({ text: `${n(b.ahead, 'commit')} not in ${base ?? 'the main branch'}`, tone: 'quiet' });
  if (!out.length) out.push({ text: 'clean', tone: 'ok' });
  return out;
}
