import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { LiveChip } from './Live';
import { useComposer } from '../state/composer';
import { rowStanding, useStandings, useWatchStandings } from '../state/standing';
import { SessionsMute } from './ReadAloudToggle';
import { ProjectsSection } from './Projects';
import { orderMembers } from '../state/projects';
import { AskPeek } from './AskPeek';
import { projectMembers, useProjects } from '../state/projects';
import { GuestCard } from './Live';
import { useLive, usePrivate } from '../state/live';
import { useCoraLinks } from '../lib/coraLinks';
import { desktop } from '../lib/desktop';
import type { SessionInfo } from '@cora/shared';
import { useBrain } from '../state/store';
import { isDismissed, sessionColor } from '../lib/format';
import { folderLabel, rowState } from '../lib/navRow';
import { ticketLabel } from '../lib/ticket';
import { SessionMenu, clearEnded, removeSession } from './SessionMenu';
import { WaitingQueue } from './WaitingQueue';
import { Icon } from './Icon';
import { RecapPeek } from './Recap';
import { IssueChip } from './IssuePicker';
import { JiraChip } from './JiraChip';
import { GROUPS, dropOrder, inList, sameGroup, saveOrder, sortedSessions } from '../lib/sessionOrder';
import { spawnTree, spawnedLine } from '../lib/spawnedNav';
import { askEnd, openPalette } from './Palette';
import { CiGlyph } from './CiStrip';
import { ToolsDock } from './Tools';
import { securityLevel } from '@cora/shared';
import { useSecurity } from '../state/security';
import { NetControl } from './VpnControl';
import { AttentionEdge, attnData, useAttentionEdges } from './AttentionEdges';
import { openSettings } from './SettingsModal';
import { lockNow } from '../state/lock';
import { CoraEye } from './CoraEye';
import { InboxRow } from './Inbox';
import { useOrch } from '../state/orchestrator';
import { useVoice } from '../lib/voice';
import { oops } from '../state/oops';
import { NAV_DEFAULT, NAV_RESIZED, applyNavWidth, navWidthNow, saveNavWidth } from '../lib/navWidth';
import { FlagCount, FlagMark } from './SessionFlag';
import { flaggedCount } from '../lib/sessionFlag';
import './nav.css';

export { sortedSessions };

/** Dragging a session to a new place in its group. */
type Drag = { id: string; over?: { id: string; below: boolean } };

function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}


/**
 * One session: a fixed-height row of fixed slots. Its swatch
 * (its colour, its own icon; a ring when Cora started it), its name, a word for its state only when something is
 * happening; under them its ticket in a column of its own, its folder, and its pipeline when it's running or failed.
 */
function Entry({ s, onMenu, drag, setDrag, project }: { s: SessionInfo; onMenu(e: React.MouseEvent, s: SessionInfo): void; drag: Drag | null; setDrag(d: Drag | null): void; /** shown in a project: dragging reorders its sessions (the project's own order) */ project?: { id: string; members: string[] } }) {
  const focus = useBrain((st) => st.focus);
  const setFocus = useBrain((st) => st.setFocus);
  // started by Cora on a ticket assigned to you: a ring in Cora's colour
  const fromJira = useOrch((st) => st.status?.jiraStarted?.find((r) => r.sessionId === s.id)?.key);
  // Cora and it talking (either way, open or not): a glow in Cora's colour on its row
  const reached = useCoraLinks((st) => !!st.links[s.id]);
  // in a project every row has its place (the project's own order, ended ones too: they stay among the rest); loose,
  // ended ones are history, newest first
  const movable = !!project || s.state !== 'ended';
  // selected from anywhere (a launch, a toast, the overview): bring it into view in the rail
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (focus === s.id) ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [focus, s.id]);
  const hint = drag?.over?.id === s.id && drag.id !== s.id ? (drag.over.below ? ' drop-below' : ' drop-above') : '';
  const ended = s.state === 'ended';
  // its Claude Code still open in Cora (it said it ended, and hasn't quit yet): ending it comes before taking it off
  const hosted = useBrain((st) => st.terminals.some((t) => t.sessionId === s.id && t.alive));
  // it hasn't started: Claude Code asks whether to trust its folder (answered in the composer's card)
  const asksTrust = useBrain((st) => st.terminals.some((t) => t.sessionId === s.id && t.alive && !!t.asksTrust));
  const name = ticketLabel(s).text;
  const st = asksTrust || s.state === 'needs-you' ? ' need' : s.state === 'working' || s.state === 'thinking' ? ' work' : s.state === 'idle' ? ' idle' : ' done';
  // finished while you were elsewhere (until you open it), and being read aloud now
  const fresh = useBrain((b) => !!b.unseen[s.id]) && s.state === 'idle';
  const speaking = useVoice((v) => v.reading?.sessionId === s.id);
  // what it's up to, in a word (and for how long), only when something is happening
  const waitingSince = useBrain((b) => b.pending.find((p) => p.sessionId === s.id)?.createdAt);
  const now = useNow(10_000);
  const state = rowState(s, { now, fresh, speaking, asksTrust, ...(waitingSince ? { waitingSince } : {}) });
  const folder = folderLabel(s.cwd, s.wd);
  const git = useStandings((x) => x.of[s.id]);
  const stands = useMemo(() => rowStanding(git), [git]);
  // something written to it and not sent (not said of the one you are in: its box shows it)
  // both read every render: a hook behind `&&` ran only once there was a draft, which changed the row's hooks and broke the app
  const hasDraft = useComposer((c) => !!c.drafts[s.id]);
  const elsewhere = useBrain((b) => b.focus !== s.id);
  const drafted = hasDraft && elsewhere;
  // resting on it a moment: its latest recap, beside the nav
  const [peek, setPeek] = useState(false);
  const peekTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unpeek = () => (peekTimer.current && clearTimeout(peekTimer.current), (peekTimer.current = null), setPeek(false));
  useEffect(() => unpeek, []);

  return (
    <>
      {peek && s.recap && ref.current ? <RecapPeek sessionId={s.id} row={ref.current} /> : null}
      <button
        ref={ref}
        data-ping={`ses:${s.id}`}
        // wanting you (needs you, or finished since you looked): counted by the rail's chips when it's out of sight
        {...attnData(st === ' need' ? 1 : 0, fresh ? 1 : 0)}
        className={`ses${st}${fresh ? ' fresh' : ''}${speaking ? ' speaking' : ''}${focus === s.id ? ' on' : ''}${fromJira ? ' cora' : ''}${isDismissed(s) ? ' dismissed' : ''}${s.compacting && !ended ? ' compacting' : ''}${drag?.id === s.id ? ' dragging' : ''}${reached ? ' reached' : ''}${hint}`}
        style={{ ['--sc' as any]: sessionColor(s) }}
        onClick={() => (unpeek(), setFocus(s.id))}
        onContextMenu={(e) => (unpeek(), onMenu(e, s))}
        onMouseEnter={() => s.recap && !drag && (peekTimer.current = setTimeout(() => setPeek(true), 550))}
        onMouseLeave={unpeek}
        draggable={movable}
        onDragStart={(e) => {
          unpeek();
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', s.id);
          setDrag({ id: s.id });
        }}
        onDragEnd={() => setDrag(null)}
        onDragOver={(e) => {
          const from = drag && useBrain.getState().sessions[drag.id];
          if (!from || !movable || !(project ? project.members.includes(from.id) : sameGroup(from, s))) return;
          e.preventDefault();
          const r = e.currentTarget.getBoundingClientRect();
          const below = e.clientY > r.top + r.height / 2;
          if (drag.over?.id !== s.id || drag.over.below !== below) setDrag({ id: drag.id, over: { id: s.id, below } });
        }}
        onDrop={(e) => {
          e.preventDefault();
          if (drag?.over && drag.id !== drag.over.id) {
            if (project) {
              const ids = project.members.filter((x) => x !== drag.id);
              ids.splice(ids.indexOf(drag.over.id) + (drag.over.below ? 1 : 0), 0, drag.id);
              void orderMembers(project.id, ids);
            } else void saveOrder(dropOrder(useBrain.getState().sessions, drag.id, drag.over.id, drag.over.below));
          }
          setDrag(null);
        }}
      >
        {/* its swatch: its colour, holding its own icon (a plain square of its colour until it has one) */}
        <span className="ses-tile">
          {s.icon ? <Icon name={s.icon} size={15} /> : <i className="ses-core" />}
          {drafted ? (
            <span className="draft-mark" title="Something written here and not sent">
              <Icon name="Pencil" size={8} />
            </span>
          ) : null}
        </span>
        <span className="ses-nm">{name}</span>
        {state ? (
          <span className={`ses-word ${state.cls}`}>
            {state.word}
            {state.time ? <small>{state.time}</small> : null}
          </span>
        ) : null}
        {/* its ticket (a column of its own: keys line up), its folder, and its pipeline when it's worth a look */}
        <span className="ses-l2">
          {s.ticket || s.issue ? (
            <span className="ses-tk">{s.ticket ? <JiraChip jref={{ key: s.ticket.key, ...(s.ticket.site ? { site: s.ticket.site } : {}) }} sessionId={s.id} bare /> : <IssueChip s={s} />}</span>
          ) : null}
          <span className="ses-dir" title={folder.title}>
            {folder.text}
          </span>
          {/* where its work stands in git, while it rests: what is not finished, else how far it got */}
          {stands && !state ? (
            <span className={`ses-st${stands.open ? ' open' : ''}`} title={`Where its work stands: ${stands.text}`}>
              {stands.text}
            </span>
          ) : null}
          <span className="ses-ci">
            <CiGlyph sessionId={s.id} quiet />
          </span>
          {/* flagged to come back to: its bookmark (a slot of its own, so nothing slides) */}
          {isDismissed(s) ? null : <FlagMark id={s.id} flag={s.flag} now={now} />}
        </span>
        {/* ended: off the list; live: end it (after asking how, since that depends on where it runs) */}
        {!isDismissed(s) ? (
          <span
            className="ses-x"
            role="button"
            title={ended && !hosted ? 'Remove from the list (it comes back if it has new activity)' : 'End this session…'}
            onClick={(e) => {
              e.stopPropagation();
              if (ended && !hosted) void removeSession(s.id).then((err) => err && oops("Couldn't take it off the list", err));
              // asked of the confirm Cora always has open to her (PaletteHost), never one inside this row: in the tablet's
              // drawer, a row's dialog sat under the drawer's dim, and went when the drawer closed
              else askEnd(s.id);
            }}
          >
            <Icon name="X" size={11} />
          </span>
        ) : null}
      </button>
    </>
  );
}

/**
 * The nav's right edge: drag it to make the nav wider or narrower (240 to 440px), double-click for 300 again. While
 * you drag, terminals keep their size; they fit the new space once, when you let go.
 */
function NavEdge() {
  const done = (w: number) => {
    delete document.documentElement.dataset.navDrag;
    saveNavWidth(w);
    window.dispatchEvent(new Event(NAV_RESIZED));
  };
  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    const w0 = navWidthNow();
    document.documentElement.dataset.navDrag = '1';
    const move = (ev: PointerEvent) => applyNavWidth(w0 + ev.clientX - x0);
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      done(navWidthNow());
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };
  return (
    <div
      className="nav-edge"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize the sidebar"
      title="Drag to resize · double-click for the default"
      onPointerDown={down}
      onDoubleClick={() => (applyNavWidth(NAV_DEFAULT), done(NAV_DEFAULT))}
    />
  );
}

/**
 * What a session started (a test harness's sessions, a tool's), under its row: folded to one quiet line (how many, and
 * why), open on a click to their own rows, set in. They leave once they've ended and their folder is cleaned up.
 */
export function SpawnedRows({ creator, kids, open, onToggle, entry }: { creator: string; kids: SessionInfo[]; open: boolean; onToggle(): void; entry(s: SessionInfo): React.ReactNode }) {
  const line = spawnedLine(kids);
  const need = kids.some((s) => s.state === 'needs-you');
  return (
    <div className={`ses-spawn${open ? ' open' : ''}`} data-spawned-by={creator}>
      <button className={`ses-sub${need ? ' need' : ''}`} onClick={onToggle} title={open ? 'Fold them away' : `Show what it started${line.why ? `: ${line.why}` : ''}`}>
        <Icon name="ChevronDown" size={11} className="ses-chev" />
        <span className="ses-sub-n">{line.count}</span>
        {line.why ? <span className="ses-sub-why">{line.why}</span> : null}
      </button>
      {open ? <div className="ses-kids">{kids.map(entry)}</div> : null}
    </div>
  );
}

/** Folded groups (Idle, Ended), remembered. */
function useFolded(): [Record<string, boolean>, (g: string) => void] {
  const [f, setF] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem('cora.rail.folded') ?? '{"ended":true}') as Record<string, boolean>;
    } catch {
      return { ended: true };
    }
  });
  const toggle = (g: string) =>
    setF((cur) => {
      const next = { ...cur, [g]: !cur[g] };
      try {
        localStorage.setItem('cora.rail.folded', JSON.stringify(next));
      } catch {}
      return next;
    });
  return [f, toggle];
}

export function SessionRail() {
  const sessions = useBrain((s) => s.sessions);
  // where each session's work stands in git, for its row (yours only: a guest is not told)
  useWatchStandings(useLive((l) => l.role !== 'guest'));
  const ready = useBrain((s) => s.ready);
  const unseen = useBrain((s) => s.unseen);
  // back at the window on a session that finished while you were away: it's seen
  useEffect(() => {
    const back = () => document.visibilityState === 'visible' && document.hasFocus() && useBrain.getState().markSeen(useBrain.getState().focus);
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    return () => (window.removeEventListener('focus', back), document.removeEventListener('visibilitychange', back));
  }, []);
  const now = useNow(5000);
  const [menu, setMenu] = useState<{ s: SessionInfo; x: number; y: number } | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [folded, toggleFold] = useFolded();
  const focus = useBrain((s) => s.focus);
  // what wants you, scrolled out of sight: a chip on the list's edge
  const scroller = useRef<HTMLDivElement>(null);
  const edges = useAttentionEdges(scroller);
  // what's live, and what ended in the last few hours; removed ones and older ones are in Resume
  // a project's members show under it, not again in the groups below; an archived project's are hidden with it
  const members = useProjects((p) => p.projects);
  const inProject = useMemo(() => projectMembers(members), [members]);
  const listed = sortedSessions(sessions).filter((s) => inList(s, now, focus));
  // the sessions another one started: under their creator (folded), or in a folded group of their own
  const spawn = spawnTree(listed, inProject);
  const list = listed.filter((s) => !inProject.has(s.id) && !spawn.ids.has(s.id));
  const setModal = useBrain((s) => s.setModal);
  const guest = useLive((s) => s.role === 'guest');
  const privateConsole = usePrivate('console');
  const privateInbox = usePrivate('inbox');
  const onMenu = (e: React.MouseEvent, s: SessionInfo) => {
    e.preventDefault();
    if (guest) return;
    setMenu({ s, x: e.clientX, y: e.clientY });
  };
  // a session's row, and under it what it spawned: one folded sub-row, open on a click
  const row = (s: SessionInfo, project?: { id: string; members: string[] }) => {
    const kids = spawn.under.get(s.id);
    return (
      <Fragment key={s.id}>
        <Entry s={s} onMenu={onMenu} drag={drag} setDrag={setDrag} project={project} />
        {kids ? <SpawnedRows creator={s.id} kids={kids} open={!!folded[`spawn:${s.id}`]} onToggle={() => toggleFold(`spawn:${s.id}`)} entry={(k) => <Entry key={k.id} s={k} onMenu={onMenu} drag={drag} setDrag={setDrag} />} /> : null}
      </Fragment>
    );
  };
  return (
    <nav className="rail">
      {guest ? null : <NavEdge />}
      {/* a session that needs your answer while you're elsewhere: its card, off its row */}
      {guest ? null : <AskPeek />}
      {guest && privateConsole ? <GuestCard /> : <CoraEye />}
      <BoardRow />
      {guest && privateInbox ? (
        <div className="inbox-row priv" title="Private">
          <Icon name="Inbox" size={14} />
          <b>Inbox</b>
          <i className="priv-tag">PRIVATE</i>
        </div>
      ) : (
        <InboxRow />
      )}
      {/* the sessions' section, as Tools has it: its heading with Resume and Search beside it, and the one big button,
          New session (the main thing you do here) */}
      <div className="rail-sessions">
        <div className="rt-h ses-head">
          <span>Sessions</span>
          <span className="rt-hb">
            <SessionsMute />
            <button className="rt-add" onClick={() => setModal('history')} title="Resume or fork any session on disk" aria-label="Resume or fork any session on disk">
              <Icon name="History" size={12} />
            </button>
            <button className="rt-add" onClick={() => openPalette(true)} title="Go to anything: sessions, folders, transcripts, commands (Ctrl+K)" aria-label="Go to anything: sessions, folders, transcripts, commands">
              <Icon name="Search" size={12} />
            </button>
          </span>
        </div>
        {guest ? null : (
          <button className="btn allow ses-new" onClick={() => setModal('new-session')} title="Start a new Claude Code session">
            <Icon name="Plus" size={14} /> New session
          </button>
        )}
      </div>
      <div className="rail-scroll" ref={scroller}>
      <AttentionEdge root={scroller} dir="up" side={edges.up} />
      {/* the sessions whose turn is over, the longest wait first: what each asked, and Yes */}
      {guest ? null : <WaitingQueue title />}
      {guest ? null : <ProjectsSection entry={(s, pj) => row(s, pj)} dragging={drag?.id ?? null} onDropped={() => setDrag(null)} />}
      {GROUPS.map((g) => {
        const all = list.filter((s) => g.states.includes(s.state));
        if (!all.length) return null;
        const foldable = g.title !== 'working';
        const closed = foldable && !!folded[g.title];
        const needing = all.filter((s) => s.state === 'needs-you');
        const freshOnes = all.filter((s) => s.state === 'idle' && unseen[s.id]);
        return (
          <section key={g.title} className="ses-group">
            <div className={`ses-h${foldable ? ' fold' : ''}${closed ? ' closed' : ''}`} {...attnData(closed ? needing.length : 0, closed ? freshOnes.length : 0)} onClick={foldable ? () => toggleFold(g.title) : undefined}>
              {foldable ? <Icon name="ChevronDown" size={11} className="ses-chev" /> : null}
              <span>{g.title}</span>
              <span className="ses-n">{all.length}</span>
              <span className="ses-rule" />
              {needing.length ? (
                <button className="ses-need" title="Waiting for you: show the first one" onClick={(e) => (e.stopPropagation(), useBrain.getState().setFocus(needing[0].id))}>
                  {needing.length}
                </button>
              ) : null}
              {freshOnes.length ? (
                <button className="ses-fresh" title="Finished since you looked: show the newest" onClick={(e) => (e.stopPropagation(), useBrain.getState().setFocus([...freshOnes].sort((a, b) => unseen[b.id] - unseen[a.id])[0].id))}>
                  {freshOnes.length}
                </button>
              ) : null}
              {closed && flaggedCount(all) ? <FlagCount n={flaggedCount(all)} /> : null}
              {g.title === 'ended' ? (
                <button className="ses-clear" onClick={(e) => (e.stopPropagation(), void clearEnded())} title="Take the ended sessions off the list (Resume still has them)">
                  clear
                </button>
              ) : null}
            </div>
            {closed ? null : all.map((s) => row(s))}
          </section>
        );
      })}
      {/* spawned by a session the nav doesn't show (or by one unknown): folded, apart */}
      {spawn.loose.length ? (
        <section className="ses-group">
          <div className={`ses-h fold${folded['spawned-open'] ? '' : ' closed'}`} onClick={() => toggleFold('spawned-open')} title="Sessions other sessions started (a test harness's, a tool's)">
            <Icon name="ChevronDown" size={11} className="ses-chev" />
            <span>spawned</span>
            <span className="ses-n">{spawn.loose.length}</span>
            <span className="ses-rule" />
          </div>
          {folded['spawned-open'] ? spawn.loose.map((s) => <Entry key={s.id} s={s} onMenu={onMenu} drag={drag} setDrag={setDrag} />) : null}
        </section>
      ) : null}
      {!list.length && !inProject.size && !spawn.loose.length && ready ? <div className="empty">Nothing open. Start a new session, or pick up an earlier one from Resume.</div> : null}
      <AttentionEdge root={scroller} dir="down" side={edges.down} />
      </div>
      {guest ? null : <ToolsDock />}
      {guest ? null : <RailFooter />}
      {menu ? <SessionMenu s={sessions[menu.s.id] ?? menu.s} x={menu.x} y={menu.y} onClose={() => setMenu(null)} /> : null}
    </nav>
  );
}

/** Cora's board (the Overview), with Cora's other things at the top of the nav: between its card and the Inbox (the foot). */
function BoardRow() {
  const overview = useBrain((s) => s.overview);
  return (
    <button data-ping="nav:board" className={`inbox-row board-row${overview ? ' on' : ''}`} onClick={() => useBrain.getState().toggleOverview()} title="Cora's board: your sessions, their worktrees, what needs you (G)">
      <Icon name="LayoutDashboard" size={14} />
      <b>Cora's board</b>
      <kbd>G</kbd>
    </button>
  );
}

/**
 * The nav's foot: a quiet line. It says what's wrong in words when something is (the connection, a new version to
 * restart into, security updates), else nothing; Settings and Lock as two icons on the right.
 */
function RailFooter() {
  const conn = useBrain((s) => s.conn);
  // brief reconnects (a server restart, sleep/wake) shouldn't flash a warning
  const [down, setDown] = useState(false);
  const isOpen = conn === 'open'; // retries flip closed/connecting; only open vs not matters for the delay
  useEffect(() => {
    if (isOpen) return setDown(false);
    const t = setTimeout(() => setDown(true), 2000);
    return () => clearTimeout(t);
  }, [isOpen]);
  const update = useUpdateReady();
  const level = useSecurity((s) => securityLevel(s.report));
  // the one thing worth saying, most urgent first
  const say =
    down && conn !== 'open' ? (
      <span className={`rf-say ${conn === 'unauthorized' ? 'bad' : 'warn'}`} title={conn === 'unauthorized' ? 'Not signed in: open the link printed by cora start' : conn === 'connecting' ? 'Connecting to the Cora server' : 'Lost the connection to the Cora server; retrying'}>
        <i />
        {conn === 'unauthorized' ? 'Signed out' : 'Reconnecting…'}
      </span>
    ) : update ? (
      <button className="rf-say cora" onClick={() => desktop?.restartApp?.()} title="Cora restarts on the new version; your sessions keep running">
        <i />
        Restart to update <small>v{update}</small>
      </button>
    ) : null;
  // security updates: a pip on Settings (it opens on them), not words on the line
  const security = level === 'high' ? 'Security updates needed' : level ? 'Security updates available' : null;
  return (
    <div className="rail-foot rf-line">
      {say}
      <span className="rf-icons">
        <NetControl className="rf-ib" name />
        <button
          className="rf-ib"
          title={security ? `Settings · ${security}` : 'Settings'}
          aria-label={security ? `Settings: ${security}` : 'Settings'}
          onClick={() => (security ? openSettings('security') : useBrain.getState().setModal('settings'))}
        >
          <Icon name="Settings" size={15} />
          {security ? <span className={`rf-pip ${level === 'high' ? 'bad' : 'warn'}`} /> : null}
        </button>
        <LiveChip where="nav" className="rf-ib" />
        <button className="rf-ib" title="Lock Cora (Ctrl+Alt+L)" aria-label="Lock Cora" onClick={() => void lockNow()}>
          <Icon name="Lock" size={15} />
        </button>
      </span>
    </div>
  );
}

/** Installed Cora: a new version is downloaded (its version), restarting installs it (sessions keep running). */
function useUpdateReady(): string | null {
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    void desktop?.updateReady?.().then(setVersion);
    return desktop?.onUpdate?.(setVersion);
  }, []);
  return version;
}

