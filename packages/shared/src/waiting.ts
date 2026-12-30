/**
 * A session whose turn is over waits on you. What it waits for is in its last reply: when that ends with a question
 * in a paragraph of its own ("Want me to merge and restart?"), that question is its ask, and a Yes answers it.
 */

/** A session that finished its turn: since when, and the question its reply ended with, if it ended with one. */
export type WaitingOn = { since: number; ask: string | null; /** how its last reply began: where it left off */ said?: string | null };

/** The most of a reply's opening kept as where it left off. */
export const SAID_MAX = 240;

/** The longest question shown as an ask (a longer last paragraph is a reply that happens to end in a question mark). */
export const ASK_MAX = 400;
/** What a one-tap Yes types into the session. */
export const YES_REPLY = 'Yes, go ahead.';
/** Waits older than this are not listed: you left it on purpose. */
export const WAITING_SHOWN_MS = 3 * 24 * 3600_000;

/** Lines that follow the question without being part of the reply: what is spoken, an offer of a debrief. */
const AFTER = /^(<!--[\s\S]*?-->|Debrief\?.*)$/;

/** The question a reply ends with: its last paragraph, when that ends in a question mark. Null when it ends otherwise. */
export function endingAsk(reply: string | null | undefined): string | null {
  if (!reply) return null;
  const paras = reply
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\r/g, '')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p && !AFTER.test(p));
  const last = paras[paras.length - 1];
  if (!last || /^(```|\||#|[-*] |\d+\. )/.test(last) || last.includes('\n')) return null;
  const plain = last.replace(/\*\*|__|`/g, '').replace(/\s+/g, ' ').trim();
  return /\?["')\]]?$/.test(plain) && plain.length <= ASK_MAX ? plain : null;
}

/** How a reply began, as one plain line: its first paragraph of prose (not a heading, a table or code), cut at SAID_MAX. */
export function openingOf(reply: string | null | undefined): string | null {
  if (!reply) return null;
  const first = reply
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\r/g, '')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .find((p) => p && !/^(```|\||#)/.test(p));
  if (!first) return null;
  const plain = first.replace(/\*\*|__|`/g, '').replace(/^[-*] /gm, '').replace(/\s+/g, ' ').trim();
  return plain.length > SAID_MAX ? `${plain.slice(0, SAID_MAX - 1).trimEnd()}…` : plain || null;
}

/** What a session waits with, from its turn's last reply. */
export const waitingFrom = (since: number, reply: string | null | undefined): WaitingOn => ({ since, ask: endingAsk(reply), said: openingOf(reply) });

/** The sessions waiting on you, the longest wait first: not ended, not working, not put away since, not left for days. */
export function waitingQueue<S extends { id: string; state: string; waiting?: WaitingOn | null; dismissedAt?: number | null }>(sessions: S[], now: number): Array<S & { waiting: WaitingOn }> {
  return sessions
    .filter((s): s is S & { waiting: WaitingOn } => !!s.waiting && s.state === 'idle' && now - s.waiting.since < WAITING_SHOWN_MS && !(s.dismissedAt && s.dismissedAt >= s.waiting.since))
    .sort((a, b) => a.waiting.since - b.waiting.since);
}
