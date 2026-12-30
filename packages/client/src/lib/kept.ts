import { useCallback, useEffect, useState } from 'react';

/**
 * A fold's state that outlives its row. The transcript draws only the rows near the screen: one scrolled away is
 * taken down, and a fold kept in the row itself (useState) closed again by the time you scrolled back. Kept here by
 * a key of the thing folded, for as long as the page is open.
 */
const kept = new Map<string, unknown>();
const MOST = 4000;

const heard = new Map<string, Set<(v: unknown) => void>>();

export function keep(key: string, v: unknown): void {
  kept.delete(key);
  kept.set(key, v);
  heard.get(key)?.forEach((f) => f(v));
  // the oldest go first
  if (kept.size > MOST) for (const k of kept.keys()) if (kept.size > MOST * 0.9) kept.delete(k); else break;
}
export const keptValue = <T,>(key: string, initial: T): T => (kept.has(key) ? (kept.get(key) as T) : initial);

export function useKept<T>(key: string, initial: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => keptValue(key, initial));
  // set from elsewhere (the find opening a turn's steps): the row follows
  useEffect(() => {
    const f = (x: unknown) => setV(x as T);
    const set = heard.get(key) ?? new Set();
    heard.set(key, set.add(f));
    setV(keptValue(key, initial));
    return () => void (set.delete(f), set.size || heard.delete(key));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const set = useCallback(
    (next: T) => keep(key, next),
    [key],
  );
  return [v, set];
}
