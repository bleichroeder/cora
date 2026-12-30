/**
 * When you last left each session (on this device): coming back after a while shows where it stands and what it did
 * since. Kept across reloads; sessions long gone are dropped.
 */
const KEY = 'cora.left';
const KEPT = 300;
let cache: Record<string, number> | null = null;
const read = (): Record<string, number> => {
  if (cache) return cache;
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    cache = v && typeof v === 'object' ? (v as Record<string, number>) : {};
  } catch {
    cache = {};
  }
  return cache!;
};

/** When you last left this session; undefined: never (this device has not seen you leave it). */
export const lastLeft = (sessionId: string): number | undefined => read()[sessionId];

/** You are leaving this session now. */
export function markLeft(sessionId: string, at = Date.now()): void {
  const all = { ...read(), [sessionId]: at };
  const ids = Object.keys(all);
  if (ids.length > KEPT) for (const id of ids.sort((a, b) => all[a] - all[b]).slice(0, ids.length - KEPT)) delete all[id];
  cache = all;
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* ignore */
  }
}
