import { useEffect, useMemo, useRef } from 'react';
import { useRBrowse } from './RemoteBrowser';
import type { SessionInfo } from '@cora/shared';
import { useBrain } from '../state/store';
import { useOrch, setConsoleOpen } from '../state/orchestrator';
import { setInboxOpen } from '../state/inbox';
import { useProjects } from '../state/projects';
import { useTabletChoice, useTabletUi } from '../lib/tablet';
import { sessionColor, sessionName } from '../lib/format';
import { sortedSessions } from './SessionRail';
import { MobileNav } from './MobileNav';
import { SessionMenu } from './SessionMenu';
import { Icon } from './Icon';
import { usePalette } from './Palette';
import { useTools } from '../state/tools';
import { useState } from 'react';
import { useCoraState } from '../state/orchestrator';
import { CoraMark } from './CoraEye';
import { usePage, useSurface } from './Surface';
import './tablet.css';
import './projects.css';

/**
 * Cora on the iPad: the slim rail (landscape), the full nav as a
 * drawer (☰, or a swipe from the left edge), and the session's views as tabs.
 */
export function TabletRail() {
  const sessions = useBrain((s) => s.sessions);
  const focus = useBrain((s) => s.focus);
  const overview = useBrain((s) => s.overview);
  const inbox = useBrain((s) => s.inbox);
  const projectOpen = useBrain((s) => s.projectOpen);
  const projects = useProjects((p) => p.projects);
  const coraOpen = useOrch((o) => o.open);
  const live = useMemo(() => projects.filter((p) => !p.archivedAt), [projects]);
  // sessions as the nav lists them: a project's first, then the rest (live ones, and ended ones you're looking at)
  const list = useMemo(() => {
    const all = sortedSessions(sessions).filter((s) => s.state !== 'ended' || s.id === focus);
    const inProject = new Set(live.flatMap((p) => p.sessions));
    return [...live.flatMap((p) => p.sessions.map((id) => sessions[id]).filter((s): s is SessionInfo => !!s && (s.state !== 'ended' || s.id === focus))), ...all.filter((s) => !inProject.has(s.id))];
  }, [sessions, live, focus]);
  const [menu, setMenu] = useState<{ s: SessionInfo; x: number; y: number } | null>(null);
  const coraState = useCoraState();
  return (
    <nav className="tb-rail">
      <button className="tb-ib" onClick={() => useTabletUi.setState({ drawer: true })} title="Everything (the full nav)" aria-label="Open the nav">
        <Icon name="Menu" size={18} />
      </button>
      <button className={`tb-ib tb-cora${coraOpen ? ' on' : ''}`} onClick={() => setConsoleOpen(!coraOpen)} title="Cora" aria-label="Cora">
        <CoraMark state={coraState} size={26} live />
      </button>
      <button className={`tb-ib${overview ? ' on' : ''}`} onClick={() => useBrain.getState().toggleOverview()} title="Cora's board" aria-label="Cora's board">
        <Icon name="LayoutDashboard" size={17} />
      </button>
      <button className={`tb-ib${inbox ? ' on' : ''}`} onClick={() => setInboxOpen(!inbox)} title="Inbox" aria-label="Inbox">
        <Icon name="Inbox" size={17} />
      </button>
      {/* projects and sessions scroll as one list: with a few projects the sessions under them had no height left, and
          nothing in the rail could be scrolled */}
      <div className="tb-scroll">
      {live.length ? <i className="tb-sep" /> : null}
      {live.map((p) => (
        <button key={p.id} className={`tb-ib tb-proj${projectOpen === p.id ? ' on' : ''}`} style={{ ['--pc' as any]: p.color }} onClick={() => useBrain.getState().openProject(p.id)} title={p.name} aria-label={p.name}>
          <span className="pj-sq">{projectMark(p.name)}</span>
          <span className="tb-rnm">{p.name}</span>
        </button>
      ))}
      <i className="tb-sep" />
      <div className="tb-sessions">
        {list.map((s) => (
          <SessionTile key={s.id} s={s} on={focus === s.id && !overview && !projectOpen} onMenu={(x, y) => setMenu({ s, x, y })} />
        ))}
      </div>
      </div>
      <button className="tb-ib tb-new" onClick={() => useBrain.getState().setModal('new-session')} title="New session" aria-label="New session">
        <Icon name="Plus" size={18} />
      </button>
      {menu ? <SessionMenu s={sessions[menu.s.id] ?? menu.s} x={menu.x} y={menu.y} onClose={() => setMenu(null)} /> : null}
    </nav>
  );
}

/**
 * A project's mark in its colour square, so the narrow rail tells them apart: two letters from its name. Its words'
 * initials ("Cora Development": CD), the capitals of one camel-cased word ("GitHub": GH), else its first two letters
 * ("Acme": Ac; "ACME": AC).
 */
export function projectMark(name: string): string {
  const words = name.trim().split(/[\s_\-/.]+/).filter((w) => /[A-Za-z0-9]/.test(w));
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  const w = words[0] ?? '';
  const caps = w.match(/[A-Z]/g);
  if (caps && caps.length >= 2 && caps.length < w.length) return caps[0] + caps[1];
  return w.length >= 2 ? w[0].toUpperCase() + w[1] : w.toUpperCase() || '·';
}

/** A session in the rail: its tile and state; tap to open, long-press (or right-click) for its menu. */
function SessionTile({ s, on, onMenu }: { s: SessionInfo; on: boolean; onMenu(x: number, y: number): void }) {
  const press = useRef<ReturnType<typeof setTimeout> | null>(null);
  const long = useRef(false);
  const name = sessionName(s);
  const st = s.state === 'needs-you' ? ' need' : s.state === 'working' || s.state === 'thinking' ? ' work' : s.state === 'ended' ? ' done' : '';
  const project = useProjects((p) => p.projects.find((x) => !x.archivedAt && x.sessions.includes(s.id))?.color);
  return (
    <button
      data-ping={`ses:${s.id}`}
      className={`tb-tile${st}${on ? ' on' : ''}`}
      style={{ ['--sc' as any]: sessionColor(s), ...(project ? { ['--pc' as any]: project } : {}) }}
      title={name}
      aria-label={name}
      onPointerDown={(e) => {
        long.current = false;
        const { clientX: x, clientY: y } = e;
        press.current = setTimeout(() => ((long.current = true), onMenu(x + 12, y)), 520);
      }}
      onPointerUp={() => press.current && clearTimeout(press.current)}
      onPointerLeave={() => press.current && clearTimeout(press.current)}
      // a drag that scrolls the rail is not a long press: its menu stays shut
      onPointerCancel={() => press.current && clearTimeout(press.current)}
      onPointerMove={(e) => e.pointerType === 'touch' && (Math.abs(e.movementY) > 2 || Math.abs(e.movementX) > 2) && press.current && clearTimeout(press.current)}
      onContextMenu={(e) => (e.preventDefault(), onMenu(e.clientX, e.clientY))}
      onClick={() => !long.current && useBrain.getState().setFocus(s.id)}
    >
      <span className="tb-tl">
        {(name.match(/[A-Za-z0-9]/)?.[0] ?? '·').toUpperCase()}
        <i />
      </span>
      {project ? <b className="tb-pdot" /> : null}
      {/* its name, where the rail is wide enough to show it (landscape on a bigger screen) */}
      <span className="tb-rnm">{name}</span>
    </button>
  );
}

/**
 * The drawer closes on a choice made in it: a session, the board, a project or the Inbox opened, a modal, a session's
 * End confirm asked for (it shows above the page, never under the drawer's dim), or a tool opened (Library, Notes, a
 * site: its pane opens beside where the nav sits, and the drawer over it would cover half of it). Its unsubscribe.
 */
export function closeOnChoice(): () => void {
  const close = () => useTabletUi.setState({ drawer: false });
  const a = useBrain.subscribe((s, p) => {
    if (s.focus !== p.focus || s.overview !== p.overview || s.projectOpen !== p.projectOpen || s.inbox !== p.inbox || (s.modal && !p.modal)) close();
  });
  const b = usePalette.subscribe((s, p) => {
    if (s.ending && s.ending !== p.ending) close();
  });
  // (a tool closing, or one already open, leaves it be)
  const c = useTools.subscribe((s, p) => {
    if (s.open && s.open !== p.open) close();
  });
  return () => (a(), b(), c());
}

/** What, clicked in the drawer, is a choice that closes it: a session (its row, or its row in Waiting on you: not that row's Yes), a project, the board, the Inbox, Cora, Find, a new session, a tool. */
const DRAWER_CHOICES = '.ses, .wq-main, .pj-row, .inbox-row, .ses-new, .rf-ib, .mn-row, .mn-big, .mn-open, .mn-new, .mn-link, .mn-tool';
/**
 * What isn't, though it's in one of those: a row's own buttons (end it, its bookmark), a project's fold and menu, and
 * the flag's popover (its why and reminder are asked for there, with the drawer still open behind it).
 */
export const DRAWER_KEEPS = '.ses-x, .ses-fl, .pj-chev, .pj-more, .flag-pop';
/** Does this click in the drawer close it? */
export const drawerCloses = (target: Pick<Element, 'closest'>) => !!target.closest(DRAWER_CHOICES) && !target.closest(DRAWER_KEEPS);

/** The nav, sliding over from the left (☰, a swipe in from the left edge, or a tap on the session's name); a choice in it closes it. */
export function TabletDrawer() {
  const open = useTabletUi((t) => t.drawer);
  const close = () => useTabletUi.setState({ drawer: false });
  // what you pick in it (a session, the board, a project, the Inbox, a dialog): it closes
  useEffect(() => (open ? closeOnChoice() : undefined), [open]);
  // a swipe in from the left edge opens it
  useEffect(() => {
    let start: { x: number; y: number } | null = null;
    const down = (e: TouchEvent) => {
      const t = e.touches[0];
      start = t && t.clientX < 22 ? { x: t.clientX, y: t.clientY } : null;
    };
    const move = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!start || !t) return;
      if (t.clientX - start.x > 60 && Math.abs(t.clientY - start.y) < 50) {
        start = null;
        useTabletUi.setState({ drawer: true });
      }
    };
    window.addEventListener('touchstart', down, { passive: true });
    window.addEventListener('touchmove', move, { passive: true });
    return () => (window.removeEventListener('touchstart', down), window.removeEventListener('touchmove', move));
  }, []);
  return (
    <div className={`tb-drawer${open ? ' open' : ''}`} aria-hidden={!open}>
      <div className="tb-dim" onClick={close} />
      <div
        className="tb-sheet"
        onClickCapture={(e) => {
          // a choice made in it (a session, a project, the board, the Inbox, a new session): it closes, even when that
          // choice is what's already open
          if (drawerCloses(e.target as Element)) setTimeout(close, 0);
        }}
      >
        {/* the nav made for touch (MobileNav); this device's layout is in Settings → Appearance */}
        {open ? <MobileNav /> : null}
      </div>
    </div>
  );
}

/** This device's layout (kept on the device: your other screens don't change). */
export function LayoutChoice() {
  const choice = useTabletChoice((c) => c.choice);
  return (
    <div className="tb-layout">
      <span className="lab">This device</span>
      <span className="pp-seg">
        {(['auto', 'on', 'off'] as const).map((c) => (
          <button key={c} className={choice === c ? 'on' : ''} onClick={() => useTabletChoice.getState().set(c)} title={c === 'auto' ? 'Tablet on a touch screen, else desktop' : c === 'on' ? 'Always the tablet layout here' : 'Always the desktop layout here'}>
            {c === 'auto' ? 'Auto' : c === 'on' ? 'Tablet' : 'Desktop'}
          </button>
        ))}
      </span>
    </div>
  );
}

/** The session's views, across the top: its board, then its transcript, explains, changes and journal. */
export function TabletTabs({ sessionId, portrait }: { sessionId: string; portrait: boolean }) {
  const pane = useTabletUi((t) => t.pane);
  const tab = useBrain((s) => s.rightTab);
  const pages = useRBrowse((s) => s.tabs.filter((x) => x.sessionId === sessionId).length);
  // the session's own page (its Flux) and its board share the first pane: which of the two is on is the session's
  const view = useSurface(sessionId);
  const page = usePage(sessionId);
  const fresh = useBrain((s) => !!s.pageFresh[sessionId]);
  const pick = (t: 'surface' | 'board' | 'transcript' | 'explains' | 'changes' | 'journal' | 'browser') => {
    if (t === 'surface' || t === 'board') {
      useTabletUi.setState({ pane: 'board' });
      useBrain.getState().setSurface(sessionId, t === 'surface' ? 'page' : 'board', t === 'surface' ? page : null);
    } else if (t === 'browser') useTabletUi.setState({ pane: t });
    else {
      useTabletUi.setState({ pane: 'session' });
      useBrain.getState().setRightTab(t);
    }
  };
  const on = (t: string) => (t === 'surface' ? pane === 'board' && view === 'page' : t === 'board' ? pane === 'board' && view !== 'page' : t === 'browser' ? pane === t : pane === 'session' && tab === t);
  return (
    <div className="tb-tabs" role="tablist">
      {portrait ? (
        <button className="tb-ib tb-menu" onClick={() => useTabletUi.setState({ drawer: true })} aria-label="Open the nav">
          <Icon name="Menu" size={18} />
        </button>
      ) : null}
      {(['surface', 'board', 'transcript', 'explains', 'changes', 'journal', 'browser'] as const).map((t) => (
        <button key={t} role="tab" aria-selected={on(t)} className={`tb-tab${on(t) ? ' on' : ''}${t === 'surface' && fresh && !on(t) ? ' fresh' : ''}`} onClick={(e) => (pick(t), e.currentTarget.scrollIntoView({ inline: 'nearest', block: 'nearest' }))}>
          {t === 'surface' ? 'Flux' : t[0].toUpperCase() + t.slice(1)}
          {t === 'browser' && pages ? <span className="tb-n">{pages}</span> : null}
        </button>
      ))}
    </div>
  );
}
