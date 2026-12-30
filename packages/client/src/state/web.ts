import { create } from 'zustand';
import * as W from '../lib/webTabs';

const KEY = 'ab:web.v2';
const load = () => {
  try {
    return W.deserialize(localStorage.getItem(KEY));
  } catch {
    return W.EMPTY_WEB;
  }
};

type Actions = {
  /** Open a link in the session's browser (its tab if already open there, else a new one). */
  open(sid: string, url: string, o?: { after?: string; background?: boolean; reload?: boolean; profile?: string }): void;
  newTab(sid: string, url?: string, o?: { after?: string; background?: boolean }): void;
  /** A tab for the session's Playwright (signed in as `profile`): its id. */
  openAgent(sid: string, url: string, o?: { profile?: string; after?: string; background?: boolean }): string;
  closeTab(id: string): void;
  /** the last tab you closed in that browser, back */
  reopen(sid: string): void;
  /** Ctrl+1 to 9 */
  nth(sid: string, n: number): void;
  /** a tab dragged to another place in its strip */
  moveTab(id: string, to: number): void;
  activate(id: string): void;
  navigate(id: string, url: string): void;
  update(id: string, p: { url?: string; title?: string }): void;
  setShown(sid: string, shown: boolean): void;
  cycle(sid: string, dir: 1 | -1): void;
  setWide(wide: boolean): void;
  setSplit(f: number): void;
};

/** Tabs you closed this run (not kept across a restart). */
let closed: W.ClosedTab[] = [];

/** The built-in browser: tabs per session, one shared set of logins. */
export const useWeb = create<W.WebState & Actions>((set, get) => {
  const apply = (f: (st: W.WebState) => W.WebState) => {
    const st = get();
    const next = f(st);
    if (next !== st) set(next);
  };
  return {
    ...load(),
    open: (sid, url, o) => apply((st) => W.openUrl(st, sid, url, o)),
    newTab: (sid, url, o) => apply((st) => W.newTab(st, sid, url, o)),
    openAgent: (sid, url, o) => {
      const next = W.newTab(get(), sid, url, { ...o, agent: true });
      set(next);
      return next.order[next.order.length - 1];
    },
    closeTab: (id) => {
      const c = W.closedOf(get(), id);
      if (c) closed = [...closed, c].slice(-W.CLOSED_MAX);
      apply((st) => W.closeTab(st, id));
    },
    reopen: (sid) => {
      const r = W.reopen(get(), closed, sid);
      closed = r.rest;
      if (r.st !== get()) set(r.st);
    },
    nth: (sid, n) => {
      const id = W.nthTab(get(), sid, n);
      if (id) apply((st) => W.activate(st, id));
    },
    moveTab: (id, to) => apply((st) => W.moveTab(st, id, to)),
    activate: (id) => apply((st) => W.activate(st, id)),
    navigate: (id, url) => apply((st) => W.navigate(st, id, url)),
    update: (id, p) => apply((st) => W.update(st, id, p)),
    setShown: (sid, shown) => apply((st) => W.setShown(st, sid, shown)),
    cycle: (sid, dir) => apply((st) => W.cycle(st, sid, dir)),
    setWide: (wide) => set({ wide }),
    setSplit: (f) => set({ split: W.clampSplit(f) }),
  };
});

// keep tabs across reloads (written a moment after changes settle)
let timer: ReturnType<typeof setTimeout> | undefined;
useWeb.subscribe((st) => {
  clearTimeout(timer);
  timer = setTimeout(() => {
    try {
      localStorage.setItem(KEY, W.serialize(st));
    } catch {
      /* storage unavailable: tabs just aren't kept */
    }
  }, 400);
});
