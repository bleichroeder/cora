import type { PendingRequest, TerminalInfo } from '@cora/shared';

/**
 * A session's ask, popped off its row in the nav (AskPeek): you answer it from wherever you are, without opening the
 * session. One at a time, the longest-waiting first; the next comes when that one is answered (or put away).
 */

/** A session with something for you to answer. `key`: what it's asking now (put away, it stays away until that changes). */
export type Wanting = { sessionId: string; key: string; at: number };

/**
 * The sessions waiting on you, the longest-waiting first: the ones Cora holds prompts for, then the ones asking on
 * their own screen (a prompt Cora wasn't told of: nothing says since when).
 */
export function wanting(pending: Array<Pick<PendingRequest, 'id' | 'sessionId' | 'createdAt'>>, terminals: Array<Pick<TerminalInfo, 'terminalId' | 'sessionId' | 'alive' | 'asks'>>): Wanting[] {
  const by = new Map<string, Wanting>();
  for (const p of pending) {
    const w = by.get(p.sessionId);
    if (w) (w.key += `,${p.id}`), (w.at = Math.min(w.at, p.createdAt));
    else by.set(p.sessionId, { sessionId: p.sessionId, key: p.id, at: p.createdAt });
  }
  for (const t of terminals) if (t.alive && t.asks && !by.has(t.sessionId)) by.set(t.sessionId, { sessionId: t.sessionId, key: `screen:${t.terminalId}`, at: Number.MAX_SAFE_INTEGER });
  return [...by.values()].sort((a, b) => a.at - b.at);
}

export type PeekPlace = { left: number; top: number; arrow: number };

/**
 * Where the card goes: beside the nav, its top by its row's, kept on screen (under the title bar, above the bottom
 * edge); its arrow points at the row's middle, or at the nearest end of the card when the row is out of its reach
 * (scrolled away in the nav: `row` is then clamped to what of the list shows).
 */
export function peekPlace(row: { top: number; height: number }, navRight: number, card: number, view: number): PeekPlace {
  const top = Math.round(Math.max(48, Math.min(row.top - 10, view - card - 12)));
  const arrow = Math.round(Math.max(12, Math.min(row.top + row.height / 2 - top - 5, card - 22)));
  return { left: Math.round(navRight + 12), top, arrow };
}
