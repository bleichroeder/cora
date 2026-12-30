import type { Step } from './steps';
import type { Turn } from './turns';

/**
 * Finding in the transcript, in place: nothing is hidden. The rows that hold the words are counted and stepped
 * through, and the words are marked where they show.
 */

/** Everything of a step that can be searched, in lower case. */
export function stepText(s: Step): string {
  return [s.text, s.prompt, ...s.items.map((i) => (i.kind === 'tool' ? `${(i.start ?? i.end)?.tool?.name ?? ''} ${(i.start ?? i.end)?.tool?.summary ?? ''}` : 'e' in i ? (i.e.text ?? i.e.notice?.text) : ''))]
    .filter(Boolean)
    .join('\n')
    .toLowerCase();
}

/** The keys of the steps that hold the words. */
export function stepHits(steps: Step[], q: string): Set<string> {
  const needle = q.trim().toLowerCase();
  const out = new Set<string>();
  if (!needle) return out;
  for (const s of steps) if (stepText(s).includes(needle)) out.add(s.key);
  return out;
}

/** The rows (turns, or steps on an agent's own tab) that hold the words, top to bottom. */
export function hitRows(rows: Array<{ stepKeys: string[] }> | Step[], hits: Set<string>): number[] {
  const out: number[] = [];
  rows.forEach((r, i) => {
    if ('stepKeys' in r ? r.stepKeys.some((k) => hits.has(k)) : hits.has(r.key)) out.push(i);
  });
  return out;
}

/** Are the words in what a turn shows folded (your prompt, its answer), or only inside its steps? */
export function showsWhenFolded(t: Pick<Turn, 'prompt' | 'wake' | 'answer'>, q: string): boolean {
  const needle = q.trim().toLowerCase();
  return !!needle && [t.prompt?.text, t.wake, t.answer?.text].some((x) => x?.toLowerCase().includes(needle));
}

/** The next hit from `at` (an index into the hits), going round. -1 with none. */
export const stepHit = (n: number, at: number, dir: 1 | -1): number => (n ? (((at + dir) % n) + n) % n : -1);

/** Where the words are in a text (every place, not overlapping). */
export function placesIn(text: string, q: string): number[] {
  const needle = q.trim().toLowerCase();
  const out: number[] = [];
  if (!needle) return out;
  const hay = text.toLowerCase();
  for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + needle.length)) out.push(i);
  return out;
}
