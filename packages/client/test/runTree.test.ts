import { describe, expect, it } from 'vitest';
import type { AgentInfo, AgentState, WorkflowRun } from '@cora/shared';
import {
  agentElapsed,
  agentLabel,
  below,
  buildRunTree,
  findNode,
  finished,
  flatten,
  foldedByDefault,
  kindWord,
  nowLine,
  outliers,
  phaseState,
  pipeline,
  summary,
  timesWord,
  whole,
  withWorkflow,
  workflowElapsed,
  workflowsBySession,
  type RunNode,
  type WorkflowNode,
} from '../src/lib/runTree';
import { tokens } from '../src/lib/format';

const main: AgentInfo = { sessionId: 's', agentId: 'main', parentAgentId: null, parentToolUseId: null, label: 'main', agentType: 'main', colorIdx: -1, startedAt: 0, endedAt: null, state: 'working' };
const ag = (agentId: string, startedAt: number, state: AgentState = 'working', more: Partial<AgentInfo> = {}): AgentInfo => ({
  sessionId: 's',
  agentId,
  parentAgentId: 'main',
  parentToolUseId: null,
  label: agentId,
  agentType: 'general-purpose',
  colorIdx: 0,
  startedAt,
  endedAt: state === 'done' ? startedAt + 1000 : null,
  state,
  ...more,
});
const use = (n: number) => ({ input: n, output: 0, cacheRead: 0, cacheWrite: 0 });
const run = (more: Partial<WorkflowRun> = {}): WorkflowRun => ({ sessionId: 's', runId: 'r1', name: 'review', phases: ['Find', 'Fix'], state: 'running', startedAt: 50, agentIds: [], ...more });
const wf = (agentId: string, startedAt: number, phase: string | undefined, state: AgentState = 'working', more: Partial<AgentInfo> = {}) =>
  ag(agentId, startedAt, state, { kind: 'workflow', workflow: { runId: 'r1', ...(phase ? { phase } : {}), label: `do ${agentId}` }, ...more });
/** the tree as indented names, to read in a test */
const shape = (n: RunNode, d = 0): string[] => [`${'  '.repeat(d)}${n.t === 'agent' ? n.agent.agentId : n.t === 'workflow' ? `[${n.run.name}]` : `(${n.title})`}`, ...n.children.flatMap((k) => shape(k, d + 1))];

describe('the run tree', () => {
  it('puts each agent under the one that started it, siblings in the order they started', () => {
    const t = buildRunTree([ag('c', 30), main, ag('b', 20), ag('a', 10), ag('a1', 40, 'working', { parentAgentId: 'a' }), ag('a0', 15, 'done', { parentAgentId: 'a' })]);
    expect(shape(t)).toEqual(['main', '  a', '    a0', '    a1', '  b', '  c']);
    // order is the start order whatever the states are: a row never moves when its agent finishes
    const later = buildRunTree([main, ag('a', 10, 'done'), ag('b', 20), ag('c', 30, 'done')]);
    expect(shape(later)).toEqual(['main', '  a', '  b', '  c']);
  });

  it('reads old records: no kind, no usage, no main, a parent it has never heard of, a loop of parents', () => {
    const t = buildRunTree([ag('x', 5, 'done', { parentAgentId: 'gone' }), ag('y', 6, 'idle', { parentAgentId: null }), ag('p', 7, 'working', { parentAgentId: 'q' }), ag('q', 8, 'working', { parentAgentId: 'p' })]);
    expect(t.agent.agentId).toBe('main');
    expect(shape(t)).toEqual(['main', '  x', '  y', '  p', '    q']);
    expect(whole(t)).toMatchObject({ agents: 5, counted: 0, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } });
    expect(outliers(t).size).toBe(0);
    expect(kindWord(t.children[0].t === 'agent' ? t.children[0].agent : main)).toBeNull();
    expect(nowLine(ag('x', 5, 'done'))).toBeNull();
    expect(buildRunTree([]).children).toEqual([]);
  });

  it('groups a workflow run by phase in declared order, with Other last, under the agent that started its agents', () => {
    const agents = [main, ag('lead', 10), wf('w3', 70, 'Fix'), wf('w1', 60, 'Find', 'done'), wf('w2', 61, 'Find'), wf('w4', 80, 'Elsewhere'), wf('w5', 81, undefined)].map((a) => (a.kind === 'workflow' ? { ...a, parentAgentId: 'lead' } : a));
    // an agent a workflow agent started sits under that agent, not in the phase
    agents.push(ag('helper', 90, 'working', { parentAgentId: 'w2', workflow: { runId: 'r1', phase: 'Find' } }));
    const t = buildRunTree(agents, [run({ agentIds: ['w2', 'w1', 'w3', 'w4', 'w5'] })]);
    expect(shape(t)).toEqual(['main', '  lead', '    [review]', '      (Find)', '        w2', '          helper', '        w1', '      (Fix)', '        w3', '      (Other)', '        w4', '        w5']);
    const w = findNode(t, 'w:r1') as WorkflowNode;
    expect(w.inferred).toBe(false);
    expect(pipeline(w).map((p) => [p.title, p.done, p.total, p.state, p.other])).toEqual([
      ['Find', 1, 2, 'running', false],
      ['Fix', 0, 1, 'running', false],
      ['Other', 0, 2, 'running', true],
    ]);
    expect(agentLabel(agents[2])).toBe('do w3');
    expect(kindWord(agents[2])).toBe('workflow');
  });

  it('shows a declared phase that has no agents yet, and a run with no agents at all', () => {
    const t = buildRunTree([main, wf('w1', 60, 'Find')], [run()]);
    expect(shape(t)).toEqual(['main', '  [review]', '    (Find)', '      w1', '    (Fix)']);
    expect(pipeline(findNode(t, 'w:r1') as WorkflowNode).map((p) => p.state)).toEqual(['running', 'pending']);
    const bare = buildRunTree([main], [run({ phases: [] })]);
    expect(shape(bare)).toEqual(['main', '  [review]']);
    expect(pipeline(findNode(bare, 'w:r1') as WorkflowNode)).toEqual([]);
  });

  it('a run that declares no phases holds its agents directly, as one group', () => {
    const t = buildRunTree([main, wf('w1', 60, undefined, 'done'), wf('w2', 61, 'Made up')], [run({ phases: [] })]);
    expect(shape(t)).toEqual(['main', '  [review]', '    w1', '    w2']);
    expect(pipeline(findNode(t, 'w:r1') as WorkflowNode).map((p) => [p.title, p.done, p.total])).toEqual([['Agents', 1, 2]]);
  });

  it("makes up the run when the server sent none: its agents' phases in the order first seen", () => {
    const t = buildRunTree([main, wf('w1', 60, 'B', 'done'), wf('w2', 61, 'A', 'done'), wf('w3', 62, 'B', 'done')]);
    expect(shape(t)).toEqual(['main', '  [Workflow]', '    (B)', '      w1', '      w3', '    (A)', '      w2']);
    const w = findNode(t, 'w:r1') as WorkflowNode;
    expect(w.inferred).toBe(true);
    expect(w.run).toMatchObject({ state: 'done', startedAt: 60, endedAt: 1062, agentIds: ['w1', 'w2', 'w3'] });
    expect(workflowElapsed(w, 99_999)).toBe(1002);
  });

  it('counts and sums: the agents below a node, with or without the node', () => {
    const t = buildRunTree([{ ...main, usage: use(1000) }, ag('a', 10, 'done', { usage: use(200) }), ag('b', 20, 'thinking', { usage: { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 } }), ag('c', 30, 'idle')]);
    expect(below(t)).toEqual({ agents: 3, running: 1, done: 1, counted: 2, usage: { input: 201, output: 2, cacheRead: 3, cacheWrite: 4 } });
    expect(whole(t)).toMatchObject({ agents: 4, running: 2, counted: 3, usage: { input: 1201 } });
    expect(summary(t)).toBe('3 agents, 1 running, 1 done');
    expect(summary(buildRunTree([main, ag('a', 10, 'done')]))).toBe('1 agent, 1 done');
    expect(summary(t.children[0])).toBe('');
  });
});

describe('folding', () => {
  const many = (state: AgentState) => Array.from({ length: 14 }, (_, i) => wf(`w${String(i).padStart(2, '0')}`, 100 + i, i < 7 ? 'Find' : 'Fix', i < 7 ? 'done' : state));

  it('folds nothing while the tree is short', () => {
    const t = buildRunTree([main, ag('a', 10, 'done'), ag('a1', 11, 'done', { parentAgentId: 'a' })]);
    expect(foldedByDefault(t).size).toBe(0);
    expect(flatten(t, foldedByDefault(t)).map((r) => [r.node.id, r.depth])).toEqual([['a:main', 0], ['a:a', 1], ['a:a1', 2]]);
  });

  it('with many rows, folds the subtrees that have finished and leaves running ones open; never the root', () => {
    const t = buildRunTree([{ ...main, state: 'idle' }, ...many('working')], [run()]);
    const folded = foldedByDefault(t);
    expect([...folded]).toEqual(['p:r1:0']);
    const rows = flatten(t, folded);
    expect(rows.map((r) => r.node.id)).toEqual(['a:main', 'w:r1', 'p:r1:0', 'p:r1:1', ...many('working').slice(7).map((a) => `a:${a.agentId}`)]);
    expect(rows[2]).toMatchObject({ folded: true, depth: 2, parent: 'w:r1' });
    expect(summary(rows[2].node)).toBe('7 agents, 7 done');
    // the whole run done and ended: it folds as one line; the root stays open even when the session's agent is done
    const done = buildRunTree([{ ...main, state: 'done' }, ...many('done')], [run({ state: 'done', endedAt: 9000 })]);
    expect(finished(done)).toBe(true);
    expect(flatten(done, foldedByDefault(done)).map((r) => r.node.id)).toEqual(['a:main', 'w:r1']);
    // agents all done but the run still going: the run stays open
    const going = buildRunTree([main, ...many('done')], [run()]);
    expect(foldedByDefault(going).has('w:r1')).toBe(false);
  });

  it('what you folded or opened yourself wins', () => {
    const t = buildRunTree([main, ...many('working')], [run()]);
    const byDefault = foldedByDefault(t);
    const opened = flatten(t, byDefault, new Map([['p:r1:0', false]]));
    expect(opened.filter((r) => r.parent === 'p:r1:0')).toHaveLength(7);
    const shut = flatten(t, byDefault, new Map([['w:r1', true]]));
    expect(shut.map((r) => r.node.id)).toEqual(['a:main', 'w:r1']);
    // a row with nothing under it is never folded
    expect(flatten(buildRunTree([main, ag('a', 1)]), new Set(['a:a']))[1].folded).toBe(false);
  });
});

describe('cost', () => {
  it('marks an agent far above the median of the agents beside it, from four with a count', () => {
    const base = [main, ag('a', 1, 'done', { usage: use(10_000) }), ag('b', 2, 'done', { usage: use(12_000) }), ag('c', 3, 'done', { usage: use(11_000) })];
    // three siblings: too few to say
    expect(outliers(buildRunTree([...base.slice(0, 3), ag('big', 4, 'done', { usage: use(900_000) })])).size).toBe(0);
    const o = outliers(buildRunTree([...base, ag('big', 4, 'done', { usage: use(90_000) }), ag('none', 5)]));
    expect([...o.keys()]).toEqual(['big']);
    expect(o.get('big')).toMatchObject({ total: 90_000, median: 11_500, group: 4 });
    expect(timesWord(o.get('big')!.times)).toBe('7.8x');
    // exactly three times the median is not "far above"
    expect(outliers(buildRunTree([...base, ag('d', 4, 'done', { usage: use(31_500) })])).size).toBe(0);
    expect(timesWord(12.4)).toBe('12x');
    expect(timesWord(4)).toBe('4x');
  });

  it("compares within a group: a phase's agents with each other, not with the next phase's", () => {
    const find = ['f1', 'f2', 'f3', 'f4'].map((id, i) => wf(id, 10 + i, 'Find', 'done', { usage: use(id === 'f4' ? 50_000 : 1000) }));
    const fix = ['x1', 'x2', 'x3', 'x4'].map((id, i) => wf(id, 20 + i, 'Fix', 'done', { usage: use(60_000) }));
    expect([...outliers(buildRunTree([main, ...find, ...fix], [run()])).keys()]).toEqual(['f4']);
  });

  it('formats tokens compactly', () => {
    expect([950, 1234, 34_000, 1_200_000, 12_000_000].map(tokens)).toEqual(['950', '1.2k', '34k', '1.2M', '12M']);
  });
});

describe('a row', () => {
  it('says the report once done, else the latest tool call, else the brief', () => {
    expect(nowLine(ag('a', 1, 'working', { lastTool: { name: 'Bash', summary: 'npm\n  test', at: 5 }, briefPreview: 'Find it' }))).toEqual({ kind: 'tool', name: 'Bash', summary: 'npm test' });
    expect(nowLine(ag('a', 1, 'done', { lastTool: { name: 'Bash', at: 5 }, reportPreview: ' Found\nit. ' }))).toEqual({ kind: 'report', text: 'Found it.' });
    expect(nowLine(ag('a', 1, 'thinking', { briefPreview: 'Find it' }))).toEqual({ kind: 'brief', text: 'Find it' });
    expect(nowLine(ag('a', 1, 'idle', { lastTool: { name: 'Read', at: 5 } }))).toEqual({ kind: 'tool', name: 'Read', summary: '' });
  });

  it('times an agent from its start to its end, or to now while it runs', () => {
    expect(agentElapsed(ag('a', 1000), 4000)).toBe(3000);
    expect(agentElapsed(ag('a', 1000, 'done'), 99_000)).toBe(1000);
    expect(agentElapsed({ startedAt: 1000, endedAt: null, state: 'done' }, 4000)).toBeNull();
    expect(agentElapsed(main, 4000)).toBeNull();
  });

  it('a phase is pending, running, done, or stopped short by a run that ended', () => {
    expect(phaseState([], true)).toBe('pending');
    expect(phaseState([ag('a', 1, 'done')], true)).toBe('done');
    expect(phaseState([ag('a', 1, 'done'), ag('b', 2, 'idle')], true)).toBe('running');
    expect(phaseState([ag('a', 1, 'done'), ag('b', 2, 'idle')], false)).toBe('stopped');
  });

  it('times a workflow run: to now while it runs, to its end, or to its last agent when no end was sent', () => {
    const node = (r: WorkflowRun, agents: AgentInfo[] = []) => findNode(buildRunTree([main, ...agents], [r]), 'w:r1') as WorkflowNode;
    expect(workflowElapsed(node(run()), 1050)).toBe(1000);
    expect(workflowElapsed(node(run({ state: 'done', endedAt: 250 })), 9999)).toBe(200);
    expect(workflowElapsed(node(run({ state: 'stopped' }), [wf('w1', 60, 'Find', 'done')]), 9999)).toBe(1010);
    expect(workflowElapsed(node(run({ state: 'failed' })), 9999)).toBeNull();
  });
});

describe("the store's runs", () => {
  it('keeps each session’s runs oldest first, and a changed run replaces the one with its id', () => {
    const a = run({ runId: 'a', startedAt: 20 });
    const b = run({ runId: 'b', startedAt: 10 });
    const other = run({ sessionId: 't', runId: 'c' });
    const all = workflowsBySession([a, b, other]);
    expect(all.s.map((r) => r.runId)).toEqual(['b', 'a']);
    expect(all.t).toEqual([other]);
    const next = withWorkflow(all, { ...b, state: 'done' });
    expect(next.s.map((r) => [r.runId, r.state])).toEqual([['b', 'done'], ['a', 'running']]);
    expect(next.t).toBe(all.t);
    expect(withWorkflow({}, a)).toEqual({ s: [a] });
  });
});

describe('a workflow under the agent that started it', () => {
  it('hangs under the agent whose tool call started it, not where its first agent hangs', () => {
    const lead = ag('lead', 10);
    // the workflow's agents report the session's own agent as their parent; the run itself was started by lead
    const w1 = ag('w1', 60, 'working', { workflow: { runId: 'r1', phase: 'Find' } });
    const tree = buildRunTree([lead, w1], [run({ by: 'lead', agentIds: ['w1'] })]);
    const under = tree.children.find((n) => n.t === 'agent' && n.agent.agentId === 'lead')!;
    expect(under.children.map((n) => n.t)).toEqual(['workflow']);
    expect(tree.children.some((n) => n.t === 'workflow')).toBe(false);
  });
  it('falls back to its first agent when the starter is not known or not on the tree', () => {
    const w1 = ag('w1', 60, 'working', { workflow: { runId: 'r1', phase: 'Find' } });
    for (const by of [undefined, 'gone']) expect(buildRunTree([w1], [run({ by, agentIds: ['w1'] })]).children.map((n) => n.t)).toEqual(['workflow']);
  });
});
