import { useEffect, useMemo, useState } from 'react';
import { waitingQueue, YES_REPLY, type SessionInfo, type WaitingOn } from '@cora/shared';
import { useBrain } from '../state/store';
import { useLive } from '../state/live';
import { liveTerminal, sendToSession } from '../state/composer';
import { sessionColor, sessionName } from '../lib/format';
import { shortAge } from '../lib/navRow';
import { Icon } from './Icon';
import './waiting.css';

/** The sessions waiting on you (waiting.ts): Cora's own agent is not one of them. */
export function useWaiting(): Array<SessionInfo & { waiting: WaitingOn }> {
  const sessions = useBrain((s) => s.sessions);
  const now = useTick(30_000);
  return useMemo(() => waitingQueue(Object.values(sessions), now), [sessions, now]);
}

function useTick(ms: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/**
 * The sessions whose turn is over, the longest wait first: what each asked (the question its reply ended with), how
 * long it has waited, and Yes when it asked something a yes answers. Work it from the top.
 */
export function WaitingQueue({ except, title }: { /** a session not to list (the one this is shown in) */ except?: string; title?: boolean }) {
  const all = useWaiting();
  const list = except ? all.filter((s) => s.id !== except) : all;
  const now = useTick(30_000);
  if (!list.length) return null;
  return (
    <div className="wq" role="list" aria-label="Sessions waiting on you">
      {title ? (
        <div className="wq-h">
          Waiting on you <span>{list.length}</span>
        </div>
      ) : null}
      {list.map((s) => (
        <WaitingRow key={s.id} s={s} now={now} />
      ))}
    </div>
  );
}

function WaitingRow({ s, now }: { s: SessionInfo & { waiting: WaitingOn }; now: number }) {
  const [busy, setBusy] = useState(false);
  // Go live: someone else looking at your Cora (watching, or allowed to prompt)
  const guestMode = useLive((l) => (l.role === 'guest' ? (l.live?.mode ?? 'view') : null));
  const [err, setErr] = useState<string | null>(null);
  const live = useBrain((b) => b.terminals.some((t) => t.sessionId === s.id && t.alive));
  const open = () => useBrain.getState().setFocus(s.id);
  const drop = async () => {
    setErr(null);
    const r = await fetch(`/api/sessions/${encodeURIComponent(s.id)}/waiting`, { method: 'DELETE' }).catch(() => null);
    if (!r?.ok) setErr("Couldn't take it off the list.");
  };
  const yes = async () => {
    if (busy || !liveTerminal(s.id)) return;
    setBusy(true);
    setErr(null);
    const r = await sendToSession(s.id, YES_REPLY);
    setBusy(false);
    if (!r.ok) setErr(r.error);
  };
  return (
    <div className={`wq-row${guestMode ? ' guest' : ''}`} role="listitem" style={{ ['--sc' as string]: sessionColor(s) }}>
      <button className="wq-main" onClick={open} title="Open this session">
        <span className="wq-top">
          <i />
          <b>{sessionName(s)}</b>
          <small>{shortAge(Math.max(0, now - s.waiting.since))}</small>
        </span>
        {s.waiting.said && s.waiting.said !== s.waiting.ask ? <span className="wq-said">{s.waiting.said}</span> : null}
        {s.waiting.ask ? <span className="wq-ask">{s.waiting.ask}</span> : s.waiting.said ? null : <span className="wq-ask none">Finished its turn.</span>}
        {err ? <span className="wq-err">{err}</span> : null}
      </button>
      {s.waiting.ask && live && guestMode !== 'view' ? (
        <button className="btn allow wq-yes" onClick={() => void yes()} disabled={busy} title={`Answer "${YES_REPLY}"`}>
          <Icon name="Check" size={14} /> Yes
        </button>
      ) : null}
      {/* off the list without answering it: it stays off until you write to it, or it asks something else (the list is yours: not a guest's to prune) */}
      {guestMode ? null : <button className="wq-x" title="Take it off this list (it stays off until you message it, or it asks you something new)" aria-label={`Take ${sessionName(s)} off the list`} onClick={() => void drop()}>
        <Icon name="X" size={12} />
      </button>}
    </div>
  );
}

/** Above a session's composer: the question its last reply ended with, how long it has waited, and Yes. */
export function AskedStrip({ sessionId }: { sessionId: string }) {
  const s = useBrain((b) => b.sessions[sessionId]);
  const now = useTick(30_000);
  const [busy, setBusy] = useState(false);
  const w = s?.state === 'idle' ? s.waiting : null;
  if (!s || !w?.ask) return null;
  const yes = async () => {
    if (busy) return;
    setBusy(true);
    await sendToSession(sessionId, YES_REPLY);
    setBusy(false);
  };
  return (
    <div className="wq-strip" role="status">
      <span className="wq-strip-t">
        <small>Asked {shortAge(Math.max(0, now - w.since))} ago</small>
        <span>{w.ask}</span>
      </span>
      <button className="btn allow wq-yes" onClick={() => void yes()} disabled={busy} title={`Answer "${YES_REPLY}"`}>
        <Icon name="Check" size={14} /> Yes
      </button>
    </div>
  );
}
