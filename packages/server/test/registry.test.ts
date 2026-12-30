import { describe, expect, it } from 'vitest';
import type { BrainEvent, NewEvent } from '@cora/shared';
import { Store } from '../src/store';
import { Registry } from '../src/registry';

let seq = 0;
const E = (o: Partial<NewEvent> & Pick<NewEvent, 'id' | 'kind'>): BrainEvent => ({
  sessionId: 's1', agentId: 'main', ts: 1000, icon: { name: 'x', family: 'mind' }, source: 'transcript', seq: ++seq, ...o,
});
const agentSpawn = (toolUseId: string, prompt: string, description: string, ts = 1000) => [
  E({ id: `tool:${toolUseId}:start`, kind: 'tool', phase: 'start', toolUseId, ts, tool: { name: 'Agent', input: { prompt, description, subagent_type: 'Explore' }, summary: description } }),
  E({ id: `spawn:${toolUseId}`, kind: 'spawn', toolUseId, ts, text: description }),
];

function setup() {
  const store = new Store(':memory:');
  const changes: any[] = [];
  const reg = new Registry(store, (c) => changes.push(c));
  return { store, reg, changes };
}

describe('Registry agent tree', () => {
  it('links a child by explicit link (Agent tool result)', () => {
    const { store, reg } = setup();
    agentSpawn('t1', 'Check docs', 'Verify hooks').forEach((e) => reg.ingest(e));
    reg.ingest(E({ id: 'x1', kind: 'tool', phase: 'start', agentId: 'a1', toolUseId: 'k1', ts: 1100 }));
    expect(store.getAgent('s1', 'a1')?.parentAgentId).toBe('main');
    reg.linkChild('s1', { toolUseId: 't1', childAgentId: 'a1', description: 'Verify hooks', prompt: 'Check docs' });
    expect(store.getAgent('s1', 'a1')).toMatchObject({ parentAgentId: 'main', parentToolUseId: 't1', label: 'Verify hooks' });
  });

  it('links a child by matching its first prompt to a pending spawn', () => {
    const { store, reg } = setup();
    agentSpawn('t1', 'Scan transcripts please', 'Scan transcripts').forEach((e) => reg.ingest(e));
    agentSpawn('t2', 'Check docs', 'Verify hooks').forEach((e) => reg.ingest(e));
    reg.ingest(E({ id: 'p', kind: 'prompt', agentId: 'a2', text: 'Check docs', ts: 1050 }));
    expect(store.getAgent('s1', 'a2')).toMatchObject({ parentToolUseId: 't2', label: 'Verify hooks' });
  });

  it('prompt match still links when hook events created the agent first', () => {
    const { store, reg } = setup();
    agentSpawn('t3', 'Count lines', 'Counter').forEach((e) => reg.ingest(e));
    agentSpawn('t4', 'Other task', 'Other').forEach((e) => reg.ingest(e));
    reg.ingest(E({ id: 'h1', kind: 'tool', phase: 'start', agentId: 'a5', toolUseId: 'z', source: 'hook' }));
    reg.ingest(E({ id: 'p5', kind: 'prompt', agentId: 'a5', text: 'Other task' }));
    expect(store.getAgent('s1', 'a5')).toMatchObject({ parentToolUseId: 't4', label: 'Other' });
  });

  it('SubagentStart provisionally links FIFO by agent type', () => {
    const { store, reg } = setup();
    agentSpawn('t1', 'A', 'First').forEach((e) => reg.ingest(e));
    reg.agentStarted('s1', 'a9', 'Explore', 1001);
    expect(store.getAgent('s1', 'a9')).toMatchObject({ parentToolUseId: 't1', label: 'First', agentType: 'Explore' });
  });

  it('nested subagents get their spawning agent as parent', () => {
    const { store, reg } = setup();
    reg.ingest(E({ id: 'tool:t5:start', kind: 'tool', phase: 'start', agentId: 'a1', toolUseId: 't5', tool: { name: 'Agent', input: { prompt: 'deep', description: 'Deeper' }, summary: 'Deeper' } }));
    reg.linkChild('s1', { toolUseId: 't5', childAgentId: 'a7' });
    expect(store.getAgent('s1', 'a7')?.parentAgentId).toBe('a1');
  });
});

describe('Registry states', () => {
  it('tool start → working, end → thinking, turn end → idle', () => {
    const { store, reg } = setup();
    reg.ingest(E({ id: 'p', kind: 'prompt', ts: 1000 }));
    expect(store.getSession('s1')?.state).toBe('thinking');
    reg.ingest(E({ id: 'tool:t:start', kind: 'tool', phase: 'start', toolUseId: 't', ts: 1001 }));
    expect(store.getSession('s1')?.state).toBe('working');
    expect(store.getAgent('s1', 'main')?.state).toBe('working');
    reg.ingest(E({ id: 'tool:t:end', kind: 'tool', phase: 'end', toolUseId: 't', ts: 1002 }));
    expect(store.getSession('s1')?.state).toBe('thinking');
    reg.ingest(E({ id: 'te', kind: 'turn_end', ts: 1003 }));
    expect(store.getSession('s1')?.state).toBe('idle');
  });

  it('a command you ran yourself (!) is activity, not Claude working: the session stays idle', () => {
    const { store, reg } = setup();
    reg.ingest(E({ id: 'p', kind: 'prompt', ts: 1000 }));
    reg.ingest(E({ id: 'te', kind: 'turn_end', ts: 1001 }));
    const tool = { name: 'Bash', input: { command: 'ls' }, summary: 'ls', byYou: true as const };
    reg.ingest(E({ id: 'tool:bang:u1:start', kind: 'tool', phase: 'start', toolUseId: 'bang:u1', ts: 1002, tool }));
    expect(store.getSession('s1')?.state).toBe('idle');
    reg.ingest(E({ id: 'tool:bang:u1:end', kind: 'tool', phase: 'end', toolUseId: 'bang:u1', ts: 1003, tool }));
    expect(store.getSession('s1')).toMatchObject({ state: 'idle', lastTs: 1003 });
  });

  it("finishes a turn once: the Stop hook ends it, and its transcript read a moment later (the last reply, its turn_end) doesn't make it busy again", () => {
    const { store, reg, changes } = setup();
    const states = () => changes.filter((c) => c.session).map((c) => c.session.state).filter((s, i, a) => s !== a[i - 1]);
    reg.ingest(E({ id: 'p', kind: 'prompt', ts: 1000, source: 'hook' }));
    reg.ingest(E({ id: 'tool:t:start', kind: 'tool', phase: 'start', toolUseId: 't', ts: 1001 }));
    reg.ingest(E({ id: 'tool:t:end', kind: 'tool', phase: 'end', toolUseId: 't', ts: 1002 }));
    // the hook, in real time
    reg.turnEnded('s1', 1010);
    expect(store.getSession('s1')?.state).toBe('idle');
    // the transcript catching up: the turn's last reply (written before the hook came), then its end
    reg.ingest(E({ id: 'say', kind: 'say', ts: 1008, text: 'Overnight check 1 of 3 passed.' }));
    reg.ingest(E({ id: 'tool:u:start', kind: 'tool', phase: 'start', toolUseId: 'u', ts: 1007 }));
    reg.ingest(E({ id: 'te', kind: 'turn_end', ts: 1009 }));
    expect(store.getSession('s1')?.state).toBe('idle');
    expect(states()).toEqual(['thinking', 'working', 'thinking', 'idle']);
    // the next turn works as ever
    reg.ingest(E({ id: 'p2', kind: 'prompt', ts: 2000 }));
    expect(store.getSession('s1')?.state).toBe('thinking');
    reg.ingest(E({ id: 'tool:v:start', kind: 'tool', phase: 'start', toolUseId: 'v', ts: 2001 }));
    expect(store.getSession('s1')?.state).toBe('working');
  });

  it('a running subagent keeps the session working after main turn ends', () => {
    const { store, reg } = setup();
    reg.ingest(E({ id: 'tool:k:start', kind: 'tool', phase: 'start', agentId: 'a1', toolUseId: 'k' }));
    reg.turnEnded('s1', 1005);
    expect(store.getSession('s1')?.state).toBe('working');
    reg.agentStopped('s1', 'a1', 1006);
    expect(store.getAgent('s1', 'a1')).toMatchObject({ state: 'done', endedAt: 1006 });
  });

  it('pending requests override to needs-you', () => {
    const { store, reg } = setup();
    reg.ingest(E({ id: 'p', kind: 'prompt' }));
    reg.setPendingCount('s1', 1);
    expect(store.getSession('s1')).toMatchObject({ state: 'needs-you', needsYou: 1 });
    reg.setPendingCount('s1', 0);
    expect(store.getSession('s1')?.state).toBe('thinking');
  });

  it('silence > 10 min turns a thinking session idle', () => {
    const { store, reg } = setup();
    reg.ingest(E({ id: 'p', kind: 'prompt', ts: 1000 }));
    reg.tick(1000 + 11 * 60_000);
    expect(store.getSession('s1')?.state).toBe('idle');
    expect(store.getAgent('s1', 'main')?.state).toBe('idle');
  });

  it("a session with a live terminal in Cora isn't ended by silence; one this rule ended comes back", () => {
    const store = new Store(':memory:');
    let live = true;
    const reg = new Registry(store, () => {}, { hosted: () => (live ? 500 : null) });
    reg.ingest(E({ id: 'p', kind: 'prompt', ts: 1000 }));
    reg.tick(1000 + 31 * 60_000);
    expect(store.getSession('s1')?.state).not.toBe('ended');
    // its terminal closed: silence ends it as before
    live = false;
    reg.tick(1000 + 32 * 60_000);
    expect(store.getSession('s1')?.state).toBe('ended');
    // open again in Cora (resumed, nothing said yet): back from what silence did
    live = true;
    reg.tick(1000 + 33 * 60_000);
    expect(store.getSession('s1')?.state).toBe('idle');
    // a session Claude Code ended stays ended while its terminal lingers
    reg.ingest(E({ id: 'se', kind: 'session_end', ts: 1000 + 34 * 60_000 }));
    reg.tick(1000 + 35 * 60_000);
    expect(store.getSession('s1')?.state).toBe('ended');
  });

  it('resumed in Cora after it ended, then Cora restarted before it said anything: its live terminal brings it back', () => {
    const store = new Store(':memory:');
    const first = new Registry(store, () => {});
    // Claude Code ended it (you quit), then you resumed it here: a new terminal, nothing in its transcript yet
    for (const e of [E({ id: 'p', kind: 'prompt', ts: 1000 }), E({ id: 'se', kind: 'session_end', ts: 2000 })]) store.upsertEvent(e), first.ingest(e);
    first.sessionLaunched('s1', 9000);
    expect(store.getSession('s1')?.state).toBe('idle');
    // Cora restarts: from the transcripts it's over (the old end is the last word); its terminal kept running
    let since: number | null = 9000;
    const again = new Registry(store, () => {}, { hosted: () => since });
    expect(store.getSession('s1')?.state).toBe('ended');
    again.tick(10_000);
    expect(store.getSession('s1')?.state).toBe('idle');
    // quitting it now ends it, as it should
    since = null;
    again.sessionExited('s1', 11_000);
    expect(store.getSession('s1')).toMatchObject({ state: 'ended', exitReason: 'exited', lastTs: 11_000 });
    // saved as ended with the resume as its last activity (an older Cora): the same once it restarts
    const store2 = new Store(':memory:');
    for (const e of [E({ id: 'p', kind: 'prompt', ts: 1000 }), E({ id: 'se', kind: 'session_end', ts: 2000 })]) store2.upsertEvent(e);
    store2.upsertSession({ id: 's1', state: 'ended', lastTs: 9000 });
    const third = new Registry(store2, () => {}, { hosted: () => 9000 });
    third.tick(10_000);
    expect(store2.getSession('s1')?.state).toBe('idle');
  });

  it('session_end → ended; silence > 30 min → ended', () => {
    const { store, reg } = setup();
    reg.ingest(E({ id: 'p', kind: 'prompt', ts: 1000 }));
    reg.tick(1000 + 31 * 60_000);
    expect(store.getSession('s1')?.state).toBe('ended');
    reg.ingest(E({ id: 'p2', kind: 'prompt', ts: 2_000_000_000, sessionId: 's2' }));
    reg.ingest(E({ id: 'se', kind: 'session_end', ts: 2_000_000_001, sessionId: 's2' }));
    expect(store.getSession('s2')?.state).toBe('ended');
  });

  it('an interrupt makes a working session idle', () => {
    const { store, reg } = setup();
    reg.ingest(E({ id: 'tool:t:start', kind: 'tool', phase: 'start', toolUseId: 't' }));
    expect(store.getSession('s1')?.state).toBe('working');
    reg.ingest(E({ id: 'int', kind: 'interrupt', ts: 1001 }));
    expect(store.getSession('s1')?.state).toBe('idle');
  });

  it('a hosted exit ends the session at once; new activity revives it', () => {
    const { store, reg } = setup();
    reg.ingest(E({ id: 'p', kind: 'prompt', ts: 1000 }));
    reg.sessionExited('s1', 2000);
    expect(store.getSession('s1')).toMatchObject({ state: 'ended', exitReason: 'exited' });
    reg.ingest(E({ id: 'p2', kind: 'prompt', ts: 3000 }));
    expect(store.getSession('s1')).toMatchObject({ state: 'thinking', exitReason: null });
  });

  it("catching up on a session's transcript after it ended doesn't revive it (only newer activity does)", () => {
    const { store, reg } = setup();
    reg.ingest(E({ id: 'p', kind: 'prompt', ts: 1000 }));
    // Cora starts: the hosted terminal is found dead, then the transcript's last lines are read
    reg.sessionExited('s1', 5000);
    reg.ingest(E({ id: 'tool:old:start', kind: 'tool', phase: 'start', toolUseId: 'old', ts: 1500 }));
    reg.ingest(E({ id: 'p-old', kind: 'prompt', ts: 1600 }));
    expect(store.getSession('s1')).toMatchObject({ state: 'ended', exitReason: 'exited' });
    reg.ingest(E({ id: 'p-new', kind: 'prompt', ts: 6000 }));
    expect(store.getSession('s1')).toMatchObject({ state: 'thinking', exitReason: null });
  });

  it('a session that ended stays ended when Cora restarts and catches up on its transcript', () => {
    const store = new Store(':memory:');
    const first = new Registry(store, () => {});
    // one that ended (its hook said so) and was then wrongly shown idle by an older Cora; one that's just over
    for (const e of [E({ id: 'p', kind: 'prompt', ts: 1000 }), E({ id: 'se', kind: 'session_end', ts: 2000 })]) store.upsertEvent(e), first.ingest(e);
    store.upsertSession({ id: 's1', state: 'idle' });
    first.ingest(E({ id: 'q', kind: 'prompt', ts: 1000, sessionId: 's2' }));
    first.sessionExited('s2', 3000);
    const again = new Registry(store, () => {});
    expect(store.getSession('s1')?.state).toBe('ended');
    again.ingest(E({ id: 'tool:t:start', kind: 'tool', phase: 'start', toolUseId: 't', ts: 1500 }));
    again.ingest(E({ id: 'q2', kind: 'prompt', ts: 1100, sessionId: 's2' }));
    expect(store.getSession('s1')?.state).toBe('ended');
    expect(store.getSession('s2')?.state).toBe('ended');
    // its dead terminal, found again: its last activity stays put
    again.sessionExited('s2', 9000);
    expect(store.getSession('s2')?.lastTs).toBe(3000);
  });

  it('a session launched (resumed) from Cora is live at once, so quitting it right away still ends it', () => {
    const { store, reg, changes } = setup();
    reg.ingest(E({ id: 'p', kind: 'prompt', ts: 1000 }));
    reg.ingest(E({ id: 't', kind: 'turn_end', ts: 1100 }));
    reg.sessionExited('s1', 2000);
    expect(store.getSession('s1')?.state).toBe('ended');
    reg.sessionLaunched('s1', 5000);
    expect(store.getSession('s1')).toMatchObject({ state: 'idle', lastTs: 5000, exitReason: null });
    expect(changes.at(-1)?.session?.state).toBe('idle');
    reg.sessionExited('s1', 5200);
    expect(store.getSession('s1')?.state).toBe('ended');
  });

  it('notifies on session and agent changes', () => {
    const { reg, changes } = setup();
    reg.ingest(E({ id: 'p', kind: 'prompt' }));
    expect(changes.some((c) => c.session?.id === 's1')).toBe(true);
    expect(changes.some((c) => c.agent?.agentId === 'main')).toBe(true);
  });
});

describe('what goes with a session when it really ends', () => {
  it('told when Claude Code says it ended, or its process exits (both, in that order, as on Ctrl+C); never for going quiet', () => {
    const store = new Store(':memory:');
    const ended: string[] = [];
    const reg = new Registry(store, () => {}, { ended: (sid) => ended.push(sid) });
    reg.ingest(E({ id: 'p', kind: 'prompt', ts: 1000 }));
    reg.ingest(E({ id: 'end', kind: 'session_end', ts: 2000 }));
    expect(ended).toEqual(['s1']);
    reg.sessionExited('s1', 2100);
    expect(ended).toEqual(['s1', 's1']);
    // another session, outside Cora: half an hour of silence ends it in the list, but nothing is told
    reg.ingest(E({ id: 'q', kind: 'prompt', ts: 1000, sessionId: 's2' }));
    reg.tick(1000 + 31 * 60_000);
    expect(store.getSession('s2')?.state).toBe('ended');
    expect(ended).toEqual(['s1', 's1']);
  });
});

describe('old lines written again (a compaction rewrites your last prompt)', () => {
  it("don't make an idle session busy, even when Cora has restarted since its turn ended", () => {
    const { store } = setup();
    const first = setup();
    first.reg.ingest(E({ id: 'p1', kind: 'prompt', text: 'go', ts: 1000 }));
    first.reg.ingest(E({ id: 't1', kind: 'turn_end', ts: 5000 }));
    expect(first.store.getSession('s1')?.state).toBe('idle');
    // a registry that never saw the turn end (a restart), over the same store
    const again = new Registry(first.store, () => {});
    again.ingest(E({ id: 'c1', kind: 'compact', ts: 60_000 }));
    again.ingest(E({ id: 'p1', kind: 'prompt', text: 'go', ts: 1000 }));
    expect(first.store.getSession('s1')?.state).toBe('idle');
    // a new prompt still starts a turn
    again.ingest(E({ id: 'p2', kind: 'prompt', text: 'next', ts: 70_000 }));
    expect(first.store.getSession('s1')?.state).not.toBe('idle');
    void store;
  });
});

describe('compacting (PreCompact until the compact boundary)', () => {
  it('is cleared by the compact boundary, or after five minutes without one', () => {
    const { store, reg } = setup();
    reg.ingest(E({ id: 'p1', kind: 'prompt', text: 'go', ts: 1000 }));
    reg.updateSessionMeta('s1', { compacting: { since: 1500, trigger: 'auto' } });
    expect(store.getSession('s1')?.compacting).toEqual({ since: 1500, trigger: 'auto' });
    reg.ingest(E({ id: 'c1', kind: 'compact', ts: 9000 }));
    expect(store.getSession('s1')?.compacting).toBeNull();
    reg.updateSessionMeta('s1', { compacting: { since: 10_000, trigger: 'manual' } });
    reg.tick(10_000 + 4 * 60_000);
    expect(store.getSession('s1')?.compacting).toMatchObject({ trigger: 'manual' });
    reg.tick(10_000 + 6 * 60_000);
    expect(store.getSession('s1')?.compacting).toBeNull();
  });

  it('a summary written in the background while it works is not compacting', () => {
    const { store, reg } = setup();
    const on = () => !!store.getSession('s1')?.compacting;
    const tool = (id: string, phase: 'start' | 'end', ts: number) => reg.ingest(E({ id: `${id}${phase}`, kind: 'tool', phase, toolUseId: id, ts, source: 'hook' }));
    reg.ingest(E({ id: 'p1', kind: 'prompt', text: 'go', ts: 1000 }));
    // a tool is running: it isn't held up
    tool('t1', 'start', 1100);
    reg.compactingStarted('s1', 'auto', 1200);
    expect(on()).toBe(false);
    tool('t1', 'end', 1300);
    // it was thinking, and went on: a tool call, the end of its turn, or its screen
    reg.compactingStarted('s1', 'auto', 2000);
    expect(on()).toBe(true);
    tool('t2', 'start', 2500);
    expect(on()).toBe(false);
    tool('t2', 'end', 2600);
    reg.compactingStarted('s1', 'auto', 3000);
    reg.screenSays('s1', '✻ Compacting conversation… (9s)', 12_000);
    reg.screenSays('s1', '✻ Cogitating… (4s)', 4000);
    expect(on()).toBe(true);
    reg.screenSays('s1', '✻ Cogitating… (12s)', 12_000);
    expect(on()).toBe(false);
    reg.compactingStarted('s1', 'auto', 13_000);
    reg.turnEnded('s1', 14_000);
    expect(on()).toBe(false);
    // idle, and compacting then: it is (the turn before is over already)
    reg.compactingStarted('s1', 'auto', 60_000);
    expect(on()).toBe(true);
    reg.ingest(E({ id: 'e1', kind: 'turn_end', ts: 14_010 }));
    expect(on()).toBe(true);
    reg.ingest(E({ id: 'c1', kind: 'compact', ts: 110_000 }));
    expect(on()).toBe(false);
  });
  it("compacting while idle writes no boundary: what Claude Code says after it (a notice, your next prompt) ends it", () => {
    const { store, reg } = setup();
    reg.ingest(E({ id: 'p1', kind: 'prompt', text: 'go', ts: 1000 }));
    reg.updateSessionMeta('s1', { compacting: { since: 5000, trigger: 'auto' } });
    // something from just before it began doesn't end it
    reg.ingest(E({ id: 'n0', kind: 'notice', ts: 5200 }));
    expect(store.getSession('s1')?.compacting).toMatchObject({ since: 5000 });
    reg.ingest(E({ id: 'n1', kind: 'notice', ts: 40_000 }));
    expect(store.getSession('s1')?.compacting).toBeNull();
    reg.updateSessionMeta('s1', { compacting: { since: 50_000, trigger: 'auto' } });
    reg.ingest(E({ id: 'p2', kind: 'prompt', text: 'next', ts: 90_000 }));
    expect(store.getSession('s1')?.compacting).toBeNull();
  });
});

describe('a session that waits on you', () => {
  const turn = (reg: Registry, reply: string, at: number) => {
    reg.ingest(E({ id: `p${at}`, kind: 'prompt', ts: at, text: 'do it' }));
    reg.ingest(E({ id: `s${at}`, kind: 'say', ts: at + 10, text: reply }));
    reg.ingest(E({ id: `e${at}`, kind: 'turn_end', ts: at + 20 }));
  };
  it('waits since its turn ended, with the question its reply ended on', () => {
    const { store, reg } = setup();
    turn(reg, 'Done.\n\nWant me to merge and restart?\n\n<!-- say: all done -->', 2000);
    expect(store.getSession('s1')?.waiting).toEqual({ since: 2020, ask: 'Want me to merge and restart?', said: 'Done.' });
  });
  it('has no ask when the reply ends otherwise, and stops waiting at your next prompt', () => {
    const { store, reg } = setup();
    turn(reg, 'Merged and restarted.', 2000);
    expect(store.getSession('s1')?.waiting).toEqual({ since: 2020, ask: null, said: 'Merged and restarted.' });
    reg.ingest(E({ id: 'p2', kind: 'prompt', ts: 3000, text: 'next' }));
    expect(store.getSession('s1')?.waiting ?? null).toBeNull();
    // a question from the turn before is not this turn's ask
    reg.ingest(E({ id: 'e2', kind: 'turn_end', ts: 3010 }));
    expect(store.getSession('s1')?.waiting).toEqual({ since: 3010, ask: null, said: null });
  });
  it("takes the ask from the turn's last reply when the transcript brings it after the Stop hook", () => {
    const { store, reg } = setup();
    reg.ingest(E({ id: 'p', kind: 'prompt', ts: 2000, text: 'do it' }));
    reg.ingest(E({ id: 'e', kind: 'turn_end', ts: 2020, source: 'hook' }));
    expect(store.getSession('s1')?.waiting).toEqual({ since: 2020, ask: null, said: null });
    reg.ingest(E({ id: 's', kind: 'say', ts: 2010, text: 'Built.\n\nShould I push it?' }));
    expect(store.getSession('s1')).toMatchObject({ state: 'idle', waiting: { since: 2020, ask: 'Should I push it?', said: 'Built.' } });
  });
  it('taken off the list, a turn it begins itself does not bring it back; a new question does, and so does a turn you began', () => {
    const { store, reg } = setup();
    turn(reg, 'Built.\n\nShould I push it?', 2000);
    store.clearWaiting('s1', 2500);
    // a background task finished and woke it: it worked a little, and its turn ended
    const wake = (id: string, ts: number, text: string) => {
      reg.ingest(E({ id: `${id}s`, kind: 'say', ts, text }));
      reg.ingest(E({ id: `${id}e`, kind: 'turn_end', ts: ts + 10 }));
    };
    wake('w1', 3000, 'The watch finished. Nothing new.');
    expect(store.getSession('s1')).toMatchObject({ state: 'idle', waiting: null });
    wake('w2', 4000, 'Still green.\n\nShould I push it?');
    expect(store.getSession('s1')?.waiting).toBeNull();
    wake('w3', 5000, 'It failed.\n\nShould I roll it back?');
    expect(store.getSession('s1')?.waiting).toMatchObject({ since: 5010, ask: 'Should I roll it back?' });
    store.clearWaiting('s1', 5500);
    reg.ingest(E({ id: 'mine', kind: 'prompt', ts: 6000, text: 'no' }));
    wake('w4', 6010, 'Left as it is.');
    expect(store.getSession('s1')?.waiting).toMatchObject({ since: 6020, said: 'Left as it is.' });
  });
  it('taken off the list, it no longer waits (a late line of that turn does not bring it back) until its next turn ends', () => {
    const { store, reg } = setup();
    reg.ingest(E({ id: 'p', kind: 'prompt', ts: 2000, text: 'do it' }));
    reg.ingest(E({ id: 's', kind: 'say', ts: 2010, text: 'Built.\n\nShould I push it?' }));
    reg.ingest(E({ id: 'e', kind: 'turn_end', ts: 2020, source: 'hook' }));
    expect(store.clearWaiting('nope')).toBeUndefined();
    expect(store.clearWaiting('s1', 2500)?.waiting).toBeNull();
    reg.ingest(E({ id: 's', kind: 'say', ts: 2010, text: 'Built.\n\nShould I push it?' }));
    expect(store.getSession('s1')?.waiting ?? null).toBeNull();
    expect(store.getSession('s1')?.state).toBe('idle');
    reg.ingest(E({ id: 'p2', kind: 'prompt', ts: 3000, text: 'yes' }));
    reg.ingest(E({ id: 's2', kind: 'say', ts: 3010, text: 'Pushed.' }));
    reg.ingest(E({ id: 'e2', kind: 'turn_end', ts: 3020, source: 'hook' }));
    expect(store.getSession('s1')?.waiting).toEqual({ since: 3020, ask: null, said: 'Pushed.' });
  });
});
