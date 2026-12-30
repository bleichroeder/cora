import { useOnScreen } from '../lib/onScreen';
import { desktop } from '../lib/desktop';
import { useEffect, useRef, useState } from 'react';
import { ProjectMenuRows } from './Projects';
import { useProjects } from '../state/projects';
import { SESSION_ICONS, type SessionInfo } from '@cora/shared';
import { useBrain } from '../state/store';
import { MAIN_COLORS, isDismissed, sessionColor, sessionName, shortCwd } from '../lib/format';
import { Icon } from './Icon';
import { nudgeOrder, saveOrder } from '../lib/sessionOrder';
// (the palette hosts the end-session confirm; it imports this file too, but only uses it when it runs)
import { usePalette } from './Palette';
import { comeBackTo, unflagSession } from '../lib/sessionFlag';
import { openNewSession } from './Launchers';
import { alongsideBrief, continueBrief } from '../lib/handoff';
import { oops } from '../state/oops';
import './popovers.css';

const post = (url: string, body: unknown) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

export async function setSessionMeta(id: string, meta: { alias?: string | null; color?: string | null; icon?: string | null; ticket?: null }) {
  const r = await post(`/api/sessions/${encodeURIComponent(id)}/meta`, meta);
  if (r.ok) useBrain.getState().upsertSession(await r.json());
}

/**
 * Its icon: the one it picked when it was named, or yours. A
 * searchable grid of the session icons, and None for the plain square of its colour.
 */
function IconPick({ s }: { s: SessionInfo }) {
  const [q, setQ] = useState('');
  const words = q.trim().toLowerCase();
  const shown = words ? SESSION_ICONS.filter((n) => n.toLowerCase().includes(words.replace(/[^a-z0-9]/g, ''))) : SESSION_ICONS;
  const pick = (icon: string | null) => void setSessionMeta(s.id, { icon });
  return (
    <div className="sm-icons" style={{ ['--sc' as any]: sessionColor(s) }}>
      <input className="sm-icon-q" value={q} placeholder={`Search ${SESSION_ICONS.length} icons`} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key !== 'Escape' && e.stopPropagation()} />
      <div className="sm-icon-grid">
        <button className={`sm-icon none${s.icon ? '' : ' on'}`} title="None: a plain square of its colour" onClick={() => pick(null)}>
          <i className="ses-core" />
        </button>
        {shown.map((n) => (
          <button key={n} className={`sm-icon${s.icon === n ? ' on' : ''}`} title={n} onClick={() => pick(n)}>
            <Icon name={n} size={15} />
          </button>
        ))}
      </div>
    </div>
  );
}

/** Show a session here; one removed from the list comes back into it (focus can't stay on a removed session). */
export function showSession(sid: string): void {
  const st = useBrain.getState();
  const s = st.sessions[sid];
  if (s && isDismissed(s)) {
    st.upsertSession({ ...s, dismissedAt: null });
    void dismissSession(sid, true);
  }
  st.setFocus(sid);
}

export async function dismissSession(id: string, undo = false): Promise<string | null> {
  return (await dismiss(id, { undo }))?.error ?? null;
}

async function dismiss(id: string, body: { undo?: boolean; closeShells?: boolean }): Promise<{ error: string; shells?: number } | null> {
  const r = await post(`/api/sessions/${encodeURIComponent(id)}/dismiss`, body);
  if (!r.ok) {
    const j = (await r.json().catch(() => ({}))) as { error?: string; shells?: number };
    return { error: j.error ?? 'failed', ...(j.shells ? { shells: j.shells } : {}) };
  }
  useBrain.getState().upsertSession(await r.json());
  return null;
}

/**
 * Take a session off the list. Shells of its still open in Cora (a tab beside it, a shell on its Board) would run on
 * out of sight: you're asked, and they're closed with it. Null when it's off; else why not ('' when you said no).
 */
export async function removeSession(id: string): Promise<string | null> {
  const r = await dismiss(id, {});
  if (!r?.shells) return r?.error ?? null;
  const n = r.shells;
  const ok = window.confirm(`It has ${n === 1 ? 'a shell' : `${n} shells`} open in Cora (beside it, or on its Board). Close ${n === 1 ? 'it' : 'them'} and take the session off the list?\n\nWhatever runs in ${n === 1 ? 'it' : 'them'} ends.`);
  if (!ok) return '';
  return (await dismiss(id, { closeShells: true }))?.error ?? null;
}

/** "Suggest a name": a quick Haiku call names the session from its first prompt (it replaces your name for it). */
export async function suggestName(id: string): Promise<string | null> {
  const r = await post(`/api/sessions/${encodeURIComponent(id)}/autoname`, {});
  if (!r.ok) return (await r.json().catch(() => ({}))).error ?? 'failed';
  useBrain.getState().upsertSession(await r.json());
  return null;
}

export async function clearEnded() {
  await post('/api/sessions/dismiss-ended', {});
}

/**
 * Right-click menu for a session in the list. A short list of what you do to a session; what takes room (its name,
 * its colour and icon, its project) is a page of its own inside the menu, one row away.
 */
export function SessionMenu({ s, x, y, onClose }: { s: SessionInfo; x: number; y: number; onClose(): void }) {
  const [page, setPage] = useState<'root' | 'name' | 'look' | 'project'>('root');
  const [name, setName] = useState(s.alias ?? '');
  const [err, setErr] = useState<string | null>(null);
  const [naming, setNaming] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // all of it on screen, opened near the bottom of the list too
  const at = useOnScreen(box, x, y);
  const hosted = useBrain((st) => st.terminals.some((t) => t.sessionId === s.id && t.alive));
  const project = useProjects((p) => p.projects.find((x) => !x.archivedAt && x.sessions.includes(s.id)));

  useEffect(() => {
    const down = (e: MouseEvent) => !box.current?.contains(e.target as Node) && onClose();
    // Esc: back to the list from a page, else away
    const key = (e: KeyboardEvent) => e.key === 'Escape' && (page === 'root' ? onClose() : setPage('root'));
    window.addEventListener('mousedown', down);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('mousedown', down);
      window.removeEventListener('keydown', key);
    };
  }, [onClose, page]);

  const saveName = () => void setSessionMeta(s.id, { alias: name.trim() || null });
  const suggest = async () => {
    setErr(null);
    setNaming(true);
    const e = await suggestName(s.id);
    setNaming(false);
    if (e) setErr(e);
    else setName('');
  };
  const current = sessionColor(s);

  const label = sessionName(s);
  const go = (f: () => unknown) => () => (f(), onClose());
  const copy = () => (desktop?.writeClipboard ? desktop.writeClipboard(s.cwd) : void navigator.clipboard?.writeText(s.cwd).catch(() => {}));
  const moves = s.state !== 'ended' ? ([-1, 1] as const).map((dir) => ({ dir, ids: nudgeOrder(useBrain.getState().sessions, s.id, dir, (v) => !isDismissed(v)) })) : [];
  const more = (to: typeof page, icon: string, text: string, now?: string) => (
    <button className="sm-row sm-more" onClick={() => setPage(to)}>
      <Icon name={icon} size={14} /> <span>{text}</span>
      {now ? <em>{now}</em> : null}
      <Icon name="ChevronRight" size={13} />
    </button>
  );
  const back = (title: string) => (
    <button className="sm-back" onClick={() => setPage('root')}>
      <Icon name="ChevronLeft" size={14} /> {title}
    </button>
  );
  return (
    <div className="session-menu" ref={box} style={{ ...at, overflowY: 'auto' }}>
      {page === 'root' ? (
        <>
          {/* the session, as its row; its place in the list */}
          <div className="sm-h" style={{ ['--sc' as any]: current }}>
            <span className="ses-tile sm-tile">{s.icon ? <Icon name={s.icon} size={15} /> : <i className="ses-core" />}</span>
            <span className="sm-t">
              <b>{label}</b>
              <span>{shortCwd(s.cwd)}</span>
            </span>
            {moves.map(({ dir, ids }) => (
              <button key={dir} className="sm-i sm-mv" disabled={!ids} title={`Move ${dir < 0 ? 'up' : 'down'} in the list (or drag it)`} aria-label={`Move ${dir < 0 ? 'up' : 'down'}`} onClick={() => ids && void saveOrder(ids)}>
                <Icon name={dir < 0 ? 'ChevronUp' : 'ChevronDown'} size={14} />
              </button>
            ))}
          </div>
          {more('name', 'PenLine', 'Rename')}
          {more('look', 'Palette', 'Colour and icon')}
          {more('project', 'Folder', 'Project', project?.name)}
          <div className="sm-sep" />
          {/* flagged to come back to: its why and reminder, or clear it */}
          <button className="sm-row" onClick={go(() => void comeBackTo(s.id).then((e) => e && oops("Couldn't flag it", e)))}>
            <Icon name="Bookmark" size={14} /> {s.flag ? 'Change why, or the reminder…' : 'Come back to this…'}
          </button>
          {s.flag ? (
            <button className="sm-row" onClick={go(() => void unflagSession(s.id).then((e) => e && oops("Couldn't clear the flag", e)))}>
              <Icon name="BookmarkX" size={14} /> Clear the flag
            </button>
          ) : null}
          {/* more hands, or a fresh start: a new session in its folder, told where this one stands (you add the task) */}
          <button className="sm-row" title="A new session in the same folder, told where this one stands. It works in its own worktree." onClick={go(() => openNewSession(s.cwd, 'blank', { brief: alongsideBrief(s) }))}>
            <Icon name="CopyPlus" size={14} /> Start another alongside…
          </button>
          <button className="sm-row" title="A new session that takes over from this one: where it stopped, what it asked, and where to read the rest" onClick={go(() => openNewSession(s.cwd, 'blank', { brief: continueBrief(s) }))}>
            <Icon name="StepForward" size={14} /> Continue in a fresh session…
          </button>
          <div className="sm-sep" />
          <button className="sm-row" title={s.cwd} onClick={go(copy)}>
            <Icon name="Copy" size={14} /> Copy its folder
          </button>
          {s.ticket ? (
            <button className="sm-row" title={`It isn't about ${s.ticket.key} after all: no ticket card, not named after it`} onClick={go(() => void setSessionMeta(s.id, { ticket: null }))}>
              <Icon name="TicketX" size={14} /> Not about {s.ticket.key}
            </button>
          ) : null}
          {isDismissed(s) ? (
            <button className="sm-row" onClick={() => void dismissSession(s.id, true).then(onClose)}>
              <Icon name="Eye" size={14} /> Show in the list again
            </button>
          ) : (
            <button
              className="sm-row"
              disabled={hosted}
              title={hosted ? 'Running in Cora: end it first' : 'Off the list until it has new activity; Resume still has it'}
              onClick={async () => {
                const e = await removeSession(s.id);
                if (e) setErr(e);
                else if (e == null) onClose();
              }}
            >
              <Icon name="EyeOff" size={14} /> Remove from the list
            </button>
          )}
          {s.state !== 'ended' ? (
            <button className="sm-row bad" onClick={go(() => usePalette.setState({ ending: s.id }))}>
              <Icon name="Power" size={14} /> End session…
            </button>
          ) : null}
        </>
      ) : page === 'name' ? (
        <>
          {back('Rename')}
          <div className="sm-name">
            <input
              value={name}
              placeholder={sessionName({ ...s, alias: null })}
              maxLength={60}
              autoFocus
              onChange={(e) => setName(e.target.value)}
              onBlur={saveName}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  saveName();
                  onClose();
                }
              }}
            />
            <button className="sm-i" disabled={naming} title={naming ? 'Naming…' : 'Suggest a name (a quick Haiku call names it from its first prompt)'} onMouseDown={(e) => e.preventDefault()} onClick={() => void suggest()}>
              <Icon name={naming ? 'LoaderCircle' : 'Sparkles'} size={14} />
            </button>
          </div>
          <div className="sm-note">Enter saves. Empty goes back to the name Cora gave it.</div>
        </>
      ) : page === 'look' ? (
        <>
          {back('Colour and icon')}
          <div className="swatches">
            {MAIN_COLORS.map((c) => (
              <button key={c} className={`swatch${c === current ? ' on' : ''}`} style={{ background: c }} onClick={() => void setSessionMeta(s.id, { color: c })} title={c} />
            ))}
            <input type="color" value={current} onChange={(e) => void setSessionMeta(s.id, { color: e.target.value })} title="Custom colour" />
            {s.color ? (
              <button className="mini" onClick={() => void setSessionMeta(s.id, { color: null })}>
                auto
              </button>
            ) : null}
          </div>
          <IconPick s={s} />
        </>
      ) : (
        <>
          {back('Project')}
          <ProjectMenuRows s={s} onDone={onClose} />
        </>
      )}
      {err ? <div className="ny-err">{err}</div> : null}
    </div>
  );
}
