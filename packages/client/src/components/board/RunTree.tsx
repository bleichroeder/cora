import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addUsage, usageWork, type AgentDetail, type AgentInfo, type AgentState, type AgentWorktree, type Hunk, type WorktreeFile, type WorkflowRun, type WorkflowState } from '@cora/shared';
import { useBrain } from '../../state/store';
import { agentColor, clock, prettyModel, tokens } from '../../lib/format';
import { dur } from '../../lib/ci';
import { maskSecrets } from '../../lib/mask';
import { parsePatch } from 'diff';
import { MiniDiff } from '../DiffView';
import {
  agentElapsed,
  agentLabel,
  below,
  buildRunTree,
  findNode,
  flatten,
  foldedByDefault,
  isDone,
  kindWord,
  nowLine,
  outliers,
  phaseState,
  pipeline,
  summary,
  timesWord,
  whole,
  workflowElapsed,
  workflowNodeId,
  agentNodeId,
  type AgentNode,
  type Outlier,
  type PhaseState,
  type Row,
  type WorkflowNode,
} from '../../lib/runTree';
import { Icon } from '../Icon';
import { CopyButton } from '../Linkify';
import { Markdown } from '../Markdown';
import type { BoardData } from '../LiveBoard';
import './runTree.css';

const NO_RUNS: WorkflowRun[] = [];
const TOKENS_ARE = "Cora's own sum from each agent's transcript of the tokens it processed anew: input, output and cache writes. Cache reads (context read again, at a fraction of the price) are not in this figure: an agent's detail lists them.";

/** A state's glyph (design.css's status glyph, with two more for thinking and not started) and its colour. */
const AGENT_GLYPH: Record<AgentState, string> = { working: 'run', thinking: 'rt-think', idle: 'idle', done: 'ok' };
const AGENT_COLOR: Record<AgentState, string> = { working: 'var(--run)', thinking: 'var(--think)', idle: 'var(--ink3)', done: 'var(--work)' };
/** How an agent stands, in a word: how it ended when not well (failed, stopped), else its state. */
const standing = (a: AgentInfo): string => (a.endedAt != null && a.outcome ? a.outcome : a.state);
const standingColor = (a: AgentInfo): string => (a.endedAt != null && a.outcome ? (a.outcome === 'failed' ? 'var(--bad)' : 'var(--ink3)') : AGENT_COLOR[a.state]);
const RUN_GLYPH: Record<WorkflowState, string> = { running: 'run', done: 'ok', failed: 'bad', stopped: 'idle' };
const RUN_COLOR: Record<WorkflowState, string> = { running: 'var(--run)', done: 'var(--work)', failed: 'var(--need)', stopped: 'var(--ink3)' };
const PHASE_GLYPH: Record<PhaseState, string> = { pending: 'rt-pend', running: 'run', done: 'ok', stopped: 'idle' };
const PHASE_COLOR: Record<PhaseState, string> = { pending: 'var(--ink4)', running: 'var(--run)', done: 'var(--work)', stopped: 'var(--ink3)' };
const PHASE_WORD: Record<PhaseState, string> = { pending: 'not started', running: 'running', done: 'done', stopped: 'stopped' };

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/**
 * The Agents panel: the session's run tree. Everything Claude Code's own multi-agent tools started (subagents, forks,
 * teammates, workflow runs), under what started it, with what each is doing, how long it has run and what it has spent;
 * pick a row for the whole of it (an agent's brief and report, a workflow's pipeline). `follow` (the Spotlight): until
 * you pick something yourself, it opens on the workflow run that is going.
 */
export function RunTree({ sessionId, data, follow = false }: { sessionId: string; data: BoardData; follow?: boolean }) {
  const all = useBrain((s) => s.agents);
  const runs = useBrain((s) => s.workflows[sessionId]) ?? NO_RUNS;
  useBrain((s) => s.sessions[sessionId]?.color); // main's colour is the session's
  const agents = useMemo(() => Object.values(all).filter((a) => a.sessionId === sessionId), [all, sessionId]);
  const root = useMemo(() => buildRunTree(agents.length ? agents : [mainStub(sessionId)], runs), [agents, runs, sessionId]);
  const byDefault = useMemo(() => foldedByDefault(root), [root]);
  const [chosen, setChosen] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const rows = useMemo(() => flatten(root, byDefault, chosen), [root, byDefault, chosen]);
  const high = useMemo(() => outliers(root), [root]);
  // undefined: you have picked nothing yet; null: you closed the detail
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  // following: the run that is going, and still that one once it has ended (its result is what you then want)
  const followed = useRef<string | null>(null);
  const going = follow ? runs.findLast((r) => r.state === 'running') : undefined;
  if (going) followed.current = going.runId;
  const selId = picked === undefined ? (follow && followed.current ? workflowNodeId(followed.current) : null) : picked;
  const sel = useMemo(() => (selId ? findNode(root, selId) : null), [root, selId]);

  const toggle = useCallback((id: string, folded: boolean) => setChosen((m) => new Map(m).set(id, !folded)), []);
  const pick = useCallback((id: string) => setPicked(id), []);
  const total = useMemo(() => ({ kids: below(root), all: whole(root) }), [root]);
  const fallback = useMemo(() => new Map(data.d.agents.map((v) => [v.a.agentId, v.status.text])), [data.d]);

  // arrows move along the rows; left and right fold and open (Enter and Space pick: the row's own handler)
  const onKeys = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('.rt-row');
    if (!row || (e.target as HTMLElement).closest('button')) return;
    const list = [...e.currentTarget.querySelectorAll<HTMLElement>('.rt-row')];
    const i = list.indexOf(row);
    const r = rows[i];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      list[Math.min(list.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
    } else if (r && r.node.children.length && ((e.key === 'ArrowLeft' && !r.folded) || (e.key === 'ArrowRight' && r.folded))) {
      e.preventDefault();
      toggle(r.node.id, r.folded);
    }
  };

  const spent = usageWork(total.all.usage);
  // one stop for Tab: the picked row when it is on show, else the first; the arrows do the rest
  const tabId = rows.some((r) => r.node.id === selId) ? selId : rows[0]?.node.id;
  return (
    <div className={`rt${sel ? ' split' : ''}`}>
      <div className="rt-main">
        <div className="rt-sum">
          {total.kids.agents ? (
            <>
              <span>
                {total.kids.running} of {plural(total.kids.agents, 'agent')} running
              </span>
              {total.all.counted ? (
                <span className="tk" title={`${TOKENS_ARE}${root.agent.usage ? '' : ' The main agent is not counted yet.'}`}>
                  {tokens(spent)} tokens
                </span>
              ) : null}
            </>
          ) : (
            <span>No agents started yet</span>
          )}
        </div>
        <div className="rt-tree" role="tree" aria-label="Agents" onKeyDown={onKeys}>
          {rows.map((r) => (
            <RowView
              key={r.node.id}
              row={r}
              on={r.node.id === selId}
              tab={r.node.id === tabId}
              now={ticks(r) ? data.now : 0}
              high={r.node.t === 'agent' ? high.get(r.node.agent.agentId) : undefined}
              said={r.node.t === 'agent' ? (isDone(r.node.agent) ? data.per.report.get(r.node.agent.agentId) : fallback.get(r.node.agent.agentId)) : undefined}
              onToggle={toggle}
              onPick={pick}
            />
          ))}
        </div>
      </div>
      {sel?.t === 'agent' ? (
        <AgentDetailView key={sel.id} sessionId={sessionId} node={sel} runs={runs} now={data.now} high={high.get(sel.agent.agentId)} calls={data.d.agents.find((v) => v.a.agentId === sel.agent.agentId)?.tools} onPick={pick} onClose={() => setPicked(null)} />
      ) : sel?.t === 'workflow' ? (
        <WorkflowView key={sel.id} node={sel} now={data.now} onPick={pick} onClose={() => setPicked(null)} />
      ) : null}
    </div>
  );
}

const mainStub = (sessionId: string): AgentInfo => ({ sessionId, agentId: 'main', parentAgentId: null, parentToolUseId: null, label: 'main', agentType: 'main', colorIdx: -1, startedAt: 0, endedAt: null, state: 'idle' });

/** Whether a row's clock is running (only those rows redraw each second). */
const ticks = (r: Row) => (r.node.t === 'agent' ? !isDone(r.node.agent) && r.node.agent.endedAt == null && !!r.node.agent.startedAt : r.node.t === 'workflow' ? r.node.run.state === 'running' : false);

/* ------------------------------------------------------------------ a row */

const RowView = memo(function RowView({ row, on, tab, now, high, said, onToggle, onPick }: { row: Row; on: boolean; /** the row Tab lands on */ tab: boolean; now: number; high?: Outlier; /** what the session's events say of it, when the agent's own record says nothing */ said?: string; onToggle(id: string, folded: boolean): void; onPick(id: string): void }) {
  const n = row.node;
  const kids = n.children.length > 0;
  const act = () => (n.t === 'phase' ? kids && onToggle(n.id, row.folded) : onPick(n.id));
  const common = {
    role: 'treeitem' as const,
    tabIndex: tab ? 0 : -1,
    'aria-level': row.depth + 1,
    ...(kids ? { 'aria-expanded': !row.folded } : {}),
    ...(n.t !== 'phase' ? { 'aria-selected': on } : {}),
    style: { ['--d' as string]: row.depth },
    onClick: act,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      act();
    },
  };
  const twist = kids ? (
    <button
      className="tw"
      tabIndex={-1}
      title={row.folded ? 'Open' : 'Fold'}
      aria-label={row.folded ? 'Open' : 'Fold'}
      onClick={(e) => {
        e.stopPropagation();
        onToggle(n.id, row.folded);
      }}
    >
      <Icon name={row.folded ? 'ChevronRight' : 'ChevronDown'} size={12} />
    </button>
  ) : (
    <span className="tw" />
  );
  const folded = row.folded ? <span className="sum">{summary(n)}</span> : null;

  if (n.t === 'phase') {
    const agents = n.children.map((c) => c.agent);
    const done = agents.filter(isDone).length;
    const state = phaseState(agents, n.going);
    const t = below(n);
    return (
      <div className={`rt-row ph${agents.length ? '' : ' none'}`} {...common} title={`${n.other ? 'Agents in no declared phase' : `Phase: ${n.title}`} · ${agents.length ? `${done} of ${agents.length} done` : PHASE_WORD[state]}`}>
        {twist}
        <span className={`dl-glyph ${PHASE_GLYPH[state]}`} />
        <span className="nm">{n.title}</span>
        <span className="cnt">
          {done}/{agents.length}
        </span>
        <span className="now" />
        {t.counted ? <span className="tok">{tokens(usageWork(t.usage))}</span> : null}
        <span className="el" />
      </div>
    );
  }

  if (n.t === 'workflow') {
    const r = n.run;
    const t = below(n);
    const ms = workflowElapsed(n, now || Date.now());
    const phases = pipeline(n);
    return (
      <div className={`rt-row wf${on ? ' on' : ''}`} {...common} title={`Workflow ${r.name}: ${r.state}${r.description ? `\n${r.description}` : ''}`}>
        {twist}
        <span className={`dl-glyph ${RUN_GLYPH[r.state]}`} />
        <Icon name="Workflow" size={12} className="wi" />
        <span className="nm">{r.name}</span>
        <span className="k">workflow</span>
        <span className="now">
          {folded ?? (
            <span className="pips" title={phases.map((p) => `${p.title}: ${p.total ? `${p.done} of ${p.total} done` : 'not started'}`).join('\n')}>
              {phases.map((p) => (
                <i key={p.key} className={p.state} />
              ))}
              <em>
                {t.done}/{t.agents} done
              </em>
            </span>
          )}
        </span>
        {t.counted ? <span className="tok">{tokens(usageWork(t.usage))}</span> : null}
        <span className="el">{ms != null ? dur(ms) : ''}</span>
      </div>
    );
  }

  const a = n.agent;
  const main = a.agentId === 'main';
  const kind = kindWord(a);
  const line = nowLine(a);
  const ms = agentElapsed(a, now || Date.now());
  const spent = usageWork(a.usage);
  const words = [agentLabel(a), !main && a.agentType && a.agentType !== a.label ? a.agentType : '', standing(a), a.workflow?.phase ? `phase ${a.workflow.phase}` : ''].filter(Boolean).join(' · ');
  return (
    <div className={`rt-row ag${on ? ' on' : ''}${isDone(a) ? ' fin' : ''}`} {...common} title={words}>
      {twist}
      <span className={`dl-glyph ${AGENT_GLYPH[a.state]}`} />
      <i className="bar" style={{ background: agentColor(a) }} />
      <span className="nm">{agentLabel(a)}</span>
      {kind ? <span className="k">{kind}</span> : null}
      {a.endedAt != null && a.outcome ? <span className={`k out ${a.outcome}`}>{a.outcome}</span> : null}
      <span className="now">
        {folded ??
          (line?.kind === 'tool' ? (
            <>
              <b>{line.name}</b> {maskSecrets(line.summary).text}
            </>
          ) : line ? (
            <span className="txt">{maskSecrets(line.text).text}</span>
          ) : said && said !== a.state ? (
            <span className={isDone(a) ? 'txt' : undefined}>{maskSecrets(said.replace(/\s+/g, ' ')).text}</span>
          ) : null)}
      </span>
      {a.worktree ? (
        <span className="mk" title={`Its own worktree${a.worktree.branch ? `, on ${a.worktree.branch}` : ''}\n${a.worktree.path}`}>
          <Icon name="GitBranch" size={11} />
        </span>
      ) : null}
      {high ? (
        <span className="mk" title={outlierTitle(high)}>
          <Icon name="ChevronsUp" size={11} />
        </span>
      ) : null}
      {a.usage ? (
        <span className={`tok${high ? ' hi' : ''}`} title={`${spent.toLocaleString()} tokens`}>
          {tokens(spent)}
        </span>
      ) : null}
      <span className="el">{ms != null ? dur(ms) : ''}</span>
    </div>
  );
});

const outlierTitle = (h: Outlier) => `${timesWord(h.times)} the median of the ${h.group} agents beside it (${tokens(h.median)} tokens)`;

/* ------------------------------------------------------------------ an agent's detail */

type Fetched = { s: 'loading' | 'missing' | 'error' } | { s: 'ok'; d: AgentDetail };

/** An agent's brief, report and messages, read when its detail opens (and again when it finishes or is started again). */
function useAgentDetail(sessionId: string, a: AgentInfo): Fetched | null {
  const main = a.agentId === 'main';
  const [got, setGot] = useState<Fetched>({ s: 'loading' });
  const done = isDone(a);
  const starts = a.starts ?? 1;
  useEffect(() => {
    if (main) return;
    let dead = false;
    void (async () => {
      const r = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/agents/${encodeURIComponent(a.agentId)}/detail`).catch(() => null);
      const j = r?.ok ? ((await r.json().catch(() => null)) as AgentDetail | null) : null;
      if (dead) return;
      setGot(j && typeof j === 'object' ? { s: 'ok', d: j } : { s: r?.status === 404 ? 'missing' : 'error' });
    })();
    return () => {
      dead = true;
    };
  }, [sessionId, a.agentId, main, done, starts]);
  return main ? null : got;
}

/* ------------------------------------------------------------------ what it left in its worktree */

const FILE_STATUS: Record<string, string> = { M: 'changed', A: 'added', D: 'deleted', R: 'renamed', C: 'copied', T: 'changed', '??': 'new, not committed' };

/** One changed file: its counts, and its patch when opened. */
function WorktreeFileRow({ sessionId, agentId, f }: { sessionId: string; agentId: string; f: WorktreeFile }) {
  const [open, setOpen] = useState(false);
  const [got, setGot] = useState<{ hunks: Hunk[]; cut?: boolean } | { error: string } | null>(null);
  useEffect(() => {
    if (!open || got) return;
    let dead = false;
    void fetch(`/api/sessions/${encodeURIComponent(sessionId)}/agents/${encodeURIComponent(agentId)}/worktree/diff?path=${encodeURIComponent(f.path)}`)
      .then((r) => r.json())
      .then((j) => {
        if (dead) return;
        if (typeof j?.patch !== 'string') return setGot({ error: typeof j?.error === 'string' ? j.error : 'could not be read' });
        let hunks: Hunk[] = [];
        try {
          hunks = (parsePatch(j.patch)[0]?.hunks ?? []) as Hunk[];
        } catch {
          /* a patch cut mid-hunk: what parsed is nothing */
        }
        setGot({ hunks, ...(j.cut ? { cut: true } : {}) });
      })
      .catch(() => !dead && setGot({ error: 'could not be read' }));
    return () => void (dead = true);
  }, [open, got, sessionId, agentId, f.path]);
  const slash = f.path.lastIndexOf('/');
  return (
    <li className={open ? 'open' : ''}>
      <button className="rt-wf" onClick={() => setOpen((v) => !v)} aria-expanded={open} title={`${f.path}\n${FILE_STATUS[f.status] ?? f.status}`}>
        <Icon name={open ? 'ChevronDown' : 'ChevronRight'} size={11} />
        <span className={`s s-${f.status === '??' ? 'n' : f.status.toLowerCase()}`}>{f.status === '??' ? 'N' : f.status}</span>
        <span className="p">
          {slash >= 0 ? <i>{f.path.slice(0, slash + 1)}</i> : null}
          {f.path.slice(slash + 1)}
        </span>
        {f.binary ? <span className="n">binary</span> : null}
        {f.add ? <span className="n a">+{f.add}</span> : null}
        {f.del ? <span className="n d">−{f.del}</span> : null}
      </button>
      {open ? (
        !got ? (
          <div className="lb-empty">loading…</div>
        ) : 'error' in got ? (
          <div className="rt-note">Its change could not be shown: {got.error}.</div>
        ) : got.hunks.length ? (
          <>
            <MiniDiff hunks={got.hunks} path={f.path} />
            {got.cut ? <div className="rt-note">The change is longer than is shown here.</div> : null}
          </>
        ) : (
          <div className="rt-note">{f.binary ? 'A binary file: nothing to show as text.' : 'No text change to show.'}</div>
        )
      ) : null}
    </li>
  );
}

/** What an agent left in the worktree Claude Code gave it: its commits and the files it changed, read when its detail opens and again when it ends. */
function WorktreeResults({ sessionId, a }: { sessionId: string; a: AgentInfo }) {
  const [got, setGot] = useState<AgentWorktree | 'loading' | 'error'>('loading');
  const done = isDone(a);
  const calls = done ? 0 : Math.floor((a.toolCalls ?? 0) / 10);
  useEffect(() => {
    let dead = false;
    void fetch(`/api/sessions/${encodeURIComponent(sessionId)}/agents/${encodeURIComponent(a.agentId)}/worktree`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => !dead && setGot(j && Array.isArray(j.files) && Array.isArray(j.commits) ? (j as AgentWorktree) : 'error'))
      .catch(() => !dead && setGot('error'));
    return () => void (dead = true);
    // again when it ends, and now and then while it works (every ten tool calls)
  }, [sessionId, a.agentId, done, calls, a.starts]);
  if (got === 'loading') return <div className="rt-work"><h6>In its worktree</h6><div className="lb-empty">loading…</div></div>;
  if (got === 'error') return <div className="rt-work"><h6>In its worktree</h6><p className="none">What it changed could not be read.</p></div>;
  const add = got.files.reduce((n, f) => n + f.add, 0);
  const del = got.files.reduce((n, f) => n + f.del, 0);
  const nothing = !got.files.length && !got.commits.length;
  return (
    <div className="rt-work">
      <h6>
        In its worktree
        {!nothing ? (
          <span className="q">
            {' '}
            {got.files.length} {got.files.length === 1 ? 'file' : 'files'}
            {got.more?.files ? ` of ${got.files.length + got.more.files}` : ''}
            {add ? <span className="a"> +{add}</span> : null}
            {del ? <span className="d"> −{del}</span> : null}
            {got.commits.length ? ` · ${got.commits.length}${got.more?.commits ? '+' : ''} ${got.commits.length === 1 && !got.more?.commits ? 'commit' : 'commits'}` : ''}
            {got.uncommitted ? ` · ${got.uncommitted} not committed` : ''}
          </span>
        ) : null}
      </h6>
      {got.state === 'gone' ? (
        <p className="none">
          {nothing
            ? 'The worktree is gone and its branch holds nothing of its own: Claude Code removes a worktree an agent left unchanged.'
            : `The worktree is gone. This is what its branch${got.branch ? ` (${got.branch})` : ''} still holds.`}
        </p>
      ) : nothing ? (
        <p className="none">{done ? 'It changed nothing there.' : 'Nothing changed there yet.'}</p>
      ) : null}
      {got.commits.length ? (
        <ul className="rt-commits">
          {got.commits.map((c) => (
            <li key={c.hash}>
              <code>{c.hash}</code>
              <span title={c.subject}>{c.subject}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {got.files.length ? (
        <ul className="rt-files">
          {got.files.map((f) => (
            <WorktreeFileRow key={f.path} sessionId={sessionId} agentId={a.agentId} f={f} />
          ))}
        </ul>
      ) : null}
      {got.base && !nothing ? <p className="none base">Compared with {got.base}, where it branched from the checkout.</p> : null}
    </div>
  );
}

function AgentDetailView({ sessionId, node, runs, now, high, calls, onPick, onClose }: { sessionId: string; node: AgentNode; runs: WorkflowRun[]; now: number; high?: Outlier; /** tool calls counted from the session's events, when the agent's record has no count */ calls?: number; onPick(id: string): void; onClose(): void }) {
  const a = node.agent;
  const main = a.agentId === 'main';
  const got = useAgentDetail(sessionId, a);
  const sessionModel = useBrain((s) => s.sessions[sessionId]?.model);
  const model = prettyModel(a.model ?? sessionModel);
  const run = a.workflow ? runs.find((r) => r.runId === a.workflow!.runId) : undefined;
  const ms = agentElapsed(a, now);
  const kids = below(node);
  const d = got?.s === 'ok' ? got.d : null;
  const brief = d?.brief?.trim() ? d.brief : a.briefPreview?.trim() ? a.briefPreview : '';
  const report = d?.report?.trim() ? d.report : a.reportPreview?.trim() ? a.reportPreview : '';
  const messages = (d?.messages ?? []).filter((m) => m && typeof m.text === 'string' && m.text.trim());
  // only the start of a text is here: the whole of it could not be read
  const partial = (whole: string | undefined, shown: string) => !!shown && !whole?.trim();
  const toTranscript = () => {
    const st = useBrain.getState();
    if (st.focus !== sessionId) st.setFocus(sessionId);
    useBrain.getState().setAgentFilter(a.agentId);
    useBrain.getState().setRightTab('transcript');
  };
  const nCalls = a.toolCalls ?? calls;
  return (
    <div className="rt-detail">
      <div className="rt-dh">
        <i className="bar" style={{ background: agentColor(a) }} />
        <b title={agentLabel(a)}>{agentLabel(a)}</b>
        <span className="st" style={{ color: standingColor(a) }}>
          {standing(a)}
        </span>
        <span className="sp" />
        <button className="lb-pop" onClick={toTranscript} title="Show only this agent in the transcript">
          <Icon name="ScrollText" size={11} /> Transcript
        </button>
        <button className="ib" onClick={onClose} title="Close" aria-label="Close">
          <Icon name="X" size={13} />
        </button>
      </div>
      <dl className="rt-meta">
        {!main ? (
          <>
            <dt>Kind</dt>
            <dd>
              {a.kind ?? 'subagent'}
              {a.agentType && a.agentType !== a.kind ? ` · ${a.agentType}` : ''}
            </dd>
          </>
        ) : null}
        {model ? (
          <>
            <dt>Model</dt>
            <dd title={a.model ?? sessionModel}>
              {model.name}
              {!a.model && !main ? <span className="q"> the session's</span> : null}
            </dd>
          </>
        ) : null}
        {a.workflow ? (
          <>
            <dt>Workflow</dt>
            <dd>
              <button className="lb-pop" onClick={() => onPick(workflowNodeId(a.workflow!.runId))} title="Show the workflow run">
                {run?.name ?? 'Workflow'}
              </button>
              {a.workflow.phase ? ` phase ${a.workflow.phase}` : ''}
            </dd>
          </>
        ) : null}
        {ms != null ? (
          <>
            <dt>{a.endedAt != null ? 'Ran' : 'Running'}</dt>
            <dd>
              {dur(ms)}
              {a.startedAt ? <span className="q"> from {clock(a.startedAt)}</span> : null}
            </dd>
          </>
        ) : null}
        {(a.starts ?? 1) > 1 ? (
          <>
            <dt>Starts</dt>
            <dd>
              {a.starts}
              <span className="q"> resumed with a message {a.starts! - 1 === 1 ? 'once' : `${a.starts! - 1} times`}</span>
            </dd>
          </>
        ) : null}
        {nCalls != null ? (
          <>
            <dt>Tool calls</dt>
            <dd>
              {nCalls}
              {a.lastTool ? (
                <span className="q">
                  {' '}
                  latest {a.lastTool.name} at {clock(a.lastTool.at)}
                </span>
              ) : null}
            </dd>
          </>
        ) : null}
        {a.worktree ? (
          <>
            <dt>Worktree</dt>
            <dd className="wt">
              {a.worktree.branch ? <span className="br">{a.worktree.branch}</span> : null}
              <span className="path" title={a.worktree.path}>
                {a.worktree.path}
              </span>
              <CopyButton text={a.worktree.path} title="Copy its path" />
            </dd>
          </>
        ) : null}
        {kids.agents ? (
          <>
            <dt>Started</dt>
            <dd>
              {summary(node)}
              {kids.counted ? <span className="q"> {tokens(usageWork(kids.usage))} tokens between them</span> : null}
            </dd>
          </>
        ) : null}
      </dl>
      <div className="rt-use" title={TOKENS_ARE}>
        {a.usage ? (
          <>
            <Cell label="Tokens" value={usageWork(a.usage)} strong />
            <Cell label="Input" value={a.usage.input} />
            <Cell label="Output" value={a.usage.output} />
            <Cell label="Cache write" value={a.usage.cacheWrite} />
            <Cell label="Cache read" value={a.usage.cacheRead} apart />
          </>
        ) : (
          <span className="none">No token count for it{isDone(a) ? '' : ' yet'}.</span>
        )}
      </div>
      {high ? <div className="rt-note">Its tokens are {outlierTitle(high)}.</div> : null}
      {a.worktree ? <WorktreeResults sessionId={sessionId} a={a} /> : null}
      {main ? (
        <div className="rt-note">The session's own agent: its prompts and answers are the transcript.</div>
      ) : (
        <>
          {got?.s === 'loading' && !brief && !report ? <div className="lb-empty">loading…</div> : null}
          {got?.s === 'missing' ? <div className="rt-note">Its brief and report are not on record{brief || report ? ': only the start of each is shown' : ''}.</div> : null}
          {got?.s === 'error' ? <div className="rt-note">Its brief and report could not be read{brief || report ? ': only the start of each is shown' : ''}.</div> : null}
          {d?.cut ? <div className="rt-note">A text here was cut to fit.</div> : null}
          {got?.s !== 'loading' || brief || report ? (
            <div className="rt-texts">
              <section>
                <h6>
                  Brief
                  {got?.s === 'ok' && partial(d?.brief, brief) ? <span className="q"> its start only</span> : null}
                </h6>
                {brief ? <Markdown text={brief} files={sessionId} /> : <p className="none">No brief on record.</p>}
                {messages.length ? (
                  <>
                    <h6>{messages.length === 1 ? 'Message sent to it later' : 'Messages sent to it later'}</h6>
                    {messages.map((m, i) => (
                      <div key={`${m.at}:${i}`} className="rt-msg">
                        {m.at ? <span className="at">{clock(m.at)}</span> : null}
                        <Markdown text={m.text} files={sessionId} />
                      </div>
                    ))}
                  </>
                ) : null}
              </section>
              <section>
                <h6>
                  Report
                  {got?.s === 'ok' && partial(d?.report, report) ? <span className="q"> its start only</span> : null}
                </h6>
                {report ? <Markdown text={report} files={sessionId} /> : <p className="none">{isDone(a) ? 'No report on record.' : 'No report yet: it has not finished.'}</p>}
              </section>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

function Cell({ label, value, strong = false, apart = false }: { label: string; value: number; strong?: boolean; /** not part of the headline figure */ apart?: boolean }) {
  return (
    <span className={`c${strong ? ' all' : ''}${apart ? ' apart' : ''}`} title={`${value.toLocaleString()} ${label === 'Tokens' ? 'tokens processed anew: input, output and cache writes' : `${label.toLowerCase()} tokens`}`}>
      <em>{label}</em>
      <b>{tokens(value)}</b>
    </span>
  );
}

/* ------------------------------------------------------------------ a workflow run */

/** A workflow run: how it stands, its totals, and its phases as a pipeline (the Pipeline panel's stages and jobs). */
function WorkflowView({ node, now, onPick, onClose }: { node: WorkflowNode; now: number; onPick(id: string): void; onClose(): void }) {
  const r = node.run;
  const phases = pipeline(node);
  const t = below(node);
  const ms = workflowElapsed(node, now);
  const usage = phases.reduce((u, p) => addUsage(u, p.usage), addUsage(undefined, undefined));
  return (
    <div className="rt-detail">
      <div className="rt-dh">
        <Icon name="Workflow" size={13} className="wi" />
        <b title={r.name}>{r.name}</b>
        <span className="st" style={{ color: RUN_COLOR[r.state] }}>
          {r.state}
        </span>
        <span className="sp" />
        <button className="ib" onClick={onClose} title="Close" aria-label="Close">
          <Icon name="X" size={13} />
        </button>
      </div>
      <div className="lb-pipe">
        <div className="lb-ph2" style={{ ['--c' as string]: RUN_COLOR[r.state] }}>
          <span className="st">
            <i /> {r.state}
          </span>
          <span className="m">
            {[plural(t.agents, 'agent'), t.agents ? `${t.done} done` : '', t.running ? `${t.running} running` : '', t.counted ? `${tokens(usageWork(usage))} tokens` : '', ms != null ? dur(ms) : ''].filter(Boolean).join(' · ')}
          </span>
        </div>
        {r.description ? <p className="rt-desc">{r.description}</p> : null}
        {r.counts ? (
          <div className="rt-counts" title="What Claude Code reported when the run ended">
            <span>{r.counts.done} done</span>
            <span className={r.counts.error ? 'bad' : undefined}>{plural(r.counts.error, 'error')}</span>
            <span>{r.counts.skipped} skipped</span>
          </div>
        ) : null}
        {phases.length ? (
          <div className="lb-stages">
            {phases.map((p) => (
              <div key={p.key} className="lb-stage">
                <div className="sn" style={{ color: PHASE_COLOR[p.state] }} title={`${p.title}: ${PHASE_WORD[p.state]}`}>
                  <i style={{ background: PHASE_COLOR[p.state] }} /> <span className="rt-pt">{p.title}</span>
                  <span className="rt-pn">
                    {p.done}/{p.total}
                  </span>
                </div>
                {p.agents.map((a) => {
                  const e = agentElapsed(a, now);
                  return (
                    <button key={a.agentId} className="lb-job" style={{ ['--c' as string]: standingColor(a) }} onClick={() => onPick(agentNodeId(a.agentId))} title={`${agentLabel(a)} · ${standing(a)} · click for its brief and report`}>
                      <i />
                      <span className="n">{agentLabel(a)}</span>
                      <span className="d">{a.usage ? tokens(usageWork(a.usage)) : e != null ? dur(e) : standing(a)}</span>
                    </button>
                  );
                })}
                {!p.total ? <span className="rt-idle">not started</span> : null}
              </div>
            ))}
          </div>
        ) : (
          <div className="lb-empty">{r.state === 'running' ? 'No agents started yet.' : 'It started no agents.'}</div>
        )}
        {r.resultPreview?.trim() && r.state !== 'running' ? (
          <div className="rt-result">
            <h6>What it returned</h6>
            <pre>{maskSecrets(r.resultPreview).text}</pre>
          </div>
        ) : null}
      </div>
    </div>
  );
}
