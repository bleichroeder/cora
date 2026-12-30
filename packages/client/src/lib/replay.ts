import { useEffect } from 'react';
import type { AgentInfo, AgentState, BrainEvent } from '@cora/shared';
import type { Step } from './steps';
import { useBrain, type TimeCursor } from '../state/store';

/**
 * The transcript step a place points at: the one holding its event when it names one,
 * else the last step that had begun by then. -1 when there are no steps.
 */
export function stepAt(steps: Step[], c: Pick<TimeCursor, 'ts' | 'eventId' | 'toolUseId'>): number {
  if (c.eventId || c.toolUseId) {
    const head = c.eventId ? `${c.eventId}#step` : null;
    const tool = c.toolUseId ? `tool:${c.toolUseId}` : null;
    const i = steps.findIndex((s) => s.key === head || s.items.some((it) => it.key === tool || (c.eventId && it.key === c.eventId)));
    if (i >= 0) return i;
  }
  let at = -1;
  for (let i = 0; i < steps.length; i++) if (steps[i].ts <= c.ts) at = i;
  return at < 0 && steps.length ? 0 : at;
}

/**
 * The transcript's side of a place you were taken to: scrolls to the step at it whenever it moves, and says which step that is
 * (its key) so it can be marked. Null when there is none.
 */
export function useCursorStep(sessionId: string, steps: Step[], scrollTo: (index: number) => void): string | null {
  const cursor = useBrain((s) => (s.cursor?.sessionId === sessionId ? s.cursor : null));
  const i = cursor ? stepAt(steps, cursor) : -1;
  useEffect(() => {
    if (i < 0) return;
    // a frame later: a transcript just opened scrolls to its end first (it follows new activity)
    const h = requestAnimationFrame(() => scrollTo(i));
    return () => cancelAnimationFrame(h);
    // only when the place changes, not as new steps arrive
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cursor]);
  return i >= 0 ? steps[i].key : null;
}
