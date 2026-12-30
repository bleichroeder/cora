import type { BrainEvent } from '@cora/shared';
import { explainFrom, type Explain } from '../components/Viewer';

/** A page's title as it is compared: the same title again is the same page, a new version of it. */
export const titleKey = (title: string) => title.trim().toLowerCase();

/** The most pages a Flux holds at once: past that the oldest is off it (it stays in Explains). */
export const FLUX_CAP = 12;

/**
 * The pages on a session's Flux, newest first: each title it drew (its newest version) since the Flux was last
 * cleared (by you, at `cleared`, or by the session's own clear tool), without those you closed and it has not drawn
 * again.
 */
export function fluxPages(evs: BrainEvent[], cleared: number, closed: Record<string, number> | undefined, cap = FLUX_CAP): Array<Explain & { ts: number }> {
  const out: Array<Explain & { ts: number }> = [];
  const seen = new Set<string>();
  for (let i = evs.length - 1; i >= 0 && out.length < cap; i--) {
    const e = evs[i];
    if (e.ts <= cleared) break;
    if (e.kind !== 'tool' || e.phase !== 'start') continue;
    if (/__(flux|surface)_clear$/.test(e.tool?.name ?? '')) break;
    const p = explainFrom(e);
    if (!p) continue;
    const k = titleKey(p.title);
    if (seen.has(k)) continue;
    seen.add(k);
    if ((closed?.[k] ?? 0) >= e.ts) continue;
    out.push({ ...p, ts: e.ts });
  }
  return out;
}

/** Around the cards, and between them. */
export const FIT_EDGE = 28;
export const CARD_GAP = 16;
/** The frame a page is measured in before it is shown: the same whatever the window, so what it is never depends on it. */
export const MEASURE = { w: 560, h: 720 };
/** The most room a card takes: past that it scrolls inside. */
export const CARD_MAX = { w: 560, h: 900 };

type Nat = { w: number; h: number; fill: boolean };
/**
 * Whether a page is a card or takes the whole space, from the room its content took in the frame it was measured in:
 * a card when it is narrower than about three quarters of that frame, or shorter than about four fifths. Decided once
 * for a page: the window being resized never turns one into the other.
 */
export function isCard(nat: Nat | null, frame: { w: number; h: number }): boolean {
  if (!nat || nat.fill || !nat.w || !nat.h) return false;
  return nat.w <= frame.w * 0.72 || nat.h <= frame.h * 0.8;
}
/** A card's size: what is on it, within limits. It does not depend on the window. */
export const cardSize = (nat: { w: number; h: number }): { w: number; h: number } => ({ w: Math.round(Math.min(CARD_MAX.w, Math.max(200, nat.w))), h: Math.round(Math.min(CARD_MAX.h, Math.max(60, nat.h))) });

/**
 * Where cards go on the canvas, in the order given: along a row while they fit in `rowW`, then on the next row under
 * the tallest of the row before. Each row is centred. A card wider than a row has a row of its own (the canvas is
 * then wider than the window, and is moved about).
 */
export function pack(sizes: Array<{ w: number; h: number }>, rowW: number, gap = CARD_GAP): { at: Array<{ x: number; y: number }>; w: number; h: number } {
  const at: Array<{ x: number; y: number }> = [];
  const rows: Array<{ from: number; to: number; w: number }> = [];
  let x = 0;
  let y = 0;
  let tall = 0;
  let from = 0;
  sizes.forEach((s, i) => {
    if (i > from && x + s.w > rowW) {
      rows.push({ from, to: i, w: x - gap });
      y += tall + gap;
      x = 0;
      tall = 0;
      from = i;
    }
    at.push({ x, y });
    x += s.w + gap;
    tall = Math.max(tall, s.h);
  });
  if (sizes.length) rows.push({ from, to: sizes.length, w: x - gap });
  const w = rows.reduce((m, r) => Math.max(m, r.w), 0);
  for (const r of rows) for (let i = r.from; i < r.to; i++) at[i].x += Math.round((w - r.w) / 2);
  return { at, w, h: sizes.length ? y + tall : 0 };
}
