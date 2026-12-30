import { create } from 'zustand';

/**
 * The size of Cora's card in the nav and of a session's card above its transcript: compact (the default) or full.
 * Each device keeps its own choice (a phone and the desktop want different things), so it lives here, never synced.
 */
export type CardSize = 'compact' | 'full';
type Which = 'cora' | 'session';
const KEY = (w: Which) => `cora.card.${w}`;
const read = (w: Which): CardSize | undefined => {
  try {
    const v = localStorage.getItem(KEY(w));
    return v === 'compact' || v === 'full' ? v : undefined;
  } catch {
    return undefined;
  }
};
export const useCardSize = create<{ cora?: CardSize; session?: CardSize; set(w: Which, to: CardSize): void }>((set) => ({
  cora: read('cora'),
  session: read('session'),
  set: (w, to) => {
    try {
      localStorage.setItem(KEY(w), to);
    } catch {
      /* ignore */
    }
    set({ [w]: to });
  },
}));
