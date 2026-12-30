import type { BrainEvent, CiStatus, WaitingOn } from '@cora/shared';
import { TEST_CMD, testCounts } from './testRuns';

/**
 * Where a session stands, for coming back to it without asking: is its work committed, pushed, merged; is
 * anything left; what does it wait on; and what happened while you were away. Made of what Cora already knows (git in
 * its folder, its pipeline and merge requests, its tasks and plan, the question its reply ended on): nothing is asked
 * of the session. Pure: components/board/Standing.tsx gathers the inputs.
 */

/** What the server reads of the session's folder (server/src/changes.ts gitStanding). */
export type GitStanding = {
  repo: boolean;
  root?: string;
  /** the folder all its worktrees share: one repository, whichever worktree */
  shared?: string;
  branch?: string;
  uncommitted: number;
  /** in a repo's main checkout, which others share: how many of those files this session edited, and whether its commits are its own to say anything of */
  mine?: { uncommitted: number; commits: boolean };
  last?: { hash: string; subject: string; at: number };
  upstream?: { name: string; ahead: number; behind: number };
  remote: boolean;
  base?: { name: string; ahead: number };
  heldBy: string[];
};

export type Tone = 'ok' | 'warn' | 'bad' | 'quiet';
export type Fact = { k: 'commit' | 'push' | 'merge' | 'pipeline' | 'tasks' | 'plan' | 'waits'; text: string; tone: Tone; /** more, for its title */ detail?: string };

export type StandingInput = {
  git?: GitStanding | null;
  pipeline?: { status: CiStatus } | null;
  tasks: { done: number; total: number; open: string[] };
  planWaiting: boolean;
  state: string;
  waiting?: WaitingOn | null;
};

const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/**
 * What of its folder is the session's to answer for. A main checkout is shared (by other sessions, and you): only the
 * files this session edited count, and with none, and no commit of its own, git says nothing of it.
 */
export function ownGit(g: GitStanding | null | undefined): GitStanding | null {
  if (!g?.repo || !g.mine) return g ?? null;
  return g.mine.uncommitted || g.mine.commits ? { ...g, uncommitted: g.mine.uncommitted } : null;
}

/** The facts, in the order you'd ask them: committed, pushed, merged, its pipeline, what is left, what it waits on. */
export function standingFacts(i: StandingInput): Fact[] {
  const out: Fact[] = [];
  const g = i.git;
  if (g?.repo) {
    if (g.uncommitted) out.push({ k: 'commit', text: `${n(g.uncommitted, 'file')} uncommitted`, tone: 'warn' });
    else if (g.last) out.push({ k: 'commit', text: 'Committed', tone: 'ok', detail: `${g.last.hash} ${g.last.subject}` });
    if (g.last) {
      if (!g.remote) out.push({ k: 'push', text: 'No remote', tone: 'quiet', detail: 'This repository has no remote to push to' });
      else if (!g.upstream) out.push({ k: 'push', text: 'Not pushed', tone: 'warn', detail: `${g.branch ?? 'This branch'} is not on the remote` });
      else if (g.upstream.ahead) out.push({ k: 'push', text: `${n(g.upstream.ahead, 'commit')} not pushed`, tone: 'warn', detail: `ahead of ${g.upstream.name}` });
      else out.push({ k: 'push', text: 'Pushed', tone: 'ok', detail: g.upstream.behind ? `${g.upstream.name} has ${n(g.upstream.behind, 'commit')} it lacks` : g.upstream.name });
      if (g.heldBy.length) out.push({ k: 'merge', text: `In ${g.heldBy.slice(0, 2).join(', ')}${g.heldBy.length > 2 ? ` +${g.heldBy.length - 2}` : ''}`, tone: 'ok', detail: `Its last commit is in ${g.heldBy.join(', ')}` });
      else if (g.base?.ahead) out.push({ k: 'merge', text: `Not in ${g.base.name}`, tone: 'quiet', detail: `${n(g.base.ahead, 'commit')} ${g.base.name} lacks` });
    }
  }
  const p = i.pipeline?.status;
  if (p === 'failed') out.push({ k: 'pipeline', text: 'Pipeline failed', tone: 'bad' });
  else if (p === 'success') out.push({ k: 'pipeline', text: 'Pipeline passed', tone: 'ok' });
  else if (p && p !== 'canceled' && p !== 'skipped') out.push({ k: 'pipeline', text: 'Pipeline running', tone: 'quiet' });
  const left = i.tasks.total - i.tasks.done;
  if (i.tasks.total && left) out.push({ k: 'tasks', text: `${left} of ${n(i.tasks.total, 'task')} left`, tone: 'warn', detail: i.tasks.open.slice(0, 8).join('\n') });
  else if (i.tasks.total) out.push({ k: 'tasks', text: 'Tasks done', tone: 'ok' });
  if (i.planWaiting) out.push({ k: 'plan', text: 'Plan waits for your OK', tone: 'warn' });
  if (i.state === 'needs-you') out.push({ k: 'waits', text: 'Needs your answer', tone: 'warn' });
  else if (i.state === 'idle' && i.waiting?.ask) out.push({ k: 'waits', text: 'Asked you something', tone: 'warn', detail: i.waiting.ask });
  return out;
}

/** A fact as a row has room for it: "2 uncommitted", "3 unpushed". */
const brief = (f: Fact) =>
  f.text
    .toLowerCase()
    .replace(/^(\d+) files? uncommitted$/, '$1 uncommitted')
    .replace(/^(\d+) commits? not pushed$/, '$1 unpushed')
    .replace(/^not pushed$/, 'unpushed');

/** One line for a session's row: what is not finished, the most telling first; with nothing open, where its work got to. */
export function standingLine(facts: Fact[]): string {
  const open = facts.filter((f) => f.tone === 'warn' || f.tone === 'bad').filter((f) => f.k !== 'waits');
  if (open.length) return open.slice(0, 2).map(brief).join(' · ');
  const got = ['merge', 'push', 'commit'].map((k) => facts.find((f) => f.k === k && f.tone === 'ok')).find(Boolean);
  return got ? got.text.toLowerCase() : '';
}

const GIT = (verb: string) => new RegExp(`(^|[;&|]\\s*|\\s)git\\s+(?:-C\\s+\\S+\\s+)?${verb}\\b`);
const COMMIT = GIT('commit');
const PUSH = GIT('push');
const MERGE = GIT('(?:merge|rebase|cherry-pick)');

/** What the session did since you left it (`leftAt`), as short phrases in the order they matter when you come back. */
export function sinceLeft(events: BrainEvent[], leftAt: number): string[] {
  let commits = 0;
  let pushed = false;
  let merged = false;
  let turns = 0;
  let agents = 0;
  let tests: 'passed' | 'failed' | null = null;
  const files = new Set<string>();
  const running = new Map<string, 'git' | 'test'>();
  const cmd = new Map<string, string>();
  for (const e of events) {
    if (e.ts <= leftAt) continue;
    if (e.kind === 'turn_end' && e.agentId === 'main') turns += 1;
    if (e.kind === 'spawn') agents += 1;
    if (e.kind !== 'tool' || !e.tool) continue;
    if (e.phase === 'start') {
      if ((e.tool.name === 'Bash' || e.tool.name === 'PowerShell') && e.toolUseId) {
        const c = String((e.tool.input as { command?: unknown } | undefined)?.command ?? e.tool.summary ?? '');
        cmd.set(e.toolUseId, c);
        if (TEST_CMD.test(c)) running.set(e.toolUseId, 'test');
      }
      continue;
    }
    if (e.tool.failed && !(e.toolUseId && running.has(e.toolUseId))) continue;
    if (e.tool.change) files.add(e.tool.change.path.toLowerCase());
    const c = e.toolUseId ? cmd.get(e.toolUseId) : undefined;
    if (c) {
      if (COMMIT.test(c)) commits += (c.match(new RegExp(COMMIT.source, 'g')) ?? []).length;
      if (PUSH.test(c)) pushed = true;
      if (MERGE.test(c)) merged = true;
    }
    if (e.toolUseId && running.get(e.toolUseId) === 'test') tests = e.tool.failed || (testCounts(String(e.tool.preview ?? ''))?.fail ?? 0) > 0 ? 'failed' : 'passed';
  }
  const out: string[] = [];
  if (files.size) out.push(`changed ${n(files.size, 'file')}`);
  if (tests) out.push(`tests ${tests}`);
  if (commits) out.push(`made ${n(commits, 'commit')}`);
  if (merged) out.push('merged');
  if (pushed) out.push('pushed');
  if (agents) out.push(`ran ${n(agents, 'agent')}`);
  if (turns) out.push(turns === 1 ? 'finished its turn' : `finished ${turns} turns`);
  return out;
}

/** Away this long, coming back shows where the session stands. */
export const AWAY_MS = 3 * 60_000;
