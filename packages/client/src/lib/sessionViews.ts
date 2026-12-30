import { endingAsk, type BrainEvent, type FileChange } from '@cora/shared';

/**
 * What four of the session's views read out of its events: the questions it asked you and what you answered (Asks),
 * its latest plan (Plan), the file it is changing now (Now editing), and the address of the dev server it started
 * (Preview). Pure: the panels (components/board/ViewPanels.tsx) draw them.
 */

/* ------------------------------------------------------------------ Asks */

/** Something the session asked you: with its question tool, or as the question its reply ended on. */
export type Ask = {
  id: string;
  ts: number;
  how: 'tool' | 'reply';
  question: string;
  /** the choices it offered (its question tool) */
  options?: string[];
  /** what you said; none: still open (or the session moved on without one) */
  answer?: string;
  answeredAt?: number;
};

/** The longest answer kept (a prompt can be pages). */
export const ANSWER_MAX = 600;
const clip = (s: string) => (s.length > ANSWER_MAX ? `${s.slice(0, ANSWER_MAX - 1).trimEnd()}…` : s);

/** The answers in a question tool's result: Claude Code writes them as "question"="answer" pairs. */
export function answersIn(result: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of result.matchAll(/"((?:[^"\\]|\\.)+)"\s*=\s*"((?:[^"\\]|\\.)*)"/g)) out.set(m[1].replace(/\\"/g, '"'), m[2].replace(/\\"/g, '"'));
  return out;
}

/** Every question the session's main agent asked you, oldest first, each with your answer when there was one. */
export function deriveAsks(events: BrainEvent[]): Ask[] {
  const out: Ask[] = [];
  const open = new Map<string, Ask[]>();
  // its last reply, until something shows the turn went on (a tool call) or you answered (a prompt)
  let said: { ts: number; text: string; id: string } | null = null;
  for (const e of events) {
    if (e.agentId !== 'main') continue;
    if (e.kind === 'say' && e.text) said = { ts: e.ts, text: e.text, id: e.id };
    else if (e.kind === 'tool' && e.tool) {
      if (e.phase === 'start') said = null;
      if (e.tool.name !== 'AskUserQuestion' || !e.toolUseId) continue;
      if (e.phase === 'start') {
        const qs = ((e.tool.input ?? {}) as { questions?: Array<{ question?: unknown; options?: Array<{ label?: unknown }> }> }).questions;
        const asks = (Array.isArray(qs) ? qs : []).flatMap((q, i): Ask[] => {
          const question = typeof q?.question === 'string' ? q.question.trim() : '';
          if (!question) return [];
          const options = (Array.isArray(q.options) ? q.options : []).map((o) => (typeof o?.label === 'string' ? o.label : '')).filter(Boolean);
          return [{ id: `${e.toolUseId}:${i}`, ts: e.ts, how: 'tool', question, ...(options.length ? { options } : {}) }];
        });
        open.set(e.toolUseId, asks);
        out.push(...asks);
      } else {
        const asks = open.get(e.toolUseId) ?? [];
        open.delete(e.toolUseId);
        if (e.tool.failed) continue;
        const got = answersIn(String(e.tool.preview ?? ''));
        const inOrder = [...got.values()];
        asks.forEach((a, i) => {
          const answer = got.get(a.question) ?? (got.size === asks.length ? inOrder[i] : undefined);
          if (answer != null) Object.assign(a, { answer: clip(answer), answeredAt: e.ts });
        });
      }
    } else if (e.kind === 'prompt' && e.text && e.queue !== 'waiting') {
      const question = said && !e.midTurn ? endingAsk(said.text) : null;
      if (question && said) out.push({ id: said.id, ts: said.ts, how: 'reply', question, answer: clip(e.text.trim()), answeredAt: e.ts });
      said = null;
    }
  }
  // the question it is waiting on now
  const question = said ? endingAsk(said.text) : null;
  if (question && said) out.push({ id: said.id, ts: said.ts, how: 'reply', question });
  return out.sort((a, b) => a.ts - b.ts);
}

/* ------------------------------------------------------------------ Plan */

/** A plan the session wrote (leaving plan mode): its text, and what became of it. */
export type Plan = { ts: number; text: string; state: 'waiting' | 'approved' | 'declined'; /** how many plans it has written (this is the newest) */ n: number };

/** The session's newest plan. */
export function latestPlan(events: BrainEvent[]): Plan | null {
  let plan: (Plan & { id?: string }) | null = null;
  let n = 0;
  for (const e of events) {
    if (e.kind !== 'tool' || e.tool?.name !== 'ExitPlanMode') continue;
    if (e.phase === 'start') {
      const text = (e.tool.input as { plan?: unknown } | undefined)?.plan;
      if (typeof text !== 'string' || !text.trim()) continue;
      n += 1;
      plan = { ts: e.ts, text, state: 'waiting', n, ...(e.toolUseId ? { id: e.toolUseId } : {}) };
    } else if (plan && (!plan.id || plan.id === e.toolUseId)) plan.state = e.tool.failed ? 'declined' : 'approved';
  }
  if (!plan) return null;
  const { id: _id, ...rest } = plan;
  return rest;
}

/** A plan's steps, read from its lists: for the count beside its title. */
export const planSteps = (text: string) => text.split('\n').filter((l) => /^\s*(?:[-*]|\d+[.)])\s+\S/.test(l)).length;

/* ------------------------------------------------------------------ Now editing */

/** The file being changed now: its newest change, and how much of the session's work on it that is. */
export type Editing = { path: string; ts: number; agentId: string; change: FileChange; /** edits to this file so far */ edits: number; /** the files changed just before it, newest first */ before: string[] };

/** The session's newest file change (any agent's), with the files it changed just before. */
export function editingNow(events: BrainEvent[]): Editing | null {
  let cur: Editing | null = null;
  const count = new Map<string, number>();
  const order: string[] = [];
  for (const e of events) {
    const c = e.kind === 'tool' && e.phase === 'end' && !e.tool?.failed ? e.tool?.change : undefined;
    if (!c) continue;
    const k = c.path.toLowerCase();
    count.set(k, (count.get(k) ?? 0) + 1);
    const at = order.findIndex((p) => p.toLowerCase() === k);
    if (at >= 0) order.splice(at, 1);
    order.push(c.path);
    cur = { path: c.path, ts: e.ts, agentId: e.agentId, change: c, edits: count.get(k)!, before: [] };
  }
  return cur ? { ...cur, before: order.slice(0, -1).reverse().slice(0, 6) } : null;
}

/* ------------------------------------------------------------------ Preview */

const LOCAL = /\bhttps?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]|\[::\])(:\d{2,5})?(\/[^\s"'<>)\]]*)?/gi;
// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;?]*[A-Za-z]/g;

/**
 * The address a dev server says it serves at, from its output: the first one it names on a line that says so
 * ("Local:", "ready", "listening", "running at", "started"), else the first local address anywhere. Addresses that
 * mean "every interface" (0.0.0.0, [::]) are opened as localhost.
 */
export function previewUrl(lines: string[]): string | null {
  let any: string | null = null;
  for (const raw of lines) {
    const line = raw.replace(ANSI, '');
    const m = [...line.matchAll(LOCAL)][0];
    if (!m) continue;
    const host = /^(0\.0\.0\.0|\[::\])$/.test(m[1]) ? 'localhost' : m[1];
    const scheme = m[0].slice(0, m[0].indexOf('://')).toLowerCase();
    const url = `${scheme}://${host}${m[2] ?? ''}${(m[3] ?? '/').replace(/[.,;:]+$/, '') || '/'}`;
    if (/\b(local|ready|listening|running|started|serving|available|server)\b/i.test(line)) return url;
    any ??= url;
  }
  return any;
}
