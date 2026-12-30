import { describe, expect, it } from 'vitest';
import type { AgentInfo, BrainEvent } from '@cora/shared';
import { stepAt } from '../src/lib/replay';
import { buildSteps } from '../src/lib/steps';
import { derive } from '../src/lib/derive';

const T = 2_000_000;
const base = { seq: 1, sessionId: 's', icon: { name: 'x', family: 'look' as const }, source: 'transcript' as const };
const ev = (id: string, agentId: string, ts: number, extra: Partial<BrainEvent>): BrainEvent => ({ ...base, id, agentId, ts, kind: 'say', ...extra });
const call = (id: string, agentId: string, ts: number, phase: 'start' | 'end'): BrainEvent =>
  ev(`${id}:${phase}`, agentId, ts, { kind: 'tool', phase, toolUseId: id, tool: { name: 'Read', input: { file_path: '/a/x.ts' }, summary: 'x.ts', resource: 'files:a' } });
const agent = (agentId: string, startedAt: number, endedAt: number | null, state: AgentInfo['state']): AgentInfo => ({
  sessionId: 's', agentId, parentAgentId: agentId === 'main' ? null : 'main', parentToolUseId: null, label: agentId, agentType: 'x', colorIdx: 0, startedAt, endedAt, state,
});

// main gets a prompt, reads a file, spawns sub1 which works and reports; main's turn ends; later sub2 is born
const events: BrainEvent[] = [
  ev('p', 'main', T, { kind: 'prompt', text: 'go' }),
  call('m1', 'main', T + 1000, 'start'),
  call('m1', 'main', T + 2000, 'end'),
  ev('s1p', 'sub1', T + 3000, { kind: 'prompt', text: 'task' }),
  call('s1', 'sub1', T + 4000, 'start'),
  call('s1', 'sub1', T + 5000, 'end'),
  ev('s1r', 'sub1', T + 6000, { kind: 'report', text: 'done' }),
  ev('say', 'main', T + 7000, { kind: 'say', text: 'all done' }),
  ev('te', 'main', T + 8000, { kind: 'turn_end' }),
  ev('s2p', 'sub2', T + 20_000, { kind: 'prompt', text: 'later' }),
];
const agents = [agent('main', T, null, 'idle'), agent('sub1', T + 3000, T + 6000, 'done'), agent('sub2', T + 20_000, null, 'thinking')];

describe('stepAt', () => {
  const steps = buildSteps(events, 'all');
  const keyOf = (i: number) => steps[i]?.key;
  it('finds the step holding the event or call it was put on', () => {
    expect(keyOf(stepAt(steps, { ts: 0, toolUseId: 's1' }))).toBe('s1p#step');
    expect(keyOf(stepAt(steps, { ts: 0, eventId: 'say' }))).toBe('say#step');
    expect(keyOf(stepAt(steps, { ts: 0, eventId: 'te' }))).toBe('say#step');
  });
  it('else the last step begun by then', () => {
    expect(keyOf(stepAt(steps, { ts: T + 2500 }))).toBe('p#step');
    expect(keyOf(stepAt(steps, { ts: T + 7500 }))).toBe('say#step');
    expect(keyOf(stepAt(steps, { ts: T - 5 }))).toBe('p#step');
    expect(stepAt([], { ts: T })).toBe(-1);
  });
});
