/**
 * The live board's Spotlight: what Claude decided you should see (Cora's spotlight tool), kept until Claude asks for
 * something else; an approval waiting on you cuts in, then it goes back. Before Claude has asked for anything it
 * follows the session on its own (tests failing or running, the pipeline, a workflow run, edits),
 * holding each for a while and never repeating a panel already on the page. A pin keeps what it shows. The rest of the
 * board stays as you arranged it. Never a page the session drew (an explain, a live page): that is its Flux. Never the session's browser: that stays where it is, beside the session (and the
 * board's Browser panel is yours alone). Pure: the panel (components/board/Spotlight.tsx) gathers the signals.
 */

export type SpotKind = 'needs' | 'tests' | 'pipeline' | 'explain' | 'changes' | 'background' | 'ticket' | 'git' | 'terminal' | 'context' | 'agents' | 'touching' | 'tasks' | 'recap' | 'videos' | 'journal' | 'editing' | 'asks' | 'plan' | 'preview' | 'standing';
export type Spot = { k: SpotKind; title?: string; why: string; prio: number };

/** What Claude can ask the Spotlight to show (the spotlight tool's `panel`). */
export const ASKABLE: SpotKind[] = ['pipeline', 'tests', 'changes', 'background', 'ticket', 'git', 'terminal', 'context', 'explain', 'recap', 'agents', 'tasks', 'touching', 'journal', 'plan', 'preview', 'asks'];
/** What you can turn it to yourself, in its menu's order (an explain is picked from the ones the session wrote). */
export const PICKABLE: SpotKind[] = ['standing', 'agents', 'editing', 'changes', 'preview', 'tests', 'plan', 'tasks', 'asks', 'touching', 'background', 'terminal', 'git', 'pipeline', 'ticket', 'journal', 'recap', 'context', 'videos'];

export type SpotSignals = {
  now: number;
  /** approvals and questions waiting */
  needs: number;
  /** Claude's latest ask (the spotlight tool) */
  asked?: { k: SpotKind; title?: string; why?: string; at: number };
  testsRunning: boolean;
  testsFailedAt?: number;
  pipeline?: { active: boolean; failedAt?: number };
  /** the last file it changed (its name, for the reason) */
  editAt?: number;
  editFile?: string;
  /** its newest plan: when it wrote it, and whether it still waits for your OK */
  plan?: { at: number; waiting: boolean };
  /** the dev server it started names an address: since when */
  previewAt?: number;
  /** Claude Code's latest recap of it (written as you came back) */
  recapAt?: number;
  background: number;
  /** a workflow run going in the session (its newest): the Agents panel shows it, on its pipeline */
  workflow?: { name: string; startedAt: number };
  /** when its newest workflow run failed */
  workflowFailedAt?: number;
  /** its newest debrief video: being made, or when it was ready */
  video?: { making: boolean; readyAt?: number };
  /** when it last added to its journal */
  journalAt?: number;
  /** when an agent given a worktree of its own last finished (what it left there is in the run tree) */
  worktreeDoneAt?: number;
  /** its turn is over and its reply ended with a question: the question, and since when it waits */
  ask?: { text: string; since: number };
};

/** How long the Spotlight keeps what it shows before something less pressing can take over. */
export const HOLD_MS = 20_000;
/** While you are using what it shows (scrolling, clicking, typing in it), and for this long after, it does not change. */
export const USE_HOLD_MS = 25_000;
/** From this priority up it cuts in at once (you're needed; Claude asked). */
const URGENT = 90;

export const spotKey = (s: Pick<Spot, 'k' | 'title'>) => (s.k === 'explain' ? `explain:${s.title ?? ''}` : s.k);
export function parseKey(key: string): Pick<Spot, 'k' | 'title'> | null {
  if (key.startsWith('explain:')) return { k: 'explain', title: key.slice(8) };
  return ASKABLE.includes(key as SpotKind) || ['needs', 'videos', 'editing', 'standing'].includes(key) ? { k: key as SpotKind } : null;
}

const NAMES: Record<SpotKind, string> = {
  needs: 'Needs you',
  videos: 'Video',
  tests: 'Tests',
  pipeline: 'Pipeline',
  explain: 'Explain',
  changes: 'Changes',
  background: 'Background',
  ticket: 'Ticket',
  git: 'Git',
  terminal: 'Terminal',
  context: 'Context',
  agents: 'Agents',
  touching: 'Touching',
  tasks: 'Tasks',
  recap: 'Recap',
  journal: 'Journal',
  editing: 'Now editing',
  asks: 'Asks',
  plan: 'Plan',
  preview: 'Preview',
  standing: 'Where it stands',
};
export const spotName = (s: Pick<Spot, 'k' | 'title'>) => (s.k === 'explain' && s.title ? s.title : NAMES[s.k]);

/** Everything worth showing now, most pressing first. */
export function candidates(s: SpotSignals): Spot[] {
  const out: Spot[] = [];
  const within = (at: number | undefined, ms: number) => at != null && s.now - at < ms;
  if (s.needs) out.push({ k: 'needs', why: s.needs === 1 ? 'Waiting on you' : `${s.needs} waiting on you`, prio: 100 });
  if (s.asked) out.push({ k: s.asked.k, ...(s.asked.title ? { title: s.asked.title } : {}), why: s.asked.why || 'Claude asked to show this', prio: 90 });
  if (within(s.testsFailedAt, 3 * 60_000)) out.push({ k: 'tests', why: 'Tests failed', prio: 72 });
  if (s.testsRunning) out.push({ k: 'tests', why: 'Tests running', prio: 68 });
  if (within(s.pipeline?.failedAt, 10 * 60_000)) out.push({ k: 'pipeline', why: 'Pipeline failed', prio: 66 });
  if (within(s.workflowFailedAt, 5 * 60_000)) out.push({ k: 'agents', why: 'A workflow run failed', prio: 64 });
  else if (s.workflow) out.push({ k: 'agents', why: 'Workflow running', prio: 62 });
  if (s.pipeline?.active) out.push({ k: 'pipeline', why: 'Pipeline running', prio: 60 });
  if (s.plan?.waiting) out.push({ k: 'plan', why: 'Its plan waits for your OK', prio: 76 });
  else if (within(s.plan?.at, 3 * 60_000)) out.push({ k: 'plan', why: 'Working to its plan', prio: 42 });
  if (within(s.previewAt, 3 * 60_000)) out.push({ k: 'preview', why: 'Its dev server is up', prio: 58 });
  if (within(s.worktreeDoneAt, 5 * 60_000)) out.push({ k: 'agents', why: 'An agent finished in its own worktree', prio: 56 });
  if (s.video?.making) out.push({ k: 'videos', why: 'Making a video', prio: 47 });
  else if (within(s.video?.readyAt, 5 * 60_000)) out.push({ k: 'videos', why: 'Its video is ready', prio: 52 });
  if (within(s.recapAt, 3 * 60_000)) out.push({ k: 'recap', why: 'Where you left off', prio: 45 });
  if (within(s.journalAt, 3 * 60_000)) out.push({ k: 'journal', why: 'New journal entry', prio: 40 });
  if (within(s.editAt, 2 * 60_000)) out.push({ k: 'editing', why: s.editFile ? `Editing ${s.editFile}` : 'Editing files', prio: 30 });
  if (s.background) out.push({ k: 'background', why: s.background === 1 ? 'Running in the background' : `${s.background} running in the background`, prio: 20 });
  // (each thing once: the most pressing reason for it)
  const seen = new Set<string>();
  return out.sort((a, b) => b.prio - a.prio).filter((c) => !seen.has(spotKey(c)) && (seen.add(spotKey(c)), true));
}

/** From this priority up, something in the Spotlight is worth a mark on its tab while you are on a board page. */
const NOTABLE = 40;
/**
 * The mark on the Spotlight's tab while a board page is on show: what you'd find there (`why`), and whether it waits
 * on you. `leftAt`: when you left the Spotlight (what Claude asked to show before that, you saw).
 */
export function tabMark(s: SpotSignals, leftAt: number): { why: string; urgent: boolean } | null {
  if (s.needs) return { why: s.needs === 1 ? 'Waiting on you' : `${s.needs} waiting on you`, urgent: true };
  if (s.ask) return { why: `Asked: ${s.ask.text}`, urgent: true };
  const top = candidates({ ...s, needs: 0, ...(s.asked && s.asked.at <= leftAt ? { asked: undefined } : {}) })[0];
  return top && top.prio >= NOTABLE ? { why: top.k === 'explain' && top.title ? `${top.why}: ${top.title}` : top.why, urgent: false } : null;
}

/** With nothing going on: the first of these not already on the page. */
const QUIET: SpotKind[] = ['agents', 'changes', 'context'];

/**
 * What the Spotlight shows now. `cur`: what it shows and since when; `onPage`: the other panels on the page (never
 * shown twice); `pin`: what you pinned (shown regardless); `usedAt`: when you last used what it shows (it stays
 * under your hands, whatever else happens: the strip says what else there is).
 */
export function choose(s: SpotSignals, cur: { spot: Spot; since: number } | null, onPage: ReadonlySet<string>, pin?: string, usedAt?: number): Spot {
  if (pin) {
    const p = parseKey(pin);
    if (p) return { ...p, why: 'Pinned', prio: 0 };
  }
  if (cur && usedAt != null && s.now - usedAt < USE_HOLD_MS) return cur.spot;
  // (what Claude asked for shows even if it's on the page too: Claude decided)
  const list = candidates(s).filter((c) => c.prio >= URGENT || !onPage.has(c.k));
  const top = list[0] ?? { k: QUIET.find((k) => !onPage.has(k)) ?? 'agents', why: 'Nothing in particular', prio: 0 };
  if (!cur || spotKey(top) === spotKey(cur.spot)) return top;
  // still worth showing, and shown only a moment: it stays (unless this is urgent); no longer worth it: it goes
  const still = list.find((c) => spotKey(c) === spotKey(cur.spot));
  return still && top.prio < URGENT && s.now - cur.since < HOLD_MS ? still : top;
}

/**
 * What else there is to show besides what it shows: everything live, most pressing first, each once (the strip's
 * chips: a click turns the Spotlight to one).
 */
export function others(s: SpotSignals, shown: Spot): Spot[] {
  const seen = new Set([spotKey(shown)]);
  return candidates(s).filter((c) => {
    const k = spotKey(c);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** What it showed before, newest last: `key` now showing is added when it differs from the last; at most `max` kept. */
export function remember(history: string[], key: string, max = 12): string[] {
  if (history[history.length - 1] === key) return history;
  return [...history.filter((k) => k !== key), key].slice(-max);
}
