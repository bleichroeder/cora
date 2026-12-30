import { useEffect, useMemo, useRef, useState } from 'react';
import { useBrain, sessionEvents } from '../../state/store';
import { lastLeft } from '../../state/seen';
import { latestPlan } from '../../lib/sessionViews';
import { AWAY_MS, ownGit, sinceLeft, standingFacts, type Fact, type GitStanding } from '../../lib/standing';
import { ago } from '../../lib/format';
import { useFollowed } from '../CiStrip';
import { Icon } from '../Icon';
import type { BoardData } from '../LiveBoard';

/**
 * Where a session stands (lib/standing): committed, pushed, merged, what is left, what it waits on. The
 * Spotlight shows it as a view, and as a strip when you come back to a session after a while away, with what it did
 * since you left.
 */
type Props = { sessionId: string; data: BoardData };

const ICON: Record<Fact['k'], string> = { commit: 'GitCommitHorizontal', push: 'CloudUpload', merge: 'GitMerge', pipeline: 'Workflow', tasks: 'ListChecks', plan: 'Map', waits: 'Hand' };

/** The session's standing, kept current while something shows it: git in its folder read every 20 s and as it works. */
export function useStanding(sessionId: string, data: BoardData): { facts: Fact[]; git: GitStanding | null } {
  const version = useBrain((s) => s.versions[sessionId]);
  const state = useBrain((s) => s.sessions[sessionId]?.state ?? 'idle');
  const waiting = useBrain((s) => s.sessions[sessionId]?.waiting);
  const [git, setGit] = useState<GitStanding | null>(null);
  const last = useRef(0);
  useEffect(() => {
    setGit(null);
    let dead = false;
    const load = async () => {
      last.current = Date.now();
      const r = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/standing`).catch(() => null);
      if (r?.ok && !dead) setGit((await r.json()) as GitStanding);
    };
    void load();
    const t = setInterval(() => void load(), 20_000);
    reload.current = load;
    return () => ((dead = true), clearInterval(t));
  }, [sessionId]);
  const reload = useRef<() => Promise<void>>(async () => {});
  // as the session works (a commit, a push), at most every 5 s
  useEffect(() => {
    const t = setTimeout(() => void reload.current(), Math.max(0, 5000 - (Date.now() - last.current)));
    return () => clearTimeout(t);
  }, [version]);
  const f = useFollowed(sessionId, 24 * 3600_000);
  const planWaiting = useMemo(() => latestPlan(sessionEvents(sessionId))?.state === 'waiting', [sessionId, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = data.tasks.filter((t) => t.status !== 'completed');
  const facts = standingFacts({
    git: ownGit(git),
    pipeline: f ? { status: f.p.status } : null,
    tasks: { done: data.tasks.length - open.length, total: data.tasks.length, open: open.map((t) => t.subject) },
    planWaiting,
    state,
    waiting,
  });
  return { facts, git };
}

export function Facts({ facts }: { facts: Fact[] }) {
  return (
    <div className="st-facts">
      {facts.map((f, i) => (
        <span key={`${f.k}${i}`} className={`st-fact t-${f.tone}`} title={f.detail}>
          <Icon name={ICON[f.k]} size={12} />
          {f.text}
        </span>
      ))}
    </div>
  );
}

/** The whole of it, as a view: the facts, its last commit, what is left, what it waits on, how its last reply began. */
export function StandingPanel({ sessionId, data }: Props) {
  const { facts, git } = useStanding(sessionId, data);
  const waiting = useBrain((s) => (s.sessions[sessionId]?.state === 'idle' ? s.sessions[sessionId]?.waiting : null));
  const open = data.tasks.filter((t) => t.status !== 'completed');
  if (!facts.length && !git) return <div className="lb-empty">…</div>;
  return (
    <div className="st-panel">
      {facts.length ? <Facts facts={facts} /> : <div className="lb-empty">Nothing to say of it yet: no repository, no tasks, no pipeline.</div>}
      {git?.mine && git.uncommitted > git.mine.uncommitted ? <div className="lb-empty">{`Its folder has ${git.uncommitted} uncommitted ${git.uncommitted === 1 ? 'file' : 'files'}; this session edited ${git.mine.uncommitted || 'none'} of them.`}</div> : null}
      {git?.repo && git.last ? (
        <div className="st-row">
          <span className="st-k">Last commit</span>
          <span className="st-v">
            <code>{git.last.hash}</code> {git.last.subject}
            <small>
              {git.branch ? `${git.branch} · ` : ''}
              {ago(git.last.at, data.now)} ago
            </small>
          </span>
        </div>
      ) : null}
      {open.length ? (
        <div className="st-row">
          <span className="st-k">Left to do</span>
          <span className="st-v">
            {open.slice(0, 8).map((t) => (
              <span key={t.id} className={`st-task${t.status === 'in_progress' ? ' on' : ''}`}>
                {t.subject}
              </span>
            ))}
            {open.length > 8 ? <small>and {open.length - 8} more</small> : null}
          </span>
        </div>
      ) : null}
      {waiting?.ask ? (
        <div className="st-row">
          <span className="st-k">Asked you</span>
          <span className="st-v">{waiting.ask}</span>
        </div>
      ) : null}
      {waiting?.said && waiting.said !== waiting.ask ? (
        <div className="st-row">
          <span className="st-k">Last said</span>
          <span className="st-v quiet">{waiting.said}</span>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Coming back to a session after a while away: where it stands and what it did since you left, above the Spotlight.
 * It goes when you close it or send the session something. (The board notes when you leave a session: LiveBoard.)
 */
export function ReturnStrip({ sessionId, data }: Props) {
  // when you last left it, read once as you arrive
  const [visit, setVisit] = useState(() => ({ sessionId, left: lastLeft(sessionId), at: Date.now(), closed: false }));
  if (visit.sessionId !== sessionId) setVisit({ sessionId, left: lastLeft(sessionId), at: Date.now(), closed: false });
  // back at the window after a while with it put away: that is coming back too
  useEffect(() => {
    const back = () => {
      if (document.visibilityState !== 'visible') return;
      const left = lastLeft(sessionId);
      const now = Date.now();
      if (left != null && now - left >= AWAY_MS) setVisit((v) => (v.sessionId === sessionId && left > v.at ? { sessionId, left, at: now, closed: false } : v));
    };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [sessionId]);
  const version = useBrain((s) => s.versions[sessionId]);
  const away = visit.left != null && visit.sessionId === sessionId && visit.at - visit.left >= AWAY_MS;
  const show = away && !visit.closed;
  const since = useMemo(() => (show ? sinceLeft(sessionEvents(sessionId), visit.left!) : []), [show, sessionId, version, visit.left]); // eslint-disable-line react-hooks/exhaustive-deps
  // you wrote to it since (here, or from another device while this one was away): you know where it stands
  const prompted = useMemo(() => show && sessionEvents(sessionId).some((e) => e.kind === 'prompt' && e.agentId === 'main' && e.ts > visit.left!), [show, sessionId, version, visit.left]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!show || prompted) return null;
  return <Strip sessionId={sessionId} data={data} since={since} away={visit.at - visit.left!} onClose={() => setVisit({ ...visit, closed: true })} />;
}

function Strip({ sessionId, data, since, away, onClose }: Props & { since: string[]; away: number; onClose(): void }) {
  const { facts } = useStanding(sessionId, data);
  return (
    <div className="st-strip" role="status">
      <div className="st-strip-t">
        <b>Where this stands</b>
        <small>you were away {ago(0, away)}</small>
        <button className="st-x" title="Close" aria-label="Close" onClick={onClose}>
          <Icon name="X" size={13} />
        </button>
      </div>
      {facts.length ? <Facts facts={facts} /> : null}
      <div className="st-since">{since.length ? `Since you left it ${since.join(', ')}.` : 'Nothing happened in it since you left.'}</div>
    </div>
  );
}
