import { useEffect, useMemo, useState } from 'react';
import { sessionEvents, useBrain } from '../state/store';
import { changeTurns, openChanges, relPath, samePath } from '../lib/changes';
import { clock } from '../lib/format';
import { Counts } from './DiffView';
import { Icon } from './Icon';
import { DebriefAsk } from './DebriefAsk';
import { DebriefList } from './DebriefList';
import { useDebrief } from '../state/debrief';
import { webChangeText } from '@cora/shared';
import { webChangeLink } from '../state/webChanges';
import { useWeb } from '../state/web';
import { showInIde } from './board/IdePanel';

type GitFile = { path: string; status: string; add: number; del: number; binary?: boolean };
const STATUS: Record<string, string> = { M: 'modified', A: 'added', D: 'deleted', R: 'renamed', '??': 'new, untracked', AM: 'added', MM: 'modified' };

/** The Changes tab: what each turn changed (live), and what git says is uncommitted (shell edits included). */
export function ChangesPane({ sessionId }: { sessionId: string }) {
  const version = useBrain((s) => s.versions[sessionId] ?? 0);
  const cwd = useBrain((s) => s.sessions[sessionId]?.cwd);
  const diff = useBrain((s) => s.diff);
  const turns = useMemo(() => changeTurns(sessionEvents(sessionId), cwd), [sessionId, cwd, version]);
  const [git, setGit] = useState<{ repo: boolean; root?: string; branch?: string; files: GitFile[] } | null>(null);
  const [gitOpen, setGitOpenState] = useState(() => {
    try {
      return localStorage.getItem('cora.changes.git') !== '0';
    } catch {
      return true;
    }
  });
  const setGitOpen = (v: boolean) => {
    setGitOpenState(v);
    try {
      localStorage.setItem('cora.changes.git', v ? '1' : '0');
    } catch {
      /* no storage */
    }
  };

  // git status: on open, and a moment after changes land
  useEffect(() => {
    let dead = false;
    const t = setTimeout(() => {
      void fetch(`/api/sessions/${encodeURIComponent(sessionId)}/changes/git`)
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => !dead && setGit(j));
    }, git ? 1500 : 0);
    return () => {
      dead = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, turns.length, turns.at(-1)?.files.length, turns.at(-1)?.add]);

  const edited = useMemo(() => turns.flatMap((t) => t.files.map((f) => f.path)), [turns]);
  // files counted once however many turns touched them (the tab's count does the same)
  const total = { ...turns.reduce((o, t) => ({ add: o.add + t.add, del: o.del + t.del }), { add: 0, del: 0 }), n: new Set(edited).size };
  const live = turns.at(-1)?.to == null;
  // "in the IDE": a turn's change to a file as a diff there (or the file); says so when no IDE panel is open
  const [ideMiss, setIdeMiss] = useState<string | null>(null);
  const toIde = (e: React.MouseEvent, path: string, span?: { from: number; to: number | null }) => {
    e.stopPropagation();
    void showInIde(sessionId, path, span ?? {}).then((ok) => {
      if (ok) return;
      setIdeMiss(path);
      setTimeout(() => setIdeMiss((p) => (p === path ? null : p)), 3500);
    });
  };
  const ideBtn = (path: string, span?: { from: number; to: number | null }) => (
    <span
      role="button"
      tabIndex={0}
      className={`ch-ide${ideMiss === path ? ' miss' : ''}`}
      title={span ? "Claude's change to it, as a diff in the IDE panel" : 'Open it in the IDE panel'}
      aria-label={span ? "Claude's change to it, as a diff in the IDE panel" : 'Open it in the IDE panel'}
      onClick={(e) => toIde(e, path, span)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') (e.preventDefault(), toIde(e as unknown as React.MouseEvent, path, span));
      }}
    >
      {ideMiss === path ? 'open an IDE panel' : <Icon name="Code" size={12} />}
    </span>
  );
  // the debriefs whose work a turn is part of (made after it, covering from it or earlier)
  const debriefs = useDebrief((s) => s.lists[sessionId]);
  const coveredBy = (from: number) => (debriefs ?? []).filter((x) => x.from != null && from >= x.from - 1000 && from <= x.createdAt);
  // what it changed on the web (newest first): each opens in its browser, at the change
  const web = useMemo(() => sessionEvents(sessionId).filter((e) => e.kind === 'tool' && e.phase === 'end' && e.tool?.web).reverse(), [sessionId, version]);

  return (
    <div className="changes">
      <div className="ch-h">
        <span className="ch-sum">
          {total.n ? (
            <>
              {total.n} file{total.n === 1 ? '' : 's'} · <Counts add={total.add} del={total.del} />
            </>
          ) : (
            'No changes yet'
          )}
        </span>
        <span className="sp" />
        {total.n ? <DebriefAsk sessionId={sessionId} className="in-changes" /> : null}
        {turns.length ? (
          <button
            className="dl-btn"
            title="Review the latest turn, file by file (Review beside Uncommitted takes everything not committed)"
            onClick={() => {
              const t = turns.at(-1)!;
              openChanges(sessionId, t.files[0].path, { from: t.from, to: t.to });
              useBrain.getState().setDiffWide(true);
            }}
          >
            <Icon name="Maximize2" size={13} /> Review
          </button>
        ) : null}
      </div>
      {/* its walk-throughs of these changes (made with Debrief, above): played in the IDE panel, exported */}
      <div className="ch-debriefs">
        <DebriefList sessionId={sessionId} />
      </div>
      {web.length ? (
        <div className="ch-turn ch-web">
          <div className="ch-th">
            <span className="p">On the web</span>
            <span className="ch-rule" />
          </div>
          {web.map((e) => {
            const url = webChangeLink(e);
            return (
              <button key={e.id} className="ch-f" disabled={!url} title={url ?? 'No link to it (or not on one of your sites)'} onClick={() => url && (useWeb.getState().open(sessionId, url, { reload: true }), useWeb.getState().setShown(sessionId, true))}>
                <span className="fn">
                  <span className="nm">
                    <Icon name="Globe" size={11} /> {webChangeText(e.tool!.web!)}
                  </span>
                </span>
                <span className="dsrc">{clock(e.ts)}</span>
              </button>
            );
          })}
        </div>
      ) : null}
      {git?.repo ? (
        <div className="ch-git">
          <button className="ch-gh" aria-expanded={gitOpen} onClick={() => setGitOpen(!gitOpen)}>
            <Icon name="ChevronDown" size={11} className={`ch-chev${gitOpen ? '' : ' closed'}`} />
            <span>Uncommitted{git.branch ? ` · ${git.branch}` : ''}</span>
            <span className="ch-n">{git.files.length}</span>
            <span className="ch-rule" />
          </button>
          {git.files.length ? (
            <button
              className="ch-db ch-grev"
              title="Review everything uncommitted, file by file"
              onClick={() => {
                openChanges(sessionId, git.files[0].path, { mode: 'git' });
                useBrain.getState().setDiffWide(true);
              }}
            >
              <Icon name="Maximize2" size={11} /> Review
            </button>
          ) : null}
          {gitOpen ? (
            git.files.length ? (
              git.files.map((f) => {
                const byClaude = edited.some((p) => samePath(p, f.path));
                const sel = diff?.mode === 'git' && diff.sessionId === sessionId && samePath(diff.path, f.path);
                const rel = relPath(f.path, cwd);
                return (
                  <button key={f.path} className={`ch-f${sel ? ' sel' : ''}`} onClick={() => openChanges(sessionId, f.path, { mode: 'git' })} title={`${f.path} · ${STATUS[f.status] ?? f.status}`}>
                    <span className={`gst s-${f.status === '??' ? 'u' : f.status[0]?.toLowerCase()}`}>{f.status === '??' ? 'U' : f.status[0]}</span>
                    <span className="fn">
                      <span className="nm">{rel.split('/').pop()}</span>
                      <span className="dir">{rel.split('/').slice(0, -1).join('/')}</span>
                    </span>
                    {!byClaude ? <span className="dsrc git" title="Not changed by Claude's edit tools this session: a shell command, a script, or you">other</span> : null}
                    {f.binary ? <span className="dsrc">binary</span> : <Counts add={f.add} del={f.del} />}
                    {git?.root ? ideBtn(`${git.root.replace(/[\\/]+$/, '')}/${f.path}`) : null}
                  </button>
                );
              })
            ) : (
              <div className="ch-empty">Nothing uncommitted.</div>
            )
          ) : null}
        </div>
      ) : null}
      {!turns.length ? <div className="ch-empty">No file changes yet in this session. Edits Claude makes show up here as they happen; click a file to see exactly what changed.</div> : null}
      {[...turns].reverse().map((t, i) => (
        <div key={t.key} className="ch-turn">
          <div className="ch-th" title={`${t.files.length} file${t.files.length === 1 ? '' : 's'} · +${t.add} −${t.del}`}>
            <span className="p" title={t.prompt}>{t.prompt ? `“${t.prompt}”` : 'Earlier in the session'}</span>
            <span className="ch-rule" />
            {coveredBy(t.from).map((x) => (
              <button key={x.id} className="ch-db" title={`Covered by the debrief “${x.title}”: play it`} onClick={() => void useDebrief.getState().start(sessionId, x.id)}>
                <Icon name="Presentation" size={11} /> Debrief
              </button>
            ))}
            <span className="t">{i === 0 && live ? <span className="live">now</span> : clock(t.from)}</span>
          </div>
          {t.files.map((f) => {
            const sel = diff?.mode === 'turn' && diff.sessionId === sessionId && diff.from === t.from && samePath(diff.path, f.path);
            return (
              <button key={f.path} className={`ch-f${sel ? ' sel' : ''}`} onClick={() => openChanges(sessionId, f.path, { from: t.from, to: t.to })} title={f.path}>
                <span className="fn">
                  <span className="nm">{f.rel.split('/').pop()}</span>
                  <span className="dir">{f.rel.split('/').slice(0, -1).join('/')}</span>
                </span>
                {f.isNew ? <span className="dsrc new">new</span> : f.edits.length > 1 ? <span className="dsrc">{f.edits.length} edits</span> : null}
                <Counts add={f.add} del={f.del} />
                {ideBtn(f.path, { from: t.from, to: t.to ?? null })}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
