import { waitingFrom, type AgentInfo, type AgentState, type BrainEvent, type SessionInfo, type SessionState, type WaitingOn } from '@cora/shared';
import type { Store } from './store';
import type { LinkMeta } from './transcript/parse';

export type RegistryChange = { session?: SessionInfo; agent?: AgentInfo };

type Spawn = { toolUseId: string; parentAgentId: string; prompt?: string; description?: string; agentType?: string; linked?: string };

const ENDED_AFTER_MS = 30 * 60_000;
/** A "thinking" agent with no activity this long is really waiting (e.g. `claude -p` never writes a turn end). */
const IDLE_AFTER_MS = 10 * 60_000;
const STALE_TOOL_MS = 30 * 60_000;
/** Compacting this long and no compact boundary: it isn't any more (the boundary was missed, or it failed). */
const COMPACTING_MAX_MS = 5 * 60_000;
/** Its screen may still show the line from before for this long after a compaction begins. */
const COMPACTING_SETTLE_MS = 3000;
const key = (sid: string, aid: string) => `${sid}/${aid}`;

/** Owns the agent tree and the session/agent state machines. */
export class Registry {
  private spawns = new Map<string, Spawn[]>(); // by session
  /** when each session's last turn ended (the Stop hook, or its transcript's turn_end): older events don't revive it */
  private turnOver = new Map<string, number>();
  /** each session's last reply in its current turn (its words decide what it waits for when the turn ends) */
  private lastSay = new Map<string, { text: string; ts: number }>();
  private inflight = new Map<string, Map<string, number>>(); // sid/aid → toolUseId → start ts
  private pending = new Map<string, number>();
  /** sessions that are over, and when they ended: only activity after that brings one back */
  private ended = new Map<string, number>();
  /** of those, the ones ended by 30 minutes' silence (not by Claude Code saying so, or their process exiting) */
  private silent = new Set<string>();

  /**
   * `hosted`: when the session's live Claude terminal in Cora started, null when it has none (its process exiting ends
   * the session, so silence doesn't)
   */
  constructor(private store: Store, private onChange: (c: RegistryChange) => void, private o: { hosted?: (sessionId: string) => number | null; /** it really ended (Claude Code said so, or its process exited): not by silence */ ended?: (sessionId: string) => void } = {}) {
    // what had ended before Cora (re)started stays ended while it catches up on the transcripts: from the sessions'
    // saved state, or a session_end with nothing after it (which a restart could have hidden). It ended when Claude
    // Code said so, if that's the last word (a resume from Cora since, with nothing said yet, moved its last activity)
    for (const s of store.listSessions()) {
      if (s.state === 'ended') {
        this.ended.set(s.id, store.endedAt(s.id) ?? s.lastTs);
        if (store.endedAt(s.id) == null) this.silent.add(s.id);
      } else {
        const end = store.endedAt(s.id);
        if (end == null) continue;
        this.ended.set(s.id, end);
        this.refreshSession(s.id, {});
      }
    }
  }

  ingest(e: BrainEvent): void {
    const sid = e.sessionId;
    this.ensureAgent(sid, e.agentId, e.ts, e);
    if (e.kind === 'session_end') {
      const was = this.ended.has(sid);
      this.ended.set(sid, e.ts);
      this.silent.delete(sid);
      if (!was) this.o.ended?.(sid);
    }
    // new activity revives an ended session; catching up on its transcript (older than its end) doesn't
    else if (e.kind !== 'turn_end' && e.ts > (this.ended.get(sid) ?? Infinity)) {
      this.ended.delete(sid);
      // nothing from before it ended is still running
      for (const [k, m] of this.inflight) if (k.startsWith(sid + '/')) m.clear();
      this.store.upsertSession({ id: sid, exitReason: null });
    }

    if (e.kind === 'tool' && e.phase === 'start' && (e.tool?.name === 'Agent' || e.tool?.name === 'Task') && e.toolUseId) {
      const input = (e.tool.input ?? {}) as any;
      const list = this.spawns.get(sid) ?? [];
      if (!list.some((s) => s.toolUseId === e.toolUseId)) {
        list.push({ toolUseId: e.toolUseId, parentAgentId: e.agentId, prompt: input.prompt, description: input.description, agentType: input.subagent_type });
      }
      this.spawns.set(sid, list);
    }

    let agentState: AgentState | undefined;
    let turnAt: number | undefined;
    let waiting: WaitingOn | null | undefined;
    const fl = this.flight(sid, e.agentId);
    // from a turn that already ended (Claude Code's Stop hook comes first; its transcript, read a moment later, still
    // has the turn's last reply): it doesn't make the session busy again (it would "finish" twice)
    // Nor does something older than the last word from a main that's idle: Claude Code writes old lines again when it
    // compacts (your last prompt, with its first time), and after a restart Cora no longer remembers when the turn ended
    const sess = e.agentId === 'main' ? this.store.getSession(sid) : undefined;
    const stale = !!sess && e.ts < sess.lastTs && this.store.getAgent(sid, 'main')?.state === 'idle';
    const over = e.agentId === 'main' && e.kind !== 'turn_end' && (stale || e.ts <= (this.turnOver.get(sid) ?? -Infinity));
    switch (e.kind) {
      case 'tool':
        // a command you ran yourself (`!`): Claude isn't doing anything (it shows once it's over, both lines at once)
        if (e.tool?.byYou || e.toolUseId?.startsWith('bang:')) break;
        if (e.toolUseId) {
          if (e.phase === 'start' && !over) fl.set(e.toolUseId, e.ts);
          else fl.delete(e.toolUseId);
        }
        if (over) break;
        agentState = fl.size ? 'working' : 'thinking';
        break;
      case 'prompt':
      case 'say':
      case 'think':
        // a message you sent while it works, as queued, says nothing of what it's doing
        if (e.kind === 'prompt' && e.queue) break;
        if (e.kind === 'say' && e.agentId === 'main' && e.text && e.ts >= (this.lastSay.get(sid)?.ts ?? 0)) {
          this.lastSay.set(sid, { text: e.text, ts: e.ts });
          // the turn's last reply, read from the transcript a moment after its Stop hook: what it waits for is in it
          // (a line Claude Code wrote again from an earlier turn, as it compacts, is older than this turn's prompt)
          if (over && sess?.waiting && e.ts <= sess.waiting.since && e.ts >= (sess.turnAt ?? 0)) waiting = waitingFrom(sess.waiting.since, e.text);
        }
        if (e.agentId !== 'main' && this.store.getAgent(sid, e.agentId)?.state === 'done') break;
        if (over) break;
        // your prompt: a turn begins (the nav counts how long it's been working from here)
        if (e.kind === 'prompt' && e.agentId === 'main') {
          turnAt = e.ts;
          this.lastSay.delete(sid);
        }
        agentState = fl.size ? 'working' : 'thinking';
        break;
      case 'turn_end':
        if (e.agentId === 'main') {
          this.turnOver.set(sid, Math.max(e.ts, this.turnOver.get(sid) ?? 0));
          fl.clear();
          agentState = 'idle';
          const said = this.lastSay.get(sid);
          waiting = waitingFrom(e.ts, said && said.ts >= (sess?.turnAt ?? 0) ? said.text : null);
          // you took it off the list and have not written to it since: a turn it began itself (a background task
          // that finished woke it) does not put it back, unless it asks you something it had not asked
          const off = sess?.waitingOff;
          if (off && (sess?.turnAt ?? 0) <= off.at && (!waiting.ask || waiting.ask === off.ask)) waiting = null;
        }
        break;
      case 'report':
        if (e.agentId !== 'main') {
          fl.clear();
          this.emitAgent(this.store.upsertAgent({ sessionId: sid, agentId: e.agentId, state: 'done', endedAt: e.ts }));
        }
        break;
      case 'session_end':
        fl.clear();
        agentState = 'idle';
        break;
      case 'interrupt':
        // the user stopped this turn: nothing is running any more and the session waits for input
        for (const [k, m] of this.inflight) if (k.startsWith(sid + '/')) m.clear();
        for (const a of this.store.listAgents(sid)) if (a.agentId === 'main' || a.state !== 'done') this.setAgentState(sid, a.agentId, 'idle');
        break;
    }
    if (agentState) this.setAgentState(sid, e.agentId, agentState);
    // working again (your prompt, or something that woke it): it no longer waits on you
    if (e.agentId === 'main' && agentState && agentState !== 'idle' && this.store.getSession(sid)?.waiting) waiting = null;
    if (e.kind === 'session_end') waiting = null;
    // compacting, and it's done (its boundary), or stopped, or over
    // (compacting while idle writes no boundary: whatever main says or is told a moment after it began ends it too)
    const comp = e.agentId === 'main' ? this.store.getSession(sid)?.compacting : null;
    if (comp && (e.kind === 'compact' || e.kind === 'interrupt' || e.kind === 'session_end' || (e.kind === 'turn_end' && e.ts >= comp.since) || (e.kind === 'tool' && e.source === 'hook' && e.ts > comp.since) || (e.kind === 'notice' && /compacted/i.test(e.notice?.text ?? '') && e.ts >= comp.since) || ((e.kind === 'notice' || e.kind === 'prompt' || e.kind === 'say' || e.kind === 'tool') && e.ts > comp.since + 2000)))
      this.refreshSession(sid, { compacting: null });
    this.refreshSession(sid, { lastTs: e.ts, startedAt: e.ts, ...(turnAt ? { turnAt } : {}), ...(waiting !== undefined ? { waiting } : {}) });
  }

  /** Sessions pruned from history: what's kept of them here goes too. */
  forget(ids: string[]): void {
    for (const sid of ids) {
      this.spawns.delete(sid);
      this.turnOver.delete(sid);
      this.pending.delete(sid);
      this.ended.delete(sid);
      this.silent.delete(sid);
      for (const k of [...this.inflight.keys()]) if (k.startsWith(sid + '/')) this.inflight.delete(k);
    }
  }

  linkChild(sessionId: string, link: LinkMeta): void {
    const spawn = this.spawns.get(sessionId)?.find((s) => s.toolUseId === link.toolUseId);
    if (spawn) spawn.linked = link.childAgentId;
    const label = link.description ?? spawn?.description;
    this.emitAgent(this.store.upsertAgent({
      sessionId, agentId: link.childAgentId, parentAgentId: spawn?.parentAgentId ?? 'main', parentToolUseId: link.toolUseId,
      ...(label ? { label } : {}), ...(spawn?.agentType ? { agentType: spawn.agentType } : {}),
    }));
  }

  /**
   * Claude Code says an agent started. It says so again, with the same id, each time the agent is resumed with a
   * message (a teammate: every turn): the same agent, open again, never a second one and never left ended.
   */
  agentStarted(sessionId: string, agentId: string, agentType: string, ts: number): void {
    const existing = this.store.getAgent(sessionId, agentId);
    this.ensureAgent(sessionId, agentId, ts);
    // a workflow's agents are started by its script, not by an Agent call: none of those is its parent
    if (!existing?.parentToolUseId && agentType !== 'workflow-subagent') {
      const spawn = this.spawns.get(sessionId)?.find((s) => !s.linked && (!s.agentType || s.agentType === agentType));
      if (spawn) this.linkChild(sessionId, { toolUseId: spawn.toolUseId, childAgentId: agentId });
    }
    this.flight(sessionId, agentId).clear();
    this.emitAgent(this.store.upsertAgent({ sessionId, agentId, agentType, state: 'thinking', endedAt: null, starts: (existing?.starts ?? 0) + 1, ...(existing?.outcome ? { outcome: null } : {}) }));
    this.refreshSession(sessionId, { lastTs: ts });
  }

  /**
   * A session was just started, resumed or forked from Cora: it's live now, not when Claude Code's first hook
   * arrives (a resumed session would otherwise stay 'ended' for its first seconds, and quitting it before then
   * wouldn't register as it ending).
   */
  sessionLaunched(sessionId: string, ts: number): void {
    this.ended.delete(sessionId);
    this.silent.delete(sessionId);
    this.refreshSession(sessionId, { lastTs: ts, exitReason: null });
  }

  /** A hosted session's process exited: it is over now, not after 30 minutes of silence. */
  sessionExited(sessionId: string, ts: number): void {
    // gone, or already over (a terminal found dead when Cora starts): nothing changes, its last activity included
    if (!this.store.getSession(sessionId)) return;
    // already over (it said so a moment before its process went): what goes with its end goes now (its shells)
    if (this.ended.has(sessionId)) return void this.o.ended?.(sessionId);
    for (const [k, m] of this.inflight) if (k.startsWith(sessionId + '/')) m.clear();
    for (const a of this.store.listAgents(sessionId)) if (a.state !== 'done') this.setAgentState(sessionId, a.agentId, 'idle');
    this.ended.set(sessionId, ts);
    this.refreshSession(sessionId, { lastTs: ts, exitReason: 'exited', compacting: null });
    this.o.ended?.(sessionId);
  }

  agentStopped(sessionId: string, agentId: string, ts: number): void {
    this.flight(sessionId, agentId).clear();
    this.emitAgent(this.store.upsertAgent({ sessionId, agentId, state: 'done', endedAt: ts }));
    this.refreshSession(sessionId, { lastTs: ts });
  }

  /**
   * Claude Code's PreCompact hook. It also comes when Claude Code begins to write the summary in the background, long
   * before its context is full (precompute compaction), and the session works on meanwhile: that is not compacting.
   * What tells them apart is that a session being compacted does nothing else: one with a tool running isn't, and a
   * tool call, the end of its turn (ingest, turnEnded) or its screen (screenSays) says so of one that was thinking.
   */
  compactingStarted(sessionId: string, trigger: string, now: number): void {
    if (trigger !== 'manual' && this.flight(sessionId, 'main').size) return;
    this.updateSessionMeta(sessionId, { compacting: { since: now, trigger } });
  }

  /** The line Claude Code shows while it works: one that says it does something else ends "compacting". */
  screenSays(sessionId: string, status: string | null | undefined, now: number): void {
    if (!status || /compact/i.test(status)) return;
    const c = this.store.getSession(sessionId)?.compacting;
    if (c && now - c.since > COMPACTING_SETTLE_MS) this.refreshSession(sessionId, { compacting: null });
  }

  turnEnded(sessionId: string, ts: number): void {
    this.turnOver.set(sessionId, Math.max(ts, this.turnOver.get(sessionId) ?? 0));
    this.flight(sessionId, 'main').clear();
    this.ensureAgent(sessionId, 'main', ts);
    this.setAgentState(sessionId, 'main', 'idle');
    this.refreshSession(sessionId, { lastTs: ts, ...(this.store.getSession(sessionId)?.compacting ? { compacting: null } : {}) });
  }

  setPendingCount(sessionId: string, n: number): void {
    this.pending.set(sessionId, n);
    this.refreshSession(sessionId, { needsYou: n });
  }

  updateSessionMeta(sessionId: string, meta: Partial<SessionInfo>): void {
    const prev = this.store.getSession(sessionId);
    const changed = !prev || Object.entries(meta).some(([k, v]) => v !== undefined && (prev as any)[k] !== v);
    if (changed) this.refreshSession(sessionId, meta);
  }

  tick(now: number): void {
    for (const s of this.store.listSessions()) {
      if (s.state === 'ended') {
        // ended by silence, but its terminal in Cora is live: it never ended. Or its terminal started after it ended:
        // resumed here and nothing said yet, and Cora restarting then saw only the old end. It runs here: not ended.
        const since = this.o.hosted?.(s.id) ?? null;
        if (since != null && (this.silent.has(s.id) || since > (this.ended.get(s.id) ?? Infinity))) {
          this.ended.delete(s.id);
          this.silent.delete(s.id);
          this.refreshSession(s.id, {});
        }
        continue;
      }
      if (s.compacting && now - s.compacting.since > COMPACTING_MAX_MS) this.refreshSession(s.id, { compacting: null });
      for (const [k, fl] of this.inflight) {
        if (!k.startsWith(s.id + '/')) continue;
        for (const [id, ts] of fl) if (now - ts > STALE_TOOL_MS) fl.delete(id);
      }
      if (now - s.lastTs > IDLE_AFTER_MS) {
        for (const a of this.store.listAgents(s.id)) {
          if (a.state === 'thinking' || (a.state === 'working' && !this.flight(s.id, a.agentId).size)) this.setAgentState(s.id, a.agentId, 'idle');
        }
        this.refreshSession(s.id, {});
      }
      if (now - s.lastTs > ENDED_AFTER_MS && !(this.pending.get(s.id) ?? 0) && (this.o.hosted?.(s.id) ?? null) == null) {
        this.ended.set(s.id, s.lastTs);
        this.silent.add(s.id);
        this.refreshSession(s.id, {});
      }
    }
  }

  // ---------------------------------------------------------------------------

  private flight(sid: string, aid: string): Map<string, number> {
    let m = this.inflight.get(key(sid, aid));
    if (!m) this.inflight.set(key(sid, aid), (m = new Map()));
    return m;
  }

  private ensureAgent(sid: string, aid: string, ts: number, e?: BrainEvent): void {
    if (aid !== 'main') this.ensureAgent(sid, 'main', ts);
    const existing = this.store.getAgent(sid, aid);
    if (!existing) this.emitAgent(this.store.upsertAgent({ sessionId: sid, agentId: aid, startedAt: ts, parentAgentId: aid === 'main' ? null : 'main' }));
    if (aid !== 'main' && !existing?.parentToolUseId && e?.kind === 'prompt' && e.text) {
      const spawn = this.spawns.get(sid)?.find((s) => !s.linked && s.prompt === e.text);
      if (spawn) this.linkChild(sid, { toolUseId: spawn.toolUseId, childAgentId: aid });
    }
  }

  private setAgentState(sid: string, aid: string, state: AgentState): void {
    const a = this.store.getAgent(sid, aid);
    if (a && a.state === state) return;
    if (a?.state === 'done' && aid !== 'main') return;
    this.emitAgent(this.store.upsertAgent({ sessionId: sid, agentId: aid, state }));
  }

  private computeState(sid: string): SessionState {
    if ((this.pending.get(sid) ?? 0) > 0) return 'needs-you';
    if (this.ended.has(sid)) return 'ended';
    const agents = this.store.listAgents(sid);
    if (agents.some((a) => a.state === 'working')) return 'working';
    if (agents.some((a) => a.state === 'thinking')) return 'thinking';
    return 'idle';
  }

  private refreshSession(sid: string, patch: Partial<SessionInfo>): void {
    const prev = this.store.getSession(sid);
    const state = this.computeState(sid);
    const next = this.store.upsertSession({ id: sid, ...patch, state });
    if (!prev || prev.state !== next.state || prev.lastTs !== next.lastTs || prev.needsYou !== next.needsYou || Object.keys(patch).some((k) => (prev as any)[k] !== (next as any)[k])) {
      this.onChange({ session: next });
    }
  }

  private emitAgent(a: AgentInfo): void {
    this.onChange({ agent: a });
  }
}
