import { useEffect, useMemo, useRef, useState } from 'react';
import { displayPath } from '@cora/shared';
import { useBrain, sessionEvents } from '../../state/store';
import { usePreviews } from '../../state/preview';
import { useWeb } from '../../state/web';
import { desktop } from '../../lib/desktop';
import { openChanges } from '../../lib/changes';
import { ago } from '../../lib/format';
import { taskProgress } from '../../lib/tasks';
import { deriveAsks, editingNow, latestPlan, planSteps } from '../../lib/sessionViews';
import { Counts, MiniDiff } from '../DiffView';
import { Markdown } from '../Markdown';
import { Icon } from '../Icon';
import type { BoardData } from '../LiveBoard';

/**
 * Four views of a session's work, read from its events (lib/sessionViews): the file it is changing now, what it asked
 * you and what you answered, its plan, and a preview of the dev server it started.
 */
type Props = { sessionId: string; data: BoardData };

/* ------------------------------------------------------------------ Now editing */

/** The file being changed now, at its newest change: the Spotlight shows it while the session edits. */
export function NowEditingPanel({ sessionId, data }: Props) {
  const version = useBrain((s) => s.versions[sessionId]);
  const cwd = useBrain((s) => s.sessions[sessionId]?.wd ?? s.sessions[sessionId]?.cwd);
  const e = useMemo(() => editingNow(sessionEvents(sessionId)), [sessionId, version]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!e) return <div className="lb-empty">No files changed in this session yet.</div>;
  const who = e.agentId === 'main' ? null : data.name[e.agentId];
  return (
    <div className="lb-diff-view lb-editing">
      <div className="lb-dh">
        <span className="p" title={e.path}>
          {displayPath(e.path, cwd)}
          {e.change.kind === 'create' ? <span className="tag">new</span> : null}
        </span>
        <Counts add={e.change.add} del={e.change.del} />
        <span className="m">
          {who ? `${who} · ` : ''}edit {e.edits} · {ago(e.ts, data.now)} ago
        </span>
        <button className="lb-pop" onClick={() => openChanges(sessionId, e.path)} title="Open the file's whole change in the diff viewer">
          <Icon name="SquareArrowOutUpRight" size={11} /> Open
        </button>
      </div>
      {e.change.hunks?.length ? <MiniDiff hunks={e.change.hunks} path={e.path} /> : <div className="lb-empty">This change is too big to show here: open it.</div>}
      {e.before.length ? (
        <div className="lb-ed-before">
          <span>Before it</span>
          {e.before.map((p) => (
            <button key={p} className="lb-pop" title={p} onClick={() => openChanges(sessionId, p)}>
              {displayPath(p, cwd).split('/').pop()}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ Asks */

/** What the session asked you and what you answered, newest first: the decisions you made in it. */
export function AsksPanel({ sessionId, data }: Props) {
  const version = useBrain((s) => s.versions[sessionId]);
  const idle = useBrain((s) => s.sessions[sessionId]?.state === 'idle');
  const asks = useMemo(() => deriveAsks(sessionEvents(sessionId)).reverse(), [sessionId, version]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!asks.length) return <div className="lb-empty">Nothing asked yet. Questions the session puts to you, and what you answer, are kept here.</div>;
  return (
    <div className="lb-asks">
      {asks.map((a, i) => {
        // (only its newest can still be waiting; an older one without an answer was passed over)
        const open = a.answer == null && i === 0 && (a.how === 'tool' || idle);
        return (
          <div key={a.id} className={`lb-ask${open ? ' open' : ''}`}>
            <div className="q">
              <Icon name={a.how === 'tool' ? 'MessageCircleQuestion' : 'CornerDownRight'} size={13} />
              <span>{a.question}</span>
              <small>{ago(a.ts, data.now)}</small>
            </div>
            {a.options?.length ? (
              <div className="o">
                {a.options.map((o) => (
                  <span key={o} className={o === a.answer ? 'on' : ''}>
                    {o}
                  </span>
                ))}
              </div>
            ) : null}
            {a.answer != null ? a.options?.includes(a.answer) ? null : <div className="a">{a.answer}</div> : <div className="a none">{open ? 'Waiting for your answer' : 'No answer'}</div>}
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ Plan */

const PLAN_WORD = { waiting: 'Waiting for your OK', approved: 'Approved', declined: 'Not approved' } as const;

/** The session's newest plan, as it wrote it, with how far its task list has got. */
export function PlanPanel({ sessionId, data }: Props) {
  const version = useBrain((s) => s.versions[sessionId]);
  const plan = useMemo(() => latestPlan(sessionEvents(sessionId)), [sessionId, version]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!plan) return <div className="lb-empty">No plan yet. A plan the session writes in plan mode shows here, and stays as the work goes.</div>;
  const steps = planSteps(plan.text);
  const { done, total } = taskProgress(data.tasks);
  return (
    <div className="lb-plan">
      <div className={`lb-plan-h s-${plan.state}`}>
        <b>{PLAN_WORD[plan.state]}</b>
        <span>
          {plan.n > 1 ? `plan ${plan.n} · ` : ''}
          {steps ? `${steps} step${steps === 1 ? '' : 's'} · ` : ''}
          {ago(plan.ts, data.now)} ago
        </span>
        {total ? (
          <span className="t" title="Its task list">
            <i style={{ width: `${(done / total) * 100}%` }} />
            <em>
              {done}/{total} tasks
            </em>
          </span>
        ) : null}
      </div>
      <div className="lb-plan-b">
        <Markdown text={plan.text} chips={false} />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Preview */

type Webview = HTMLElement & { reload(): void; getURL(): string; loadURL(u: string): Promise<void> };
const AUTO_KEY = 'cora.preview.reload';

/**
 * The dev server the session started, as a page: found from that background command's output. Reload, or reload on
 * each file change (for a server that doesn't push changes itself); open it in the session's browser to work in it.
 */
export function PreviewPanel({ sessionId }: Props) {
  const p = usePreviews((s) => s.of[sessionId]);
  const version = useBrain((s) => s.versions[sessionId]);
  const el = useRef<Webview>(null);
  const [auto, setAuto] = useState(() => {
    try {
      return localStorage.getItem(AUTO_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [failed, setFailed] = useState<string | null>(null);
  // the newest file change: with Reload on edits, the page loads again a moment after
  const editAt = useMemo(() => editingNow(sessionEvents(sessionId))?.ts ?? 0, [sessionId, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const seen = useRef(editAt);
  useEffect(() => {
    if (!auto || !p || editAt <= seen.current) return void (seen.current = editAt);
    seen.current = editAt;
    const t = setTimeout(() => el.current?.reload(), 600);
    return () => clearTimeout(t);
  }, [auto, editAt, p?.url]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const w = el.current;
    if (!w) return;
    const bad = (e: any) => e.isMainFrame && e.errorCode !== -3 && setFailed(String(e.errorDescription || 'It did not load'));
    const ok = () => setFailed(null);
    w.addEventListener('did-fail-load', bad);
    w.addEventListener('did-navigate', ok);
    return () => (w.removeEventListener('did-fail-load', bad), w.removeEventListener('did-navigate', ok));
  }, [p?.url]);
  if (!p)
    return (
      <div className="lb-jempty">
        <Icon name="MonitorPlay" size={20} />
        <b>No dev server running</b>
        <span>When the session starts one in the background (npm run dev, a local server), the page it serves shows here.</span>
      </div>
    );
  const toggle = () => {
    const next = !auto;
    setAuto(next);
    try {
      localStorage.setItem(AUTO_KEY, next ? '1' : '0');
    } catch {
      /* ignore */
    }
  };
  const inBrowser = () => useWeb.getState().open(sessionId, p.url);
  return (
    <div className="lb-preview">
      <div className="lb-dh">
        <span className="p" title={`${p.url}\nfrom: ${p.label}`}>
          {p.url.replace(/^https?:\/\//, '').replace(/\/$/, '')}
        </span>
        {desktop?.browser ? (
          <>
            <button className={`lb-pop${auto ? ' on' : ''}`} aria-pressed={auto} onClick={toggle} title="Load the page again after each file change (for a server that doesn't push changes itself)">
              <Icon name="RefreshCcwDot" size={11} /> On edits
            </button>
            <button className="lb-pop" onClick={() => (setFailed(null), el.current?.reload())} title="Load the page again">
              <Icon name="RotateCw" size={11} /> Reload
            </button>
          </>
        ) : null}
        <button className="lb-pop" onClick={inBrowser} title="Open it in the session's browser">
          <Icon name="SquareArrowOutUpRight" size={11} /> Open
        </button>
      </div>
      {desktop?.browser ? (
        <div className="lb-preview-b">
          <webview ref={el as never} src={p.url} partition="persist:web" />
          {failed ? (
            <div className="lb-preview-err">
              <b>The page did not load</b>
              <span>{failed}</span>
              <button className="lb-pop" onClick={() => (setFailed(null), el.current?.reload())}>
                Try again
              </button>
            </div>
          ) : null}
        </div>
      ) : (
        // away from the desktop app the server is on your PC, out of this device's reach: the session's browser shows it
        <div className="lb-jempty">
          <Icon name="MonitorPlay" size={20} />
          <b>The dev server runs on your PC</b>
          <span>Open it in the session's browser, which shows the page from there.</span>
        </div>
      )}
    </div>
  );
}
