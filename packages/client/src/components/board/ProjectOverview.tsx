import { useEffect, useMemo, useState } from 'react';
import { YES_REPLY, type SessionInfo } from '@cora/shared';
import { useBrain } from '../../state/store';
import { useProject } from '../../state/projects';
import { useStandings, useWatchStandings } from '../../state/standing';
import { useLive } from '../../state/live';
import { sendToSession } from '../../state/composer';
import { branchWords, memberRows, repoRows, tally, type MemberKind, type MemberRow } from '../../lib/projectOverview';
import { ago, sessionColor, sessionName } from '../../lib/format';
import { shortAge } from '../../lib/navRow';
import { Facts } from './Standing';
import { Icon } from '../Icon';

/**
 * A project's first view: where the whole of it stands (lib/projectOverview). Its sessions in the order they need
 * you, each with what it asked or last said and where its work stands in git; then its repositories, with the
 * branches its sessions are on and how far each has got (uncommitted, pushed, in the main branch). The board's pages,
 * with the panels you arrange, are behind it.
 */
const WORD: Record<MemberKind, string> = { needs: 'needs you', asked: 'asked', working: 'working', open: 'unfinished', rest: 'idle', ended: 'ended' };

function useNow(ms: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export function ProjectOverview({ projectId }: { projectId: string }) {
  const p = useProject(projectId);
  const sessions = useBrain((s) => s.sessions);
  const guest = useLive((l) => l.role === 'guest');
  useWatchStandings(!guest);
  const git = useStandings((s) => s.of);
  const now = useNow(20_000);
  const members = useMemo(() => (p ? p.sessions.map((id) => sessions[id]).filter((s): s is SessionInfo => !!s) : []), [p, sessions]);
  const rows = useMemo(() => memberRows(members, git), [members, git]);
  const repos = useMemo(() => repoRows(members.filter((s) => s.state !== 'ended').map((s) => s.id), git), [members, git]);
  if (!p) return null;
  if (!members.length) return <div className="pov"><div className="pov-empty">No sessions in this project yet. Drag a session onto it in the nav, or start one from the project's header.</div></div>;
  const t = tally(rows);
  const waiting = t.needs + t.asked;
  const branches = repos.flatMap((r) => r.branches);
  const unsettled = branches.filter((b) => !b.settled).length;
  const name = (id: string) => (sessions[id] ? sessionName(sessions[id]) : id.slice(0, 8));
  return (
    <div className="pov">
      <div className="pov-nums">
        <Num n={waiting} label={waiting === 1 ? 'needs an answer' : 'need an answer'} tone={waiting ? 'warn' : 'quiet'} />
        <Num n={t.working} label="working" tone={t.working ? 'ok' : 'quiet'} />
        <Num n={unsettled} label={unsettled === 1 ? 'branch not finished' : 'branches not finished'} tone={unsettled ? 'warn' : 'quiet'} />
        <Num n={branches.length - unsettled} label={branches.length - unsettled === 1 ? 'branch settled' : 'branches settled'} tone="quiet" />
      </div>

      <section className="pov-sec" aria-label="Sessions">
        <h4>Sessions</h4>
        {rows.map((r) => (
          <Member key={r.id} r={r} s={sessions[r.id]} now={now} guest={guest} />
        ))}
      </section>

      {repos.length ? (
        <section className="pov-sec" aria-label="Repositories">
          <h4>Repositories</h4>
          {repos.map((repo) => (
            <div className="pov-repo" key={repo.root}>
              <div className="pov-repo-h" title={repo.root}>
                <Icon name="FolderGit2" size={13} />
                <b>{repo.name}</b>
                {repo.base ? <small>main branch: {repo.base}</small> : null}
              </div>
              {repo.branches.map((b) => (
                <div className={`pov-br${b.settled ? ' settled' : ''}`} key={b.branch}>
                  <span className="pov-br-n">
                    <Icon name="GitBranch" size={12} />
                    <b>{b.branch}</b>
                  </span>
                  <span className="pov-br-w">
                    {branchWords(b, repo.base).map((w) => (
                      <i key={w.text} className={`t-${w.tone}`}>
                        {w.text}
                      </i>
                    ))}
                  </span>
                  <span className="pov-br-s">
                    {b.sessions.map((id) => (
                      <button key={id} style={{ ['--sc' as string]: sessionColor(sessions[id]) }} onClick={() => useBrain.getState().setFocus(id)} title="Go to this session">
                        <i />
                        {name(id)}
                      </button>
                    ))}
                  </span>
                  {b.last ? (
                    <span className="pov-br-l" title={`${b.last.hash} ${b.last.subject}`}>
                      {b.last.subject}
                      <small>{ago(b.last.at, now)} ago</small>
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
          ))}
        </section>
      ) : null}
    </div>
  );
}

function Num({ n, label, tone }: { n: number; label: string; tone: 'ok' | 'warn' | 'quiet' }) {
  return (
    <div className={`pov-num t-${n ? tone : 'quiet'}`}>
      <b>{n}</b>
      <span>{label}</span>
    </div>
  );
}

function Member({ r, s, now, guest }: { r: MemberRow; s: SessionInfo; now: number; guest: boolean }) {
  const live = useBrain((b) => b.terminals.some((t) => t.sessionId === r.id && t.alive));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const yes = async () => {
    if (busy) return;
    setBusy(true);
    setErr(null);
    const x = await sendToSession(r.id, YES_REPLY);
    setBusy(false);
    if (!x.ok) setErr(x.error);
  };
  return (
    <div className={`pov-m k-${r.kind}`} style={{ ['--sc' as string]: sessionColor(s) }}>
      <button className="pov-m-main" onClick={() => useBrain.getState().setFocus(r.id)} title="Go to this session">
        <span className="pov-m-top">
          <i />
          <b>{sessionName(s)}</b>
          <span className="pov-m-st">
            {WORD[r.kind]}
            {r.since ? <small>{shortAge(Math.max(0, now - r.since))}</small> : null}
          </span>
        </span>
        {r.ask ? <span className="pov-m-ask">{r.ask}</span> : null}
        {r.said ? <span className="pov-m-said">{r.said}</span> : null}
        {err ? <span className="pov-m-err">{err}</span> : null}
      </button>
      {r.facts.length ? (
        <div className="pov-m-facts">
          <Facts facts={r.facts} />
        </div>
      ) : null}
      {r.kind === 'asked' && live && !guest ? (
        <button className="btn allow pov-m-yes" onClick={() => void yes()} disabled={busy} title={`Answer "${YES_REPLY}"`}>
          <Icon name="Check" size={14} /> Yes
        </button>
      ) : null}
    </div>
  );
}
