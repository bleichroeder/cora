/**
 * The run tree, derived: a session's agents under the agent that started each, a workflow run as a group whose agents
 * sit under its phases in declared order, and what the panel says about them (summaries, totals, which agent spent far
 * more than its siblings, what is folded to begin with). Pure: components/board/RunTree.tsx draws it. Every field the
 * run tree added to AgentInfo is optional, and all of this reads without them (an older session's agents are a plain
 * tree of names and states).
 */
import { addUsage, usageWork, type AgentInfo, type AgentUsage, type WorkflowRun } from '@cora/shared';

export type AgentNode = { t: 'agent'; id: string; agent: AgentInfo; children: RunNode[] };
export type PhaseNode = { t: 'phase'; id: string; runId: string; title: string; /** agents whose phase the script did not declare */ other: boolean; /** its run is still going */ going: boolean; children: AgentNode[] };
export type WorkflowNode = {
  t: 'workflow';
  id: string;
  run: WorkflowRun;
  /** made up from its agents: the server sent no run for them (an older session, one that is no longer live) */
  inferred: boolean;
  /** its phases; its agents themselves when it declares no phase and they name none */
  children: Array<PhaseNode | AgentNode>;
};
export type RunNode = AgentNode | PhaseNode | WorkflowNode;

export const agentNodeId = (agentId: string) => `a:${agentId}`;
export const workflowNodeId = (runId: string) => `w:${runId}`;

export const isRunning = (a: Pick<AgentInfo, 'state'>) => a.state === 'working' || a.state === 'thinking';
export const isDone = (a: Pick<AgentInfo, 'state'>) => a.state === 'done';

/** What a row calls it: a workflow agent by the label the script gave it. */
export const agentLabel = (a: Pick<AgentInfo, 'label' | 'workflow' | 'agentId'>) => a.workflow?.label || a.label || a.agentId.slice(0, 7);
/** Its kind, when that is worth a word: a plain subagent (and a record from before kinds) says nothing. */
export const kindWord = (a: Pick<AgentInfo, 'kind'>): string | null => (a.kind && a.kind !== 'subagent' ? a.kind : null);

const byStart = (a: AgentInfo, b: AgentInfo) => a.startedAt - b.startedAt || (a.agentId < b.agentId ? -1 : a.agentId > b.agentId ? 1 : 0);
const startOf = (n: RunNode): number => (n.t === 'agent' ? n.agent.startedAt : n.t === 'workflow' ? n.run.startedAt : 0);
const keyOf = (n: RunNode): string => (n.t === 'agent' ? n.agent.agentId : n.id);
const byNodeStart = (a: RunNode, b: RunNode) => startOf(a) - startOf(b) || (keyOf(a) < keyOf(b) ? -1 : keyOf(a) > keyOf(b) ? 1 : 0);

const mainOf = (sessionId: string): AgentInfo => ({ sessionId, agentId: 'main', parentAgentId: null, parentToolUseId: null, label: 'main', agentType: 'main', colorIdx: -1, startedAt: 0, endedAt: null, state: 'idle' });

/**
 * The tree. Root: the main agent. An agent sits under the one that started it (one whose parent is unknown, or lost in
 * a loop: under main). A workflow run sits under the agent that started its agents, and holds them by phase: declared
 * phases in declared order (an empty one still shows: it has not started), then "Other" for the rest. Order never
 * depends on state: siblings by when they started, a phase's agents in the run's own order.
 */
export function buildRunTree(agents: AgentInfo[], runs: WorkflowRun[] = []): AgentNode {
  const sessionId = agents[0]?.sessionId ?? runs[0]?.sessionId ?? '';
  const byId = new Map(agents.map((a) => [a.agentId, a]));
  const main = byId.get('main') ?? mainOf(sessionId);
  byId.set('main', main);

  // which run each agent is in: the run's own list, then what the agent says
  const runById = new Map<string, { run: WorkflowRun; inferred: boolean }>();
  for (const r of runs) runById.set(r.runId, { run: r, inferred: false });
  const runOf = new Map<string, string>();
  for (const r of runs) for (const id of r.agentIds) if (byId.has(id)) runOf.set(id, r.runId);
  const sorted = [...byId.values()].filter((a) => a.agentId !== 'main').sort(byStart);
  for (const a of sorted) {
    const id = a.workflow?.runId;
    if (!id) continue;
    runOf.set(a.agentId, id);
    if (!runById.has(id)) runById.set(id, { run: inferRun(id, sorted.filter((x) => x.workflow?.runId === id)), inferred: true });
  }

  const parentOf = (a: AgentInfo) => (a.parentAgentId && a.parentAgentId !== a.agentId && byId.has(a.parentAgentId) ? a.parentAgentId : 'main');
  const nodes = new Map<string, AgentNode>([...byId.values()].map((a) => [a.agentId, { t: 'agent', id: agentNodeId(a.agentId), agent: a, children: [] }]));
  /** each run's own agents (not the ones those started in turn) */
  const members = new Map<string, AgentInfo[]>();
  const kids = new Map<string, RunNode[]>();
  const put = (parent: string, n: RunNode) => (kids.get(parent) ?? kids.set(parent, []).get(parent)!).push(n);
  for (const a of sorted) {
    const run = runOf.get(a.agentId);
    const parent = parentOf(a);
    if (run && runOf.get(parent) !== run) (members.get(run) ?? members.set(run, []).get(run)!).push(a);
    else put(parent, nodes.get(a.agentId)!);
  }
  for (const [runId, { run, inferred }] of runById) {
    const own = members.get(runId) ?? [];
    const at = new Map(run.agentIds.map((id, i) => [id, i]));
    own.sort((a, b) => (at.get(a.agentId) ?? Infinity) - (at.get(b.agentId) ?? Infinity) || byStart(a, b));
    const node: WorkflowNode = { t: 'workflow', id: workflowNodeId(runId), run, inferred, children: phasesOf(run, own, nodes) };
    // under the agent that started it, when the server saw the call; else where its first agent hangs
    put(run.by && byId.has(run.by) ? run.by : own[0] ? parentOf(own[0]) : 'main', node);
  }

  // hang the children, from main down; what a loop of parents keeps out of reach goes under main
  const seen = new Set<string>();
  const hang = (n: RunNode) => {
    if (seen.has(n.id)) return;
    seen.add(n.id);
    if (n.t === 'agent') n.children = (kids.get(n.agent.agentId) ?? []).filter((k) => !seen.has(k.id)).sort(byNodeStart);
    for (const k of n.children) hang(k);
  };
  const root = nodes.get('main')!;
  hang(root);
  const lost: RunNode[] = [];
  for (const list of kids.values()) for (const n of list) if (!seen.has(n.id)) lost.push(n);
  for (const n of lost.sort(byNodeStart)) {
    if (seen.has(n.id)) continue;
    root.children.push(n);
    hang(n);
  }
  if (lost.length) root.children.sort(byNodeStart);
  return root;
}

function inferRun(runId: string, own: AgentInfo[]): WorkflowRun {
  const phases: string[] = [];
  for (const a of own) if (a.workflow?.phase && !phases.includes(a.workflow.phase)) phases.push(a.workflow.phase);
  const done = own.length > 0 && own.every(isDone);
  const ends = own.map((a) => a.endedAt ?? 0);
  return {
    sessionId: own[0]?.sessionId ?? '',
    runId,
    name: 'Workflow',
    phases,
    state: done ? 'done' : own.some(isRunning) ? 'running' : 'stopped',
    startedAt: own[0]?.startedAt ?? 0,
    ...(done && ends.every(Boolean) ? { endedAt: Math.max(...ends) } : {}),
    agentIds: own.map((a) => a.agentId),
  };
}

function phasesOf(run: WorkflowRun, own: AgentInfo[], nodes: Map<string, AgentNode>): Array<PhaseNode | AgentNode> {
  const declared = [...new Set(run.phases)];
  const named = (a: AgentInfo) => (a.workflow?.phase && declared.includes(a.workflow.phase) ? a.workflow.phase : null);
  if (!declared.length) return own.map((a) => nodes.get(a.agentId)!);
  const going = run.state === 'running';
  const out: PhaseNode[] = declared.map((title, i) => ({ t: 'phase', id: `p:${run.runId}:${i}`, runId: run.runId, title, other: false, going, children: own.filter((a) => named(a) === title).map((a) => nodes.get(a.agentId)!) }));
  const rest = own.filter((a) => !named(a));
  if (rest.length) out.push({ t: 'phase', id: `p:${run.runId}:other`, runId: run.runId, title: 'Other', other: true, going, children: rest.map((a) => nodes.get(a.agentId)!) });
  return out;
}

/* ------------------------------------------------------------------ the store's runs */

const byRunStart = (a: WorkflowRun, b: WorkflowRun) => a.startedAt - b.startedAt || (a.runId < b.runId ? -1 : a.runId > b.runId ? 1 : 0);

/** A snapshot's runs, by session, oldest first. */
export function workflowsBySession(runs: WorkflowRun[]): Record<string, WorkflowRun[]> {
  const out: Record<string, WorkflowRun[]> = {};
  for (const r of runs) (out[r.sessionId] ??= []).push(r);
  for (const list of Object.values(out)) list.sort(byRunStart);
  return out;
}

/** A run that started or changed: it replaces the one with its runId (other sessions' lists are left as they are). */
export function withWorkflow(all: Record<string, WorkflowRun[]>, run: WorkflowRun): Record<string, WorkflowRun[]> {
  const list = [...(all[run.sessionId] ?? []).filter((r) => r.runId !== run.runId), run].sort(byRunStart);
  return { ...all, [run.sessionId]: list };
}

/* ------------------------------------------------------------------ counts and sums */

export type Tally = { agents: number; running: number; done: number; usage: AgentUsage; /** how many of them have a token count at all */ counted: number };
const NONE: AgentUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
const emptyTally = (): Tally => ({ agents: 0, running: 0, done: 0, usage: { ...NONE }, counted: 0 });

function add(t: Tally, a: AgentInfo): void {
  t.agents++;
  if (isRunning(a)) t.running++;
  if (isDone(a)) t.done++;
  if (a.usage) {
    t.usage = addUsage(t.usage, a.usage);
    t.counted++;
  }
}
function into(t: Tally, n: RunNode): void {
  if (n.t === 'agent') add(t, n.agent);
  for (const k of n.children) into(t, k);
}
/** The agents below a node (not the node itself). */
export function below(n: RunNode): Tally {
  const t = emptyTally();
  for (const k of n.children) into(t, k);
  return t;
}
/** The node's own agent, when it is one, and every agent below it. */
export function whole(n: RunNode): Tally {
  const t = emptyTally();
  into(t, n);
  return t;
}

/** Nothing in it will change: every agent is done, and a workflow has ended. */
export function finished(n: RunNode): boolean {
  if (n.t === 'agent' && !isDone(n.agent)) return false;
  if (n.t === 'workflow' && n.run.state === 'running') return false;
  return n.children.every(finished);
}

/** A folded group in a line: "4 agents, 3 done". */
export function summary(n: RunNode): string {
  const t = below(n);
  if (!t.agents) return '';
  return [`${t.agents} agent${t.agents === 1 ? '' : 's'}`, t.running ? `${t.running} running` : '', `${t.done} done`].filter(Boolean).join(', ');
}

/** From this many rows, a subtree that has finished starts folded. */
export const MANY_ROWS = 12;

const count = (n: RunNode): number => 1 + n.children.reduce((s, k) => s + count(k), 0);

/**
 * What is folded before you touch anything: with many rows, every subtree that has finished (running ones stay open).
 * The root never folds. Your own folding and unfolding wins over this (flatten's `chosen`).
 */
export function foldedByDefault(root: AgentNode, many = MANY_ROWS): Set<string> {
  const out = new Set<string>();
  if (count(root) <= many) return out;
  const walk = (n: RunNode) => {
    if (n !== root && n.children.length && finished(n)) out.add(n.id);
    for (const k of n.children) walk(k);
  };
  walk(root);
  return out;
}

export type Row = { node: RunNode; depth: number; folded: boolean; parent: string | null };

/** The rows to draw, top to bottom. `chosen`: what you folded (true) or opened (false) yourself. */
export function flatten(root: AgentNode, byDefault: Set<string>, chosen: ReadonlyMap<string, boolean> = new Map()): Row[] {
  const out: Row[] = [];
  const walk = (n: RunNode, depth: number, parent: string | null) => {
    const folded = n.children.length > 0 && (chosen.get(n.id) ?? byDefault.has(n.id));
    out.push({ node: n, depth, folded, parent });
    if (!folded) for (const k of n.children) walk(k, depth + 1, n.id);
  };
  walk(root, 0, null);
  return out;
}

/** Find a node by its id. */
export function findNode(root: RunNode, id: string): RunNode | null {
  if (root.id === id) return root;
  for (const k of root.children) {
    const f = findNode(k, id);
    if (f) return f;
  }
  return null;
}

/* ------------------------------------------------------------------ cost */

export const OUTLIER_TIMES = 3;
export const OUTLIER_GROUP = 4;
export type Outlier = { total: number; median: number; times: number; group: number };

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Agents that spent far more than the others beside them: more than three times the median of their group (the agents
 * directly under one parent, or in one phase), when at least four agents in the group have a token count.
 */
export function outliers(root: RunNode): Map<string, Outlier> {
  const out = new Map<string, Outlier>();
  const walk = (n: RunNode) => {
    const totals = n.children.flatMap((k) => (k.t === 'agent' && usageWork(k.agent.usage) > 0 ? [{ id: k.agent.agentId, total: usageWork(k.agent.usage) }] : []));
    if (totals.length >= OUTLIER_GROUP) {
      const med = median(totals.map((x) => x.total));
      for (const x of totals) if (med > 0 && x.total > OUTLIER_TIMES * med) out.set(x.id, { total: x.total, median: med, times: x.total / med, group: totals.length });
    }
    for (const k of n.children) walk(k);
  };
  walk(root);
  return out;
}

/* ------------------------------------------------------------------ a workflow's pipeline */

export type PhaseState = 'pending' | 'running' | 'done' | 'stopped';
export type PhaseView = { key: string; title: string; other: boolean; agents: AgentInfo[]; total: number; done: number; running: number; state: PhaseState; usage: AgentUsage };

/** How a group of a workflow's agents stands: none yet, all done, still going, or left unfinished by a run that ended. */
export function phaseState(agents: AgentInfo[], runGoing: boolean): PhaseState {
  if (!agents.length) return 'pending';
  if (agents.every(isDone)) return 'done';
  return runGoing || agents.some(isRunning) ? 'running' : 'stopped';
}

/** A workflow's phases as its pipeline: declared order, then Other; one group, "Agents", when it has no phases. */
export function pipeline(w: WorkflowNode): PhaseView[] {
  const going = w.run.state === 'running';
  const view = (key: string, title: string, other: boolean, nodes: AgentNode[]): PhaseView => {
    const agents = nodes.map((n) => n.agent);
    const t = emptyTally();
    for (const n of nodes) into(t, n);
    return { key, title, other, agents, total: agents.length, done: agents.filter(isDone).length, running: agents.filter(isRunning).length, state: phaseState(agents, going), usage: t.usage };
  };
  const phases = w.children.filter((c): c is PhaseNode => c.t === 'phase');
  if (phases.length) return phases.map((p) => view(p.id, p.title, p.other, p.children));
  const loose = w.children.filter((c): c is AgentNode => c.t === 'agent');
  return loose.length ? [view(`${w.id}:agents`, 'Agents', true, loose)] : [];
}

/* ------------------------------------------------------------------ time and words */

/** How long an agent has run, or ran: null when that isn't known (the main agent, a record without a start or an end). */
export function agentElapsed(a: Pick<AgentInfo, 'startedAt' | 'endedAt' | 'state'>, now: number): number | null {
  if (!a.startedAt) return null;
  if (a.endedAt != null) return Math.max(0, a.endedAt - a.startedAt);
  return a.state === 'done' ? null : Math.max(0, now - a.startedAt);
}

/** How long a workflow has run, or ran: one that ended without an end time, as long as its last agent took. */
export function workflowElapsed(w: WorkflowNode, now: number): number | null {
  const r = w.run;
  if (!r.startedAt) return null;
  if (r.endedAt != null) return Math.max(0, r.endedAt - r.startedAt);
  if (r.state === 'running') return Math.max(0, now - r.startedAt);
  let last = 0;
  const walk = (n: RunNode) => {
    if (n.t === 'agent' && n.agent.endedAt) last = Math.max(last, n.agent.endedAt);
    n.children.forEach(walk);
  };
  walk(w);
  return last ? Math.max(0, last - r.startedAt) : null;
}

export type NowLine = { kind: 'tool'; name: string; summary: string } | { kind: 'report' | 'brief'; text: string } | null;

/** What a row says after the name: the report's start once it is done, else its latest tool call, else its brief. */
export function nowLine(a: Pick<AgentInfo, 'state' | 'lastTool' | 'reportPreview' | 'briefPreview'>): NowLine {
  const one = (s: string) => s.replace(/\s+/g, ' ').trim();
  if (isDone(a) && a.reportPreview?.trim()) return { kind: 'report', text: one(a.reportPreview) };
  if (!isDone(a) && a.lastTool?.name) return { kind: 'tool', name: a.lastTool.name, summary: one(a.lastTool.summary ?? '') };
  if (a.reportPreview?.trim()) return { kind: 'report', text: one(a.reportPreview) };
  if (a.briefPreview?.trim()) return { kind: 'brief', text: one(a.briefPreview) };
  return null;
}

/** "4.2x": how far above the median, to one place under ten. */
export const timesWord = (x: number) => `${x < 10 ? x.toFixed(1).replace(/\.0$/, '') : Math.round(x)}x`;
