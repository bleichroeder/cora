/**
 * The built-in browser's tabs: each session has its own (a GitLab and a Jira tab per piece of work), all sharing one
 * set of logins. Pure state changes here; the store (state/web.ts) wires them up and keeps them across reloads.
 */
export type WebTab = { id: string; sessionId: string; url: string; title: string; /** bumped for each navigation asked of the tab from outside */ nav: number; /** signed in as this profile, whatever its browser is on (a Gmail draft: your Gmail's profile) */ profile?: string; /** a session opened it behind the one you're on: "new" on its tab until you look at it */ fresh?: true; /** the session's Playwright drives it (its page lives in AgentPages, never unmounted; not kept across reloads) */ agent?: true };
export type SessionWeb = { tabs: string[]; active: string | null; shown: boolean };
export type WebState = {
  tabs: Record<string, WebTab>;
  sessions: Record<string, SessionWeb>;
  /** every tab ever opened, oldest first: page elements are never reordered (moving one reloads it) */
  order: string[];
  wide: boolean;
  /** the browser's share of the scene area (docked on its right; the scene keeps the rest); 1 = all of it */
  split: number;
};

export const EMPTY_WEB: WebState = { tabs: {}, sessions: {}, order: [], wide: false, split: 0.6 };
export const SPLIT_MIN = 0.25;
/** Dragged this close to the left edge, the browser takes the whole scene area. */
export const SPLIT_FULL = 0.97;
export const clampSplit = (f: number) => (f >= SPLIT_FULL ? 1 : Math.max(SPLIT_MIN, Math.min(1, f)));

let seq = 0;
const newId = () => `t${Date.now().toString(36)}${(seq++).toString(36)}`;
const noHash = (u: string) => u.replace(/#.*$/, '');
const sw = (st: WebState, sid: string): SessionWeb => st.sessions[sid] ?? { tabs: [], active: null, shown: false };

/** A new tab in the session (after `after`, else after the active tab), shown and active unless `background`. */
export function newTab(st: WebState, sid: string, url = '', o: { after?: string; background?: boolean; profile?: string; agent?: boolean } = {}): WebState {
  const s = sw(st, sid);
  const id = newId();
  const at = s.tabs.indexOf(o.after ?? s.active ?? '');
  const tabs = [...s.tabs];
  tabs.splice(at < 0 ? tabs.length : at + 1, 0, id);
  return {
    ...st,
    tabs: { ...st.tabs, [id]: { id, sessionId: sid, url, title: '', nav: 0, ...(o.profile ? { profile: o.profile } : {}), ...(o.background && s.active ? { fresh: true as const } : {}), ...(o.agent ? { agent: true as const } : {}) } },
    order: [...st.order, id],
    sessions: { ...st.sessions, [sid]: { tabs, active: o.background && s.active ? s.active : id, shown: true } },
  };
}

/** Open a link in the session: its tab if one is already at that address, otherwise a new tab. */
export function openUrl(st: WebState, sid: string, url: string, o: { after?: string; background?: boolean; reload?: boolean; /** signed in as this profile (its own tab) */ profile?: string } = {}): WebState {
  const s = sw(st, sid);
  const have = s.tabs.find((id) => noHash(st.tabs[id]?.url ?? '') === noHash(url) && (st.tabs[id]?.profile ?? '') === (o.profile ?? ''));
  // already open: switch to it (and, when asked, load it again so it shows the latest)
  if (have) return o.background ? st : activate(o.reload ? navigate(st, have, url) : st, have);
  // a blank active tab takes the link instead of leaving an empty tab behind
  const blank = s.active && !st.tabs[s.active]?.url && !o.background && (st.tabs[s.active]?.profile ?? '') === (o.profile ?? '') ? s.active : null;
  if (blank) return { ...navigate(st, blank, url), sessions: { ...st.sessions, [sid]: { ...s, shown: true } } };
  return newTab(st, sid, url, o);
}

/** Make a tab the one shown (a new one you hadn't looked at isn't new any more). */
export function activate(st: WebState, id: string): WebState {
  const t = st.tabs[id];
  if (!t) return st;
  const s = sw(st, t.sessionId);
  const { fresh: _seen, ...seen } = t;
  return { ...st, tabs: t.fresh ? { ...st.tabs, [id]: seen } : st.tabs, sessions: { ...st.sessions, [t.sessionId]: { ...s, active: id, shown: true } } };
}

/** Close a tab; the one to its right (else left) takes over, and with none left the browser hides. */
export function closeTab(st: WebState, id: string): WebState {
  const t = st.tabs[id];
  if (!t) return st;
  const s = sw(st, t.sessionId);
  const i = s.tabs.indexOf(id);
  const tabs = s.tabs.filter((x) => x !== id);
  const active = s.active === id ? (tabs[i] ?? tabs[i - 1] ?? null) : s.active;
  const { [id]: _gone, ...rest } = st.tabs;
  return { ...st, tabs: rest, order: st.order.filter((x) => x !== id), sessions: { ...st.sessions, [t.sessionId]: { tabs, active, shown: s.shown && tabs.length > 0 } } };
}

/** Move a tab to another place in its strip (dragged there); its page isn't touched (moving one would reload it). */
export function moveTab(st: WebState, id: string, to: number): WebState {
  const t = st.tabs[id];
  if (!t) return st;
  const s = sw(st, t.sessionId);
  const from = s.tabs.indexOf(id);
  const at = Math.max(0, Math.min(s.tabs.length - 1, to));
  if (from < 0 || from === at) return st;
  const tabs = s.tabs.filter((x) => x !== id);
  tabs.splice(at, 0, id);
  return { ...st, sessions: { ...st.sessions, [t.sessionId]: { ...s, tabs } } };
}

/** Send a tab somewhere (from the address bar or a link). */
export function navigate(st: WebState, id: string, url: string): WebState {
  const t = st.tabs[id];
  return t ? { ...st, tabs: { ...st.tabs, [id]: { ...t, url, nav: t.nav + 1 } } } : st;
}

/** What the page itself reports (it navigated, its title changed): no navigation is asked of it. */
export function update(st: WebState, id: string, p: { url?: string; title?: string }): WebState {
  const t = st.tabs[id];
  if (!t || ((p.url == null || p.url === t.url) && (p.title == null || p.title === t.title))) return st;
  return { ...st, tabs: { ...st.tabs, [id]: { ...t, ...p } } };
}

/** Show or hide the session's browser (its tabs stay loaded); showing it with no tabs opens a blank one. */
export function setShown(st: WebState, sid: string, shown: boolean): WebState {
  const s = sw(st, sid);
  if (shown && !s.tabs.length) return newTab(st, sid);
  if (s.shown === shown) return st;
  return { ...st, sessions: { ...st.sessions, [sid]: { ...s, shown } } };
}

/** The tab after (or before) the active one, wrapping. */
export function cycle(st: WebState, sid: string, dir: 1 | -1): WebState {
  const s = sw(st, sid);
  if (s.tabs.length < 2 || !s.active) return st;
  const i = s.tabs.indexOf(s.active);
  return activate(st, s.tabs[(i + dir + s.tabs.length) % s.tabs.length]);
}

/** Each session's tab list without its Playwright tabs (they aren't kept: their Playwright went with the reload). */
const dropAgents = (st: WebState): Record<string, SessionWeb> =>
  Object.fromEntries(
    Object.entries(st.sessions).map(([sid, s]) => {
      const tabs = s.tabs.filter((id) => !st.tabs[id]?.agent);
      return [sid, { ...s, tabs, active: s.active && tabs.includes(s.active) ? s.active : (tabs[0] ?? null) }];
    }),
  );

/** Kept across reloads: tabs and their addresses (the pages themselves reload when you come back to them). */
export function serialize(st: WebState): string {
  return JSON.stringify({ v: 2, wide: st.wide, split: st.split, sessions: dropAgents(st), tabs: Object.values(st.tabs).filter((t) => !t.agent).map(({ id, sessionId, url, title, profile, fresh }) => ({ id, sessionId, url, title, ...(profile ? { profile } : {}), ...(fresh ? { fresh } : {}) })) });
}

export function deserialize(raw: string | null): WebState {
  try {
    const d = JSON.parse(raw ?? '');
    if (d?.v !== 2) return EMPTY_WEB;
    const tabs: Record<string, WebTab> = {};
    for (const t of d.tabs ?? []) if (typeof t?.id === 'string' && typeof t.sessionId === 'string' && (t.url === '' || /^https?:/i.test(t.url))) tabs[t.id] = { id: t.id, sessionId: t.sessionId, url: t.url, title: String(t.title ?? ''), nav: 0, ...(typeof t.profile === 'string' && t.profile.length < 80 ? { profile: t.profile } : {}), ...(t.fresh === true ? { fresh: true as const } : {}) };
    const sessions: Record<string, SessionWeb> = {};
    for (const [sid, s] of Object.entries<any>(d.sessions ?? {})) {
      const ids = (Array.isArray(s?.tabs) ? s.tabs : []).filter((id: string) => tabs[id]?.sessionId === sid);
      if (ids.length) sessions[sid] = { tabs: ids, active: ids.includes(s.active) ? s.active : ids[0], shown: !!s.shown };
    }
    const kept = Object.values(sessions).flatMap((s) => s.tabs);
    const split = typeof d.split === 'number' ? clampSplit(d.split) : EMPTY_WEB.split;
    return { tabs: Object.fromEntries(kept.map((id) => [id, tabs[id]])), sessions, order: kept, wide: !!d.wide, split };
  } catch {
    return EMPTY_WEB;
  }
}

/** A tab you closed, as much as it takes to open it again. */
export type ClosedTab = { sessionId: string; url: string; profile?: string; /** where it was in its strip */ at: number };
export const CLOSED_MAX = 25;
/** What to remember of a tab being closed (nothing of an empty one, or of a Playwright tab: that is the session's). */
export function closedOf(st: WebState, id: string): ClosedTab | null {
  const t = st.tabs[id];
  if (!t || !t.url || t.agent) return null;
  return { sessionId: t.sessionId, url: t.url, ...(t.profile ? { profile: t.profile } : {}), at: Math.max(0, sw(st, t.sessionId).tabs.indexOf(id)) };
}
/** The last tab closed in a browser, open again where it was; `rest`: what is still remembered. */
export function reopen(st: WebState, closed: ClosedTab[], sid: string): { st: WebState; rest: ClosedTab[] } {
  const i = closed.findLastIndex((c) => c.sessionId === sid);
  if (i < 0) return { st, rest: closed };
  const c = closed[i];
  const after = sw(st, sid).tabs[c.at - 1];
  const next = newTab(st, sid, c.url, { ...(c.profile ? { profile: c.profile } : {}) });
  // (a new tab goes after the active one: put it back where it was)
  const id = next.order[next.order.length - 1];
  return { st: after || c.at === 0 ? moveTab(next, id, c.at) : next, rest: closed.filter((_, j) => j !== i) };
}
/** The tab Ctrl+1 to 8 means (that place in the strip), or Ctrl+9 (the last). */
export function nthTab(st: WebState, sid: string, n: number): string | null {
  const tabs = sw(st, sid).tabs;
  return (n >= 9 ? tabs[tabs.length - 1] : tabs[n - 1]) ?? null;
}

/** How many pages stay loaded at once across every browser; past it, the ones longest out of sight are let go. */
export const LIVE_PAGES = 16;
/**
 * The loaded pages to let go (their tabs stay, and load again when you come back): the longest out of sight first,
 * never one in `keep` (on show, or playing sound).
 */
export function toDiscard(loaded: string[], seenAt: Record<string, number>, keep: Set<string>, max = LIVE_PAGES): string[] {
  const over = loaded.length - max;
  if (over <= 0) return [];
  return loaded
    .filter((id) => !keep.has(id))
    .sort((a, b) => (seenAt[a] ?? 0) - (seenAt[b] ?? 0))
    .slice(0, over);
}
