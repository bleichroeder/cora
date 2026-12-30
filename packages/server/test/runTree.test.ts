import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentInfo, ServerMsg, WorkflowRun } from '@cora/shared';
import { loadConfig } from '../src/config';
import { hookToEvents, peerMessage } from '../src/hooks/normalize';
import { Hub } from '../src/hub';
import { createPipeline } from '../src/pipeline';
import { Registry } from '../src/registry';
import { DETAIL_MAX, RunTree, readAgentTexts } from '../src/runTree';
import { startServer } from '../src/server';
import { Store } from '../src/store';
import { transcriptFor } from '../src/toolDetail';
import { Tailer, tailInfo, type TailInfo } from '../src/transcript/tailer';

// Fixtures shaped as Claude Code 2.1.358 writes them: a session's transcript, its agents' beside it
// (<sid>/subagents/agent-<id>.jsonl and .meta.json), a workflow run's a level down with its journal
// (<sid>/subagents/workflows/<runId>/), the run's script and final state under <sid>/workflows/.

const SID = '11111111-2222-4333-8444-555555555555';
const RUN = 'wf_9f2c41d07a';
const T0 = Date.parse('2026-12-20T10:00:00.000Z');
const iso = (s: number) => new Date(T0 + s * 1000).toISOString();
const line = (o: object) => JSON.stringify(o) + '\n';
const U = (input: number, output: number, read = 0, write = 0) => ({ input_tokens: input, output_tokens: output, cache_read_input_tokens: read, cache_creation_input_tokens: write });
const side = (aid: string, s: number, o: object) => ({ parentUuid: null, isSidechain: true, agentId: aid, sessionId: SID, cwd: 'C:\\work\\demo', gitBranch: 'main', timestamp: iso(s), uuid: `${aid}-${s}-${Math.random().toString(36).slice(2, 8)}`, ...o });
const user = (aid: string, s: number, content: unknown, extra: object = {}) => side(aid, s, { type: 'user', message: { role: 'user', content }, ...extra });
const asst = (aid: string, s: number, id: string, usage: object, content: unknown[], model = 'claude-sonnet-5-5') => side(aid, s, { type: 'assistant', message: { id, model, role: 'assistant', type: 'message', content, usage } });
const text = (t: string) => ({ type: 'text', text: t });
const use = (id: string, name: string, input: object) => ({ type: 'tool_use', id, name, input });
const SCRIPT = `export const meta = { name: 'red-green', description: 'Write a failing test, then make it pass', phases: [{ title: 'Write' }, { title: 'Review' }] };\nexport default async function run(ctx) { return ctx; }\n`;
const hookBase = { session_id: SID, transcript_path: '', cwd: 'C:\\work\\demo', permission_mode: 'default', model: 'claude-opus-5-5' };
const notification = (o: { task: string; tool?: string; status?: string; result?: string; usage?: string; more?: string }) =>
  `<task-notification>\n<task-id>${o.task}</task-id>\n${o.tool ? `<tool-use-id>${o.tool}</tool-use-id>\n` : ''}<output-file>C:\\tmp\\${o.task}.output</output-file>\n<status>${o.status ?? 'completed'}</status>\n<summary>finished</summary>\n${o.result != null ? `<result>${o.result}</result>\n` : ''}${o.more ?? ''}<usage>${o.usage ?? '<subagent_tokens>41200</subagent_tokens><tool_uses>3</tool_uses><duration_ms>9000</duration_ms>'}</usage>\n</task-notification>`;

let root: string;
let stores: Store[] = [];
let tailers: Tailer[] = [];
const proj = () => join(root, 'C--work-demo');
const sdir = () => join(proj(), SID);
const subs = () => join(sdir(), 'subagents');
const runDir = (run = RUN) => join(subs(), 'workflows', run);
const mainFile = () => join(proj(), `${SID}.jsonl`);

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'cora-runtree-'));
  mkdirSync(runDir(), { recursive: true });
  mkdirSync(join(sdir(), 'workflows', 'scripts'), { recursive: true });
  hookBase.transcript_path = mainFile();
});
afterEach(async () => {
  vi.useRealTimers();
  for (const t of tailers) await t.stop();
  for (const s of stores) s.close();
  stores = [];
  tailers = [];
  rmSync(root, { recursive: true, force: true });
});

function setup(o: { coalesceMs?: number; db?: string } = {}) {
  const store = new Store(o.db ?? ':memory:');
  stores.push(store);
  const agents: AgentInfo[] = [];
  const runs: WorkflowRun[] = [];
  const registry = new Registry(store, () => {});
  const tree = new RunTree({ store, publishAgent: (a) => agents.push(a), publishWorkflow: (r) => runs.push(r), agentDone: (sid, aid, ts) => registry.agentStopped(sid, aid, ts), coalesceMs: o.coalesceMs ?? 0 });
  const hub = new Hub(store, () => []);
  const pipeline = createPipeline(store, registry, hub, undefined, { runTree: tree });
  const tailer = new Tailer(root, (file, objs, info) => pipeline.ingestTranscript(file, objs, info), { watch: false, reads: { get: (f) => store.readOffset(f), set: (f, n) => store.setReadOffset(f, n) } });
  tailers.push(tailer);
  const hook = (event: string, extra: object, now = T0) => pipeline.ingestHook(event, { ...hookBase, hook_event_name: event, ...extra }, now);
  const agent = (aid: string) => store.getAgent(SID, aid)!;
  return { store, registry, tree, hub, pipeline, tailer, hook, agent, agents, runs };
}

/** A subagent's transcript: its brief, then replies (one API response over two lines, with one id and one usage). */
function writeSubagent(aid: string, o: { meta?: object } = {}) {
  writeFileSync(join(subs(), `agent-${aid}.meta.json`), JSON.stringify({ agentType: 'general-purpose', isBuiltIn: true, isFork: false, description: 'Read the parser', toolUseId: 'toolu_spawn1', spawnDepth: 1, requestShape: 'background', model: 'claude-sonnet-5-5', modelNotNamed: true, ...o.meta }));
  writeFileSync(
    join(subs(), `agent-${aid}.jsonl`),
    line(user(aid, 1, 'Read the parser and say what it drops.')) +
      // Claude Code's own bookkeeping, tens of KB a line: never parsed (this one isn't even JSON past its start)
      `{"type":"api-request-blob","sessionId":"${SID}","agentId":"${aid}","hash":"x","message":{"role":"system","content":[{{{ not json\n` +
      line(asst(aid, 2, 'msg_A', U(100, 40, 9000, 500), [{ type: 'thinking', thinking: '' }])) +
      line(asst(aid, 2, 'msg_A', U(100, 40, 9000, 500), [use('toolu_r1', 'Read', { file_path: 'C:\\work\\demo\\src\\parse.ts' })])) +
      line(user(aid, 3, [{ type: 'tool_result', tool_use_id: 'toolu_r1', content: 'export function parse() {}' }])) +
      line(asst(aid, 4, 'msg_B', U(20, 300, 9600, 0), [use('toolu_g1', 'Grep', { pattern: 'drop', path: 'src' })])) +
      line(user(aid, 5, [{ type: 'tool_result', tool_use_id: 'toolu_g1', content: 'src/parse.ts:12' }])) +
      line(asst(aid, 6, 'msg_C', U(10, 80, 9900, 0), [text('It drops meta lines.\n\nNothing else.')])),
  );
}

describe('tailing where agents live', () => {
  it("a workflow run's agents and its journal are found a level down, and named for what they are", () => {
    const at = (...p: string[]) => tailInfo(root, join(root, ...p));
    expect(at('C--p', `${SID}.jsonl`)).toEqual({ projectSlug: 'C--p', sessionId: SID, agentId: 'main' });
    expect(at('C--p', SID, 'subagents', 'agent-a1b2.jsonl')).toEqual({ projectSlug: 'C--p', sessionId: SID, agentId: 'a1b2' });
    expect(at('C--p', SID, 'subagents', 'workflows', RUN, 'agent-a9.jsonl')).toEqual({ projectSlug: 'C--p', sessionId: SID, agentId: 'a9', runId: RUN });
    expect(at('C--p', SID, 'subagents', 'workflows', RUN, 'journal.jsonl')).toEqual({ projectSlug: 'C--p', sessionId: SID, agentId: 'main', runId: RUN, journal: true });
    // nothing else there is a transcript
    expect(at('C--p', SID, 'subagents', 'workflows', RUN, 'notes.jsonl')).toBeNull();
    expect(at('C--p', SID, 'subagents', 'workflows', 'not a run', 'agent-a9.jsonl')).toBeNull();
    expect(at('C--p', SID, 'workflows', 'scripts', 'x.jsonl')).toBeNull();
    // and the tool-detail read finds such an agent's transcript
    expect(transcriptFor(join(root, 'C--p', `${SID}.jsonl`), SID, 'a9', RUN)).toBe(join(root, 'C--p', SID, 'subagents', 'workflows', RUN, 'agent-a9.jsonl'));
  });

  it('reads them on start and as they appear; API bookkeeping lines are skipped unparsed; the first lines say so', async () => {
    const got: Array<{ objs: any[]; info: TailInfo }> = [];
    const t = new Tailer(root, (_f, objs, info) => got.push({ objs, info }), { watch: false });
    tailers.push(t);
    writeFileSync(join(runDir(), 'agent-awf1.jsonl'), `{"type":"api-request-shape","sessionId":"x","shapeHash":"h", <<< huge, not even JSON\n` + line({ n: 1 }));
    writeFileSync(join(runDir(), 'journal.jsonl'), line({ type: 'started', key: 'k1', agentId: 'awf1', label: 'red-writer', phase: 'Write' }));
    await t.start();
    expect(t.badLines).toBe(0);
    expect(got.find((g) => g.info.agentId === 'awf1')).toMatchObject({ objs: [{ n: 1 }], info: { runId: RUN, first: true } });
    expect(got.find((g) => g.info.journal)).toMatchObject({ objs: [{ type: 'started', agentId: 'awf1' }], info: { runId: RUN, journal: true, first: true } });
    got.length = 0;
    // more of the same file is not its start; a run started later is found by the poll
    appendFileSync(join(runDir(), 'agent-awf1.jsonl'), line({ n: 2 }));
    mkdirSync(runDir('wf_later'), { recursive: true });
    writeFileSync(join(runDir('wf_later'), 'agent-awf7.jsonl'), line({ n: 7 }));
    await t.pollOnce();
    expect(got.find((g) => g.info.agentId === 'awf1')!.info.first).toBeUndefined();
    expect(got.find((g) => g.info.agentId === 'awf7')).toMatchObject({ objs: [{ n: 7 }], info: { runId: 'wf_later', first: true } });
  });
});

describe("an agent's row, from its transcript and meta file", () => {
  it('usage is counted once per API response, tool calls and the latest tool with it', async () => {
    const h = setup();
    writeSubagent('a1');
    await h.tailer.start();
    const a = h.agent('a1');
    // msg_A is two lines with one usage: once. input 100+20+10, output 40+300+80, cache read and write summed
    expect(a.usage).toEqual({ input: 130, output: 420, cacheRead: 28500, cacheWrite: 500 });
    expect(a.toolCalls).toBe(2);
    expect(a.lastTool).toMatchObject({ name: 'Grep', at: T0 + 4000 });
    expect(a.lastTool!.summary).toContain('drop');
    expect(a.briefPreview).toBe('Read the parser and say what it drops.');
    // from its meta file: what it is, its label and the call that started it
    expect(a).toMatchObject({ kind: 'subagent', label: 'Read the parser', parentToolUseId: 'toolu_spawn1', agentType: 'general-purpose' });
    // more of it later adds on (and a line seen again, as after a rewrite, isn't counted twice)
    appendFileSync(join(subs(), 'agent-a1.jsonl'), line(asst('a1', 7, 'msg_C', U(10, 80, 9900, 0), [text('again')])) + line(asst('a1', 8, 'msg_D', U(5, 5, 0, 0), [text('more')])));
    await h.tailer.pollOnce();
    expect(h.agent('a1').usage).toEqual({ input: 135, output: 425, cacheRead: 28500, cacheWrite: 500 });
  });

  it("a fork's first lines are its parent's: neither their usage nor their tool call is the fork's", async () => {
    const h = setup();
    writeFileSync(join(subs(), 'agent-af1.meta.json'), JSON.stringify({ agentType: 'fork', isBuiltIn: true, isFork: true, description: 'Try the other fix', toolUseId: 'toolu_fork', spawnDepth: 1, requestShape: 'background', model: 'claude-opus-5-5' }));
    writeFileSync(
      join(subs(), 'agent-af1.jsonl'),
      // inherited: the parent's reply that made the fork, with the parent's (large) usage
      line(asst('af1', 0, 'msg_parent', U(900, 700, 150_000, 4000), [use('toolu_fork', 'Agent', { description: 'Try the other fix', prompt: 'Try it with a queue.' })], 'claude-opus-5-5')) +
        line(user('af1', 1, [{ type: 'tool_result', tool_use_id: 'toolu_fork', content: 'forked' }, text('Try it with a queue.')])) +
        line(asst('af1', 2, 'msg_own', U(50, 60, 151_000, 200), [use('toolu_e1', 'Edit', { file_path: 'C:\\work\\demo\\src\\q.ts', old_string: 'a', new_string: 'b' })], 'claude-opus-5-5')),
    );
    await h.tailer.start();
    const a = h.agent('af1');
    expect(a.kind).toBe('fork');
    expect(a.usage).toEqual({ input: 50, output: 60, cacheRead: 151_000, cacheWrite: 200 });
    expect(a.toolCalls).toBe(1);
    expect(a.lastTool?.name).toBe('Edit');
    expect(a.briefPreview).toBe('Try it with a queue.');
    // read back from disk, the parent's words are not its report
    expect(await readAgentTexts(join(subs(), 'agent-af1.jsonl'), { fork: true })).toMatchObject({ brief: 'Try it with a queue.' });
  });

  it('a fork known only after its transcript was read (the hook came later) is recounted without the inheritance', () => {
    const h = setup();
    const file = join(subs(), 'agent-af2.jsonl');
    h.pipeline.ingestTranscript(file, [asst('af2', 0, 'msg_parent', U(900, 700, 150_000, 4000), [text('I will fork.')]), user('af2', 1, 'Try it with a queue.'), asst('af2', 2, 'msg_own', U(50, 60, 0, 0), [text('ok')])], { sessionId: SID, agentId: 'af2', projectSlug: 'C--work-demo', first: true });
    expect(h.agent('af2').usage!.input).toBe(950);
    h.hook('SubagentStart', { agent_id: 'af2', agent_type: 'fork' });
    expect(h.agent('af2')).toMatchObject({ kind: 'fork', usage: { input: 50, output: 60, cacheRead: 0, cacheWrite: 0 } });
  });

  it("a worktree agent's meta gives its worktree (its records' branch is the parent's: not used); a named model shows", async () => {
    const h = setup();
    h.registry.updateSessionMeta(SID, { model: 'claude-sonnet-5-5[1m]' });
    writeSubagent('aw1', { meta: { description: 'Fix the flaky test', worktreePath: 'C:\\work\\demo\\.claude\\worktrees\\fix-flaky', worktreeBranch: 'worktree-fix-flaky', spawnedWithWorktree: true } });
    writeSubagent('aw2', { meta: { description: 'Same model, named', modelNotNamed: false } });
    writeSubagent('aw3', { meta: { description: 'Another model', model: 'claude-haiku-5-5' } });
    await h.tailer.start();
    expect(h.agent('aw1').worktree).toEqual({ path: 'C:\\work\\demo\\.claude\\worktrees\\fix-flaky', branch: 'worktree-fix-flaky' });
    // the session's own model, not named: nothing to say
    expect(h.agent('aw1').model).toBeUndefined();
    expect(h.agent('aw2').model).toBe('claude-sonnet-5-5');
    expect(h.agent('aw3').model).toBe('claude-haiku-5-5');
    // a background agent's notification names its worktree too
    h.hook('PreToolUse', { tool_name: 'Agent', tool_use_id: 'toolu_w9', tool_input: { description: 'Bisect', prompt: 'Bisect it.', isolation: 'worktree' } });
    h.hook('PostToolUse', { tool_name: 'Agent', tool_use_id: 'toolu_w9', tool_input: { description: 'Bisect', prompt: 'Bisect it.', isolation: 'worktree' }, tool_response: { isAsync: true, status: 'async_launched', agentId: 'aw9', description: 'Bisect', prompt: 'Bisect it.', resolvedModel: 'claude-sonnet-5-5' } });
    h.hook('UserPromptSubmit', { prompt_id: 'p9', prompt: notification({ task: 'aw9', tool: 'toolu_w9', result: 'Bisected: it is commit 4f1c.', more: '<worktree><worktreePath>C:\\work\\demo\\.claude\\worktrees\\bisect</worktreePath><worktreeBranch>worktree-bisect</worktreeBranch></worktree>\n' }) });
    expect(h.agent('aw9')).toMatchObject({ worktree: { path: 'C:\\work\\demo\\.claude\\worktrees\\bisect', branch: 'worktree-bisect' }, reportPreview: 'Bisected: it is commit 4f1c.' });
  });

  it('a teammate is one from its spawn (its name its label), and from its meta file', async () => {
    const h = setup();
    const input = { description: 'Scout the API', prompt: 'Map the endpoints.', name: 'scout', team_name: 'recon' };
    h.hook('PreToolUse', { tool_name: 'Agent', tool_use_id: 'toolu_tm', tool_input: input });
    h.hook('SubagentStart', { agent_id: 'ascout-4e1f', agent_type: 'scout' });
    h.hook('PostToolUse', { tool_name: 'Agent', tool_use_id: 'toolu_tm', tool_input: input, tool_response: { status: 'teammate_spawned', agentId: 'ascout-4e1f', teammate_id: 'scout@recon', name: 'scout', color: 'blue', team_name: 'recon', agent_type: 'general-purpose', model: 'claude-sonnet-5-5' } });
    expect(h.agent('ascout-4e1f')).toMatchObject({ kind: 'teammate', label: 'scout', briefPreview: 'Map the endpoints.', model: 'claude-sonnet-5-5', starts: 1 });
    h.tree.meta(SID, 'ascout-9a', { agentType: 'scout', taskKind: 'in_process_teammate', teamName: 'recon', name: 'mapper', color: 'green', spawnedAgentType: 'general-purpose' });
    h.hook('SubagentStart', { agent_id: 'ascout-9a', agent_type: 'mapper' });
    expect(h.agent('ascout-9a')).toMatchObject({ kind: 'teammate', label: 'mapper' });
  });
});

describe('the brief, from the tool call that started the agent', () => {
  const brief = 'Check   every hook payload\nagainst the CLI.\n\n' + 'Then report. '.repeat(40);
  const input = { description: 'Verify hooks', prompt: brief, subagent_type: 'general-purpose', model: 'sonnet' };
  const response = { isAsync: true, status: 'async_launched', agentId: 'ab1', description: 'Verify hooks', prompt: brief, resolvedModel: 'claude-sonnet-5-5', outputFile: 'C:\\tmp\\ab1.output', canContinueAgent: true };
  const want = { kind: 'subagent', label: 'Verify hooks', parentAgentId: 'main', parentToolUseId: 'toolu_b1', model: 'claude-sonnet-5-5', starts: 1, state: 'thinking', endedAt: null };

  for (const order of ['SubagentStart first', 'PostToolUse first'] as const) {
    it(`joins the agent whichever comes first (${order})`, async () => {
      const h = setup();
      h.hook('PreToolUse', { tool_name: 'Agent', tool_use_id: 'toolu_b1', tool_input: input });
      const start = () => h.hook('SubagentStart', { agent_id: 'ab1', agent_type: 'general-purpose' });
      const post = () => h.hook('PostToolUse', { tool_name: 'Agent', tool_use_id: 'toolu_b1', tool_input: input, tool_response: response });
      if (order === 'SubagentStart first') start(), post();
      else post(), start();
      const a = h.agent('ab1');
      expect(a).toMatchObject(want);
      // the start of it on the row, on one line; the whole of it kept for the asking
      expect(a.briefPreview).toHaveLength(240);
      expect(a.briefPreview!.startsWith('Check every hook payload against the CLI. Then report.')).toBe(true);
      expect(h.store.listAgents(SID).filter((x) => x.agentId !== 'main')).toHaveLength(1);
      expect((await h.tree.detail(SID, 'ab1'))!.brief).toBe(brief);
    });
  }

  it('a model the call did not name, and the same as the session, is left off', () => {
    const h = setup();
    h.registry.updateSessionMeta(SID, { model: 'claude-sonnet-5-5[1m]' });
    const plain = { description: 'Verify hooks', prompt: brief };
    h.hook('PreToolUse', { tool_name: 'Agent', tool_use_id: 'toolu_b1', tool_input: plain });
    h.hook('PostToolUse', { tool_name: 'Agent', tool_use_id: 'toolu_b1', tool_input: plain, tool_response: response });
    expect(h.agent('ab1').model).toBeUndefined();
  });

  it('a forked session says so in the answer to the call', () => {
    const h = setup();
    const fork = { description: 'Try plan B', prompt: 'Try plan B.' };
    h.hook('PreToolUse', { tool_name: 'Agent', tool_use_id: 'toolu_f1', tool_input: fork });
    h.hook('PostToolUse', { tool_name: 'Agent', tool_use_id: 'toolu_f1', tool_input: fork, tool_response: { ...response, agentId: 'af9', builtInFork: true } });
    h.hook('SubagentStart', { agent_id: 'af9', agent_type: 'fork' });
    expect(h.agent('af9')).toMatchObject({ kind: 'fork', parentToolUseId: 'toolu_f1' });
  });
});

describe('a report handed back with the harness\'s own tool', () => {
  it('is the report: the note that follows it (the stop\'s last words, the notification\'s result) is not', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ab-handback-'));
    const file = join(dir, 'agent-ah1.jsonl');
    const note = 'This agent\'s report was delivered to you as a message from "ah1" (its SubagentHandback call). Read it there; it is not repeated here.';
    writeFileSync(
      file,
      line({ type: 'user', isSidechain: true, agentId: 'ah1', timestamp: iso(1), message: { role: 'user', content: 'Find the cause.' } }) +
        line({ type: 'assistant', isSidechain: true, agentId: 'ah1', timestamp: iso(2), message: { id: 'm1', role: 'assistant', content: [{ type: 'text', text: 'Looking.' }] } }) +
        line({ type: 'assistant', isSidechain: true, agentId: 'ah1', timestamp: iso(3), message: { id: 'm2', role: 'assistant', content: [{ type: 'tool_use', id: 'tu9', name: 'SubagentHandback', input: { message: 'The cause is the cache key.\n\nDetails follow.' } }] } }) +
        line({ type: 'assistant', isSidechain: true, agentId: 'ah1', timestamp: iso(4), message: { id: 'm3', role: 'assistant', content: [{ type: 'text', text: note }] } }),
    );
    expect(await readAgentTexts(file)).toMatchObject({ brief: 'Find the cause.', report: 'The cause is the cache key.\n\nDetails follow.' });
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("a workflow agent's brief", () => {
  it('is the task under the harness\'s frame, without the frame\'s own sentence or its indent', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ab-frame-'));
    const file = join(dir, 'agent-aw1.jsonl');
    const framed = "[Workflow harness \u2014 computed task] The task text below was computed at runtime by a workflow script. The computed task text follows:\n  Read one file.\n  Return its line count.";
    writeFileSync(
      file,
      line({ type: 'user', isSidechain: true, agentId: 'aw1', timestamp: iso(1), message: { role: 'user', content: '[Workflow harness \u2014 user request] The harness relays the request:\n  run the check' } }) +
        line({ type: 'user', isSidechain: true, agentId: 'aw1', timestamp: iso(2), message: { role: 'user', content: framed } }),
    );
    expect((await readAgentTexts(file))?.brief).toBe('Read one file.\nReturn its line count.');
    rmSync(dir, { recursive: true, force: true });
  });
});

describe('how an agent ended, when not well', () => {
  it("its task ended failed or was killed: it says so; started again, it no longer does", async () => {
    const h = setup();
    for (const aid of ['a1', 'a2']) {
      writeSubagent(aid);
      h.hook('SubagentStart', { agent_id: aid, agent_type: 'general-purpose' });
    }
    await h.tailer.start();
    for (const aid of ['a1', 'a2']) h.hook('SubagentStop', { agent_id: aid, agent_type: 'general-purpose', last_assistant_message: 'x' });
    h.hook('UserPromptSubmit', { prompt_id: 'p1', prompt: notification({ task: 'a1', status: 'failed' }) });
    h.hook('UserPromptSubmit', { prompt_id: 'p2', prompt: notification({ task: 'a2', status: 'killed' }) });
    expect(h.agent('a1').outcome).toBe('failed');
    expect(h.agent('a2').outcome).toBe('stopped');
    h.hook('SubagentStart', { agent_id: 'a1', agent_type: 'general-purpose' });
    expect(h.agent('a1').outcome ?? null).toBeNull();
  });

  it("its transcript ends on Claude Code's API error: it failed; one it got past is not a failure", async () => {
    const h = setup();
    writeSubagent('a1');
    writeSubagent('a2');
    const err = (aid: string, n: number) => line({ ...asst(aid, n, `msg_err_${aid}`, U(0, 0, 0, 0), [text('API Error: 529 Overloaded')]), isApiErrorMessage: true });
    appendFileSync(join(subs(), 'agent-a1.jsonl'), err('a1', 7));
    appendFileSync(join(subs(), 'agent-a2.jsonl'), err('a2', 7) + line(asst('a2', 8, 'msg_ok', U(5, 5, 0, 0), [text('Done after a retry.')])));
    for (const aid of ['a1', 'a2']) h.hook('SubagentStart', { agent_id: aid, agent_type: 'general-purpose' });
    await h.tailer.start();
    for (const aid of ['a1', 'a2']) h.hook('SubagentStop', { agent_id: aid, agent_type: 'general-purpose' });
    await h.tailer.pollOnce();
    h.tree.tick(T0 + 5000);
    expect(h.agent('a1').outcome).toBe('failed');
    expect(h.agent('a2').outcome ?? null).toBeNull();
  });
});

describe("the session's own agent", () => {
  it('has its tokens counted from the session transcript, once per API response, and never an agent\'s sidechain lines', async () => {
    const h = setup();
    h.hook('UserPromptSubmit', { prompt_id: 'p1', prompt: 'go' });
    const main = (n: number, id: string, u: object, side = false) => line({ type: 'assistant', sessionId: SID, timestamp: iso(n), ...(side ? { isSidechain: true } : {}), message: { id, role: 'assistant', model: 'claude-opus-5-5', usage: u, content: [text('ok')] } });
    writeFileSync(join(proj(), `${SID}.jsonl`), main(1, 'm1', U(100, 20, 5000, 300)) + main(1, 'm1', U(100, 20, 5000, 300)) + main(2, 'm2', U(10, 30, 5300, 0)) + main(3, 'side', U(999, 999, 999, 999), true));
    await h.tailer.start();
    h.tree.tick(T0 + 5000);
    expect(h.agent('main').usage).toEqual({ input: 110, output: 50, cacheRead: 10300, cacheWrite: 300 });
  });
});

describe('an agent resumed with a message', () => {
  it('is the same agent, open again: never a second one, never left ended; its messages and latest report are kept', async () => {
    const h = setup();
    const input = { description: 'Review the diff', prompt: 'Review the diff.' };
    h.hook('PreToolUse', { tool_name: 'Agent', tool_use_id: 'toolu_r1', tool_input: input });
    h.hook('PostToolUse', { tool_name: 'Agent', tool_use_id: 'toolu_r1', tool_input: input, tool_response: { isAsync: true, status: 'async_launched', agentId: 'ar1', description: 'Review the diff', prompt: 'Review the diff.' } });
    h.hook('SubagentStart', { agent_id: 'ar1', agent_type: 'general-purpose' });
    h.hook('SubagentStop', { agent_id: 'ar1', agent_type: 'general-purpose', agent_transcript_path: join(subs(), 'agent-ar1.jsonl'), last_assistant_message: 'Two problems found.', background_tasks: [], session_crons: [] }, T0 + 5000);
    expect(h.agent('ar1')).toMatchObject({ state: 'done', endedAt: T0 + 5000, starts: 1, reportPreview: 'Two problems found.' });
    // the session sends it a message: Claude Code starts it again, with the same id
    h.hook('PostToolUse', { tool_name: 'SendMessage', tool_use_id: 'toolu_sm', tool_input: { to: 'ar1', summary: 'one more', message: 'Check the tests too.' }, tool_response: { success: true, message: 'sent', resumedAgentId: 'ar1' } }, T0 + 9000);
    h.hook('SubagentStart', { agent_id: 'ar1', agent_type: 'general-purpose' }, T0 + 9000);
    expect(h.agent('ar1')).toMatchObject({ state: 'thinking', endedAt: null, starts: 2, parentToolUseId: 'toolu_r1', label: 'Review the diff' });
    expect(h.store.listAgents(SID).filter((x) => x.agentId !== 'main')).toHaveLength(1);
    // its transcript has the message as the coordinator's: the same one, not a second
    h.pipeline.ingestTranscript(join(subs(), 'agent-ar1.jsonl'), [user('ar1', 9, 'Check the tests too.', { origin: { kind: 'coordinator' } })], { sessionId: SID, agentId: 'ar1', projectSlug: 'C--work-demo' });
    h.hook('SubagentStop', { agent_id: 'ar1', agent_type: 'general-purpose', last_assistant_message: 'The tests are fine.' }, T0 + 12_000);
    expect(h.agent('ar1')).toMatchObject({ state: 'done', endedAt: T0 + 12_000, starts: 2, reportPreview: 'The tests are fine.' });
    expect(await h.tree.detail(SID, 'ar1')).toEqual({ sessionId: SID, agentId: 'ar1', brief: 'Review the diff.', report: 'The tests are fine.', messages: [{ at: T0 + 9000, text: 'Check the tests too.' }] });
  });

  it("Claude Code's hidden helpers (a stop with no start and no type) are still not agents", () => {
    const h = setup();
    h.hook('SubagentStop', { agent_id: 'ahidden1', agent_type: '', last_assistant_message: 'a suggestion' });
    expect(h.store.getAgent(SID, 'ahidden1')).toBeUndefined();
  });
});

/** A run's agent as Claude Code writes it: the user's request framed, then the task the script computed, then its work. */
function writeWorkflowAgent(aid: string, label: string, phase: string, task: string, run = RUN) {
  writeFileSync(join(runDir(run), `agent-${aid}.meta.json`), JSON.stringify({ agentType: 'workflow-subagent', isBuiltIn: true, isFork: false, description: label, workflowPhase: phase, inWorkflowRun: true, spawnDepth: 1, requestShape: 'background', model: 'claude-sonnet-5-5' }));
  writeFileSync(
    join(runDir(run), `agent-${aid}.jsonl`),
    line(user(aid, 1, '[Workflow harness — user request]\nMake the scheduler test pass.')) +
      line(user(aid, 1, `[Workflow harness — computed task]\n${task}`)) +
      line(asst(aid, 2, `msg_${aid}_1`, U(30, 200, 4000, 900), [use(`toolu_${aid}_w`, 'Write', { file_path: 'C:\\work\\demo\\test\\scheduler.test.ts', content: 'it()' })])) +
      line(user(aid, 3, [{ type: 'tool_result', tool_use_id: `toolu_${aid}_w`, content: 'written' }])) +
      line(asst(aid, 4, `msg_${aid}_2`, U(10, 50, 5000, 0), [text(`${label}: done.`)])),
  );
}
const workflowCall = { tool_name: 'Workflow', tool_use_id: 'toolu_wf1', tool_input: { script: SCRIPT, name: 'red-green', args: {}, scriptPath: 'C:\\work\\demo\\.claude\\workflows\\red-green.js' } };
const workflowAnswer = { ...workflowCall, tool_response: { status: 'async_launched', taskId: 'wtask_77', taskType: 'local_workflow', workflowName: 'red-green', runId: RUN, summary: 'started', transcriptDir: '', scriptPath: '' } };
const finalState = (o: object = {}) => ({
  runId: RUN, taskId: 'wtask_77', script: SCRIPT, scriptPath: 'x', result: { passed: true, files: 2 }, agentCount: 3, logs: [], durationMs: 42_000, status: 'completed', startTime: T0,
  phases: [{ title: 'Write' }, { title: 'Review' }], totalTokens: 90_000, totalToolCalls: 7,
  workflowProgress: [
    { type: 'workflow_phase', index: 0, title: 'Write' },
    { type: 'workflow_agent', index: 1, label: 'red-writer', phaseIndex: 0, phaseTitle: 'Write', agentId: 'awf1', model: 'claude-sonnet-5-5', state: 'completed', tokens: 30_000, toolCalls: 1 },
    { type: 'workflow_agent', index: 2, label: 'green-writer', phaseIndex: 0, phaseTitle: 'Write', agentId: 'awf2', model: 'claude-sonnet-5-5', state: 'completed', tokens: 30_000, toolCalls: 1 },
    { type: 'workflow_phase', index: 3, title: 'Review' },
    { type: 'workflow_agent', index: 4, label: 'reviewer', phaseIndex: 1, phaseTitle: 'Review', agentId: 'awf3', model: 'claude-sonnet-5-5', state: 'failed', tokens: 30_000, toolCalls: 1 },
  ],
  ...o,
});

describe('a workflow run', () => {
  it("its agents are found in the run's folder and take their label and phase from the journal, their parent from the run's tool call", async () => {
    const h = setup();
    h.hook('PreToolUse', workflowCall);
    h.hook('PostToolUse', workflowAnswer);
    expect(h.tree.list()).toEqual([{ sessionId: SID, runId: RUN, taskId: 'wtask_77', toolUseId: 'toolu_wf1', name: 'red-green', description: 'Write a failing test, then make it pass', phases: ['Write', 'Review'], state: 'running', startedAt: T0, agentIds: [] }]);
    writeWorkflowAgent('awf1', 'red-writer', 'Write', 'Write a failing test for the Monday skip.');
    writeWorkflowAgent('awf2', 'green-writer', 'Write', 'Make the failing test pass.');
    writeFileSync(join(runDir(), 'journal.jsonl'), line({ type: 'started', key: 'k1', agentId: 'awf1', label: 'red-writer', phase: 'Write' }) + line({ type: 'started', key: 'k2', agentId: 'awf2', label: 'green-writer', phase: 'Write' }));
    h.hook('SubagentStart', { agent_id: 'awf1', agent_type: 'workflow-subagent' });
    h.hook('SubagentStart', { agent_id: 'awf2', agent_type: 'workflow-subagent' });
    await h.tailer.start();
    expect(h.agent('awf1')).toMatchObject({
      kind: 'workflow', label: 'red-writer', agentType: 'workflow-subagent', parentAgentId: 'main', parentToolUseId: 'toolu_wf1',
      workflow: { runId: RUN, phase: 'Write', label: 'red-writer' },
      // its brief is the task the script computed, not the frame and not the user's request
      briefPreview: 'Write a failing test for the Monday skip.',
      usage: { input: 40, output: 250, cacheRead: 9000, cacheWrite: 900 }, toolCalls: 1, lastTool: { name: 'Write' },
    });
    expect(h.agent('awf2').workflow).toEqual({ runId: RUN, phase: 'Write', label: 'green-writer' });
    expect(h.tree.list()[0].agentIds).toEqual(['awf1', 'awf2']);
    // its events are the agent's own, as any subagent's
    expect(h.store.eventsForSession(SID).some((e) => e.agentId === 'awf1' && e.kind === 'tool' && e.tool?.name === 'Write')).toBe(true);
    // the journal says one finished: its result is its report when its stop said nothing, and it is done
    appendFileSync(join(runDir(), 'journal.jsonl'), line({ type: 'result', key: 'k1', agentId: 'awf1', result: { test: 'test/scheduler.test.ts', fails: true }, toolsUsed: ['Write'] }));
    await h.tailer.pollOnce();
    expect(h.agent('awf1')).toMatchObject({ state: 'done', reportPreview: '{ "test": "test/scheduler.test.ts", "fails": true }' });
    expect(h.agent('awf2').state).not.toBe('done');
    // a workflow's agent never takes an Agent call's place as its child
    h.hook('PreToolUse', { tool_name: 'Agent', tool_use_id: 'toolu_other', tool_input: { description: 'Unrelated', prompt: 'x' } });
    h.hook('SubagentStart', { agent_id: 'awf3', agent_type: 'workflow-subagent' });
    expect(h.agent('awf3').parentToolUseId).not.toBe('toolu_other');
  });

  it('runs until Claude Code says it is over: done with its counts and result', () => {
    const h = setup();
    h.hook('PostToolUse', workflowAnswer);
    h.hook('UserPromptSubmit', { prompt_id: 'p1', prompt: notification({ task: 'wtask_77', tool: 'toolu_wf1', result: '{"passed":true}', usage: '<agent_count>3</agent_count><agents_done>3</agents_done><agents_error>0</agents_error><agents_skipped>0</agents_skipped><subagent_tokens>41200</subagent_tokens><tool_uses>7</tool_uses><duration_ms>42000</duration_ms>' }) }, T0 + 42_000);
    expect(h.tree.list()[0]).toMatchObject({ state: 'done', endedAt: T0 + 42_000, counts: { done: 3, error: 0, skipped: 0 }, resultPreview: '{"passed":true}' });
    expect(h.runs.at(-1)).toEqual(h.tree.list()[0]);
    // (the notification is not a prompt of yours)
    expect(h.store.eventsForSession(SID).some((e) => e.kind === 'prompt')).toBe(false);
  });

  it('completed with agents in error and nothing returned is a failure; with a result it is done; a failed status is a failure', () => {
    const usage = '<agent_count>3</agent_count><agents_done>1</agents_done><agents_error>2</agents_error><agents_skipped>0</agents_skipped><subagent_tokens>1</subagent_tokens><tool_uses>1</tool_uses><duration_ms>1</duration_ms>';
    const end = (o: { status?: string; result?: string }) => {
      const h = setup();
      h.hook('PostToolUse', workflowAnswer);
      h.hook('UserPromptSubmit', { prompt_id: 'p1', prompt: notification({ task: 'wtask_77', usage, ...o }) });
      return h.tree.list()[0];
    };
    expect(end({})).toMatchObject({ state: 'failed', counts: { done: 1, error: 2, skipped: 0 } });
    expect(end({ result: 'partial: one of three' }).state).toBe('done');
    expect(end({ status: 'failed', result: 'boom' }).state).toBe('failed');
    expect(end({ status: 'killed' }).state).toBe('stopped');
  });

  it('stopped when its task is stopped, and stays so when the notification follows', () => {
    const h = setup();
    h.hook('PostToolUse', workflowAnswer);
    h.hook('PostToolUse', { tool_name: 'TaskStop', tool_use_id: 'toolu_ts', tool_input: { task_id: 'some-other-task' }, tool_response: {} }, T0 + 1000);
    expect(h.tree.list()[0].state).toBe('running');
    h.hook('PostToolUse', { tool_name: 'TaskStop', tool_use_id: 'toolu_ts2', tool_input: { task_id: 'wtask_77' }, tool_response: {} }, T0 + 2000);
    expect(h.tree.list()[0]).toMatchObject({ state: 'stopped', endedAt: T0 + 2000 });
    h.hook('UserPromptSubmit', { prompt_id: 'p2', prompt: notification({ task: 'wtask_77', status: 'killed' }) }, T0 + 2500);
    expect(h.tree.list()[0]).toMatchObject({ state: 'stopped', endedAt: T0 + 2000 });
  });

  it("with no hooks at all, the session's transcript and the run's files say the same", async () => {
    const h = setup();
    writeFileSync(join(sdir(), 'workflows', 'scripts', `red-green-${RUN}.js`), SCRIPT);
    writeWorkflowAgent('awf1', 'red-writer', 'Write', 'Write a failing test.');
    writeFileSync(join(runDir(), 'journal.jsonl'), line({ type: 'started', key: 'k1', agentId: 'awf1', label: 'red-writer', phase: 'Write' }));
    const m = (s: number, o: object) => ({ parentUuid: null, isSidechain: false, sessionId: SID, cwd: 'C:\\work\\demo', timestamp: iso(s), uuid: `m-${s}`, ...o });
    writeFileSync(
      mainFile(),
      line(m(0, { type: 'assistant', message: { id: 'msg_m1', model: 'claude-opus-5-5', role: 'assistant', content: [use('toolu_wf1', 'Workflow', workflowCall.tool_input)], usage: U(1, 1) } })) +
        line(m(1, { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_wf1', content: 'Workflow started' }] }, toolUseResult: workflowAnswer.tool_response })),
    );
    await h.tailer.start();
    expect(h.tree.list()[0]).toMatchObject({ runId: RUN, taskId: 'wtask_77', toolUseId: 'toolu_wf1', name: 'red-green', phases: ['Write', 'Review'], state: 'running', startedAt: T0, agentIds: ['awf1'] });
    expect(h.agent('awf1')).toMatchObject({ kind: 'workflow', label: 'red-writer', parentToolUseId: 'toolu_wf1', workflow: { runId: RUN, phase: 'Write', label: 'red-writer' } });
    // its end arrives as a turn of its own in the transcript
    appendFileSync(mainFile(), line(m(50, { type: 'user', origin: { kind: 'task-notification' }, message: { role: 'user', content: notification({ task: 'wtask_77', tool: 'toolu_wf1', result: 'ok', usage: '<agent_count>1</agent_count><agents_done>1</agents_done><agents_error>0</agents_error><agents_skipped>0</agents_skipped>' }) } })));
    await h.tailer.pollOnce();
    expect(h.tree.list()[0]).toMatchObject({ state: 'done', endedAt: T0 + 50_000, counts: { done: 1, error: 0, skipped: 0 } });
  });

  it('its final state file has the last word (found on the tick when no notification came)', async () => {
    const h = setup();
    h.hook('PostToolUse', workflowAnswer, T0 + 500);
    for (const [aid, label, phase] of [['awf1', 'red-writer', 'Write'], ['awf2', 'green-writer', 'Write'], ['awf3', 'reviewer', 'Review']]) writeWorkflowAgent(aid, label, phase, `${label}: do your part.`);
    await h.tailer.start();
    h.tree.tick(T0 + 10_000);
    expect(h.tree.list()[0].state).toBe('running');
    writeFileSync(join(sdir(), 'workflows', `${RUN}.json`), JSON.stringify(finalState()));
    h.tree.tick(T0 + 60_000);
    expect(h.tree.list()[0]).toMatchObject({ state: 'done', startedAt: T0, endedAt: T0 + 42_000, counts: { done: 2, error: 1, skipped: 0 }, agentIds: ['awf1', 'awf2', 'awf3'], resultPreview: '{ "passed": true, "files": 2 }' });
    // the one its run says errored is a failed agent; the others ended as agents do
    expect(['awf1', 'awf2', 'awf3'].map((x) => h.agent(x).outcome ?? null).filter(Boolean)).toEqual(['failed']);
    // every agent of a run that is over is over, and has its place in it
    expect(h.agent('awf3')).toMatchObject({ state: 'done', label: 'reviewer', workflow: { runId: RUN, phase: 'Review', label: 'reviewer' } });
    // a run whose session ended without a word: stopped
    h.hook('PostToolUse', { ...workflowAnswer, tool_use_id: 'toolu_wf2', tool_response: { ...workflowAnswer.tool_response, runId: 'wf_orphan', taskId: 'wtask_78' } });
    h.hook('SessionEnd', { reason: 'exit' }, T0 + 70_000);
    h.tree.tick(T0 + 80_000);
    expect(h.tree.list().find((r) => r.runId === 'wf_orphan')!.state).toBe('stopped');
  });

  it('survives a restart: as last seen, then as the disk has it now (what ended while Cora was down included)', async () => {
    const db = join(root, 'brain.db');
    const h = setup({ db });
    h.hook('PostToolUse', workflowAnswer);
    writeWorkflowAgent('awf1', 'red-writer', 'Write', 'Write a failing test.');
    writeFileSync(join(runDir(), 'journal.jsonl'), line({ type: 'started', key: 'k1', agentId: 'awf1', label: 'red-writer', phase: 'Write' }));
    await h.tailer.start();
    expect(h.tree.list()[0]).toMatchObject({ state: 'running', agentIds: ['awf1'] });
    const usage = h.agent('awf1').usage;
    await h.tailer.stop();
    h.store.close();
    stores = [];
    // while Cora is down: another agent starts, the run ends, and a second run starts and is still going
    writeWorkflowAgent('awf2', 'green-writer', 'Write', 'Make it pass.');
    appendFileSync(join(runDir(), 'journal.jsonl'), line({ type: 'started', key: 'k2', agentId: 'awf2', label: 'green-writer', phase: 'Write' }));
    writeFileSync(join(sdir(), 'workflows', `${RUN}.json`), JSON.stringify(finalState()));
    mkdirSync(runDir('wf_second'), { recursive: true });
    writeFileSync(join(sdir(), 'workflows', 'scripts', `nightly-wf_second.js`), SCRIPT.replace('red-green', 'nightly'));
    writeWorkflowAgent('awf8', 'sweeper', 'Write', 'Sweep.', 'wf_second');
    writeFileSync(join(runDir('wf_second'), 'journal.jsonl'), line({ type: 'started', key: 'k8', agentId: 'awf8', label: 'sweeper', phase: 'Write' }));

    const again = setup({ db });
    again.tree.rebuild();
    const runs = again.tree.list();
    expect(runs.find((r) => r.runId === RUN)).toMatchObject({ state: 'done', taskId: 'wtask_77', toolUseId: 'toolu_wf1', name: 'red-green', agentIds: ['awf1', 'awf2', 'awf3'], endedAt: T0 + 42_000 });
    expect(runs.find((r) => r.runId === 'wf_second')).toMatchObject({ state: 'running', name: 'nightly', phases: ['Write', 'Review'], agentIds: ['awf8'] });
    // the transcripts read again (quietly where read before): the same spend, not twice it; the new agents found
    await again.tailer.start();
    expect(again.agent('awf1').usage).toEqual(usage);
    expect(again.agent('awf2')).toMatchObject({ kind: 'workflow', label: 'green-writer', state: 'done', usage });
    expect(again.agent('awf8')).toMatchObject({ kind: 'workflow', label: 'sweeper', workflow: { runId: 'wf_second', phase: 'Write' } });
    expect(again.tree.runsOf(SID).map((r) => r.runId)).toEqual([RUN, 'wf_second'].sort((a, b) => runs.find((r) => r.runId === a)!.startedAt - runs.find((r) => r.runId === b)!.startedAt));
  });
});

describe('what goes over the socket', () => {
  it('an agent busy with tools is told once a second at most, however many calls it made; what matters goes at once', () => {
    vi.useFakeTimers();
    const h = setup({ coalesceMs: 1000 });
    const file = join(subs(), 'agent-ac1.jsonl');
    const info = { sessionId: SID, agentId: 'ac1', projectSlug: 'C--work-demo' };
    h.pipeline.ingestTranscript(file, [user('ac1', 1, 'Count the lines.')], { ...info, first: true });
    // (its brief is news: at once)
    expect(h.agents.filter((a) => a.agentId === 'ac1').at(-1)!.briefPreview).toBe('Count the lines.');
    h.agents.length = 0;
    for (let i = 0; i < 20; i++) h.pipeline.ingestTranscript(file, [asst('ac1', 2 + i, `msg_${i}`, U(10, 5), [use(`toolu_c${i}`, 'Read', { file_path: `C:\\work\\demo\\f${i}.ts` })])], info);
    expect(h.agents).toHaveLength(0);
    expect(h.agent('ac1').toolCalls).toBeUndefined();
    vi.advanceTimersByTime(1000);
    expect(h.agents).toHaveLength(1);
    expect(h.agents[0]).toMatchObject({ toolCalls: 20, usage: { input: 200, output: 100 }, lastTool: { name: 'Read' } });
    // nothing new: nothing sent
    vi.advanceTimersByTime(5000);
    expect(h.agents).toHaveLength(1);
    // its stop sends what was waiting with it
    h.pipeline.ingestTranscript(file, [asst('ac1', 30, 'msg_z', U(1, 1), [use('toolu_z', 'Grep', { pattern: 'x' })])], info);
    h.hook('SubagentStop', { agent_id: 'ac1', agent_type: 'general-purpose', last_assistant_message: '212 lines.' });
    expect(h.agents.at(-1)).toMatchObject({ toolCalls: 21, reportPreview: '212 lines.' });
  });

  it('twenty workflow agents at work are twenty messages a second, not one per tool call; a run rides the hub batch', async () => {
    vi.useFakeTimers();
    const h = setup({ coalesceMs: 1000 });
    const sent: ServerMsg[] = [];
    let onMessage: (d: string) => void = () => {};
    h.hub.add({ readyState: 1, send: (d) => sent.push(JSON.parse(d)), on: (ev, fn) => void (ev === 'message' && (onMessage = fn)) });
    const tree = new RunTree({ store: h.store, publishAgent: (a) => h.hub.publishAgent(a), publishWorkflow: (r) => h.hub.publishWorkflow(r), coalesceMs: 1000 });
    h.hub.workflowsSnapshot = () => tree.list();
    tree.hook('PostToolUse', { ...hookBase, ...workflowAnswer });
    const ids = Array.from({ length: 20 }, (_, i) => `awf${i}`);
    tree.journal(join(runDir(), 'journal.jsonl'), ids.map((agentId, i) => ({ type: 'started', key: `k${i}`, agentId, label: `worker-${i}`, phase: 'Write' })), { sessionId: SID, agentId: 'main', projectSlug: 'p', runId: RUN, journal: true });
    for (const aid of ids) h.registry.agentStarted(SID, aid, 'workflow-subagent', T0);
    for (const aid of ids) tree.transcript(join(runDir(), `agent-${aid}.jsonl`), [user(aid, 1, 'Do it.')], { sessionId: SID, agentId: aid, projectSlug: 'p', runId: RUN, first: true });
    vi.advanceTimersByTime(60);
    sent.length = 0;
    for (let n = 0; n < 15; n++) for (const aid of ids) tree.transcript(join(runDir(), `agent-${aid}.jsonl`), [asst(aid, 2 + n, `msg_${aid}_${n}`, U(10, 5), [use(`toolu_${aid}_${n}`, 'Read', { file_path: 'x' })])], { sessionId: SID, agentId: aid, projectSlug: 'p', runId: RUN });
    vi.advanceTimersByTime(900);
    expect(sent).toHaveLength(0);
    vi.advanceTimersByTime(200);
    expect(sent.filter((m) => m.t === 'agent')).toHaveLength(20);
    expect(sent.filter((m) => m.t === 'workflow')).toHaveLength(0);
    // a newly connected screen starts from the runs as they are
    sent.length = 0;
    onMessage(JSON.stringify({ t: 'hello', lastSeq: 0 }));
    const snap = sent.find((m) => m.t === 'snapshot') as Extract<ServerMsg, { t: 'snapshot' }>;
    expect(snap.workflows).toHaveLength(1);
    expect(snap.workflows![0]).toMatchObject({ runId: RUN, agentIds: ids, state: 'running' });
    expect(snap.agents.filter((a) => a.kind === 'workflow')).toHaveLength(20);
    tree.close();
  });
});

describe('a message from another session', () => {
  const prompt = '<cross-session-message from="9c2f1a70-0000-4000-8000-000000000001" from-name="api-refactor" from-mode="default">\nThe schema changed: `price` is cents now.\n</cross-session-message>';

  it('is not a prompt you typed: it starts a turn as a wake-up does, and says who it is from', () => {
    expect(peerMessage(prompt)).toEqual({ from: 'api-refactor', text: 'The schema changed: `price` is cents now.' });
    expect(peerMessage('<cross-session-message from="9c2f">hi</cross-session-message>')).toEqual({ from: '9c2f', text: 'hi' });
    expect(peerMessage('Tell me about <cross-session-message> tags')).toBeNull();
    const r = hookToEvents('UserPromptSubmit', { ...hookBase, prompt, prompt_id: 'pp1' }, T0);
    expect(r.events).toEqual([{ sessionId: SID, agentId: 'main', ts: T0, source: 'hook', id: 'peer:pp1', kind: 'notice', icon: expect.anything(), notice: { type: 'wakeup', text: 'Message from api-refactor: The schema changed: `price` is cents now.' } }]);
    // what you type still is one
    expect(hookToEvents('UserPromptSubmit', { ...hookBase, prompt: 'hello', prompt_id: 'pp2' }, T0).events[0]).toMatchObject({ kind: 'prompt', text: 'hello' });
  });

  it('through the pipeline: no prompt is stored or named after, and the transcript line of it adds nothing', () => {
    const store = new Store(':memory:');
    stores.push(store);
    const prompts: string[] = [];
    const pipeline = createPipeline(store, new Registry(store, () => {}), new Hub(store, () => []), undefined, { onPrompt: (e) => prompts.push(e.text ?? '') });
    pipeline.ingestHook('UserPromptSubmit', { ...hookBase, hook_event_name: 'UserPromptSubmit', prompt, prompt_id: 'pp1' }, T0);
    pipeline.ingestTranscript(mainFile(), [{ type: 'user', isMeta: true, origin: { kind: 'peer', from: '9c2f1a70-0000-4000-8000-000000000001', name: 'api-refactor' }, sessionId: SID, uuid: 'u-peer', timestamp: iso(0), message: { role: 'user', content: prompt } }], { sessionId: SID, agentId: 'main', projectSlug: 'C--work-demo' });
    const events = store.eventsForSession(SID);
    expect(events.filter((e) => e.kind === 'prompt')).toHaveLength(0);
    expect(events.filter((e) => e.kind === 'notice')).toHaveLength(1);
    expect(prompts).toEqual([]);
  });
});

describe("GET /api/sessions/:id/agents/:agentId/detail", () => {
  const cfg = () => loadConfig({ dataDir: join(root, 'data'), dbPath: ':memory:', hookToken: 'hooktok', uiToken: 'u', viewToken: 'v', projectsDir: root });
  const pc = { cookie: 'ab_session=u' };
  const send = (srv: Awaited<ReturnType<typeof startServer>>, event: string, extra: object) => srv.app.inject({ method: 'POST', url: `/hook/${event}`, headers: { 'x-cora-token': 'hooktok' }, payload: { ...hookBase, hook_event_name: event, ...extra } });

  it('serves the whole brief, report and messages, cut to fit; yours and a view-only sign-in, nobody else', async () => {
    const srv = await startServer(cfg(), { tail: false, listen: false, ci: false, security: false });
    try {
      const brief = 'Audit this. ' + 'x'.repeat(DETAIL_MAX + 500);
      const input = { description: 'Audit', prompt: brief };
      await send(srv, 'PreToolUse', { tool_name: 'Agent', tool_use_id: 'toolu_d1', tool_input: input });
      await send(srv, 'PostToolUse', { tool_name: 'Agent', tool_use_id: 'toolu_d1', tool_input: input, tool_response: { isAsync: true, status: 'async_launched', agentId: 'ad1', description: 'Audit', prompt: brief } });
      await send(srv, 'SubagentStart', { agent_id: 'ad1', agent_type: 'general-purpose' });
      await send(srv, 'SubagentStop', { agent_id: 'ad1', agent_type: 'general-purpose', last_assistant_message: 'All good.\n\nNothing to fix.' });
      const url = `/api/sessions/${SID}/agents/ad1/detail`;
      expect((await srv.app.inject({ url })).statusCode).toBe(401);
      expect((await srv.app.inject({ url, headers: { cookie: 'ab_session=wrong' } })).statusCode).toBe(401);
      const r = await srv.app.inject({ url, headers: pc });
      expect(r.statusCode).toBe(200);
      const d = r.json();
      expect(d).toMatchObject({ sessionId: SID, agentId: 'ad1', report: 'All good.\n\nNothing to fix.', cut: true });
      expect(d.brief).toHaveLength(DETAIL_MAX);
      expect(d.messages).toBeUndefined();
      // the row carries only the start of each
      expect(srv.store.getAgent(SID, 'ad1')).toMatchObject({ reportPreview: 'All good. Nothing to fix.' });
      expect(srv.store.getAgent(SID, 'ad1')!.briefPreview).toHaveLength(240);
      // a view-only sign-in reads it, as it reads the session's events
      expect((await srv.app.inject({ url, headers: { cookie: 'ab_view=v' } })).statusCode).toBe(200);
      // not an agent, not a session, not an id
      for (const bad of [`/api/sessions/${SID}/agents/nope/detail`, `/api/sessions/${SID}/agents/main/detail`, `/api/sessions/unknown/agents/ad1/detail`, `/api/sessions/${SID}/agents/..%2F..%2Fx/detail`]) expect((await srv.app.inject({ url: bad, headers: pc })).statusCode, bad).toBe(404);
    } finally {
      await srv.close();
    }
  });

  it('after a restart, reads it from the agent\'s transcript and meta on disk (a workflow agent\'s from its run\'s folder)', async () => {
    writeSubagent('a1');
    appendFileSync(join(subs(), 'agent-a1.jsonl'), line(user('a1', 7, 'And the tests?', { origin: { kind: 'coordinator' } })) + line(asst('a1', 8, 'msg_E', U(1, 1), [text('The tests are fine.')])));
    writeWorkflowAgent('awf1', 'red-writer', 'Write', 'Write a failing test for the Monday skip.');
    const srv = await startServer(cfg(), { tail: false, listen: false, ci: false, security: false });
    try {
      // what the store kept from before: the session and its agents, nothing of what they said
      srv.store.upsertSession({ id: SID, cwd: 'C:\\work\\demo', transcriptPath: mainFile(), state: 'idle', startedAt: T0, lastTs: T0 } as never);
      srv.store.upsertAgent({ sessionId: SID, agentId: 'a1', parentAgentId: 'main', state: 'done', endedAt: T0 + 9000, kind: 'subagent' });
      srv.store.upsertAgent({ sessionId: SID, agentId: 'awf1', parentAgentId: 'main', state: 'done', endedAt: T0 + 9000, kind: 'workflow', workflow: { runId: RUN, phase: 'Write', label: 'red-writer' } });
      expect((await srv.app.inject({ url: `/api/sessions/${SID}/agents/a1/detail`, headers: pc })).json()).toEqual({ sessionId: SID, agentId: 'a1', brief: 'Read the parser and say what it drops.', report: 'The tests are fine.', messages: [{ at: T0 + 7000, text: 'And the tests?' }] });
      expect((await srv.app.inject({ url: `/api/sessions/${SID}/agents/awf1/detail`, headers: pc })).json()).toEqual({ sessionId: SID, agentId: 'awf1', brief: 'Write a failing test for the Monday skip.', report: 'red-writer: done.' });
      // an agent whose transcript is gone: what is known, which is nothing, but still the agent
      srv.store.upsertAgent({ sessionId: SID, agentId: 'agone', parentAgentId: 'main', state: 'done', endedAt: T0 });
      expect((await srv.app.inject({ url: `/api/sessions/${SID}/agents/agone/detail`, headers: pc })).json()).toEqual({ sessionId: SID, agentId: 'agone' });
      // the runs of a session that was over before Cora started: asked for by session
      srv.store.upsertWorkflow({ sessionId: SID, runId: RUN, name: 'red-green', phases: ['Write', 'Review'], state: 'done', startedAt: T0, endedAt: T0 + 42_000, agentIds: ['awf1'] });
      expect((await srv.app.inject({ url: `/api/sessions/${SID}/workflows`, headers: pc })).json().workflows).toMatchObject([{ runId: RUN, state: 'done' }]);
      expect((await srv.app.inject({ url: `/api/sessions/${SID}/workflows` })).statusCode).toBe(401);
    } finally {
      await srv.close();
    }
  });

  it("a guest in a share reads a session's, never a private session's", async () => {
    const tailnet = async (args: string[]) => {
      if (args[0] === 'status') return { ok: true, out: JSON.stringify({ Self: { DNSName: 'pc.tail1.ts.net.' }, CertDomains: ['pc.tail1.ts.net'] }), err: '' };
      if (args.join(' ') === 'serve status --json') return { ok: true, out: JSON.stringify({ Web: { 'pc.tail1.ts.net:443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:4317' } } } } }), err: '' };
      return { ok: true, out: '', err: '' };
    };
    const srv = await startServer(cfg(), { tail: false, listen: false, ci: false, security: false, remoteRun: tailnet, door: { open: false, port: 4328, async start() {}, async stop() {} } });
    try {
      const host = { cookie: 'ab_session=u', origin: 'http://127.0.0.1:4317' };
      const pid = (await srv.app.inject({ method: 'POST', url: '/api/projects', headers: host, payload: { name: 'Drill' } })).json().project.id;
      // a session in a builder folder is private (app.ts isPrivate); the other is anyone's in the share
      srv.store.upsertSession({ id: 'builder-0001', cwd: join(root, 'data', 'builder', pid), state: 'idle', startedAt: T0, lastTs: T0 } as never);
      srv.store.upsertSession({ id: 'plain-0001', cwd: 'C:/work', state: 'idle', startedAt: T0, lastTs: T0 } as never);
      for (const sid of ['builder-0001', 'plain-0001']) srv.store.upsertAgent({ sessionId: sid, agentId: 'ag1', parentAgentId: 'main', state: 'done', endedAt: T0 });
      const started = (await srv.app.inject({ method: 'POST', url: '/api/live/start', headers: host, payload: { reach: 'tailnet' } })).json();
      const r = await srv.app.inject({ url: new URL(started.live.link).pathname, headers: { 'tailscale-user-name': 'Ana Ruiz', 'tailscale-user-login': 'ana@example.com', 'x-forwarded-proto': 'https' } });
      const ana = { cookie: String(r.headers['set-cookie']).split(';')[0], origin: 'https://pc.tail1.ts.net' };
      expect((await srv.app.inject({ url: '/api/sessions/plain-0001/agents/ag1/detail', headers: ana })).statusCode).toBe(200);
      expect((await srv.app.inject({ url: '/api/sessions/plain-0001/events', headers: ana })).statusCode).toBe(200);
      expect((await srv.app.inject({ url: '/api/sessions/builder-0001/agents/ag1/detail', headers: ana })).statusCode).toBe(403);
      expect((await srv.app.inject({ url: '/api/sessions/builder-0001/workflows', headers: ana })).statusCode).toBe(403);
    } finally {
      await srv.close();
    }
  });
});
