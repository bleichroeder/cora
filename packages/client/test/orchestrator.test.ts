import { describe, expect, it } from 'vitest';
import type { OrchestratorStatus, SessionInfo } from '@cora/shared';
import { awayTitle, coraCardLabel, coraState, STAND_DOWN_TITLE } from '../src/state/orchestrator';
import { setHiddenSession, useBrain } from '../src/state/store';

const st = (o: Partial<OrchestratorStatus> = {}): OrchestratorStatus => ({ enabled: true, speak: true, model: 'opus', sessionId: 'agent', terminalId: 't', running: true, approvals: [], control: false, ...o });
const sess = (id: string, state: SessionInfo['state'] = 'idle') => ({ id, cwd: 'C:\\x', project: 'x', title: '', state, startedAt: 1, lastTs: 1, cliVersion: '', transcriptPath: '', needsYou: 0 }) as SessionInfo;
const none = { listening: false, pending: 0 };

describe("Cora's eye", () => {
  it('shows what Cora is doing', () => {
    expect(coraState(null, null, none)).toBe('off');
    expect(coraState(st({ enabled: false }), null, none)).toBe('off');
    expect(coraState(st({ error: 'kept stopping' }), null, none)).toBe('error');
    expect(coraState(st({ running: false }), null, none)).toBe('starting');
    expect(coraState(st(), sess('agent'), none)).toBe('idle');
    expect(coraState(st(), sess('agent', 'working'), none)).toBe('thinking');
    expect(coraState(st(), sess('agent', 'working'), { listening: true, pending: 0 })).toBe('listening');
    expect(coraState(st({ approvals: [{ id: 'a', kind: 'send', title: 't', detail: '', createdAt: 1, waiting: true }] }), sess('agent'), { listening: true, pending: 0 })).toBe('needs-you');
    expect(coraState(st(), sess('agent'), { listening: false, pending: 1 })).toBe('needs-you');
    expect(coraState(st({ asking: ['Do you trust the files in this folder?'] }), sess('agent'), none)).toBe('needs-you');
    expect(coraState(st({ control: true }), sess('agent'), none)).toBe('idle');
  });
});

describe("the agent's session", () => {
  it('is never in the session list, and goes back to being a session when it stops being the agent', () => {
    useBrain.setState({ sessions: {}, agentSession: null });
    useBrain.getState().upsertSession(sess('work'));
    useBrain.getState().upsertSession(sess('agent'));
    setHiddenSession('agent');
    expect(Object.keys(useBrain.getState().sessions)).toEqual(['work']);
    expect(useBrain.getState().agentSession?.id).toBe('agent');
    useBrain.getState().upsertSession(sess('agent', 'working'));
    expect(Object.keys(useBrain.getState().sessions)).toEqual(['work']);
    expect(useBrain.getState().agentSession?.state).toBe('working');
    setHiddenSession(null);
    expect(Object.keys(useBrain.getState().sessions).sort()).toEqual(['agent', 'work']);
    expect(useBrain.getState().agentSession).toBeNull();
  });
});

describe('Away', () => {
  it("says what the switch does: what needs you goes to your phone, and nothing about Cora answering prompts", () => {
    expect(awayTitle(false, true)).toBe('Away: what needs you goes to your phone.');
    expect(awayTitle(true, true)).toBe('Away is on: what needs you goes to your phone. Click to turn it off.');
    // not known yet whether the bot is there: nothing claimed either way
    expect(awayTitle(false, null)).toBe(awayTitle(false, true));
    for (const t of [awayTitle(false, true), awayTitle(true, true), awayTitle(false, false), awayTitle(true, false), STAND_DOWN_TITLE]) expect(t).not.toMatch(/answers|allows|approves|mandate|on its own|away mode/i);
  });
  it("says so when Cora's Slack bot isn't set up: the switch sends nothing then", () => {
    expect(awayTitle(false, false)).toBe("Away: what needs you goes to your phone. Cora's Slack bot isn't set up (Settings, Slack), so nothing is sent.");
    expect(awayTitle(true, false)).toBe("Away is on: what needs you goes to your phone. Click to turn it off. Cora's Slack bot isn't set up (Settings, Slack), so nothing is sent.");
  });
  it("Cora's card says you're away only while it has nothing else to say", () => {
    expect(coraCardLabel('idle', 0, true, 'standing by')).toBe("you're away");
    expect(coraCardLabel('idle', 0, false, 'standing by')).toBe('standing by');
    expect(coraCardLabel('thinking', 0, true, 'thinking…')).toBe('thinking…');
    expect(coraCardLabel('needs-you', 2, true, 'waiting for you')).toBe('2 waiting for you');
    expect(coraCardLabel('needs-you', 0, true, 'waiting for you')).toBe('waiting for you');
  });
});
