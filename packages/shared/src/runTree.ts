/**
 * The run tree: everything a session has spawned with Claude Code's own multi-agent tools (subagents, forks,
 * teammates, workflow agents), as Cora shows it. Cora defines none of this: it reads what Claude Code emits (hook
 * events, each agent's transcript and meta file, a workflow's journal) and draws it.
 */

/** A subagent (the Agent tool), a fork of the session, a named teammate, or an agent a workflow script started. */
export type AgentKind = 'subagent' | 'fork' | 'teammate' | 'workflow';

/**
 * Tokens an agent has used, summed over its own transcript's API responses (one response is several records with
 * one message id: counted once). Claude Code's own "subagent_tokens" is the size of the last request, not this.
 */
export type AgentUsage = { input: number; output: number; cacheRead: number; cacheWrite: number };

export const usageTotal = (u: AgentUsage | undefined): number => (u ? u.input + u.output + u.cacheRead + u.cacheWrite : 0);
/**
 * What an agent's work weighs: the tokens it processed anew (input, output, cache writes). Cache reads are left out of
 * this figure: they are the context it carried being read again at a fraction of the price, and they swamp the rest (a
 * fork reads its parent's whole conversation on every call). Rows and totals show this; a detail lists cache reads apart.
 */
export const usageWork = (u: AgentUsage | undefined): number => (u ? u.input + u.output + u.cacheWrite : 0);
export const addUsage = (a: AgentUsage | undefined, b: AgentUsage | undefined): AgentUsage => ({
  input: (a?.input ?? 0) + (b?.input ?? 0),
  output: (a?.output ?? 0) + (b?.output ?? 0),
  cacheRead: (a?.cacheRead ?? 0) + (b?.cacheRead ?? 0),
  cacheWrite: (a?.cacheWrite ?? 0) + (b?.cacheWrite ?? 0),
});

/** The whole of what an agent was told and what it sent back, fetched when its row is opened. */
export type AgentDetail = {
  sessionId: string;
  agentId: string;
  /** the prompt it was started with (a workflow agent's: the task the script computed for it) */
  brief?: string;
  /** its final message; a resumed agent's latest */
  report?: string;
  /** messages sent to it after it started (the session resuming it), oldest first */
  messages?: Array<{ at: number; text: string }>;
  /** true when a text was cut to fit */
  cut?: boolean;
};

export type WorkflowState = 'running' | 'done' | 'failed' | 'stopped';

/** One run of a workflow script in a session. */
export type WorkflowRun = {
  sessionId: string;
  runId: string;
  /** Claude Code's background task id for it, and the tool call that started it */
  taskId?: string;
  toolUseId?: string;
  /** the agent whose tool call started it (absent: the session's own agent, or not known) */
  by?: string;
  name: string;
  description?: string;
  /** the phases the script declares, in order; an agent names its own (AgentInfo.workflow.phase) */
  phases: string[];
  state: WorkflowState;
  startedAt: number;
  endedAt?: number;
  /** its agents, in the order they started */
  agentIds: string[];
  /** counts Claude Code reports when it ends */
  counts?: { done: number; error: number; skipped: number };
  /** the start of what the script returned */
  resultPreview?: string;
};

/** `meta.phases` titles from a workflow script's source: the pure literal Claude Code requires at its top. */
export function workflowMeta(script: string): { name?: string; description?: string; phases: string[] } {
  const m = /export\s+const\s+meta\s*=\s*\{/.exec(script);
  if (!m) return { phases: [] };
  // the literal's own braces, strings skipped
  let depth = 0;
  let end = -1;
  let quote = '';
  for (let i = m.index + m[0].length - 1; i < script.length && i < m.index + 20_000; i++) {
    const c = script[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = '';
      continue;
    }
    if (c === "'" || c === '"' || c === '`') quote = c;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) {
      end = i;
      break;
    }
  }
  if (end < 0) return { phases: [] };
  const body = script.slice(m.index + m[0].length, end);
  const str = (key: string) => new RegExp(`\\b${key}\\s*:\\s*(['"\`])((?:\\\\.|(?!\\1).)*)\\1`).exec(body)?.[2];
  const ph = /\bphases\s*:\s*\[([\s\S]*?)\]\s*,?\s*$/m.exec(body)?.[1] ?? /\bphases\s*:\s*\[([\s\S]*)\]/.exec(body)?.[1] ?? '';
  const phases = [...ph.matchAll(/\btitle\s*:\s*(['"`])((?:\\.|(?!\1).)*)\1/g)].map((x) => x[2]).slice(0, 40);
  const name = str('name');
  const description = str('description');
  return { ...(name ? { name } : {}), ...(description ? { description } : {}), phases };
}

/**
 * What an agent left in the worktree it was given: its commits and its changed files since the point it branched from
 * the checkout it was started in. `gone`: Claude Code removed the worktree (it does when nothing changed); the branch
 * may still be there with commits on it.
 */
export type WorktreeFile = { /** relative to the worktree, with forward slashes */ path: string; /** git's letter: M, A, D, R; ?? untracked */ status: string; add: number; del: number; binary?: boolean };
export type AgentWorktree = {
  path: string;
  branch?: string;
  state: 'present' | 'gone';
  /** the commit it branched from (short), when git could say */
  base?: string;
  /** its commits since then, newest first */
  commits: Array<{ hash: string; subject: string }>;
  /** every file that differs from the base: committed or not */
  files: WorktreeFile[];
  /** how many of them have changes not yet committed */
  uncommitted: number;
  /** more than are listed */
  more?: { commits?: number; files?: number };
};

