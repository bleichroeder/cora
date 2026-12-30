import { createReadStream, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { addUsage, isSafeId, summarizeTool, usageTotal, workflowMeta, type AgentDetail, type AgentInfo, type AgentKind, type AgentUsage, type WorkflowRun, type WorkflowState } from '@cora/shared';
import type { Store } from './store';
import type { TailInfo } from './transcript/tailer';

/**
 * The run tree's server side (shared/runTree.ts): what Claude Code's own multi-agent tools started in a session, read
 * from what it emits. Hooks say an agent or a workflow started and how it ended; each agent's transcript says what it
 * spent and did; its meta file what it is (a fork, in a worktree, a workflow's); a workflow's journal who it started.
 * The registry still owns an agent's existence and state: this only adds to agents it knows, and keeps the long texts
 * (brief, report, messages) out of the socket.
 */

/** how much of a brief or a report rides on the agent's row */
const PREVIEW = 240;
/** the most of a brief, a report or a message kept and served */
export const DETAIL_MAX = 60_000;
/** messages kept per agent (a teammate gets one every turn): the latest */
const MESSAGES_MAX = 200;
/** an agent's spend and latest tool change with every call it makes: told at most this often */
export const COALESCE_MS = 1000;
/** texts of an agent done this long leave memory (its transcript still has them) */
const KEEP_TEXTS_MS = 30 * 60_000;
/** the largest final-state file read (it carries the run's logs) */
const FINAL_MAX = 20 * 1024 * 1024;
const API_REQUEST = '{"type":"api-request';
const INJECTED = /^\s*<(task-notification|system-reminder|command-|local-command|bash-|user-memory)/;
/** how Claude Code frames what a workflow hands its agent: the user's request, then the task the script computed */
const HARNESS = /^\s*\[Workflow harness[^\]\n]*\]\s*/;
const HARNESS_TASK = /^\s*\[Workflow harness[^\]\n]*computed task\]/;
/**
 * The task inside the harness's frame. After its tag the harness says, on the same line, that the text is script
 * output, then gives the task on the lines below, each indented two spaces. A frame with no lines below is the task
 * itself after the tag.
 */
function computedTask(text: string): string {
  const rest = text.replace(HARNESS, '');
  const nl = rest.indexOf('\n');
  if (nl < 0 || !rest.slice(nl + 1).trim()) return rest;
  // only a preamble that announces the task is dropped: any other first line is part of the task
  const body = /follows:\s*$/.test(rest.slice(0, nl)) ? rest.slice(nl + 1) : rest;
  return body.replace(/^ {2}/gm, '').trim();
}

export const previewOf = (s: string): string => s.replace(/\s+/g, ' ').trim().slice(0, PREVIEW);
const zero = (): AgentUsage => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
const usageOf = (u: any): AgentUsage => ({ input: Number(u?.input_tokens) || 0, output: Number(u?.output_tokens) || 0, cacheRead: Number(u?.cache_read_input_tokens) || 0, cacheWrite: Number(u?.cache_creation_input_tokens) || 0 });
/** a model's id without its context-window suffix ("[1m]"): a session's carries it, an agent's may not */
const bare = (m: string | undefined) => (m ?? '').replace(/\[[^\]]*\]$/, '');
const tag = (s: string, name: string): string | undefined => new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(s)?.[1]?.trim();
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** is everything `v` says already so in `a` (what a merge of it would change: nothing)? */
const same = (a: unknown, v: unknown): boolean => (isObj(v) ? isObj(a) && Object.entries(v).every(([k, x]) => x === undefined || same(a[k], x)) : a === v);
/** the words of a message (a string, or its text blocks: tool results beside them aren't words) */
/**
 * The tool an agent hands its final report back with, where the harness has one (SubagentHandback): its message is
 * the report, and what follows it (the stop's last words, the notification's result) is only a note that it was sent.
 */
const HANDBACK = 'SubagentHandback';
/** What the harness says in the report's place once it was handed back: a pointer to it, not a report. */
const isHandbackNote = (text: string) => /^This agent's report was delivered to you as a message from\b/.test(text);
function handbackOf(content: unknown): string {
  if (!Array.isArray(content)) return '';
  for (const b of content) if (b?.type === 'tool_use' && b.name === HANDBACK && typeof b.input?.message === 'string') return b.input.message.trim();
  return '';
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.filter((b: any) => b?.type === 'text' && typeof b.text === 'string').map((b: any) => b.text).join('\n');
}
const asText = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : JSON.stringify(v, null, 2) ?? '');
const timeOf = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Date.parse(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

/** How a workflow ended, from the word Claude Code uses for it (null: a word that doesn't say). */
function stateOf(status: string): WorkflowState | null {
  if (/fail|error/i.test(status)) return 'failed';
  if (/kill|stop|cancel|abort/i.test(status)) return 'stopped';
  if (/complete|done|success|finish/i.test(status)) return 'done';
  return null;
}

/** What an agent's transcript says of its brief and the messages sent to it, a user line at a time. */
type Told = { sawUser: boolean; briefed: boolean; brief?: string; messages: Array<{ at: number; text: string; hook?: boolean }> };
function readUser(o: any, st: Told, at: number): void {
  const text = textOf(o.message?.content);
  st.sawUser = true;
  if (!text.trim()) return;
  // the session resuming it with a message
  if (o.origin?.kind === 'coordinator') {
    // (the hook said so a moment before the line was written: the same message, now with its own time)
    const twin = st.messages.find((m) => m.hook && m.text === text);
    if (twin) (twin.at = at), delete twin.hook;
    else st.messages.push({ at, text });
    return;
  }
  if (st.briefed || o.isMeta || INJECTED.test(text)) return;
  // a workflow's agent: the user's request comes first, framed; its brief is the computed task after it
  if (HARNESS.test(text)) {
    if (!HARNESS_TASK.test(text)) return;
    st.brief = computedTask(text);
  } else st.brief = text;
  st.briefed = true;
}

/**
 * An agent's brief, report and messages from its transcript (after a restart, or for an agent Cora only read about).
 * Its report is the last thing it said. A fork's first lines are its parent's: not its own words.
 */
export async function readAgentTexts(file: string, o: { fork?: boolean } = {}): Promise<{ brief?: string; report?: string; messages: Array<{ at: number; text: string }> } | null> {
  if (!existsSync(file)) return null;
  const st: Told = { sawUser: false, briefed: false, messages: [] };
  let report: string | undefined;
  let handback: string | undefined;
  let reportMsg = '';
  const rl = createInterface({ input: createReadStream(file, 'utf8'), crlfDelay: Infinity });
  for await (const line of rl) {
    if (line.startsWith(API_REQUEST) || !(line.includes('"type":"user"') || line.includes('"type":"assistant"'))) continue;
    let obj: any;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }
    if (obj?.type === 'user') readUser(obj, st, timeOf(obj.timestamp) ?? 0);
    else if (obj?.type === 'assistant' && (st.sawUser || !o.fork)) {
      const handed = handbackOf(obj.message?.content);
      if (handed) handback = handed;
      const text = textOf(obj.message?.content).trim();
      if (!text) continue;
      // one reply is several lines with one message id: its text blocks together
      const id = String(obj.message?.id ?? '');
      report = id && id === reportMsg && report ? `${report}\n\n${text}` : text;
      reportMsg = id;
    }
  }
  rl.close();
  report = handback ?? report;
  return { ...(st.brief !== undefined ? { brief: st.brief } : {}), ...(report !== undefined ? { report } : {}), messages: st.messages.map((m) => ({ at: m.at, text: m.text })) };
}

type Track = Told & {
  sid: string;
  aid: string;
  file?: string;
  runId?: string;
  /** its meta file was read (or told), and how often that was tried */
  meta?: boolean;
  metaTries: number;
  /** read from its transcript's first line in this run of Cora: memory has all it said */
  whole?: boolean;
  /** counting has a base (the transcript's start, or what was counted before a restart) */
  counted?: boolean;
  seen: Set<string>;
  usage: AgentUsage;
  toolCalls: number;
  /** what its transcript holds before its first user line: a fork's inheritance from its parent, never its own */
  lead: AgentUsage;
  leadCalls: number;
  fork?: boolean;
  lastTool?: { name: string; summary: string; at: number };
  /** the brief came with the tool call (whole): the transcript's doesn't replace it */
  briefHook?: boolean;
  report?: string;
  /** it handed its report back with the harness's own tool: later words don't replace it */
  handed?: boolean;
  /** the last line of its transcript is Claude Code's API error */
  apiErr?: boolean;
  model?: string;
  modelRank?: number;
  named?: boolean;
  /** from its meta file, used where nothing better is known */
  metaLabel?: string;
  metaParent?: string;
  metaType?: string;
  /** its journal says it finished */
  ended?: boolean;
  /** when its transcript last said anything */
  lastAt?: number;
  /** changes waiting for the agent to exist, or for the next send */
  patch: Partial<AgentInfo>;
  timer?: NodeJS.Timeout;
};

type Flow = { run: WorkflowRun; /** the agent whose tool call started it */ by: string; scriptRead?: boolean; final?: boolean; /** as last saved and told */ last?: string };

export type RunTreeDeps = {
  store: Store;
  publishAgent(a: AgentInfo): void;
  publishWorkflow(r: WorkflowRun): void;
  /** an agent is over (a workflow's journal or final state says so; no hook did): the registry ends it */
  agentDone?(sessionId: string, agentId: string, ts: number): void;
  /** how long an agent's spend and latest tool wait before they are told (0: at once) */
  coalesceMs?: number;
};

export class RunTree {
  private tracks = new Map<string, Track>();
  private flows = new Map<string, Flow>();
  /** each session's own folder beside its transcript (`<projects>/<slug>/<sid>`) */
  private dirs = new Map<string, string>();
  /** Workflow tool calls read from a transcript, waiting for their result (which names the run) */
  private calls = new Map<string, { script: string; by: string; at: number; name?: string }>();
  private ticks = 0;

  constructor(private d: RunTreeDeps) {}

  // --- what Claude Code says through its hooks --------------------------------------------------------------------

  hook(event: string, p: any, now = Date.now()): void {
    const sid = p?.session_id;
    if (!isSafeId(sid)) return;
    const by: string = isSafeId(p.agent_id) ? p.agent_id : 'main';
    if (typeof p.transcript_path === 'string' && p.transcript_path.endsWith('.jsonl')) this.dirs.set(sid, p.transcript_path.slice(0, -'.jsonl'.length));
    const input = p.tool_input ?? {};
    const r = p.tool_response;
    switch (event) {
      case 'PostToolUse': {
        if (p.tool_name === HANDBACK && isSafeId(p.agent_id) && asText(input.message).trim()) {
          const t = this.track(sid, p.agent_id);
          t.report = asText(input.message).trim();
          t.handed = true;
          t.patch.reportPreview = previewOf(t.report);
          this.commit(t);
        } else if ((p.tool_name === 'Agent' || p.tool_name === 'Task') && isObj(r) && isSafeId(r.agentId)) {
          const t = this.track(sid, r.agentId);
          const brief = asText(r.prompt ?? input.prompt);
          if (brief) {
            t.brief = brief;
            t.briefHook = t.briefed = true;
            t.patch.briefPreview = previewOf(brief);
          }
          if (r.builtInFork) this.kind(t, 'fork');
          if (r.status === 'teammate_spawned') {
            this.kind(t, 'teammate');
            const name = asText(r.name ?? input.name);
            if (name) t.patch.label = name;
          }
          this.model(t, asText(r.resolvedModel ?? r.model), 3, typeof input.model === 'string' && !!input.model);
          this.loadMeta(t);
          this.commit(t);
        } else if (p.tool_name === 'SendMessage' && isObj(r)) {
          const to = r.resumedAgentId ?? r.revivedAgentId;
          const text = asText(input.message);
          if (isSafeId(to) && text) this.track(sid, to).messages.push({ at: now, text, hook: true });
        } else if (p.tool_name === 'Workflow' && isObj(r) && isSafeId(r.runId)) {
          this.started(sid, r.runId, { toolUseId: asText(p.tool_use_id) || undefined, taskId: asText(r.taskId) || undefined, name: asText(r.workflowName ?? input.name) || undefined, script: asText(input.script), by, at: now });
        } else if (p.tool_name === 'TaskStop') this.taskStopped(sid, asText(input.task_id), now);
        break;
      }
      case 'SubagentStart': {
        if (!isSafeId(p.agent_id)) break;
        const t = this.track(sid, p.agent_id);
        this.kind(t, p.agent_type === 'fork' ? 'fork' : p.agent_type === 'workflow-subagent' ? 'workflow' : 'subagent');
        this.loadMeta(t);
        this.commit(t);
        break;
      }
      case 'SubagentStop': {
        if (!isSafeId(p.agent_id)) break;
        const t = this.track(sid, p.agent_id);
        if (typeof p.agent_transcript_path === 'string' && p.agent_transcript_path.endsWith('.jsonl')) t.file ??= p.agent_transcript_path;
        const text = asText(p.last_assistant_message).trim();
        if (text && !t.handed && !isHandbackNote(text)) {
          t.report = text;
          t.patch.reportPreview = previewOf(text);
        }
        this.loadMeta(t);
        this.commit(t);
        break;
      }
      case 'UserPromptSubmit': {
        const text = asText(p.prompt);
        if (/^\s*<task-notification>/.test(text)) this.notified(sid, text, now);
        break;
      }
    }
  }

  // --- what the transcripts say --------------------------------------------------------------------------------------

  /** Lines of a session's own transcript or of one of its agents' (told again quietly after a restart: read all the same). */
  transcript(file: string, objs: any[], info: TailInfo): void {
    const sid = info.sessionId;
    if (info.agentId === 'main') {
      this.dirs.set(sid, file.replace(/\.jsonl$/, ''));
      // the session's own agent: its tokens, counted as an agent's are (once per API response), so a run's total has them
      const m = this.track(sid, 'main');
      if (info.first) Object.assign(m, { seen: new Set<string>(), usage: zero(), counted: true });
      else if (!m.counted) Object.assign(m, { usage: this.d.store.getAgent(sid, 'main')?.usage ?? zero(), counted: true });
      for (const o of objs) {
        this.mainLine(sid, o);
        const msg = o && typeof o === 'object' && o.type === 'assistant' && !o.isSidechain ? o.message : null;
        if (msg?.id && msg.usage && !m.seen.has(msg.id)) m.seen.add(msg.id), (m.usage = addUsage(m.usage, usageOf(msg.usage)));
      }
      this.soon(m);
      return;
    }
    this.dirs.set(sid, dirname(dirname(info.runId ? dirname(dirname(file)) : file)));
    const t = this.track(sid, info.agentId);
    t.file = file;
    if (info.runId) t.runId = info.runId;
    if (info.first) {
      // from its first line: counted afresh (after a restart the same lines come again)
      Object.assign(t, { seen: new Set<string>(), usage: zero(), toolCalls: 0, lead: zero(), leadCalls: 0, sawUser: false, briefed: !!t.briefHook, messages: [], whole: true, counted: true });
    } else if (!t.counted) {
      // picked up part-way (an old transcript that grew): on from what was counted before
      const a = this.d.store.getAgent(sid, info.agentId);
      Object.assign(t, { usage: a?.usage ?? zero(), toolCalls: a?.toolCalls ?? 0, sawUser: true, briefed: true, counted: true });
    }
    // (with no hook to say what it is: a subagent, until its meta file says more)
    if (!info.runId && info.first) this.kind(t, 'subagent');
    // (once: its place in the run is on its row from then on)
    if (info.runId && !this.flows.get(`${sid}/${info.runId}`)?.run.agentIds.includes(t.aid)) this.join(t, info.runId, {});
    this.loadMeta(t);
    const cwd = this.d.store.getSession(sid)?.cwd;
    let hard = false;
    for (const o of objs) {
      if (!o || typeof o !== 'object') continue;
      const at = timeOf(o.timestamp) ?? Date.now();
      if (o.type === 'user' || o.type === 'assistant') t.lastAt = at;
      if (o.type === 'user') t.apiErr = false;
      else if (o.type === 'assistant') t.apiErr = o.isApiErrorMessage === true;
      if (o.type === 'user') {
        const had = t.brief;
        readUser(o, t, at);
        if (t.brief !== had && !t.briefHook && t.brief) (t.patch.briefPreview = previewOf(t.brief)), (hard = true);
        if (t.messages.length > MESSAGES_MAX) t.messages.splice(0, t.messages.length - MESSAGES_MAX);
      } else if (o.type === 'assistant') {
        const msg = o.message ?? {};
        const own = t.sawUser;
        if (msg.id && msg.usage && !t.seen.has(msg.id)) {
          t.seen.add(msg.id);
          if (own) t.usage = addUsage(t.usage, usageOf(msg.usage));
          else t.lead = addUsage(t.lead, usageOf(msg.usage));
        }
        if (own && typeof msg.model === 'string') this.model(t, msg.model, 1);
        for (const b of Array.isArray(msg.content) ? msg.content : []) {
          if (b?.type !== 'tool_use') continue;
          if (own) t.toolCalls++;
          else t.leadCalls++;
          t.lastTool = { name: String(b.name), summary: summarizeTool(String(b.name), b.input, undefined, undefined, cwd).summary ?? '', at };
        }
      }
    }
    if (hard || Object.keys(t.patch).length) this.commit(t);
    else this.soon(t);
  }

  /** A line of the session's own transcript: where a workflow starts, is stopped and is reported finished. */
  private mainLine(sid: string, o: any): void {
    if (!o || typeof o !== 'object') return;
    const at = timeOf(o.timestamp) ?? Date.now();
    const by: string = isSafeId(o.agentId) ? o.agentId : 'main';
    if (o.type === 'assistant') {
      for (const b of Array.isArray(o.message?.content) ? o.message.content : []) {
        if (b?.type !== 'tool_use') continue;
        if (b.name === 'Workflow' && typeof b.id === 'string') {
          if (this.calls.size >= 50) this.calls.delete(this.calls.keys().next().value!);
          this.calls.set(b.id, { script: asText(b.input?.script), by, at, name: asText(b.input?.name) || undefined });
        } else if (b.name === 'TaskStop') this.taskStopped(sid, asText(b.input?.task_id), at);
      }
    } else if (o.type === 'user') {
      const tur = o.toolUseResult;
      if (isObj(tur) && isSafeId(tur.runId) && (tur.taskType === 'local_workflow' || tur.workflowName != null)) {
        const id = (Array.isArray(o.message?.content) ? o.message.content : []).find((b: any) => b?.type === 'tool_result')?.tool_use_id as string | undefined;
        const call = id ? this.calls.get(id) : undefined;
        if (id) this.calls.delete(id);
        this.started(sid, tur.runId, { toolUseId: id, taskId: asText(tur.taskId) || undefined, name: asText(tur.workflowName) || call?.name, script: call?.script ?? '', by: call?.by ?? by, at: call?.at ?? at });
        return;
      }
      const text = textOf(o.message?.content);
      if (text.startsWith('<task-notification>')) this.notified(sid, text, at);
    } else if (o.type === 'queue-operation' && o.operation === 'enqueue' && typeof o.content === 'string' && o.content.startsWith('<task-notification>')) this.notified(sid, o.content, at);
  }

  /** Lines of a workflow run's journal: which agent it started (its label, its phase), and that one finished. */
  journal(file: string, objs: any[], info: TailInfo): void {
    const sid = info.sessionId;
    const runId = info.runId;
    if (!runId) return;
    this.dirs.set(sid, dirname(dirname(dirname(dirname(file)))));
    for (const o of objs) {
      if (!o || typeof o !== 'object' || !isSafeId(o.agentId)) continue;
      const t = this.track(sid, o.agentId);
      t.runId = runId;
      if (o.type === 'started') this.join(t, runId, { label: asText(o.label) || undefined, phase: asText(o.phase) || undefined }, timeOf(o.timestamp ?? o.startedAt));
      else if (o.type === 'result') {
        this.join(t, runId, {});
        // (its own last words, from its stop, are the better report when there are some)
        const text = asText(o.result).trim();
        if (text && !t.report) {
          t.report = text;
          t.patch.reportPreview = previewOf(text);
        }
        t.ended = true;
      } else continue;
      this.commit(t);
    }
    const f = this.flows.get(`${sid}/${runId}`);
    if (f) this.save(f);
  }

  /** An agent's meta file, as read (the simulator tells one as Claude Code would write it). */
  meta(sessionId: string, agentId: string, m: any, runId?: string): void {
    const t = this.track(sessionId, agentId);
    if (runId) t.runId = runId;
    this.applyMeta(t, m);
    this.commit(t);
  }

  // --- reading back ---------------------------------------------------------------------------------------------------

  /** The workflow runs in memory: those of sessions live since Cora started. */
  list(): WorkflowRun[] {
    return [...this.flows.values()].map((f) => f.run);
  }

  /** A session's runs, oldest first (one that ended before Cora started: as it was last seen). */
  runsOf(sessionId: string): WorkflowRun[] {
    const mine = new Map(this.d.store.listWorkflows(sessionId).map((r) => [r.runId, r]));
    for (const f of this.flows.values()) if (f.run.sessionId === sessionId) mine.set(f.run.runId, f.run);
    return [...mine.values()].sort((a, b) => a.startedAt - b.startedAt);
  }

  /** The whole of what an agent was told and sent back: from memory, and from its transcript where memory has less. */
  async detail(sessionId: string, agentId: string): Promise<AgentDetail | null> {
    const a = this.d.store.getAgent(sessionId, agentId);
    if (!a || agentId === 'main') return null;
    const t = this.tracks.get(`${sessionId}/${agentId}`);
    let brief = t?.brief;
    // a row from before Cora knew the handback tool holds only the pointer to its report: the transcript has the report
    let report = t?.report && isHandbackNote(t.report) ? undefined : t?.report;
    let messages = t?.messages.map((m) => ({ at: m.at, text: m.text })) ?? [];
    if (!t?.whole || brief === undefined || (a.endedAt != null && report === undefined)) {
      const file = t?.file ?? this.fileOf(sessionId, agentId, a.workflow?.runId);
      const disk = file ? await readAgentTexts(file, { fork: a.kind === 'fork' }).catch(() => null) : null;
      if (disk) {
        // the tool call's brief is the whole of it; the stop's report the latest
        if (!t?.briefHook || brief === undefined) brief = disk.brief ?? brief;
        report ??= disk.report;
        if (disk.messages.length >= messages.length) messages = disk.messages;
      }
    }
    let cut = false;
    const fit = (s: string) => (s.length > DETAIL_MAX ? ((cut = true), s.slice(0, DETAIL_MAX)) : s);
    if (messages.length > MESSAGES_MAX) (cut = true), (messages = messages.slice(-MESSAGES_MAX));
    return {
      sessionId, agentId,
      ...(brief !== undefined ? { brief: fit(brief) } : {}),
      ...(report !== undefined ? { report: fit(report) } : {}),
      ...(messages.length ? { messages: messages.map((m) => ({ at: m.at, text: fit(m.text) })) } : {}),
      ...(cut ? { cut: true } : {}),
    };
  }

  // --- keeping up -------------------------------------------------------------------------------------------------------

  /**
   * Cora (re)started: the runs of sessions still live, as last seen, then as the disk has them now (a run's folder
   * with its journal, its script, and its final state when it is over). What happened while Cora was down is there.
   */
  rebuild(): void {
    for (const s of this.d.store.listSessions()) {
      if (s.state === 'ended') continue;
      for (const run of this.d.store.listWorkflows(s.id)) this.flows.set(`${s.id}/${run.runId}`, { run, by: run.by ?? 'main', last: JSON.stringify(run) });
      const dir = this.dirOf(s.id);
      if (!dir) continue;
      const flowsDir = join(dir, 'subagents', 'workflows');
      let runs: string[] = [];
      try {
        runs = readdirSync(flowsDir);
      } catch {
        continue;
      }
      for (const runId of runs) {
        if (!isSafeId(runId)) continue;
        const had = this.flows.get(`${s.id}/${runId}`);
        if (had && had.run.state !== 'running') continue;
        const jf = join(flowsDir, runId, 'journal.jsonl');
        let born: number | undefined;
        try {
          born = statSync(jf).birthtimeMs || undefined;
        } catch {
          /* no journal yet: its agents' transcripts name the run */
        }
        const f = this.flow(s.id, runId, born ?? Date.now());
        try {
          const lines = readFileSync(jf, 'utf8').split('\n').flatMap((l) => {
            try {
              return l.trim() ? [JSON.parse(l)] : [];
            } catch {
              return [];
            }
          });
          this.journal(jf, lines, { sessionId: s.id, agentId: 'main', projectSlug: '', runId, journal: true });
        } catch {
          /* as above */
        }
        this.readFinal(f);
        this.save(f);
      }
    }
  }

  tick(now: number): void {
    for (const f of this.flows.values()) {
      if (f.run.state !== 'running') continue;
      // its final state is on disk (the notification was missed, or never came)
      if (this.readFinal(f)) this.save(f);
      else {
        // its session is over: nothing of it runs any more
        const s = this.d.store.getSession(f.run.sessionId);
        if (s?.state === 'ended') (f.run = { ...f.run, state: 'stopped', endedAt: s.lastTs }), this.save(f);
      }
    }
    // every few minutes: the long texts of agents long done leave memory
    if (++this.ticks % 20) return;
    for (const t of this.tracks.values()) {
      if (t.brief === undefined && t.report === undefined && !t.seen.size) continue;
      const ended = this.d.store.getAgent(t.sid, t.aid)?.endedAt;
      if (ended == null || now - ended < KEEP_TEXTS_MS) continue;
      Object.assign(t, { brief: undefined, report: undefined, messages: [], seen: new Set<string>(), whole: false, briefHook: false });
    }
  }

  /** Send what is waiting now (a test, or Cora closing). */
  flush(): void {
    for (const t of this.tracks.values()) if (t.timer) this.commit(t);
  }

  close(): void {
    for (const t of this.tracks.values()) if (t.timer) clearTimeout(t.timer), (t.timer = undefined);
  }

  /** Sessions pruned from history: what is kept of them here goes too. */
  forget(ids: string[]): void {
    const gone = new Set(ids);
    for (const [k, t] of this.tracks)
      if (gone.has(t.sid)) {
        if (t.timer) clearTimeout(t.timer);
        this.tracks.delete(k);
      }
    for (const [k, f] of this.flows) if (gone.has(f.run.sessionId)) this.flows.delete(k);
    for (const id of ids) this.dirs.delete(id);
  }

  // ---------------------------------------------------------------------------------------------------------------------

  private track(sid: string, aid: string): Track {
    const k = `${sid}/${aid}`;
    let t = this.tracks.get(k);
    if (!t) this.tracks.set(k, (t = { sid, aid, metaTries: 0, seen: new Set(), usage: zero(), toolCalls: 0, lead: zero(), leadCalls: 0, sawUser: false, briefed: false, messages: [], patch: {} }));
    return t;
  }

  private dirOf(sid: string): string | undefined {
    const known = this.dirs.get(sid);
    if (known) return known;
    const tp = this.d.store.getSession(sid)?.transcriptPath;
    return tp?.endsWith('.jsonl') ? tp.slice(0, -'.jsonl'.length) : undefined;
  }

  private fileOf(sid: string, aid: string, runId?: string): string | undefined {
    const dir = this.dirOf(sid);
    if (!dir || !isSafeId(aid) || (runId != null && !isSafeId(runId))) return undefined;
    return runId ? join(dir, 'subagents', 'workflows', runId, `agent-${aid}.jsonl`) : join(dir, 'subagents', `agent-${aid}.jsonl`);
  }

  /** What an agent is, once known: a plain subagent until something says more, and never less again. */
  private kind(t: Track, kind: AgentKind): void {
    const cur = t.patch.kind ?? this.d.store.getAgent(t.sid, t.aid)?.kind;
    if (kind === 'fork') t.fork = true;
    if (!cur || (cur === 'subagent' && kind !== 'subagent')) t.patch.kind = kind;
  }

  /** A model heard for it: the better source wins (the tool call's answer, its meta file, its own replies). */
  private model(t: Track, model: string, rank: number, named = false): void {
    if (named) t.named = true;
    if (!model || model.startsWith('<') || rank < (t.modelRank ?? -1)) return;
    t.model = model;
    t.modelRank = rank;
  }

  private loadMeta(t: Track): void {
    if (t.meta || t.metaTries >= 6) return;
    t.metaTries++;
    const files = t.file ? [t.file] : [this.fileOf(t.sid, t.aid), ...[...this.flows.values()].filter((f) => f.run.sessionId === t.sid && f.run.state === 'running').map((f) => this.fileOf(t.sid, t.aid, f.run.runId))];
    for (const file of files) {
      if (!file) continue;
      try {
        const m = JSON.parse(readFileSync(file.replace(/\.jsonl$/, '.meta.json'), 'utf8'));
        const run = /[\\/]workflows[\\/]([^\\/]+)[\\/][^\\/]+$/.exec(file)?.[1];
        if (run && isSafeId(run)) t.runId ??= run;
        return this.applyMeta(t, m);
      } catch {
        /* not written yet (tried again as the agent goes on), or not there */
      }
    }
  }

  private applyMeta(t: Track, m: any): void {
    if (!isObj(m)) return;
    t.meta = true;
    const flow = m.inWorkflowRun === true || m.agentType === 'workflow-subagent';
    const mate = m.taskKind === 'in_process_teammate';
    if (m.isFork === true) this.kind(t, 'fork');
    else if (flow) this.kind(t, 'workflow');
    else if (mate) this.kind(t, 'teammate');
    else this.kind(t, 'subagent');
    const description = asText(m.description) || undefined;
    if (flow && t.runId) this.join(t, t.runId, { label: description, phase: asText(m.workflowPhase) || undefined });
    else if (mate && asText(m.name)) t.patch.label = asText(m.name);
    else if (!flow) t.metaLabel = description;
    if (!flow && typeof m.toolUseId === 'string') t.metaParent = m.toolUseId;
    const type = asText(mate ? m.spawnedAgentType : m.agentType);
    if (type) t.metaType = type;
    // (named when the meta says so; one that only differs from the session's shows too)
    if (typeof m.model === 'string') this.model(t, m.model, 2, m.modelNotNamed === false);
    if (typeof m.worktreePath === 'string' && m.worktreePath) t.patch.worktree = { path: m.worktreePath, ...(asText(m.worktreeBranch) ? { branch: asText(m.worktreeBranch) } : {}) };
  }

  /** Spend and the latest tool: told shortly, once for however many calls came meanwhile. */
  private soon(t: Track): void {
    const ms = this.d.coalesceMs ?? COALESCE_MS;
    if (ms <= 0) return this.commit(t);
    if (t.timer) return;
    t.timer = setTimeout(() => this.commit(t), ms);
    t.timer.unref?.();
  }

  /** Everything known of the agent that its row doesn't say yet: stored and told, once it exists. */
  private commit(t: Track): void {
    if (t.timer) clearTimeout(t.timer), (t.timer = undefined);
    if (t.aid === 'main') {
      // only its tokens: everything else on the main agent's row is the session's to say
      const m = this.d.store.getAgent(t.sid, 'main');
      if (m && t.counted && usageTotal(t.usage) && !same(m, { usage: t.usage })) this.d.publishAgent(this.d.store.upsertAgent({ sessionId: t.sid, agentId: 'main', usage: t.usage }));
      return;
    }
    const a = this.d.store.getAgent(t.sid, t.aid);
    // not an agent yet (its journal or tool call came first): kept until it is
    if (!a) return;
    const p: Partial<AgentInfo> = { ...t.patch };
    t.patch = {};
    if (t.metaLabel && !p.label && a.label === t.aid.slice(0, 7)) p.label = t.metaLabel;
    if (t.metaParent && !p.parentToolUseId && !a.parentToolUseId) p.parentToolUseId = t.metaParent;
    if (t.metaType && a.agentType === 'subagent') p.agentType = t.metaType;
    if (t.model && a.model !== t.model) {
      const sess = this.d.store.getSession(t.sid)?.model;
      if (t.named || !sess || bare(sess) !== bare(t.model)) p.model = t.model;
    }
    if (t.counted) {
      const usage = t.fork || (p.kind ?? a.kind) === 'fork' ? t.usage : addUsage(t.usage, t.lead);
      const calls = t.toolCalls + (t.fork ? 0 : t.leadCalls);
      if (usageTotal(usage) || a.usage) p.usage = usage;
      if (calls || a.toolCalls != null) p.toolCalls = calls;
      if (t.lastTool && (t.sawUser || !t.fork)) p.lastTool = t.lastTool;
    }
    // it is over and the last thing in its transcript is Claude Code's API error, not words of its own: it failed
    if (t.apiErr && !p.outcome && !a.outcome && (t.ended || a.endedAt != null)) p.outcome = 'failed';
    if (!same(a, p)) this.d.publishAgent(this.d.store.upsertAgent({ ...p, sessionId: t.sid, agentId: t.aid }));
    if (t.ended) {
      t.ended = false;
      if (a.endedAt == null) this.d.agentDone?.(t.sid, t.aid, t.lastAt ?? Date.now());
    }
  }

  // --- workflow runs ----------------------------------------------------------------------------------------------------

  private flow(sid: string, runId: string, at: number): Flow {
    const k = `${sid}/${runId}`;
    let f = this.flows.get(k);
    if (!f) {
      const kept = this.d.store.listWorkflows(sid).find((r) => r.runId === runId);
      this.flows.set(k, (f = { run: kept ?? { sessionId: sid, runId, name: 'workflow', phases: [], state: 'running', startedAt: at, agentIds: [] }, by: 'main' }));
    }
    if (!f.scriptRead && (!f.run.phases.length || f.run.name === 'workflow')) this.readScript(f);
    return f;
  }

  /** The run's script as Claude Code kept it (`<name>-<runId>.js`): its name and phases, when no tool call told them. */
  private readScript(f: Flow): void {
    const dir = this.dirOf(f.run.sessionId);
    if (!dir) return;
    f.scriptRead = true;
    try {
      const scripts = join(dir, 'workflows', 'scripts');
      const file = readdirSync(scripts).find((n) => n.endsWith(`-${f.run.runId}.js`));
      if (!file) return;
      this.described(f, readFileSync(join(scripts, file), 'utf8').slice(0, 40_000), file.slice(0, -`-${f.run.runId}.js`.length));
    } catch {
      /* no script kept: the run goes by what its tool call and its agents say */
    }
  }

  private described(f: Flow, script: string, fallback?: string): void {
    const m = script ? workflowMeta(script) : { phases: [] as string[] };
    const name = m.name ?? fallback;
    f.run = { ...f.run, ...(name && (f.run.name === 'workflow' || m.name) ? { name } : {}), ...(m.description ? { description: m.description } : {}), ...(m.phases.length ? { phases: m.phases } : {}) };
  }

  /** The Workflow tool call answered: the run has its id. */
  private started(sid: string, runId: string, o: { toolUseId?: string; taskId?: string; name?: string; script: string; by: string; at: number }): void {
    const f = this.flow(sid, runId, o.at);
    f.by = o.by;
    const linked = !!o.toolUseId && f.run.toolUseId !== o.toolUseId;
    f.run = { ...f.run, ...(o.toolUseId ? { toolUseId: o.toolUseId } : {}), ...(o.taskId ? { taskId: o.taskId } : {}), ...(o.by !== 'main' ? { by: o.by } : {}), startedAt: Math.min(f.run.startedAt, o.at) };
    this.described(f, o.script, o.name);
    // agents that started before the call's answer was read: their parent is known now
    if (linked) for (const aid of f.run.agentIds) this.join(this.track(sid, aid), runId, {}), this.commit(this.track(sid, aid));
    this.save(f);
  }

  /** An agent is one of a run's: its place in it, and the run's tool call as its parent. */
  private join(t: Track, runId: string, o: { label?: string; phase?: string }, at?: number): void {
    const f = this.flow(t.sid, runId, at ?? Date.now());
    t.runId = runId;
    if (!f.run.agentIds.includes(t.aid)) f.run = { ...f.run, agentIds: [...f.run.agentIds, t.aid] };
    // a phase the script never declared (or no script was read): still a phase of the run
    if (o.phase && !f.run.phases.includes(o.phase)) f.run = { ...f.run, phases: [...f.run.phases, o.phase] };
    this.kind(t, 'workflow');
    t.patch.workflow = { ...t.patch.workflow, runId, ...(o.phase ? { phase: o.phase } : {}), ...(o.label ? { label: o.label } : {}) };
    if (o.label) t.patch.label = o.label;
    t.patch.parentAgentId = f.by;
    if (f.run.toolUseId) t.patch.parentToolUseId = f.run.toolUseId;
    if (f.last !== JSON.stringify(f.run)) this.save(f);
  }

  private taskStopped(sid: string, taskId: string, at: number): void {
    if (!taskId) return;
    for (const f of this.flows.values()) {
      if (f.run.sessionId !== sid || f.run.taskId !== taskId || f.run.state !== 'running') continue;
      f.run = { ...f.run, state: 'stopped', endedAt: at };
      this.save(f);
    }
  }

  /**
   * Claude Code's word that a background task is over. A workflow's: how it ended. `completed` with agents in error
   * and nothing returned is a failure (the script ran to its end, but produced nothing); one you stopped stays stopped.
   * An agent's: its worktree, and its result as its report when its stop said nothing.
   */
  private notified(sid: string, text: string, at: number): void {
    const taskId = tag(text, 'task-id');
    const toolUseId = tag(text, 'tool-use-id');
    const status = tag(text, 'status') ?? '';
    const result = tag(text, 'result') ?? '';
    const f = [...this.flows.values()].find((x) => x.run.sessionId === sid && ((!!taskId && x.run.taskId === taskId) || (!!toolUseId && x.run.toolUseId === toolUseId)));
    if (f) {
      const n = (k: string) => Number(tag(text, k));
      const counts = Number.isFinite(n('agents_done')) ? { done: n('agents_done') || 0, error: n('agents_error') || 0, skipped: n('agents_skipped') || 0 } : undefined;
      const said = stateOf(status);
      if (!said) return;
      const state: WorkflowState = f.run.state === 'stopped' ? 'stopped' : said === 'done' && (counts?.error ?? 0) > 0 && !result ? 'failed' : said;
      f.run = { ...f.run, state, endedAt: f.run.endedAt ?? at, ...(counts ? { counts } : {}), ...(result ? { resultPreview: previewOf(result) } : {}) };
      this.readFinal(f);
      this.save(f);
      return;
    }
    const a = this.d.store.listAgents(sid).find((x) => x.agentId !== 'main' && (x.agentId === taskId || (!!toolUseId && x.parentToolUseId === toolUseId && !x.workflow)));
    if (!a) return;
    const t = this.track(sid, a.agentId);
    const path = tag(text, 'worktreePath');
    if (path) t.patch.worktree = { path, ...(tag(text, 'worktreeBranch') ? { branch: tag(text, 'worktreeBranch') } : {}) };
    // how Claude Code says its task ended, when not well
    const ended = stateOf(status);
    if (ended === 'failed' || ended === 'stopped') t.patch.outcome = ended;
    if (result && !isHandbackNote(result) && !t.report && !a.reportPreview && !t.handed) {
      t.report = result;
      t.patch.reportPreview = previewOf(result);
    }
    this.commit(t);
  }

  /**
   * The run's final state, which Claude Code writes when it is over (`<sid>/workflows/<runId>.json`): the last word on
   * how it ended, when, its phases and what it returned. False: not there (it still runs), or already read.
   */
  private readFinal(f: Flow): boolean {
    if (f.final) return false;
    const dir = this.dirOf(f.run.sessionId);
    if (!dir) return false;
    const file = join(dir, 'workflows', `${f.run.runId}.json`);
    let j: any;
    try {
      if (statSync(file).size > FINAL_MAX) return false;
      j = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      return false;
    }
    if (!isObj(j)) return false;
    f.final = true;
    const sid = f.run.sessionId;
    const progress: any[] = Array.isArray(j.workflowProgress) ? j.workflowProgress : [];
    const agents = progress.filter((x) => x?.type === 'workflow_agent' && isSafeId(x.agentId)).sort((x, y) => (Number(x.index) || 0) - (Number(y.index) || 0));
    const phases = (Array.isArray(j.phases) ? j.phases : []).map((x: any) => asText(x?.title)).filter(Boolean);
    const start = timeOf(j.startTime) ?? f.run.startedAt;
    const count = (re: RegExp) => agents.filter((x) => re.test(asText(x.state))).length;
    // a run you stopped stays stopped unless it says it completed all the same
    const said = stateOf(asText(j.status)) ?? 'done';
    const result = asText(j.result).trim();
    f.run = {
      ...f.run,
      state: f.run.state === 'stopped' && said !== 'done' ? 'stopped' : said,
      startedAt: Math.min(start, f.run.startedAt),
      endedAt: Number(j.durationMs) > 0 ? start + Number(j.durationMs) : (f.run.endedAt ?? Date.now()),
      ...(asText(j.taskId) && !f.run.taskId ? { taskId: asText(j.taskId) } : {}),
      ...(phases.length && !f.run.phases.length ? { phases } : {}),
      ...(!f.run.counts && agents.length ? { counts: { done: count(/complete|done|success/i), error: count(/fail|error/i), skipped: count(/skip/i) } } : {}),
      ...(result ? { resultPreview: previewOf(result) } : {}),
    };
    if (typeof j.script === 'string' && (f.run.name === 'workflow' || !f.run.phases.length)) this.described(f, j.script);
    for (const x of agents) {
      const t = this.track(sid, x.agentId);
      this.join(t, f.run.runId, { label: asText(x.label) || undefined, phase: asText(x.phaseTitle) || undefined });
      if (typeof x.model === 'string') this.model(t, x.model, 0);
      const how = asText(x.state);
      if (/fail|error/i.test(how)) t.patch.outcome = 'failed';
      else if (/skip|kill|stop|cancel|abort/i.test(how)) t.patch.outcome = 'stopped';
      // the run is over: so is every agent of it
      t.ended = true;
      this.commit(t);
    }
    return true;
  }

  private save(f: Flow): void {
    const now = JSON.stringify(f.run);
    if (f.last === now) return;
    f.last = now;
    this.d.store.upsertWorkflow(f.run);
    this.d.publishWorkflow(f.run);
  }
}
