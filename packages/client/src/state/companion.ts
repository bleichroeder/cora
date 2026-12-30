import { create } from 'zustand';
import { useBrain } from './store';

/**
 * The companion pane (components/Companion.tsx): whether it is open, the session pinned in it, its size, and what
 * lib/companion goes by to choose: the session you were in before this one, and a chip you clicked since. Open, pin
 * and size are kept on this device.
 */
const KEY = 'cora.companion';
type Kept = { open: boolean; pin: string | null; w: number };
const read = (): Kept => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Kept>;
    return { open: v.open === true, pin: typeof v.pin === 'string' ? v.pin : null, w: typeof v.w === 'number' ? v.w : 380 };
  } catch {
    return { open: false, pin: null, w: 380 };
  }
};
const keep = (k: Kept) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(k));
  } catch {
    /* ignore */
  }
};

export const COMPANION_MIN = 300;
export const COMPANION_MAX = 640;

type State = Kept & {
  prev: string | null;
  pick: string | null;
  toggle(open?: boolean): void;
  setPin(id: string | null): void;
  setPick(id: string | null): void;
  setW(w: number): void;
};

export const useCompanion = create<State>((set, get) => {
  const save = (p: Partial<Kept>) => {
    set(p);
    const { open, pin, w } = get();
    keep({ open, pin, w });
  };
  return {
    ...read(),
    prev: null,
    pick: null,
    toggle: (open) => save({ open: open ?? !get().open }),
    // (pinning what a chip put there: the pin is what holds it now)
    setPin: (pin) => (save({ pin }), set({ pick: null })),
    setPick: (pick) => set({ pick }),
    setW: (w) => save({ w: Math.round(Math.min(COMPANION_MAX, Math.max(COMPANION_MIN, w))) }),
  };
});

/** Follow which session you are in: moving on, the one you left is remembered and a clicked chip is let go. Call once. */
export function watchCompanion(): () => void {
  let was = useBrain.getState().focus;
  return useBrain.subscribe((s) => {
    if (s.focus === was) return;
    // (to no session and back: the one before still counts as the one you left)
    if (was && s.focus) useCompanion.setState({ prev: was, pick: null });
    if (s.focus) was = s.focus;
  });
}

/** Put the session beside you in front, and the one you are in beside it. */
export function swapCompanion(id: string): void {
  useBrain.getState().setFocus(id);
}
