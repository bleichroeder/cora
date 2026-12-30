import { create } from 'zustand';
import { isMirror } from '../lib/synced';
import { DEFAULT_TOOLS, type ToolDef } from '../lib/tools';
import { isShell, type AgentInfo, type BrainEvent, type PendingRequest, type SessionInfo, type TerminalInfo, type WorkflowRun } from '@cora/shared';
import { withWorkflow, workflowsBySession } from '../lib/runTree';
import { byTime } from '../lib/steps';
import { attentive, desktop } from '../lib/desktop';
import type { Explain } from '../components/Viewer';
import { useWeb } from './web';
import { askLine, askSentence } from '../lib/asks';
// (format reads the store only when its functions run, so the two can import each other)
import { sessionName } from '../lib/format';

export type Conn = 'connecting' | 'open' | 'closed' | 'unauthorized';
/** A file's changes on show in the viewer: within a turn (from Claude Code's edits and snapshots), or uncommitted in git. */
export type DiffTarget = { sessionId: string; path: string; mode: 'turn' | 'git'; from?: number; to?: number | null; step?: number; follow?: boolean };
export type Toast = { id: string; sessionId: string; text: string; ts: number };
/**
 * A place in the focused session's transcript you were taken to (a search hit, an explain's moment): the transcript
 * scrolls to it and marks it. `wall`: when it was put there. `eventId` / `toolUseId`: what it points at, so the transcript finds its step.
 */
export type TimeCursor = { sessionId: string; ts: number; wall: number; eventId?: string; toolUseId?: string };

// Events live outside zustand (they can number in the tens of thousands); a per-session version
// counter in the store triggers re-renders.
const eventMaps = new Map<string, Map<string, BrainEvent>>();
const sortedCache = new Map<string, { v: number; list: BrainEvent[] }>();

export function sessionEvents(sid: string | null | undefined): BrainEvent[] {
  if (!sid) return [];
  const v = useBrain.getState().versions[sid] ?? 0;
  const c = sortedCache.get(sid);
  if (c && c.v === v) return c.list;
  const list = [...(eventMaps.get(sid)?.values() ?? [])].sort(byTime);
  sortedCache.set(sid, { v, list });
  return list;
}

export const agentKey = (sid: string, aid: string) => `${sid}/${aid}`;

// Per-viewer layout preferences (localStorage can be unavailable: always guard).
const pref = <T,>(k: string, d: T): T => {
  try {
    const v = localStorage.getItem(`ab:${k}`);
    return v == null ? d : (JSON.parse(v) as T);
  } catch {
    return d;
  }
};
const without = <T,>(o: Record<string, T>, k: string): Record<string, T> => Object.fromEntries(Object.entries(o).filter(([x]) => x !== k));

/** Opening a diff or an explain puts the session's browser away (its tabs stay loaded). */
const hideWeb = (sid: string | null) => {
  if (sid) useWeb.getState().setShown(sid, false);
  return {};
};

/** Per-viewer UI preferences (server-side settings live in /api/settings). */
export type UiPrefs = {
  /** the scene area in 3D (off: the live board, flat, no graphics engine; the overview shows its grid) */
  /** the live board's layout a new session starts with (lib/boardLayout); missing: the default */
  board?: import('../lib/boardLayout').BoardItem[];
  /** Cora's eye on its card: a main agent's orb (the default) or the lens */
  coraEye?: 'orb' | 'lens';
  /** each session's own live board: its panels and pages */
  boards?: Record<string, import('../lib/boardLayout').SessionBoard>;
  /** the Board's layouts you saved (+ Panel › Save this page as a layout) */
  layouts?: import('../lib/boardLayout').SavedLayout[];
  /** collapse main's replies in hosted sessions (the terminal shows them too) */
  collapseHosted: boolean;
  /** terminal shows only Claude's input area, growing for menus and dialogs (where you type in the terminal) */
  compactTerminal: boolean;
  /** the shell a new shell tab opens (its id, e.g. 'pwsh', 'gitbash', 'wsl:Ubuntu'); missing: the first found */
  defaultShell?: string;
  notifyNeedsYou: boolean;
  notifyFinished: boolean;
  notifyExplains: boolean;
  /** a GitLab pipeline a session follows finished */
  notifyPipelines: boolean;
  /** what the overview (G) shows */
  /** Cora's card in the nav: compact (a small eye beside its words, the default) or full (the large orb and its crown) */
  coraCard?: 'compact' | 'full';
  /** the session's card above its transcript: compact (a strip and a line of facts, the default) or full (the large orb) */
  sessionCard?: 'compact' | 'full';
  /** Claude's task list expanded above the transcript */
  tasksOpen: boolean;
  /** the scene's connections as liquid tubes with pulses (prototype), instead of lines with comets */
  /** where you write prompts to sessions hosted here: the composer (Claude's terminal hidden, showing itself when
   *  Claude Code asks you something) or the terminal itself */
  inputMode: 'composer' | 'terminal';
  /** in the composer, Enter sends (Shift+Enter: new line), or Enter is a new line (Ctrl+Enter sends) */
  composerEnter: 'enter' | 'ctrl-enter';
  /** web apps in the left nav's Tools drawer (Slack to start with) */
  tools: ToolDef[];
  /** the Tools drawer's width (px) */
  toolWidth: number;
  /** the star system behind the scene (a seed; a jump picks a new one); none yet: one is picked */
  /** how space looks behind the agents (Settings > Scene); missing parts: the defaults */
  /** Cora's colour (Settings > Cora Orchestrator); none: teal */
  coraColor?: string;
  /** the scheme: the family of surfaces (shared SCHEMES); unset, Midnight */
  scheme?: string;
};
export const DEFAULT_UI_PREFS: UiPrefs = { collapseHosted: false, compactTerminal: true, notifyNeedsYou: true, notifyFinished: true, notifyExplains: true, notifyPipelines: true, tasksOpen: true, inputMode: 'composer', composerEnter: 'enter', tools: DEFAULT_TOOLS, toolWidth: 560 };

/** The saved preferences over the defaults (an old "composer off" meant typing in the terminal). */
function loadPrefs(): UiPrefs {
  const { composer, ...saved } = pref<Partial<UiPrefs> & { composer?: boolean }>('ui', {});
  return { ...DEFAULT_UI_PREFS, ...(composer === false && !saved.inputMode ? { inputMode: 'terminal' as const } : {}), ...saved };
}

const savePref = (k: string, v: unknown) => {
  // a guest's screen (Go live) mirrors the host's look: what they change of it isn't kept
  if (isMirror()) return;
  try {
    localStorage.setItem(`ab:${k}`, JSON.stringify(v));
  } catch {
    /* ignore */
  }
};

type State = {
  conn: Conn;
  /** the server's first snapshot has come in (until then an empty list isn't "no sessions") */
  ready: boolean;
  lastSeq: number;
  sessions: Record<string, SessionInfo>;
  /** the Cora Orchestrator's own session: kept out of `sessions` (and so out of every list); the console shows it */
  agentSession: SessionInfo | null;
  agents: Record<string, AgentInfo>;
  /** each session's workflow runs (shared/runTree.ts), oldest first; the snapshot brings the live sessions', and replaces them all */
  workflows: Record<string, WorkflowRun[]>;
  versions: Record<string, number>;
  loaded: Record<string, boolean>;
  pending: PendingRequest[];
  toasts: Toast[];
  /** sessions that finished a turn while you were looking elsewhere (when), until you open them */
  unseen: Record<string, number>;
  /** you're back on this session (the window came back to it): it's seen */
  markSeen(sid: string | null): void;
  focus: string | null;
  agentFilter: 'all' | string;
  overview: boolean;
  /** a project's board open in the main area (its id) */
  projectOpen: string | null;
  openProject(id: string | null): void;
  /** Cora's Inbox (a drawer beside Cora's console) */
  inbox: boolean;
  /** hosted Claude terminals (shells are kept apart, so "the session's terminal" always means its Claude) */
  terminals: TerminalInfo[];
  /** plain shells opened beside sessions */
  shells: TerminalInfo[];
  /** user-chosen right column width (px), null = automatic */
  rightWidth: number | null;
  /** terminal share of the right column height (0..1) */
  termRatio: number;
  expanded: boolean;
  modal: 'new-session' | 'history' | 'settings' | null;
  viewer: Explain | null;
  viewerWide: boolean;
  /**
   * What each session's own surface shows (the first of its three views: its page, its board, its browser): the page
   * it last drew there. Kept while Cora is open; after a reload it is the session's newest explain.
   */
  pages: Record<string, Explain>;
  /** Which of the two you left each session on: its page or its board (its browser is the web store's "shown"). */
  surface: Record<string, 'page' | 'board'>;
  /** Sessions that drew something new while you were looking at something else of theirs. */
  pageFresh: Record<string, true>;
  /** when you cleared a session's Flux: what it drew before then is not put back on it */
  pageCleared: Record<string, number>;
  clearPage(sid: string): void;
  /** Pages you took off a session's Flux one at a time: by title, when. One drawn again after that is back. */
  pageClosed: Record<string, Record<string, number>>;
  closePage(sid: string, title: string): void;
  /** A session drew something: it is its page now (shown: you are looking at it). */
  setPage(sid: string, p: Explain, shown: boolean): void;
  /** Turn a session to its page or its board. */
  setSurface(sid: string, v: 'page' | 'board', page?: Explain | null): void;
  rightTab: 'transcript' | 'explains' | 'changes' | 'journal';
  diff: DiffTarget | null;
  diffWide: boolean;
  prefs: UiPrefs;
  /** the place in the transcript you were taken to (null: none) */
  cursor: TimeCursor | null;
  setCursor(c: Omit<TimeCursor, 'wall'> | null): void;
  setViewer(p: Explain | null): void;
  setViewerWide(v: boolean): void;
  setRightTab(t: 'transcript' | 'explains' | 'changes' | 'journal'): void;
  setDiff(d: DiffTarget | null): void;
  setDiffWide(v: boolean): void;
  /** the UI preferences as this browser now has them (another screen of yours changed them) */
  reloadPrefs(): void;
  setPrefs(p: Partial<UiPrefs>): void;
  setConn(c: Conn): void;
  applySnapshot(s: { sessions: SessionInfo[]; agents: AgentInfo[]; workflows?: WorkflowRun[]; pending: PendingRequest[]; terminals?: TerminalInfo[]; lastSeq: number; recent: Record<string, BrainEvent[]> }): void;
  /** the server's whole list: Claude terminals and shells */
  setTerminals(t: TerminalInfo[]): void;
  setRightWidth(w: number | null): void;
  setTermRatio(r: number): void;
  toggleExpanded(): void;
  setModal(m: State['modal']): void;
  applyEvents(events: BrainEvent[]): void;
  upsertSession(s: SessionInfo): void;
  upsertAgent(a: AgentInfo): void;
  /** a workflow run started or changed: it replaces the one with its runId */
  upsertWorkflow(run: WorkflowRun): void;
  setPending(p: PendingRequest[]): void;
  markLoaded(sid: string): void;
  /** `stay`: what's on screen (the Overview or a project) stays; only the focus behind it moves (an automatic move, never a click). */
  setFocus(sid: string | null, o?: { stay?: boolean }): void;
  setAgentFilter(f: 'all' | string): void;
  toggleOverview(force?: boolean): void;
  setInbox(on: boolean): void;
  dismissToast(id: string): void;
};

const splitTerminals = (all: TerminalInfo[]) => ({ terminals: all.filter((t) => !isShell(t)), shells: all.filter(isShell) });

function merge(events: BrainEvent[]): Record<string, number> {
  const touched: Record<string, number> = {};
  for (const e of events) {
    let m = eventMaps.get(e.sessionId);
    if (!m) eventMaps.set(e.sessionId, (m = new Map()));
    const prev = m.get(e.id);
    if (!prev || prev.seq <= e.seq) m.set(e.id, e);
    touched[e.sessionId] = 1;
    if (m.size > 30000) {
      const drop = [...m.values()].sort(byTime).slice(0, 5000);
      for (const d of drop) m.delete(d.id);
    }
  }
  return touched;
}

function loadClosed(): Record<string, Record<string, number>> {
  try {
    const v = JSON.parse(localStorage.getItem('cora.flux.closed') ?? '{}') as unknown;
    return v && typeof v === 'object' ? (v as Record<string, Record<string, number>>) : {};
  } catch {
    return {};
  }
}
function keepClosed(v: Record<string, Record<string, number>>): void {
  try {
    localStorage.setItem('cora.flux.closed', JSON.stringify(v));
  } catch {
    /* private mode: it lasts until a reload */
  }
}

function loadCleared(): Record<string, number> {
  try {
    const v = JSON.parse(localStorage.getItem('cora.surface.cleared') ?? '{}') as unknown;
    return v && typeof v === 'object' ? Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, t]) => typeof t === 'number')) as Record<string, number> : {};
  } catch {
    return {};
  }
}

export const useBrain = create<State>((set, get) => ({
  conn: 'connecting',
  ready: false,
  lastSeq: 0,
  sessions: {},
  agentSession: null,
  agents: {},
  workflows: {},
  versions: {},
  loaded: {},
  pending: [],
  toasts: [],
  unseen: {},
  markSeen: (sid) => {
    if (!sid || !get().unseen[sid]) return;
    const { [sid]: _seen, ...unseen } = get().unseen;
    set({ unseen });
  },
  focus: null,
  agentFilter: 'all',
  overview: false,
  projectOpen: null,
  inbox: false,
  terminals: [],
  shells: [],
  rightWidth: pref<number | null>('rightWidth', null),
  termRatio: pref('termRatio', 0.42),
  expanded: false,
  modal: null,
  viewer: null,
  viewerWide: false,
  pages: {},
  surface: {},
  pageFresh: {},
  pageCleared: loadCleared(),
  clearPage: (sid) => {
    const pageCleared = { ...get().pageCleared, [sid]: Date.now() };
    try {
      localStorage.setItem('cora.surface.cleared', JSON.stringify(pageCleared));
    } catch {
      /* private mode: it lasts until a reload */
    }
    const mine = get().viewer && !get().viewer!.pinned && get().viewer!.sessionId === sid;
    // (what was closed one at a time before that is covered by the clear)
    const pageClosed = without(get().pageClosed, sid);
    keepClosed(pageClosed);
    set({ pageCleared, pageClosed, pages: without(get().pages, sid), pageFresh: without(get().pageFresh, sid), ...(mine ? { viewer: null, viewerWide: false } : {}) });
  },
  pageClosed: loadClosed(),
  closePage: (sid, title) => {
    const pageClosed = { ...get().pageClosed, [sid]: { ...get().pageClosed[sid], [title.trim().toLowerCase()]: Date.now() } };
    keepClosed(pageClosed);
    set({ pageClosed });
  },
  rightTab: 'transcript',
  diff: null,
  diffWide: false,
  prefs: loadPrefs(),
  cursor: null,

  setConn: (conn) => set({ conn }),
  setCursor: (c) => set({ cursor: c ? { ...c, wall: Date.now() } : null }),

  applySnapshot: (s) => {
    const touched = merge(Object.values(s.recent).flat());
    const versions = { ...get().versions };
    for (const sid of Object.keys(touched)) versions[sid] = (versions[sid] ?? 0) + 1;
    set({
      ready: true,
      sessions: Object.fromEntries(s.sessions.filter((x) => x.id !== hidden).map((x) => [x.id, x])),
      agentSession: s.sessions.find((x) => x.id === hidden) ?? get().agentSession,
      agents: Object.fromEntries(s.agents.map((a) => [agentKey(a.sessionId, a.agentId), a])),
      workflows: workflowsBySession(s.workflows ?? []),
      pending: s.pending,
      ...(s.terminals ? splitTerminals(s.terminals) : {}),
      lastSeq: Math.max(get().lastSeq, s.lastSeq),
      versions,
    });
  },

  setTerminals: (all) => set(splitTerminals(all)),
  setRightWidth: (rightWidth) => {
    savePref('rightWidth', rightWidth);
    set({ rightWidth });
  },
  setTermRatio: (termRatio) => {
    const r = Math.min(0.85, Math.max(0.15, termRatio));
    savePref('termRatio', r);
    set({ termRatio: r });
  },
  toggleExpanded: () => set({ expanded: !get().expanded }),
  setModal: (modal) => set({ modal }),
  setViewer: (viewer) => {
    const focus = get().focus;
    // its own page (not another session's, held over this one): what its surface shows from now on
    const own = viewer && !viewer.pinned ? viewer.sessionId : null;
    const fresh = get().pageFresh;
    set({
      viewer,
      ...(viewer ? { diff: null, diffWide: false, ...hideWeb(focus) } : { viewerWide: false }),
      ...(own ? { pages: { ...get().pages, [own]: viewer! }, surface: { ...get().surface, [own]: 'page' as const }, ...(fresh[own] ? { pageFresh: without(fresh, own) } : {}) } : {}),
      ...(!viewer && focus ? { surface: { ...get().surface, [focus]: 'board' as const } } : {}),
    });
  },
  setPage: (sid, p, shown) => set({ pages: { ...get().pages, [sid]: p }, pageFresh: shown ? without(get().pageFresh, sid) : { ...get().pageFresh, [sid]: true } }),
  setSurface: (sid, v, page) => {
    if (v === 'page' && page) return get().setViewer(page);
    hideWeb(sid);
    const mine = get().viewer && !get().viewer!.pinned && get().viewer!.sessionId === sid;
    set({ surface: { ...get().surface, [sid]: v }, diff: get().diff?.sessionId === sid ? null : get().diff, ...(mine || (v === 'board' && get().viewer?.pinned) ? { viewer: null, viewerWide: false } : {}), ...(v === 'page' ? { pageFresh: without(get().pageFresh, sid) } : {}) });
  },
  setViewerWide: (viewerWide) => set({ viewerWide }),
  setRightTab: (rightTab) => set({ rightTab }),
  setDiff: (diff) => set({ diff, ...(diff ? hideWeb(diff.sessionId) : { diffWide: false }) }),
  setDiffWide: (diffWide) => set({ diffWide }),
  reloadPrefs: () => set({ prefs: loadPrefs() }),
  setPrefs: (p) => {
    const prefs = { ...get().prefs, ...p };
    savePref('ui', prefs);
    set({ prefs });
  },

  applyEvents: (events) => {
    if (!events.length) return;
    const touched = merge(events);
    const versions = { ...get().versions };
    for (const sid of Object.keys(touched)) versions[sid] = (versions[sid] ?? 0) + 1;
    set({ versions, lastSeq: Math.max(get().lastSeq, ...events.map((e) => e.seq)) });
  },

  upsertSession: (s) => {
    if (s.id === hidden) return set({ agentSession: s });
    const was = get().sessions[s.id]?.state;
    let unseen = get().unseen;
    // its turn ended while you were on another session, or away from the window: it's news until you open it
    if ((was === 'working' || was === 'thinking') && s.state === 'idle' && (get().focus !== s.id || !attentive())) unseen = { ...unseen, [s.id]: Date.now() };
    // working again, or ended: not news any more
    else if (unseen[s.id] && s.state !== 'idle') {
      const { [s.id]: _was, ...rest } = unseen;
      unseen = rest;
    }
    set({ sessions: { ...get().sessions, [s.id]: s }, ...(unseen !== get().unseen ? { unseen } : {}) });
  },
  upsertAgent: (a) => set({ agents: { ...get().agents, [agentKey(a.sessionId, a.agentId)]: a } }),
  upsertWorkflow: (run) => set({ workflows: withWorkflow(get().workflows, run) }),

  setPending: (pending) => {
    const before = new Set(get().pending.map((p) => p.id));
    const focus = get().focus;
    const fresh = pending.filter((p) => !before.has(p.id) && p.sessionId !== focus);
    for (const p of pending.filter((x) => x.sessionId !== hidden && get().prefs.notifyNeedsYou && !before.has(x.id) && (x.sessionId !== focus || !attentive()))) {
      const s = get().sessions[p.sessionId];
      desktop?.notify(`${s ? sessionName(s) : 'A session'} needs you`, askSentence(p), p.sessionId);
    }
    const toasts = [
      ...get().toasts,
      ...fresh.map((p) => ({ id: p.id, sessionId: p.sessionId, ts: Date.now(), text: askLine(p) })),
    ];
    set({ pending, toasts: toasts.filter((t) => pending.some((p) => p.id === t.id)) });
  },

  markLoaded: (sid) => set({ loaded: { ...get().loaded, [sid]: true }, versions: { ...get().versions, [sid]: (get().versions[sid] ?? 0) + 1 } }),
  setFocus: (focus, o) =>
    set({
      focus,
      agentFilter: 'all',
      ...(focus !== get().focus ? { cursor: null } : {}),
      // shown: on screen now, so what it had for you is seen (an automatic move behind what's on screen shows nothing:
      // its unseen mark, its toasts and a pinned explain stay)
      ...(o?.stay
        ? {}
        : {
            overview: false,
            projectOpen: null,
            ...(focus && get().unseen[focus] ? { unseen: Object.fromEntries(Object.entries(get().unseen).filter(([k]) => k !== focus)) } : {}),
            toasts: get().toasts.filter((t) => t.sessionId !== focus),
            // each session comes back as you left it: on its Flux (where it starts), or on its board
            ...(focus !== get().focus
              ? focus && get().surface[focus] !== 'board' && get().pages[focus]
                ? { viewer: get().pages[focus], viewerWide: false, pageFresh: without(get().pageFresh, focus) }
                : { viewer: null, viewerWide: false }
              : {}),
          }),
    }),
  setAgentFilter: (agentFilter) => set({ agentFilter }),
  toggleOverview: (force) => {
    const overview = force ?? !get().overview;
    set({ overview, ...(overview ? { projectOpen: null } : {}) });
  },
  openProject: (id) => set({ projectOpen: id, ...(id ? { overview: false } : {}) }),
  setInbox: (on) => set({ inbox: on }),
  dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
}));

/** The orchestrator's session (from its status): never in `sessions`, so never in a list. */
let hidden: string | null = null;
export function setHiddenSession(id: string | null): void {
  if (id === hidden) return;
  const prev = hidden;
  hidden = id;
  const st = useBrain.getState();
  const sessions = { ...st.sessions };
  let agentSession = st.agentSession;
  // it moved (turned off, or a fresh session): the old one goes back to being a session like any other
  if (prev && agentSession?.id === prev) {
    sessions[prev] = agentSession;
    agentSession = null;
  }
  if (id && sessions[id]) {
    agentSession = sessions[id];
    delete sessions[id];
  }
  useBrain.setState({ sessions, agentSession, ...(id && st.focus === id ? { focus: null } : {}) });
}

export function mergeFetched(sid: string, events: BrainEvent[]) {
  merge(events);
  useBrain.getState().markLoaded(sid);
}
