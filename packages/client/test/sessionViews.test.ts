import { describe, expect, it } from 'vitest';
import type { BrainEvent } from '@cora/shared';
import { answersIn, deriveAsks, editingNow, latestPlan, planSteps, previewUrl } from '../src/lib/sessionViews';

let n = 0;
const ev = (p: Partial<BrainEvent>): BrainEvent => ({ id: `e${++n}`, seq: n, sessionId: 's', agentId: 'main', ts: n * 1000, kind: 'tool', icon: { name: 'x', family: 'x' } as never, source: 'hook', ...p });
const tool = (phase: 'start' | 'end', id: string, name: string, extra: Record<string, unknown> = {}) => ev({ phase, toolUseId: id, tool: { name, input: {}, summary: '', ...extra } });

describe('what the session asked you', () => {
  it('a reply ending on a question, and the prompt that answered it', () => {
    const asks = deriveAsks([ev({ kind: 'say', text: 'Done with the fix.\n\nWant me to merge it?' }), ev({ kind: 'prompt', text: 'Yes, go ahead.' }), ev({ kind: 'say', text: 'Merged.' }), ev({ kind: 'prompt', text: 'next' })]);
    expect(asks.map((a) => [a.how, a.question, a.answer])).toEqual([['reply', 'Want me to merge it?', 'Yes, go ahead.']]);
  });
  it('the question it waits on now is open; a reply the turn went on from is not an ask', () => {
    const open = deriveAsks([ev({ kind: 'say', text: 'Which one?' })]);
    expect(open).toHaveLength(1);
    expect(open[0].answer).toBeUndefined();
    expect(deriveAsks([ev({ kind: 'say', text: 'Shall I look?' }), tool('start', 't1', 'Read'), ev({ kind: 'prompt', text: 'ok' })])).toEqual([]);
  });
  it('its question tool: each question with its choices and your answer', () => {
    const input = { questions: [{ question: 'Which name?', options: [{ label: 'Stage' }, { label: 'Now' }] }, { question: 'Merge now?', options: [{ label: 'Yes' }, { label: 'No' }] }] };
    const asks = deriveAsks([tool('start', 'q1', 'AskUserQuestion', { input }), tool('end', 'q1', 'AskUserQuestion', { preview: 'User has answered your questions: "Which name?"="Stage", "Merge now?"="No". You can now continue.' })]);
    expect(asks.map((a) => [a.question, a.options, a.answer])).toEqual([['Which name?', ['Stage', 'Now'], 'Stage'], ['Merge now?', ['Yes', 'No'], 'No']]);
    // not answered (you dismissed it)
    const none = deriveAsks([tool('start', 'q2', 'AskUserQuestion', { input }), tool('end', 'q2', 'AskUserQuestion', { failed: true })]);
    expect(none.map((a) => a.answer)).toEqual([undefined, undefined]);
    expect([...answersIn('"a \\"b\\""="c"')]).toEqual([['a "b"', 'c']]);
  });
  it("only the main agent's, and not a message still queued", () => {
    expect(deriveAsks([ev({ kind: 'say', text: 'Ok?', agentId: 'a1' })])).toEqual([]);
    const q = deriveAsks([ev({ kind: 'say', text: 'Ok?' }), ev({ kind: 'prompt', text: 'later', queue: 'waiting' })]);
    expect(q[0].answer).toBeUndefined();
  });
});

describe("the session's plan", () => {
  it('the newest one, and what became of it', () => {
    expect(latestPlan([])).toBeNull();
    const a = [tool('start', 'p1', 'ExitPlanMode', { input: { plan: '# One\n- a\n- b' } })];
    expect(latestPlan(a)).toMatchObject({ text: '# One\n- a\n- b', state: 'waiting', n: 1 });
    expect(latestPlan([...a, tool('end', 'p1', 'ExitPlanMode', { failed: true })])?.state).toBe('declined');
    const b = [...a, tool('end', 'p1', 'ExitPlanMode', { failed: true }), tool('start', 'p2', 'ExitPlanMode', { input: { plan: 'Two\n1. x' } }), tool('end', 'p2', 'ExitPlanMode')];
    expect(latestPlan(b)).toMatchObject({ text: 'Two\n1. x', state: 'approved', n: 2 });
    expect(planSteps('# T\n- a\n  - b\n1. c\ntext\n2) d')).toBe(4);
  });
});

describe('the file being changed now', () => {
  const change = (path: string) => ({ change: { path, kind: 'edit' as const, add: 1, del: 0, hunks: [] } });
  it('the newest change, how many edits the file has had, and the files before it', () => {
    expect(editingNow([])).toBeNull();
    const e = editingNow([tool('end', '1', 'Edit', change('/r/a.ts')), tool('end', '2', 'Edit', change('/r/b.ts')), tool('end', '3', 'Edit', { ...change('/r/c.ts'), failed: true }), tool('end', '4', 'Edit', change('/r/A.ts'))])!;
    expect([e.path, e.edits, e.before]).toEqual(['/r/A.ts', 2, ['/r/b.ts']]);
  });
});

describe("a dev server's address", () => {
  it('the one it says it serves at', () => {
    expect(previewUrl(['  VITE v5.4.0  ready in 312 ms', '', '  \u001b[32m➜\u001b[39m  Local:   http://localhost:5173/', '  ➜  Network: http://192.168.1.20:5173/'])).toBe('http://localhost:5173/');
    expect(previewUrl(['fetching http://127.0.0.1:9000/health', 'Server listening on http://0.0.0.0:3000'])).toBe('http://localhost:3000/');
    expect(previewUrl(['- Local:        http://localhost:3000', '- Environments: .env'])).toBe('http://localhost:3000/');
    expect(previewUrl(['App running at http://localhost:8080/app/.'])).toBe('http://localhost:8080/app/');
  });
  it('else the first local address; none: null (an address elsewhere is not a preview)', () => {
    expect(previewUrl(['GET http://127.0.0.1:4000/x 200'])).toBe('http://127.0.0.1:4000/x');
    expect(previewUrl(['see https://example.com/docs', 'compiled'])).toBeNull();
  });
});
