import { useEffect, useMemo, useState } from 'react';
import { newIn } from './Projects';
import { LiveChip } from './Live';
import { NetControl } from './VpnControl';
import { useComposer } from '../state/composer';
import { unreadCounts, type SessionInfo } from '@cora/shared';
import { useBrain } from '../state/store';
import { useOrch, setConsoleOpen, useCoraState } from '../state/orchestrator';
import { CoraMark } from './CoraEye';
import { setInboxOpen, useInbox } from '../state/inbox';
import { useProjects } from '../state/projects';
import { useTools } from '../state/tools';
import { NOTES_ID, notesUnseen, useNotes } from '../state/notes';
import { LIBRARY_ID } from '../state/library';
import { WHITEBOARD_ID, boardsUnseen, useBoards } from '../state/boards';
import { SECRETS_ID, useSecrets } from '../state/secrets';
import { sessionColor } from '../lib/format';
import { folderLabel, rowState } from '../lib/navRow';
import { ticketLabel } from '../lib/ticket';
import { inList, sortedSessions } from '../lib/sessionOrder';
import { tintOf, toolEntries, type ToolDef } from '../lib/tools';
import { openTool } from './Tools';
import { openPalette } from './Palette';
import { SessionMenu } from './SessionMenu';
import { WaitingQueue, useWaiting } from './WaitingQueue';
import { rowStanding, useStandings, useWatchStandings } from '../state/standing';
import { useLive } from '../state/live';
import { Icon } from './Icon';
import './mobileNav.css';

/**
 * The nav on a phone or tablet (the drawer: ☰, a swipe in from the left edge, or a tap on the session's name). Made
 * for a thumb, not the desktop's nav squeezed: Cora, her board and the Inbox as three big buttons; what needs you on
 * top; then each project with its sessions as full-width rows (name, what it's doing, its folder), folded as you
 * leave them; the rest after. At the foot, New session and the tools as a grid of named tiles.
 */
export function MobileNav() {
  const sessions = useBrain((s) => s.sessions);
  const focus = useBrain((s) => s.focus);
  const overview = useBrain((s) => s.overview);
  const inboxOn = useBrain((s) => s.inbox);
  const projectOpen = useBrain((s) => s.projectOpen);
  const unseen = useBrain((s) => s.unseen);
  const projects = useProjects((p) => p.projects);
  const coraOn = useOrch((o) => o.open);
  const coraEnabled = useOrch((o) => !!o.status?.enabled);
  const inboxUnread = useInbox((s) => Object.values(unreadCounts(s.items)).reduce((a, n) => a + (n ?? 0), 0));
  const now = useNow(10_000);
  const [folded, toggle] = useFolded();
  const [menu, setMenu] = useState<{ s: SessionInfo; x: number; y: number } | null>(null);

  const live = useMemo(() => projects.filter((p) => !p.archivedAt), [projects]);
  const listed = useMemo(() => sortedSessions(sessions).filter((s) => inList(s, now, focus) && !s.spawnedBy), [sessions, now, focus]);
  const groups = useMemo(() => {
    const inProject = new Set(live.flatMap((p) => p.sessions));
    const ofProject = live.map((p) => ({ p, list: p.sessions.map((id) => sessions[id]).filter((s): s is SessionInfo => !!s && (s.state !== 'ended' || s.id === focus)) }));
    const rest = listed.filter((s) => !inProject.has(s.id));
    return { ofProject, active: rest.filter((s) => s.state !== 'ended'), ended: rest.filter((s) => s.state === 'ended') };
  }, [live, sessions, listed, focus]);
  const waiting = useWaiting();
  const guest = useLive((l) => l.role === 'guest');
  useWatchStandings(useLive((l) => l.role !== 'guest'));
  const needing = useMemo(() => Object.values(sessions).filter((s) => s.state === 'needs-you'), [sessions]);

  const row = (s: SessionInfo, o: { inNeeds?: boolean } = {}) => (
    <MobileRow key={`${o.inNeeds ? 'n:' : ''}${s.id}`} s={s} on={focus === s.id && !overview && !projectOpen && !inboxOn} fresh={!!unseen[s.id] && s.state === 'idle'} now={now} onMenu={(x, y) => setMenu({ s, x, y })} />
  );

  const coraState = useCoraState();
  return (
    <nav className="mnav">
      <div className="mn-top">
        {coraEnabled ? (
          <button className={`mn-big${coraOn ? ' on' : ''}`} onClick={() => setConsoleOpen(!coraOn)}>
            <span className="mn-orb">
              <CoraMark state={coraState} size={26} live />
            </span>
            <span>Cora</span>
          </button>
        ) : null}
        <button className={`mn-big${overview ? ' on' : ''}`} onClick={() => useBrain.getState().toggleOverview()}>
          <Icon name="LayoutDashboard" size={20} />
          <span>Board</span>
        </button>
        <button className={`mn-big${inboxOn ? ' on' : ''}`} onClick={() => setInboxOpen(!inboxOn)}>
          <Icon name="Inbox" size={20} />
          <span>Inbox</span>
          {inboxUnread ? <b className="mn-count">{inboxUnread > 99 ? '99+' : inboxUnread}</b> : null}
        </button>
        <button className="mn-big" onClick={() => openPalette(true)}>
          <Icon name="Search" size={20} />
          <span>Find</span>
        </button>
      </div>

      <div className="mn-scroll">
        {needing.length ? (
          <section className="mn-sec mn-needs">
            <div className="mn-h">
              <span className="mn-ht">Needs you</span>
              <span className="mn-n">{needing.length}</span>
            </div>
            {needing.map((s) => row(s, { inNeeds: true }))}
          </section>
        ) : null}

        {waiting.length ? (
          <section className="mn-sec">
            <div className="mn-h">
              <span className="mn-ht">Waiting on you</span>
              <span className="mn-n">{waiting.length}</span>
            </div>
            <WaitingQueue />
          </section>
        ) : null}
        {groups.ofProject.map(({ p, list }) => {
          const key = `p:${p.id}`;
          const closed = !!folded[key];
          const busy = list.filter((s) => s.state === 'working' || s.state === 'thinking').length;
          const need = list.filter((s) => s.state === 'needs-you').length;
          return (
            <section key={p.id} className="mn-sec" style={{ ['--pc' as any]: p.color }}>
              <div className={`mn-h mn-ph${projectOpen === p.id ? ' on' : ''}`}>
                <button className="mn-fold" onClick={() => toggle(key)} aria-expanded={!closed} aria-label={closed ? `Show ${p.name}'s sessions` : `Fold ${p.name}`}>
                  <Icon name="ChevronDown" size={16} className={`mn-chev${closed ? ' closed' : ''}`} />
                  <span className="mn-psq" />
                  <span className="mn-ht">{p.name}</span>
                  <span className="mn-n">{list.length}</span>
                  {need ? <span className="mn-pill need">{need} need you</span> : busy ? <span className="mn-pill work">{busy} working</span> : null}
                </button>
                {guest ? null : (
                  <button className="mn-open" onClick={() => newIn(p.id)} aria-label={`New session in ${p.name}`} title="Start a new session in this project">
                    <Icon name="Plus" size={18} />
                  </button>
                )}
                <button className="mn-open" onClick={() => useBrain.getState().openProject(p.id)} aria-label={`Open ${p.name}`}>
                  <Icon name="ChevronRight" size={18} />
                </button>
              </div>
              {closed ? null : list.map((s) => row(s))}
            </section>
          );
        })}

        {groups.active.length ? (
          <section className="mn-sec">
            <div className="mn-h">
              <span className="mn-ht">{groups.ofProject.length ? 'Other sessions' : 'Sessions'}</span>
              <span className="mn-n">{groups.active.length}</span>
            </div>
            {groups.active.map((s) => row(s))}
          </section>
        ) : null}

        {groups.ended.length ? (
          <section className="mn-sec">
            <button className="mn-h mn-fold mn-endh" onClick={() => toggle('ended')} aria-expanded={!folded.ended}>
              <Icon name="ChevronDown" size={16} className={`mn-chev${folded.ended ? ' closed' : ''}`} />
              <span className="mn-ht">Ended</span>
              <span className="mn-n">{groups.ended.length}</span>
            </button>
            {folded.ended ? null : groups.ended.map((s) => row(s))}
          </section>
        ) : null}
      </div>

      <div className="mn-foot">
        <MobileTools />
        <div className="mn-line">
          <button className="btn allow mn-new" onClick={() => useBrain.getState().setModal('new-session')}>
            <Icon name="Plus" size={16} /> New session
          </button>
          <button className="mn-link" onClick={() => useBrain.getState().setModal('history')} aria-label="Resume a session" title="Resume">
            <Icon name="History" size={18} />
          </button>
          <NetControl className="mn-link" size={18} />
          <button className="mn-link" onClick={() => useBrain.getState().setModal('settings')} aria-label="Settings" title="Settings">
            <Icon name="Settings" size={18} />
          </button>
          <LiveChip where="nav" className="mn-link" />
        </div>
      </div>
      {menu ? <SessionMenu s={sessions[menu.s.id] ?? menu.s} x={menu.x} y={menu.y} onClose={() => setMenu(null)} /> : null}
    </nav>
  );
}

/** A session, a thumb's height: its tile, its name, what it's doing (and for how long), its folder. Long-press: its menu. */
function MobileRow({ s, on, fresh, now, onMenu }: { s: SessionInfo; on: boolean; fresh: boolean; now: number; onMenu(x: number, y: number): void }) {
  const asksTrust = useBrain((st) => st.terminals.some((t) => t.sessionId === s.id && t.alive && !!t.asksTrust));
  const waitingSince = useBrain((b) => b.pending.find((p) => p.sessionId === s.id)?.createdAt);
  const state = rowState(s, { now, fresh, speaking: false, asksTrust, ...(waitingSince ? { waitingSince } : {}) });
  const name = ticketLabel(s).text;
  const folder = folderLabel(s.cwd, s.wd);
  const git = useStandings((x) => x.of[s.id]);
  const stands = useMemo(() => rowStanding(git), [git]);
  // something written to it and not sent (not said of the one you are in: its box shows it)
  const drafted = useComposer((c) => !!c.drafts[s.id]) && !on;
  const st = asksTrust || s.state === 'needs-you' ? ' need' : s.state === 'working' || s.state === 'thinking' ? ' work' : s.state === 'ended' ? ' done' : '';
  const press = useLongPress((x, y) => onMenu(x, y));
  return (
    <button
      data-ping={`ses:${s.id}`}
      className={`mn-row${st}${on ? ' on' : ''}${fresh ? ' fresh' : ''}`}
      style={{ ['--sc' as any]: sessionColor(s) }}
      {...press.handlers}
      onClick={() => !press.fired() && useBrain.getState().setFocus(s.id)}
    >
      <span className="mn-tile">
        {s.icon ? <Icon name={s.icon} size={16} /> : (name.match(/[A-Za-z0-9]/)?.[0] ?? '·').toUpperCase()}
        {drafted ? (
          <span className="draft-mark">
            <Icon name="Pencil" size={8} />
          </span>
        ) : null}
      </span>
      <span className="mn-txt">
        <span className="mn-nm">{name}</span>
        <span className="mn-sub">
          {s.ticket ? <span className="mn-tk">{s.ticket.key}</span> : null}
          <span className="mn-dir">{folder.text}</span>
          {/* where its work stands in git, while it rests (as the desktop's rows have it) */}
          {stands && !state ? <span className={`mn-st${stands.open ? ' open' : ''}`}>{stands.text}</span> : null}
        </span>
      </span>
      {state ? (
        <span className={`mn-word ${state.cls}`}>
          {state.word}
          {state.time ? <small>{state.time}</small> : null}
        </span>
      ) : fresh ? (
        <span className="mn-word f">new</span>
      ) : null}
    </button>
  );
}

/** The tools as a grid of named tiles: Cora's own (Notes, Library, Whiteboard, Secrets) and yours. */
function MobileTools() {
  const tools = useBrain((s) => s.prefs.tools);
  const unread = useTools((s) => s.unread);
  const open = useTools((s) => s.open);
  const notesDot = useNotes((s) => notesUnseen(s.list));
  const boardsDot = useBoards((b) => boardsUnseen(b.list));
  const expired = useSecrets((s) => (s.list ?? []).filter((x) => !!x.expiresAt && x.expiresAt < Date.now()).length);
  const flat: ToolDef[] = toolEntries(tools).flatMap((e) => (e.kind === 'tool' ? [e.t] : e.tools.map((x) => x.t)));
  const cora = (id: string, name: string, icon: string, dot: boolean, cls: string) => (
    <button key={id} className={`mn-tool ${cls}${open === id ? ' on' : ''}`} onClick={() => useTools.getState().toggle(id)}>
      <span className="mn-ti">
        <Icon name={icon} size={20} />
        {dot ? <i className="mn-dot" /> : null}
      </span>
      <span className="mn-tn">{name}</span>
    </button>
  );
  return (
    <div className="mn-tools">
      {cora(NOTES_ID, 'Notes', 'NotebookPen', !!notesDot, 'cc-notes')}
      {cora(LIBRARY_ID, 'Library', 'LibraryBig', false, 'cc-library')}
      {cora(WHITEBOARD_ID, 'Whiteboard', 'Presentation', !!boardsDot, 'cc-whiteboard')}
      {cora(SECRETS_ID, 'Secrets', 'KeyRound', expired > 0, 'cc-secrets')}
      {flat.map((t) => (
        <button key={t.id} className="mn-tool" onClick={() => openTool(t)} style={tintOf(t) ? ({ ['--tc' as string]: tintOf(t) } as React.CSSProperties) : undefined}>
          <span className="mn-ti mn-user">
            {(t.name.match(/[A-Za-z0-9]/)?.[0] ?? '·').toUpperCase()}
            {unread[t.id] != null ? <i className="mn-dot" /> : null}
          </span>
          <span className="mn-tn">{t.name}</span>
        </button>
      ))}
    </div>
  );
}

/** A long press (half a second, not moving far): its handlers, and whether the last press was one (so its click is skipped). */
function useLongPress(fire: (x: number, y: number) => void) {
  const [state] = useState(() => ({ t: null as ReturnType<typeof setTimeout> | null, fired: false, x: 0, y: 0 }));
  const clear = () => state.t && (clearTimeout(state.t), (state.t = null));
  return {
    fired: () => state.fired,
    handlers: {
      onPointerDown: (e: React.PointerEvent) => {
        state.fired = false;
        state.x = e.clientX;
        state.y = e.clientY;
        clear();
        state.t = setTimeout(() => ((state.fired = true), fire(state.x, state.y)), 520);
      },
      onPointerMove: (e: React.PointerEvent) => {
        if (Math.abs(e.clientX - state.x) > 10 || Math.abs(e.clientY - state.y) > 10) clear();
      },
      onPointerUp: clear,
      onPointerCancel: clear,
      onPointerLeave: clear,
      onContextMenu: (e: React.MouseEvent) => (e.preventDefault(), clear(), (state.fired = true), fire(e.clientX, e.clientY)),
    },
  };
}

function useNow(ms: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/** Folded projects (and Ended), remembered on this device. Ended starts folded. */
function useFolded(): [Record<string, boolean>, (k: string) => void] {
  const KEY = 'cora.mnav.folded';
  const [f, setF] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? '{"ended":true}') as Record<string, boolean>;
    } catch {
      return { ended: true };
    }
  });
  const toggle = (k: string) =>
    setF((cur) => {
      const next = { ...cur, [k]: !cur[k] };
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        /* not kept */
      }
      return next;
    });
  return [f, toggle];
}
