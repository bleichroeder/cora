import { useMemo } from 'react';
import { useBrain, sessionEvents } from '../state/store';
import { useWeb } from '../state/web';
import { desktop } from '../lib/desktop';
import { sessionColor, sessionName } from '../lib/format';
import { explainFrom, type Explain } from './Viewer';
import { Icon } from './Icon';
import { FluxWaves } from './FluxWaves';
import './surface.css';

/** The page a session's surface shows: what it last drew there, else its newest explain. */
export function usePage(sessionId: string): Explain | null {
  const kept = useBrain((s) => s.pages[sessionId]);
  const version = useBrain((s) => s.versions[sessionId]);
  const cleared = useBrain((s) => s.pageCleared[sessionId] ?? 0);
  const closed = useBrain((s) => s.pageClosed[sessionId]);
  return useMemo(() => {
    const evs = sessionEvents(sessionId);
    for (let i = evs.length - 1; i >= 0; i--) {
      const e = evs[i];
      // what it drew before you cleared its Flux, or it cleared it itself (its flux_clear tool), stays off it
      if (e.ts <= cleared) return null;
      if (e.kind !== 'tool' || e.phase !== 'start') continue;
      if (/__(flux|surface)_clear$/.test(e.tool?.name ?? '')) return null;
      // (the page you left it on, when there is one: an earlier version you stepped back to stays)
      const p = explainFrom(e);
      // (one you closed, and it has not drawn again, is off it too: the one before it shows)
      if (p && (closed?.[p.title.trim().toLowerCase()] ?? 0) >= e.ts) continue;
      if (p) return kept ?? p;
    }
    // (its history is not all here: what was kept stands)
    return kept ?? null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kept, sessionId, version, cleared, closed]);
}

/** Which of its three views a session is on: what it drew (its page), its board, or its browser. */
export function useSurface(sessionId: string): 'page' | 'board' | 'web' {
  const web = useWeb((w) => !!w.sessions[sessionId]?.shown);
  const mine = useBrain((s) => !!s.viewer && !s.viewer.pinned && s.viewer.sessionId === sessionId);
  const left = useBrain((s) => s.surface[sessionId]);
  // (the Flux is where a session starts: the board is somewhere you go)
  return web ? 'web' : mine || left !== 'board' ? 'page' : 'board';
}

/**
 * The session's three views, in its header: what the session itself is showing you (it has no name of its own: it is
 * the session, in its colour; what is on it is in the tab's hint), its board, and its browser. The companion pane
 * stays beside whichever is up.
 */
export function SurfaceSwitch({ sessionId }: { sessionId: string }) {
  const s = useBrain((st) => st.sessions[sessionId]);
  const view = useSurface(sessionId);
  const page = usePage(sessionId);
  const fresh = useBrain((st) => !!st.pageFresh[sessionId]);
  const tabs = useWeb((w) => w.sessions[sessionId]?.tabs.length ?? 0);
  if (!s) return null;
  const go = (v: 'page' | 'board') => useBrain.getState().setSurface(sessionId, v, v === 'page' ? page : null);
  return (
    <span className="seg sf-switch" role="tablist" aria-label="What this session's main area shows" style={{ ['--sc' as string]: sessionColor(s) }}>
      <button
        role="tab"
        aria-selected={view === 'page'}
        className={`seg-b sf-own${view === 'page' ? ' on' : ''}${fresh ? ' fresh' : ''}`}
        title={page ? `Its Flux: what ${sessionName(s)} is showing you (${page.title})${fresh ? ', new' : ''}` : `Its Flux: where ${sessionName(s)} draws what it has to show you. Nothing yet`}
        onClick={() => go('page')}
      >
        <Icon name="Waves" size={13} className="sf-ic" />
        <span className="sf-t">Flux</span>
      </button>
      <button role="tab" aria-selected={view === 'board'} className={`seg-b${view === 'board' ? ' on' : ''}`} title="Its board: the panels you arranged" onClick={() => go('board')}>
        <Icon name="LayoutGrid" size={13} />
        <span className="bt-l">Board</span>
      </button>
      {desktop?.browser ? (
        <button
          role="tab"
          aria-selected={view === 'web'}
          className={`seg-b${view === 'web' ? ' on' : ''}`}
          title={view === 'web' ? 'Its browser' : "This session's browser: GitLab, Jira, docs… (links you click open here)"}
          onClick={() => useWeb.getState().setShown(sessionId, true)}
        >
          <Icon name="Globe" size={13} />
          <span className="bt-l">Browser</span>
          {tabs ? <span className="web-n">{tabs}</span> : null}
        </button>
      ) : null}
    </span>
  );
}

/** Its Flux before it has drawn anything: its water, in its colour. */
export function SurfaceEmpty({ sessionId }: { sessionId: string }) {
  const s = useBrain((st) => st.sessions[sessionId]);
  if (!s) return null;
  return (
    <div className="sf-empty" style={{ ['--sc' as string]: sessionColor(s) }} aria-label={`${sessionName(s)} has drawn nothing here yet`}>
      <FluxWaves colour={sessionColor(s)} />
    </div>
  );
}
