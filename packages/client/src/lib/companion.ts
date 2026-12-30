import { waitingQueue, type WaitingOn } from '@cora/shared';

/**
 * Which session the companion pane shows, beside the one you are in. You do not pick it: it is the session you
 * just left while that one still has something to show (working, or waiting on you), else the one that has waited on
 * you longest, else the one you left. It changes only when you move to another session (or when what it shows is
 * gone): never under your hands. The others worth a look are offered as chips. Pure: state/companion.ts keeps the
 * inputs.
 */
export type CompSession = { id: string; state: string; waiting?: WaitingOn | null; dismissedAt?: number | null; lastTs?: number };

export type CompanionWhy = 'pinned' | 'picked' | 'left' | 'waiting';
export type CompanionChoice = { id: string; why: CompanionWhy } | null;

const WORKING = new Set(['working', 'thinking', 'needs-you']);
const shown = (s: CompSession | undefined, focus: string | null): s is CompSession => !!s && s.id !== focus && s.state !== 'ended' && !s.dismissedAt;

export function chooseCompanion(i: { focus: string | null; /** the session you were in before this one */ prev: string | null; pin: string | null; /** a chip you clicked, since you came to this session */ pick: string | null; sessions: Record<string, CompSession>; now: number }): CompanionChoice {
  const { sessions, focus } = i;
  const ok = (id: string | null) => (id && shown(sessions[id], focus) ? sessions[id] : null);
  if (ok(i.pin)) return { id: i.pin!, why: 'pinned' };
  if (ok(i.pick)) return { id: i.pick!, why: 'picked' };
  const left = ok(i.prev);
  const waiting = waitingQueue(Object.values(sessions), i.now).filter((s) => s.id !== focus);
  // the one you left, while it works or waits on you: you came from it, and it is what you will go back to
  if (left && (WORKING.has(left.state) || waiting.some((s) => s.id === left.id))) return { id: left.id, why: 'left' };
  if (waiting.length) return { id: waiting[0].id, why: 'waiting' };
  return left ? { id: left.id, why: 'left' } : null;
}

export type CompanionOffer = { id: string; kind: 'needs' | 'asked' | 'working'; since?: number };

/** The other sessions worth turning it to: the ones that need an answer first, then the ones that asked (longest wait first), then the ones working. */
export function companionOffers(i: { focus: string | null; showing: string | null; sessions: Record<string, CompSession>; now: number }, max = 4): CompanionOffer[] {
  const all = Object.values(i.sessions).filter((s) => shown(s, i.focus) && s.id !== i.showing);
  const asked = waitingQueue(all, i.now).filter((s) => s.waiting.ask);
  const out: CompanionOffer[] = [
    ...all.filter((s) => s.state === 'needs-you').map((s) => ({ id: s.id, kind: 'needs' as const })),
    ...asked.map((s) => ({ id: s.id, kind: 'asked' as const, since: s.waiting.since })),
    ...all
      .filter((s) => s.state === 'working' || s.state === 'thinking')
      .sort((a, b) => (b.lastTs ?? 0) - (a.lastTs ?? 0))
      .map((s) => ({ id: s.id, kind: 'working' as const })),
  ];
  return out.slice(0, max);
}
