import { startWake } from './lib/wake/controller';
import { rowStanding, useStandings } from './state/standing';
import { SessionMenu } from './components/SessionMenu';
import { GoneFolderDialog } from './components/GoneFolder';
import { VideoPlayer } from './components/Videos';
import { VideoMaker } from './components/VideoMaker';
import { RemoteBrowserView } from './components/RemoteBrowser';
import { AgentPages, noteOpener } from './components/AgentPages';
import { isTablet, useTablet, useTabletUi, useViewport } from './lib/tablet';
import { TabletDrawer, TabletRail, TabletTabs } from './components/Tablet';
import { ProjectSuggest } from './components/Projects';
import { ProjectView, ProjectWakes } from './components/ProjectView';
import { GuestBar, LiveAsks, LiveChip, LiveCursors, LivePings } from './components/Live';
import { useLive, usePrivate } from './state/live';
import { IdeHost } from './components/board/IdeHost';
import { MailOutbox } from './components/MailOutbox';
import { useEffect, useMemo, useRef, useState } from 'react';
import { OpMenu } from './components/OpMenu';
import { onField, openOpMenu, useOp } from './state/onepassword';
import { AskPeek } from './components/AskPeek';
import { CoraFloat } from './components/CoraFloat';
import type { SessionInfo } from '@cora/shared';
import { useBrain } from './state/store';
import { connect, loadSession } from './state/ws';
import { useCompanion, watchCompanion } from './state/companion';
import { Companion } from './components/Companion';
import { noteRefused } from './state/webRefused';
import { useWaiting } from './components/WaitingQueue';
import { SessionRail, sortedSessions } from './components/SessionRail';
import { Transcript } from './components/Transcript';
import { NeedsYou, Toasts, JumpButton } from './components/NeedsYou';
import { NetMenu } from './components/VpnControl';
import { SurfaceEmpty, SurfaceSwitch, usePage } from './components/Surface';
import { KubeconfigDialog } from './components/KubeconfigDialog';
import { CORA_BOARD } from './lib/boardLayout';
import { InboxView } from './components/Inbox';
import { SetupView } from './components/Setup';
import { EmptyMain } from './components/EmptyMain';
import { BootScreen } from './components/BootScreen';
import { SessionSwitcher } from './components/SessionSwitcher';
import { LockSetup } from './components/LockSettings';
import { SessionCard } from './components/SessionCard';
import { ExplainAskHost } from './components/ExplainAsk';
import { HttpAuthHost } from './components/HttpAuth';
import { CertAskHost } from './components/BrowserExtras';
import { JournalTab } from './components/JournalTab';
import { ThawCard, loadThaw } from './components/Thaw';
import { lockNow } from './state/lock';
import { IssueChip } from './components/IssuePicker';
import { loadSetup, useSetup } from './state/setup';
import { isShell, setupFirstRun, NUDGE_ADVICE } from '@cora/shared';
import { UsageStrip } from './components/UsageStrip';
import { LiveBoard } from './components/LiveBoard';
import { hasNewDebrief, useDebrief } from './state/debrief';
import { ago, isDismissed, plainName, prettyModel, sessionColor, sessionName, tokens } from './lib/format';
import { contextMax } from './lib/derive';
import { heavyContext } from './lib/contextNudge';
import { Icon } from './components/Icon';
import { PlanUsage, UsageView } from './components/AccountUsage';
import { openUsage, useAccountUsage, useWatchUsage } from './state/accountUsage';
import { TerminalPane } from './components/TerminalPane';
import { useTermView } from './state/shells';
import { Composer } from './components/Composer';
import { HistoryModal, NewSessionModal } from './components/Launchers';
import { SettingsModal } from './components/SettingsModal';
import { ExplainsList } from './components/ExplainsList';
import { attentive, desktop } from './lib/desktop';
import { applyCoraColor, applyScheme } from './lib/coraColor';
import { FluxStack } from './components/FluxStack';
import { Viewer, explainFrom } from './components/Viewer';
import { sessionEvents } from './state/store';
import { PushToTalk } from './components/PushToTalk';
import { useVoiceAutomation } from './lib/voiceAuto';
import { Boundary } from './components/Boundary';
import { DiffView } from './components/DiffView';
import { ChangesPane } from './components/ChangesPane';
import { WebPane, openFind, stepTab, tabOfPage } from './components/WebPane';
import { openInBrowser } from './state/browser';
import { useWeb } from './state/web';
import { noteWebInput } from './lib/webInput';
import { useBoardDock } from './state/boardDock';
import { JiraText } from './components/JiraChip';
import { backgroundTasks } from './lib/background';
import { PaletteHost } from './components/Palette';
import { FilePeekHost } from './components/FilePeek';
import { FlagPop } from './components/SessionFlag';
import { CiHeader, CiLogPanel, useFollowed } from './components/CiStrip';
import { MailWatchChip } from './components/MailWatchChip';
import { changeTurns } from './lib/changes';
import { isPresentTool } from '@cora/shared';
import './components/right.css';
import { HEADER_MS } from './lib/ci';
import './components/header.css';
import { useCiAlerts } from './lib/ciAlerts';
import { TicketCard, TicketSlack } from './components/TicketCard';
import { useTicketSync } from './state/tickets';
import { ToolDrawer, openToolFind, toolOfPage, useToolKeys } from './components/Tools';
import { SlackOutbox } from './components/SlackOutbox';
import { CoraConsole } from './components/CoraConsole';
import { CoraCommand } from './components/CoraCommand';
import { useInControl, watchPresence } from './state/orchestrator';
import { useTools } from './state/tools';

/** Drag handle: reports pointer deltas (px) while dragging. */
function DragHandle({ dir, onDrag, onEnd }: { dir: 'col' | 'row'; onDrag(dx: number, dy: number): void; onEnd?(): void }) {
  const start = useRef<{ x: number; y: number } | null>(null);
  return (
    <div
      className={`drag-${dir}`}
      onPointerDown={(e) => {
        start.current = { x: e.clientX, y: e.clientY };
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        document.body.classList.add('ui-dragging'); // pages in the browser would swallow the moves
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        onDrag(e.clientX - start.current.x, e.clientY - start.current.y);
      }}
      onPointerUp={() => {
        start.current = null;
        document.body.classList.remove('ui-dragging');
        onEnd?.();
      }}
      onLostPointerCapture={() => document.body.classList.remove('ui-dragging')}
    />
  );
}

function RightColumn({ sessionId }: { sessionId: string }) {
  const ratio = useBrain((s) => s.termRatio);
  const view = useTermView(sessionId);
  const tab = useBrain((s) => s.rightTab);
  const setTab = useBrain((s) => s.setRightTab);
  const hasTerminal = useBrain((s) => s.terminals.some((t) => t.sessionId === sessionId));
  // the tabs' counts: its explains, and the files it changed
  const version = useBrain((s) => s.versions[sessionId]);
  const cwd = useBrain((s) => s.sessions[sessionId]?.cwd);
  const counts = useMemo(() => {
    const evs = sessionEvents(sessionId);
    const explains = evs.filter((e) => e.kind === 'tool' && e.phase === 'start' && isPresentTool(e.tool?.name)).length;
    const files = new Set(changeTurns(evs, cwd).flatMap((t) => t.files.map((f) => f.path))).size;
    return { explains, files };
  }, [sessionId, version, cwd]);
  // a debrief made that you haven't seen: a dot on Changes (its list loaded with the session)
  useEffect(() => void useDebrief.getState().load(sessionId), [sessionId]);
  const newDebrief = useDebrief((s) => hasNewDebrief(s, sessionId));
  const col = useRef<HTMLDivElement>(null);
  const base = useRef(ratio);
  // the transcript (or explains) lifts in when the session changes; the card, the tabs and the terminal stay put
  useEffect(() => {
    (col.current?.children[2] as HTMLElement | undefined)?.animate(LIFT, { duration: 320, easing: 'cubic-bezier(.2,.7,.2,1)' });
  }, [sessionId]);
  // a hidden or input-only Claude terminal and not-hosted panes size to their content; otherwise a draggable split
  // (a shell tab on show always gets the split). The composer takes the last row, at its own height.
  const auto = !view.onShell && (!view.claudeShown || view.claudeCompact || !hasTerminal);
  return (
    <div className="rightcol" ref={col} style={{ gridTemplateRows: auto ? 'auto auto minmax(0, 1fr) auto auto' : `auto auto minmax(0, ${1 - ratio}fr) 6px minmax(0, ${ratio}fr) auto` }}>
      {/* the session's own card at the top (the window's top strip: it drags the window, its buttons sit over its corner):
          its orb (hold it to talk to it), what it is, what it's waiting on; its tabs under it */}
      <Boundary quiet name="session card">
        <SessionCard sessionId={sessionId} />
      </Boundary>
      <div className="rtabs">
        <button data-ping="tab:transcript" className={`rtab${tab === 'transcript' ? ' on' : ''}`} onClick={() => setTab('transcript')}>Transcript</button>
        <button data-ping="tab:explains" className={`rtab${tab === 'explains' ? ' on' : ''}`} onClick={() => setTab('explains')}>Explains{counts.explains ? <span className="rt-n">{counts.explains}</span> : null}</button>
        <button data-ping="tab:changes" className={`rtab${tab === 'changes' ? ' on' : ''}`} onClick={() => setTab('changes')}>
          Changes{counts.files ? <span className="rt-n">{counts.files}</span> : null}
          {newDebrief && tab !== 'changes' ? <i className="rt-new" title="A new debrief, at the top of Changes" /> : null}
        </button>
        {/* its journal: what was done and decided, short (the Board's Journal panel shows the same file, as written) */}
        <button data-ping="tab:journal" className={`rtab${tab === 'journal' ? ' on' : ''}`} onClick={() => setTab('journal')}>Journal</button>
      </div>
      {/* the transcript (or explains, changes), with Claude Code's latest recap resting on its lower edge, just above
          the terminal and composer */}
      <div className="rc-pane">
        {tab === 'explains' ? <ExplainsList sessionId={sessionId} /> : tab === 'changes' ? <ChangesPane sessionId={sessionId} /> : tab === 'journal' ? <JournalTab sessionId={sessionId} /> : <Transcript sessionId={sessionId} />}
      </div>
      {auto ? null : (
        <DragHandle
          dir="row"
          onDrag={(_dx, dy) => {
            const h = col.current?.clientHeight || 1;
            useBrain.getState().setTermRatio(base.current - dy / h);
          }}
          onEnd={() => (base.current = useBrain.getState().termRatio)}
        />
      )}
      <TerminalPane sessionId={sessionId} />
      <Boundary quiet name="composer">
        <Composer sessionId={sessionId} />
      </Boundary>
    </div>
  );
}

/** Play a one-off entrance on an element (Web Animations, so nothing remounts: the board and terminals stay). */
function useEntrance(ref: React.RefObject<HTMLElement | null>, frames: Keyframe[], ms: number, dep: unknown) {
  useEffect(() => {
    ref.current?.animate(frames, { duration: ms, easing: 'cubic-bezier(.2,.7,.2,1)' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dep]);
}
const RACK_FOCUS: Keyframe[] = [
  { opacity: 0, filter: 'blur(10px) brightness(1.7)', transform: 'scale(1.04)' },
  { opacity: 1, filter: 'blur(0px) brightness(1)', transform: 'scale(1)' },
];
const LIFT: Keyframe[] = [
  { opacity: 0.2, transform: 'translateY(8px)' },
  { opacity: 1, transform: 'translateY(0)' },
];

/** F and B: the focused session's Flux (what it last drew, when it has drawn something) or its board. */
function surfaceKey(sid: string, v: 'page' | 'board') {
  const st = useBrain.getState();
  st.setSurface(sid, v, v === 'page' ? (st.pages[sid] ?? null) : null);
}

/** On its Flux with nothing up yet (a session opened for the first time, a reload): what it last drew goes up. */
function useSurfacePage(sessionId: string, on = true) {
  const page = usePage(sessionId);
  const want = useBrain((s) => s.surface[sessionId] !== 'board' && !s.viewer && !s.diff);
  const web = useWeb((w) => !!w.sessions[sessionId]?.shown);
  useEffect(() => {
    if (on && want && !web && page && useBrain.getState().focus === sessionId) useBrain.getState().setViewer(page);
  }, [on, want, web, page, sessionId]);
}

function Focus({ sessionId }: { sessionId: string }) {
  // Cora on the iPad: its own layout; the desktop's is below
  if (useTablet()) return <TabletFocus sessionId={sessionId} />;
  return <DesktopFocus sessionId={sessionId} />;
}

/**
 * The session on a tablet: its header, its views as tabs (Board · Transcript · Explains · Changes), the one on show
 * full width; the composer under the board too.
 */
function TabletFocus({ sessionId }: { sessionId: string }) {
  const view = useRef<HTMLDivElement>(null);
  const pane = useTabletUi((t) => t.pane);
  const { w, h } = useViewport();
  const viewer = useBrain((s) => s.viewer);
  const diffOpen = useBrain((s) => s.diff?.sessionId === sessionId);
  // on its page, and it has drawn nothing yet
  const emptyPage = useBrain((s) => s.surface[sessionId] !== 'board' && !s.viewer);
  useSurfacePage(sessionId, pane === 'board');
  // a diff or an explain opens in the board's pane: opened from the transcript, Changes or Explains (the session's pane), nothing
  // showed. Go to it, and come back to where it was opened from when it closes
  const shown = useBrain((s) => (s.diff?.sessionId === sessionId ? s.diff : s.viewer && (s.viewer.sessionId === sessionId || s.viewer.pinned) ? s.viewer.toolUseId : null));
  const cameFrom = useRef<'session' | 'browser' | null>(null);
  useEffect(() => {
    const at = useTabletUi.getState().pane;
    if (shown) {
      if (at !== 'board') {
        // its own page is a tab of its own (Flux): somewhere you went, not something to come back from
        const st = useBrain.getState();
        const own = !st.diff && !!st.viewer && !st.viewer.pinned && st.viewer.sessionId === sessionId;
        cameFrom.current = own ? null : at;
        useTabletUi.setState({ pane: 'board' });
      }
    } else if (cameFrom.current) {
      if (at === 'board') useTabletUi.setState({ pane: cameFrom.current });
      cameFrom.current = null;
    }
  }, [shown]);
  const needsDocked = useBoardDock((d) => d.needs.includes(sessionId));
  return (
    <div className={`focus tablet-focus pane-${pane}`}>
      <FocusHeader sessionId={sessionId} />
      <TabletTabs sessionId={sessionId} portrait={h > w && w < 640} />
      {pane === 'board' ? (
        <div className="tf-board">
          <div className="view" ref={view}>
            {diffOpen ? (
              <Boundary name="diff">
                <DiffView sessionId={sessionId} />
              </Boundary>
            ) : viewer && (viewer.sessionId === sessionId || viewer.pinned) ? (
              <FluxStack p={viewer} />
            ) : emptyPage ? (
              <SurfaceEmpty sessionId={sessionId} />
            ) : (
              <div className="scene-box">
                <LiveBoard sessionId={sessionId} />
                <div key={sessionId} className="scene-veil" aria-hidden />
              </div>
            )}
            {/* a failed job's log, opened from the pipeline's card in the header (a tap opens that card here) */}
            <CiLogPanel sessionId={sessionId} />
            {needsDocked ? null : <NeedsYou sessionId={sessionId} />}
          </div>
          <Boundary quiet name="composer">
            <Composer sessionId={sessionId} />
          </Boundary>
        </div>
      ) : pane === 'browser' ? (
        <div className="tf-browser">
          <RemoteBrowserView sessionId={sessionId} />
        </div>
      ) : (
        <div className="tf-session">
          <RightColumn sessionId={sessionId} />
        </div>
      )}
    </div>
  );
}

function DesktopFocus({ sessionId }: { sessionId: string }) {
  // its colour: the line between its Flux and its transcript lights in it while it changes its page
  const colour = useBrain((s) => (s.sessions[sessionId] ? sessionColor(s.sessions[sessionId]) : undefined));
  const view = useRef<HTMLDivElement>(null);
  useEntrance(view, RACK_FOCUS, 560, sessionId);
  const rightWidth = useBrain((s) => s.rightWidth);
  const expanded = useBrain((s) => s.expanded);
  const hosted = useBrain((s) => s.terminals.some((t) => t.sessionId === sessionId && t.alive));
  // on its page, and it has drawn nothing yet
  const emptyPage = useBrain((s) => s.surface[sessionId] !== 'board' && !s.viewer);
  useSurfacePage(sessionId);
  const viewer = useBrain((s) => s.viewer);
  const viewerWide = useBrain((s) => s.viewerWide);
  const diffOpen = useBrain((s) => s.diff?.sessionId === sessionId);
  const diffWide = useBrain((s) => s.diffWide);
  const needsDocked = useBoardDock((d) => d.needs.includes(sessionId));
  const box = useRef<HTMLDivElement>(null);
  const startW = useRef(0);
  // the companion pane: beside the board while there is room for both, under it otherwise
  const guest = useLive((l) => l.role === 'guest');
  const companion = useCompanion((c) => c.open) && !guest;
  const compW = useCompanion((c) => c.w);
  const startC = useRef(0);
  const split = useRef<HTMLDivElement>(null);
  const [stack, setStack] = useState(false);
  useEffect(() => {
    const el = split.current;
    if (!el) return;
    const fit = () => setStack(el.clientWidth < compW + 440);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [compW]);
  // a saved pixel width must never squeeze the left side on a smaller window
  const width = expanded ? '72%' : `min(${rightWidth ?? (hosted ? 580 : 420)}px, 60%)`;
  return (
    <div className="focus" ref={box} style={{ gridTemplateColumns: `minmax(0, 1fr) 6px ${width}`, ...(colour ? { ['--sc' as string]: colour } : {}) }}>
      <div className="vizcol">
        <FocusHeader sessionId={sessionId} />
        <div className={`viz-split${stack ? ' stack' : ''}`} ref={split}>
          <div className="view" ref={view}>
            {diffOpen && !diffWide ? (
              <Boundary name="diff">
                <DiffView sessionId={sessionId} />
              </Boundary>
            ) : viewer && (viewer.sessionId === sessionId || viewer.pinned) && !viewerWide ? (
              <FluxStack p={viewer} />
            ) : emptyPage ? (
              <SurfaceEmpty sessionId={sessionId} />
            ) : (
              <div className="scene-box">
                <LiveBoard sessionId={sessionId} />
                <CiLogPanel sessionId={sessionId} />
                {/* switching sessions: the new one fades in (keyed: it plays once per switch) */}
                <div key={sessionId} className="scene-veil" aria-hidden />
              </div>
            )}
            {needsDocked ? null : <NeedsYou sessionId={sessionId} />}
            <Boundary quiet name="push-to-talk">
              <PushToTalk sessionId={sessionId} />
            </Boundary>
          </div>
          {companion ? (
            <>
              <DragHandle
                dir={stack ? 'row' : 'col'}
                onDrag={(dx) => {
                  if (stack) return;
                  if (!startC.current) startC.current = useCompanion.getState().w;
                  useCompanion.getState().setW(startC.current - dx);
                }}
                onEnd={() => (startC.current = 0)}
              />
              <div className="comp-box" style={stack ? undefined : { width: compW }}>
                <Boundary name="companion">
                  <Companion focus={sessionId} />
                </Boundary>
              </div>
            </>
          ) : null}
        </div>
      </div>
      <DragHandle
        dir="col"
        onDrag={(dx) => {
          // the column itself (not the last child: the browser and wide viewers sit after it)
          if (!startW.current) startW.current = (box.current?.querySelector(':scope > .rightcol') as HTMLElement | null)?.clientWidth ?? 420;
          const max = (box.current?.clientWidth ?? 1200) - 320;
          useBrain.getState().setRightWidth(Math.round(Math.min(max, Math.max(320, startW.current - dx))));
          if (useBrain.getState().expanded) useBrain.getState().toggleExpanded();
        }}
        onEnd={() => (startW.current = 0)}
      />
      <RightColumn sessionId={sessionId} />
      {diffOpen && diffWide ? (
        <div className="viewer-wide">
          <Boundary name="diff">
            <DiffView sessionId={sessionId} />
          </Boundary>
        </div>
      ) : null}
      {viewer && (viewer.sessionId === sessionId || viewer.pinned) && viewerWide ? (
        <div className="viewer-wide">
          <Viewer p={viewer} />
        </div>
      ) : null}
    </div>
  );
}

const STATE_LABEL: Record<string, string> = { 'needs-you': 'needs you', working: 'working', thinking: 'thinking', idle: 'idle', ended: 'ended' };

/** A session's state as a word and as a tile class. */
const TILE_STATE: Record<string, string> = { 'needs-you': 'need', working: 'work', thinking: 'think' };

/**
 * Above the scene, in the design language: who (the nav's tile, the name), what it's doing (one word in its colour),
 * then facts as quiet text with one glyph each (its ticket, its pipeline); on the right its context, then actions.
 */
function FocusHeader({ sessionId }: { sessionId: string }) {
  const s = useBrain((st) => st.sessions[sessionId]);
  const guest = useLive((l) => l.role === 'guest');
  const tablet = useTablet();
  const hosted = useBrain((st) => st.terminals.some((t) => t.sessionId === sessionId && t.alive));
  // its menu, from its name (rename, colour, icon, flag, copy its folder…): what a right-click on its row gives
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const git = useStandings((x) => x.of[sessionId]);
  const stands = useMemo(() => rowStanding(git), [git]);
  // commands still running in the background (the agent may be idle meanwhile)
  const version = useBrain((st) => st.versions[sessionId]);
  const inBackground = useMemo(() => backgroundTasks(sessionEvents(sessionId)).filter((t) => t.endedAt == null).length, [sessionId, version]);
  const followed = !!useFollowed(sessionId, HEADER_MS);
  if (!s) return null;
  // about a ticket: its card says so (key, summary, status…); the name beside it is the rest of the session's name
  const name = s.ticket ? plainName(s) : sessionName(s);
  const openMenu = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    setMenu(menu ? null : { x: r.left, y: r.bottom + 6 });
  };
  const nameAct = (el: HTMLElement) => (tablet ? useTabletUi.setState({ drawer: true }) : openMenu(el));
  // resting: where its work stands in git, beside the word (what is not finished, else how far it got)
  const resting = s.state === 'idle' && stands ? stands : null;
  const initial = (name.match(/[A-Za-z0-9]/)?.[0] ?? '·').toUpperCase();
  return (
    <div className={`focus-h st-${s.state}`}>
      <span className="fh-id">
        <span className={`dl-tile fh-tile ${TILE_STATE[s.state] ?? ''}`} style={{ ['--sc' as any]: sessionColor(s) }}>
          {/* its own icon, as its row in the list has it; its initial until it has one */}
          {s.icon ? <Icon name={s.icon} size={14} /> : initial}
          <i />
        </span>
        {/* on a touch screen: its name opens the nav (switch to another session in one tap); else it copies the folder */}
        <span className="fh-nw">
          <span
            className={`fh-name${menu ? ' menu-open' : ''}`}
            role="button"
            tabIndex={0}
            aria-haspopup={tablet ? undefined : 'menu'}
            aria-label={tablet ? `${name}: open the session list` : `${name}: its menu`}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), nameAct(e.currentTarget))}
            onClick={(e) => nameAct(e.currentTarget)}
          >
            <span className="fh-nt">{name}</span>
            <span className="fh-card fh-namecard">
              <span className="r"><span className="k">Folder</span><span>{s.cwd || '?'}</span></span>
              {s.project && name !== s.project ? <span className="r"><span className="k">Project</span><span>{s.project}</span></span> : null}
              <span className="r"><span className="k">Session</span><span>{s.id.slice(0, 8)}…</span></span>
              <span className="r hint">click for its menu: rename, colour, copy its folder</span>
            </span>
          </span>
          {/* a phone: what it is doing (and where it stands) under its name, the header's own word being hidden there */}
          <span className={`fh-sub st-${s.state}${resting?.open ? ' open' : ''}`}>{resting ? resting.text : (STATE_LABEL[s.state] ?? s.state)}</span>
        </span>
      </span>
      {menu ? <SessionMenu s={s} x={menu.x} y={menu.y} onClose={() => setMenu(null)} /> : null}
      <span className={`fh-state st-${s.state}`}>
        {STATE_LABEL[s.state] ?? s.state}
        {resting ? (
          <span className={`fh-stand${resting.open ? ' open' : ''}`} title={`Where its work stands: ${resting.text}`}>
            {' · '}
            {resting.text}
          </span>
        ) : null}
        {inBackground ? <span className="fh-bg" title="Commands Claude left running in the background"> · {inBackground}<span className="fh-bgt"> in background</span></span> : null}
      </span>
      {s.ticket || s.issue || followed ? <span className="fh-dv" /> : null}
      {s.ticket ? <TicketCard s={s} /> : s.issue ? <IssueChip s={s} header /> : null}
      {s.ticket ? <TicketSlack ticketKey={s.ticket.key} /> : null}
      <CiHeader sessionId={sessionId} />
      <MailWatchChip sessionId={sessionId} />
      <ProjectSuggest s={s} />
      <span className="spacer" />
      <LiveChip where="header" />
      <SessionMeter s={s} />
      {tablet ? (desktop?.browser ? <BrowserButton sessionId={s.id} /> : null) : <SurfaceSwitch sessionId={s.id} />}
      {guest || tablet ? null : <CompanionButton />}
      {/* a touch screen: its name opens the list, so its menu (rename, flag, end it…) has a button of its own here */}
      {tablet && !guest ? (
        <button className={`dl-btn fh-more${menu ? ' on' : ''}`} aria-haspopup="menu" aria-expanded={!!menu} aria-label={`${name}: its menu (rename, flag, end it)`} title="This session's menu" onClick={(e) => openMenu(e.currentTarget)}>
          <Icon name="Ellipsis" size={15} />
        </button>
      ) : null}
      {/* Jump acts on your PC's terminal: not for a guest, nor on a tablet */}
      {s.state !== 'ended' && !hosted && !guest && !tablet ? <JumpButton sessionId={s.id} short /> : null}
    </div>
  );
}

/** Show or hide the companion pane: another session beside this one (Companion.tsx). */
function CompanionButton() {
  const open = useCompanion((c) => c.open);
  const waiting = useWaiting().length;
  return (
    <button className={`dl-btn comp-toggle${open ? ' on' : ''}`} aria-pressed={open} title={open ? 'Close the companion pane (\\)' : 'Companion: the session you just left, or one waiting on you, beside this one (\\)'} onClick={() => useCompanion.getState().toggle()}>
      <Icon name="PanelRight" size={13} />
      <span className="bt-l"> Companion</span>
      {!open && waiting ? <span className="web-n">{waiting}</span> : null}
    </button>
  );
}

/** Show or hide this session's browser (its tabs stay loaded while hidden). */
function BrowserButton({ sessionId }: { sessionId: string }) {
  const shown = useWeb((w) => !!w.sessions[sessionId]?.shown);
  const n = useWeb((w) => w.sessions[sessionId]?.tabs.length ?? 0);
  return (
    <button
      className={`dl-btn web-toggle${shown ? ' on' : ''}`}
      aria-pressed={shown}
      title={shown ? 'Hide the browser (tabs stay loaded)' : "This session's browser: GitLab, Jira, docs… (links you click open here)"}
      onClick={() => useWeb.getState().setShown(sessionId, !shown)}
    >
      <Icon name="Globe" size={13} /><span className="bt-l"> Browser</span>{n ? <span className="web-n">{n}</span> : null}
    </button>
  );
}

/**
 * What the app keeps an eye on in the sessions, without re-rendering for it:
 * - the desktop app's badge: how many sessions need you;
 * - focus on a session that's visible in the list. When the focused one is dismissed, or ends while you watch it (you
 *   ended it), move on to a live one; with none live, show the empty state instead of a stale scene. An ended session
 *   you click on stays (you went to read it).
 * Each runs when what it looks at changes (the sessions; the focus, or whether its Claude still runs here).
 */
export function watchSessions(): () => void {
  // the focused session's Claude still running here (not a shell beside it: that outlives Claude)
  const runningHere = (st: ReturnType<typeof useBrain.getState>) => !!st.focus && st.terminals.some((t) => t.sessionId === st.focus && t.alive && !isShell(t));
  let watching: { id: string | null; live: boolean; ended: boolean } = { id: null, live: false, ended: false };
  let last: { sessions: unknown; focus: string | null; running: boolean } | null = null;
  const run = (st: ReturnType<typeof useBrain.getState>) => {
    const { sessions, focus } = st;
    const focusRunning = runningHere(st);
    if (last && last.sessions === sessions && last.focus === focus && last.running === focusRunning) return;
    const sessionsChanged = !last || last.sessions !== sessions;
    last = { sessions, focus, running: focusRunning };
    if (sessionsChanged) desktop?.setNeedsYou(Object.values(sessions).reduce((n, s) => n + (s.needsYou || 0), 0));
    const cur = focus ? sessions[focus] : undefined;
    const live = !!cur && cur.state !== 'ended';
    const w = watching;
    watching = w.id !== focus ? { id: focus, live, ended: false } : { id: focus, live, ended: live ? false : w.ended || w.live };
    const visible = sortedSessions(sessions).filter((s) => !isDismissed(s));
    if (focus && !watching.ended && visible.some((s) => s.id === focus)) return;
    // never move off a session running in a terminal here (one just resumed may still look dismissed for a moment)
    if (focus && sessions[focus] && focusRunning) return;
    const next = visible.find((s) => s.id !== focus && s.state !== 'ended')?.id ?? null;
    if (next === focus) return;
    // a session going away doesn't take you out of the Overview or a project: only the focus behind it moves
    useBrain.getState().setFocus(next, { stay: true });
  };
  run(useBrain.getState());
  return useBrain.subscribe(run);
}

export function App() {
  useVoiceAutomation();
  useCiAlerts();
  useTicketSync();
  useToolKeys();
  // Away is on (what needs you goes to your phone): a glow round the window says so
  const inControl = useInControl();
  // Go live: a guest sees the sessions, not your private things (the server keeps those; this keeps the screen tidy)
  const guest = useLive((s) => s.role === 'guest');
  // Cora on the iPad (never in the desktop app)
  const tablet = useTablet();
  const vp = useViewport();
  // two shapes, not three: the slim rail wherever the screen is wide enough for it (either way up), and the nav as a
  // drawer only on a screen too narrow for a rail (a phone held upright)
  const portrait = vp.h > vp.w && vp.w < 640;
  const privateConsole = usePrivate('console');
  const privateInbox = usePrivate('inbox');
  const conn = useBrain((s) => s.conn);
  const ready = useBrain((s) => s.ready);
  // deep freeze: what was open before the PC restarted, offered once Cora is up
  useEffect(() => {
    if (ready) void loadThaw(true);
  }, [ready]);
  const focus = useBrain((s) => s.focus);
  const overview = useBrain((s) => s.overview);
  const projectOpen = useBrain((s) => s.projectOpen);
  const modal = useBrain((s) => s.modal);
  // setting Cora up: the first run shows instead of the app while something required is missing (or on a fresh install)
  const setupState = useSetup((s) => s.state);
  const setupDismissed = useSetup((s) => s.dismissed);
  const setupChecked = useSetup((s) => s.checked);
  useEffect(() => {
    if (conn === 'open' && !useSetup.getState().state) void loadSetup();
  }, [conn]);
  // until we know whether this is a first run, show nothing (not the app, then the setup over it): a few seconds once the
  // server answers, longer while it's still starting (a cold first launch), then the app regardless
  const [setupWaited, setSetupWaited] = useState(false);
  useEffect(() => {
    if (setupWaited) return;
    const t = setTimeout(() => setSetupWaited(true), conn === 'open' ? 4000 : 20_000);
    return () => clearTimeout(t);
  }, [conn, setupWaited]);

  useEffect(() => watchPresence(), []);
  // "Hey Cora": the wake word, when it's on
  useEffect(() => startWake(), []);
  // Cora's colour: the UI's and the app icon's
  const coraColor = useBrain((s) => s.prefs.coraColor);
  useEffect(() => void applyCoraColor(coraColor), [coraColor]);
  const scheme = useBrain((s) => s.prefs.scheme);
  useEffect(() => void applyScheme(scheme), [scheme]);
  useEffect(() => {
    void connect();
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable) return;
      if (e.key === 'g' || e.key === 'G') useBrain.getState().toggleOverview();
      // a session's three views: F its Flux, B its board, W its browser
      const st = useBrain.getState();
      if (st.focus && !st.overview && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'f') surfaceKey(st.focus, 'page');
        else if (k === 'b') surfaceKey(st.focus, 'board');
        else if (k === 'w' && desktop?.browser && useLive.getState().role !== 'guest') useWeb.getState().setShown(st.focus, true);
      }
      // the companion pane: \\ shows or hides it
      if (e.key === '\\' && !e.ctrlKey && !e.metaKey && !e.altKey && useLive.getState().role !== 'guest') useCompanion.getState().toggle();
      if (e.key === 'Escape') (useBrain.getState().toggleOverview(false), useBrain.getState().setInbox(false));
    };
    window.addEventListener('keydown', onKey);
    // The mouse's back/forward buttons would navigate the app itself (a full reload). Cancel that; with the browser
    // on show they step its active tab instead (over a page, the page handles them itself).
    const onMouseUp = (e: MouseEvent) => {
      if (e.button !== 3 && e.button !== 4) return;
      e.preventDefault();
      const focus = useBrain.getState().focus;
      const s = focus ? useWeb.getState().sessions[focus] : undefined;
      if (s?.shown) stepTab(s.active, e.button === 3 ? -1 : 1);
    };
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, []);

  // Desktop app: notifications → focus, tray commands, and "Claude finished" for hosted sessions (the badge count:
  // watchSessions below).
  useEffect(() => {
    if (!desktop) return;
    const offFocus = desktop.onFocusSession((sid) => useBrain.getState().setFocus(sid));
    // the tray: a new session; Lock Cora with no PIN yet (choose one, then it locks)
    const offCmd = desktop.onCommand((c) => (c === 'new-session' ? useBrain.getState().setModal('new-session') : c === 'lock' ? void lockNow() : undefined));
    // links clicked anywhere in the app open in the built-in browser: the session's, or with no session open, Cora's Browser
    const offWeb = desktop.onOpenWeb?.((url) => {
      const st = useBrain.getState();
      if (st.focus && !st.overview) useWeb.getState().open(st.focus, url);
      else openInBrowser(url);
    });
    // a page asking for a new tab (a target=_blank link) or a tab shortcut: it belongs to whichever session owns the page
    // the key in a page's login field: a session's tab, or a Tool in the drawer when 1Password is on there
    const offField = desktop.onOpField?.((m) => onField(m, tabOfPage.has(m.from) || (toolOfPage.has(m.from) && useOp.getState().settings.tools)));
    const offTab = desktop.onWebTab?.(({ from, url, background, key, used, refused }) => {
      // a page asked for something Cora's browser refuses (its location, the camera): said by its address
      if (refused) {
        const rt = useWeb.getState().tabs[tabOfPage.get(from) ?? ''];
        return void (rt && noteRefused(rt.id, rt.url, refused));
      }
      // Esc in a page: its find bar closes (the page still gets the key)
      if (key === 'esc') return void window.dispatchEvent(new CustomEvent('cora:find-esc', { detail: from }));
      // Ctrl+\ in a page (a session's tab, or a Tool in the drawer when it's allowed there): 1Password's menu
      if (key === 'fill') return void ((tabOfPage.has(from) || (toolOfPage.has(from) && useOp.getState().settings.tools)) && openOpMenu(from));
      const w = useWeb.getState();
      const t = w.tabs[tabOfPage.get(from) ?? ''];
      // you're using a session's page (reading it, typing in it): a change that session makes waits behind it
      if (used) return void (t && noteWebInput(t.sessionId));
      if (!t) {
        // a tool's page (Slack): its links open in the session you're looking at (else Cora's Browser); Ctrl+W closes the drawer
        if (!toolOfPage.has(from)) return;
        const focus = useBrain.getState().focus;
        if (url) focus && !useBrain.getState().overview ? w.open(focus, url, { background }) : openInBrowser(url, { background });
        else if (key === 'w') useTools.getState().close();
        else if (key === 'f') openToolFind();
        return;
      }
      // a Playwright tab's page opening one: Playwright's too (signed in as it), so Playwright sees it
      if (url && t.agent) noteOpener(w.openAgent(t.sessionId, url, { after: t.id, background, profile: t.profile }), t.id);
      else if (url) w.newTab(t.sessionId, url, { after: t.id, background });
      else if (key === 't') w.newTab(t.sessionId);
      else if (key === 'w') w.closeTab(t.id);
      else if (key === 'reopen') w.reopen(t.sessionId);
      else if (key && /^n[1-9]$/.test(key)) w.nth(t.sessionId, Number(key[1]));
      else if (key === 'next' || key === 'prev') w.cycle(t.sessionId, key === 'next' ? 1 : -1);
      else if (key === 'l') (document.querySelector(`.web-addr[data-group="${CSS.escape(t.sessionId)}"] input`) as HTMLInputElement | null)?.focus();
      else if (key === 'f') openFind(t.sessionId);
    });
    let prev = useBrain.getState().sessions;
    const unsub = useBrain.subscribe((st) => {
      if (st.sessions === prev) return;
      for (const s of Object.values(st.sessions)) {
        const was = prev[s.id]?.state;
        const hosted = st.terminals.some((t) => t.sessionId === s.id && t.alive);
        if (st.prefs.notifyFinished && hosted && (was === 'working' || was === 'thinking') && s.state === 'idle' && !attentive()) {
          const said = sessionEvents(s.id).findLast((e) => e.kind === 'say' && e.agentId === 'main' && e.text?.trim())?.text?.trim();
          desktop!.notify(`${sessionName(s)} is done`, said ? `Last said: “${said.slice(0, 180)}${said.length > 180 ? '…' : ''}”` : 'Claude finished its turn and is waiting for you.', s.id);
        }
      }
      // a session that ended: the tabs its Playwright had open close (nothing drives them now; they'd keep running);
      // a session that's gone from the list: its own tabs too (nothing shows them)
      const web = useWeb.getState();
      for (const t of Object.values(web.tabs)) {
        if (t.sessionId.startsWith('cora:')) continue;
        const now = st.sessions[t.sessionId];
        const before = prev[t.sessionId];
        if (t.agent ? !!before && before.state !== 'ended' && (!now || now.state === 'ended') : !!before && !now) web.closeTab(t.id);
      }
      prev = st.sessions;
    });
    return () => {
      offFocus();
      offCmd();
      offWeb?.();
      offTab?.();
      offField?.();
      unsub();
    };
  }, []);

  // Auto-open explains Claude creates in the focused session (only new ones, not history on load).
  useEffect(() => {
    const since = Date.now() - 5000;
    const seen = new Set<string>();
    let prev = useBrain.getState().versions;
    return useBrain.subscribe((st) => {
      if (st.versions === prev) return;
      const was = prev;
      prev = st.versions;
      // a session you are not in drew something: it is its page all the same, there when you go to it (its tab says
      // so). Without this the page it had before came back, and the new one showed only after a reload
      for (const sid of Object.keys(st.versions)) {
        if (sid === st.focus || st.versions[sid] === was[sid]) continue;
        const evs = sessionEvents(sid);
        for (let i = evs.length - 1; i >= 0 && i > evs.length - 40; i--) {
          const e = evs[i];
          if (e.ts < since || e.kind !== 'tool' || e.phase !== 'start' || !e.toolUseId) continue;
          const p = explainFrom(e);
          if (!p) continue;
          if (!seen.has(e.toolUseId)) {
            seen.add(e.toolUseId);
            const had = useBrain.getState().pages[sid];
            if (had?.toolUseId !== p.toolUseId && !had?.held) useBrain.getState().setPage(sid, p, false);
          }
          break;
        }
      }
      if (!st.focus || st.versions[st.focus] === was[st.focus]) return;
      const evs = sessionEvents(st.focus);
      for (let i = evs.length - 1; i >= 0 && i > evs.length - 40; i--) {
        const e = evs[i];
        if (e.ts < since || e.kind !== 'tool' || e.phase !== 'start' || !e.toolUseId || seen.has(e.toolUseId)) continue;
        // it asks to show a page it drew (the spotlight tool, panel explain): its Flux comes forward
        if (/__spotlight$/.test(e.tool?.name ?? '') && (e.tool?.input as { panel?: unknown } | undefined)?.panel === 'explain') {
          seen.add(e.toolUseId);
          const now = useBrain.getState();
          const want = String((e.tool?.input as { explain?: unknown }).explain ?? '').trim().toLowerCase();
          const page = now.pages[st.focus];
          if (page && (!want || page.title.trim().toLowerCase() === want) && !useWeb.getState().sessions[st.focus]?.shown) now.setViewer(page);
          continue;
        }
        const p = explainFrom(e);
        if (!p) continue;
        seen.add(e.toolUseId);
        // a title written again is a new version: on screen it replaces the one shown (in place, no focus change),
        // unless you stepped back to an older one; it never opens on its own
        const again = evs.some((x) => x !== e && x.ts <= e.ts && x.kind === 'tool' && x.phase === 'start' && explainFrom(x)?.title.trim().toLowerCase() === p.title.trim().toLowerCase());
        if (again) {
          const v = useBrain.getState().viewer;
          if (v && v.sessionId === p.sessionId && v.title.trim().toLowerCase() === p.title.trim().toLowerCase() && !v.held && v.toolUseId !== p.toolUseId) useBrain.getState().setViewer({ ...p, pinned: v.pinned });
          continue;
        }
        // a beat, so the explain's step lands in the transcript first
        const sid = st.focus;
        setTimeout(() => {
          const now = useBrain.getState();
          // not over the browser (you're looking at something there), nor over the live board when its Spotlight is up
          // (the explain shows there)
          // nor on a phone or tablet while you're on another of the session's tabs: opening it would take you off the
          // transcript you're reading (it's in the Explains tab, and its card is in the transcript)
          const elsewhere = isTablet() && useTabletUi.getState().pane !== 'board';
          // you are on its page: what it draws next is what the page shows (unless you stepped back to an older version)
          const onPage = !!now.viewer && !now.viewer.pinned && !now.viewer.held && now.viewer.sessionId === sid && !useWeb.getState().sessions[sid]?.shown;
          if (now.focus === sid && now.viewer?.toolUseId !== p.toolUseId && (onPage || !useWeb.getState().sessions[sid]?.shown) && !elsewhere) now.setViewer(p);
          // you are on something else of its: it is its page all the same, and its tab says there is something new
          else if (now.viewer?.toolUseId !== p.toolUseId) now.setPage(sid, p, false);
        }, 300);
        if (st.prefs.notifyExplains && !attentive()) desktop?.notify(`${st.sessions[st.focus] ? sessionName(st.sessions[st.focus]) : 'Claude'} wrote an explain`, p.title, st.focus);
        break;
      }
    });
  }, []);

  // the badge count, and focus kept on a session that's there (watchSessions): straight from the store, so the app
  // itself doesn't re-render on every session's update (everything below it would too)
  useEffect(() => watchSessions(), []);
  useEffect(() => watchCompanion(), []);

  useEffect(() => {
    if (focus) void loadSession(focus);
  }, [focus]);

  if (conn === 'unauthorized') {
    // on your PC: its own link; anywhere else: this browser isn't paired yet (each browser is its own device)
    const here = ['127.0.0.1', 'localhost'].includes(location.hostname);
    return here ? (
      <div className="splash">
        <h2>Cora</h2>
        <p>Open the link printed by <code>cora start</code> (it contains your access key).</p>
      </div>
    ) : (
      <div className="splash unpaired">
        <span className="up-orb" />
        <h2>This device isn't paired yet</h2>
        <p>
          Each browser is its own device (Safari and Chrome on the same iPad pair separately). On your PC, open Cora's Settings › Devices › <b>Pair a device</b>, then scan its code here or type the 6 digits.
        </p>
        <a className="btn allow up-go" href="/pair">
          Pair this device
        </a>
      </div>
    );
  }

  if (!setupChecked && !setupWaited) return <BootScreen connected={conn === 'open'} />;

  if (setupState && !setupDismissed && setupFirstRun(setupState))
    return (
      <>
        <SetupView />
        {modal === 'settings' ? <SettingsModal /> : null}
      </>
    );

  return (
    <div className={`app${inControl ? ' cora-in-control' : ''}${guest ? ' guest' : ''}${tablet ? ` tablet${portrait ? ' portrait' : ''}${vp.w < 640 ? ' phone' : ''}` : ''}`}>
      {guest ? <GuestBar /> : null}
      <div className="shell-body">
        {tablet ? (portrait ? null : <TabletRail />) : <SessionRail />}
        {tablet ? <TabletDrawer /> : null}
        <main className="main">
          {/* a tablet held upright has no rail, and only a session's tabs carry the nav's button: without one, it's here */}
          {tablet && portrait && (overview || (projectOpen && !guest) || !focus) ? (
            <button className="tb-ib tb-menu tb-menu-alone" onClick={() => useTabletUi.setState({ drawer: true })} aria-label="Open the nav">
              <Icon name="Menu" size={18} />
            </button>
          ) : null}
          {overview ? (
            <Overview />
          ) : projectOpen && !guest ? (
            <ProjectView id={projectOpen} />
          ) : focus ? (
            <Focus sessionId={focus} />
          ) : !ready ? null : (
            <EmptyMain />
          )}
          {/* the session's browser: beside its view, and kept while the Overview or a project's page is on show (its pages stay loaded) */}
          {!guest && !tablet && focus && desktop?.browser ? (
            <Boundary name="browser">
              <WebPane on={!overview && !projectOpen} sessionId={focus} />
            </Boundary>
          ) : null}
          {/* the sessions' Playwright tabs: their pages, kept at work whatever's on show */}
          {guest || tablet ? null : <AgentPages />}
          {guest ? null : <ToolDrawer />}
          {guest ? null : <IdeHost />}
          {guest ? null : <SlackOutbox />}
          {guest ? null : <MailOutbox />}
          {guest ? null : <VideoPlayer />}
          {guest ? null : <VideoMaker />}
          {guest && privateConsole ? null : <CoraConsole />}
          {guest && privateInbox ? null : <InboxView />}
          {guest ? null : <CoraCommand />}
        </main>
      </div>
      <Toasts />
      {guest ? null : <NetMenu />}
      {guest ? null : <KubeconfigDialog />}
      {guest ? null : <GoneFolderDialog />}
      <OpMenu />
      {guest ? null : <CoraFloat />}
      {/* a session's ask, off its tile in the tablet's rail (the desktop nav mounts its own) */}
      {tablet && !guest ? <AskPeek /> : null}
      <PaletteHost />
      <ExplainAskHost />
      <HttpAuthHost />
      <CertAskHost />
      <FilePeekHost />
      {/* a session flag's why and reminder: always here, over the nav's drawer too (never inside it, so a drawer closing can't take it) */}
      <FlagPop />
      <SessionSwitcher />
      {guest ? null : <LockSetup />}
      {guest ? null : <ThawCard />}
      {guest ? null : <UsageView />}
      <LiveCursors />
      <LivePings />
      <LiveAsks />
      {guest ? null : <ProjectWakes />}
      {guest ? null : modal === 'new-session' ? <NewSessionModal /> : modal === 'history' ? <HistoryModal /> : modal === 'settings' ? <SettingsModal /> : null}
    </div>
  );
}

/** The overview (G): Cora's board. */
function Overview() {
  return (
    <div className="overview">
      <div className="ov-head">
        <UsageStrip />
      </div>
      <div className="ov-body">
        <LiveBoard sessionId={CORA_BOARD} />
      </div>
    </div>
  );
}

/** Context use and output so far for the focused session (from its loaded events). */
/** Context, model and output in one pill: a ring of main's context use; hover for the detail. */
function SessionMeter({ s }: { s: SessionInfo }) {
  const version = useBrain((st) => st.versions[s.id]);
  const u = useMemo(() => {
    let out = 0, ctx = 0, peak = 0, compactions = 0;
    let compactedAt: number | null = null;
    for (const e of sessionEvents(s.id)) {
      if (e.tokens) {
        out += e.tokens.out;
        if (e.agentId === 'main') {
          ctx = e.tokens.in + e.tokens.out;
          peak = Math.max(peak, ctx);
          compactedAt = null;
        }
      }
      if (e.kind === 'compact' && e.agentId === 'main') {
        compactedAt = e.ts;
        compactions++;
      }
    }
    const max = contextMax(s.model, peak);
    return { out, ctx, max, compactions, compactedAt, pct: ctx && compactedAt == null ? ctx / max : null };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.id, version, s.model]);
  const m = prettyModel(s.model);
  const drift = s.totalLines && s.unknownLines ? s.unknownLines / s.totalLines : 0;
  // your plan's usage under the session's: read while you look at the card (every five minutes at most)
  const [hover, setHover] = useState(false);
  useWatchUsage(hover);
  const plan = useAccountUsage((a) => a.u);
  if (!u.out && u.pct == null && !m) return null;
  const pct = u.pct ?? 0;
  // past its nudge: amber, and what each turn rereads (a handover or /compact brings it back)
  const heavy = heavyContext(s, u.ctx, u.compactedAt != null);
  const col = u.pct == null ? 'var(--ink4)' : heavy ? 'var(--think)' : pct < 0.6 ? 'var(--work)' : pct < 0.8 ? 'var(--think)' : 'var(--need)';
  return (
    <span className={`fh-meter clickable${heavy ? ' heavy' : ''}`} role="button" tabIndex={0} aria-label={`Context ${u.pct != null ? `${Math.round(pct * 100)}%` : 'not known yet'}${m ? `, ${m.name}` : ''}. Open usage.`} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)} onFocus={() => setHover(true)} onBlur={() => setHover(false)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), openUsage())} onClick={() => openUsage()}>
      <span className="fh-bar"><i style={{ width: `${Math.min(100, pct * 100)}%`, background: col }} /></span>
      <span>{heavy ?? (u.compactedAt != null ? 'fresh' : u.pct != null ? `${Math.round(pct * 100)}%` : '–')}</span>
      {m ? <span className="fh-model">{m.name}</span> : null}
      {drift > 0.05 ? <span className="fh-flag" /> : null}
      <span className="fh-card">
        <span className="r">
          <span className="k">Context (main)</span>
          <span>{u.compactedAt != null ? `compacted ${ago(u.compactedAt)}` : u.pct != null ? `${tokens(u.ctx)} / ${tokens(u.max)} · ${Math.round(pct * 100)}%` : 'not yet'}</span>
        </span>
        <span className="fh-big"><i style={{ width: `${Math.min(100, pct * 100)}%`, background: col }} /></span>
        {m ? <span className="r"><span className="k">Model</span><span>{m.name}{m.ctx ? ` · ${m.ctx} context` : ''}</span></span> : null}
        <span className="r"><span className="k">Output this session</span><span>{tokens(u.out)} tokens</span></span>
        <span className="r"><span className="k">Compactions</span><span>{u.compactions || 'none'}</span></span>
        {heavy ? <span className="w">{`Its context is ${Math.round(pct * 100)}% (${tokens(u.ctx)}), and every turn reads all of it again. ${NUDGE_ADVICE}`}</span> : null}
        <button className="au-sec" onClick={(e) => (e.stopPropagation(), openUsage())}>
          <span className="k">
            Your plan<span>All usage ›</span>
          </span>
          <PlanUsage u={plan} compact />
        </button>
        {drift > 0.05 ? (
          <span className="w">
            ⚠ {Math.round(drift * 100)}% of transcript lines weren't recognised: Claude Code's transcript format may have changed, so the board and transcript may miss some steps.
          </span>
        ) : null}
      </span>
    </span>
  );
}
