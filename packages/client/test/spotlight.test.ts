import { describe, expect, it } from 'vitest';
import { HOLD_MS, PICKABLE, USE_HOLD_MS, candidates, choose, others, parseKey, remember, spotKey, type SpotSignals, tabMark } from '../src/lib/spotlight';

const at = (now: number, p: Partial<SpotSignals> = {}): SpotSignals => ({ now, needs: 0, testsRunning: false, background: 0, ...p });
const none = new Set<string>();

describe('the Spotlight', () => {
  it('ranks what matters: you being needed, then what Claude asked for, failures, things running, then quieter work', () => {
    const s = at(100_000, { needs: 1, asked: { k: 'pipeline', at: 90_000 }, testsRunning: true, background: 2, editAt: 99_000 });
    expect(candidates(s).map((c) => c.k)).toEqual(['needs', 'pipeline', 'tests', 'editing', 'background']);
    // what Claude asked for stays (until it asks for something else), whatever else happens, and even if it's on the page
    const asked = at(10_000_000, { asked: { k: 'context', at: 0, why: 'Watch this' }, testsRunning: true });
    expect(choose(asked, null, new Set(['context']))).toMatchObject({ k: 'context', why: 'Watch this' });
    expect(choose({ ...asked, needs: 1 }, null, none).k).toBe('needs');
  });

  it('with nothing going on: a quiet panel that is not already on the page', () => {
    expect(choose(at(0), null, none).k).toBe('agents');
    expect(choose(at(0), null, new Set(['agents'])).k).toBe('changes');
  });

  it('holds what it shows for a while; only urgent things cut in; what no longer applies goes at once', () => {
    const tests = choose(at(0, { testsRunning: true }), null, none);
    expect(tests.k).toBe('tests');
    const cur = { spot: tests, since: 0 };
    // a pipeline starts too, tests still running: tests stay for now, the pipeline waits its turn
    expect(choose(at(5_000, { testsRunning: true, pipeline: { active: true } }), cur, none).k).toBe('tests');
    // you're needed: at once
    expect(choose(at(1_000, { testsRunning: true, needs: 1 }), cur, none).k).toBe('needs');
    // tests done (passed): the next thing, without waiting
    expect(choose(at(1_000, { pipeline: { active: true } }), cur, none).k).toBe('pipeline');
  });

  it('a workflow run going shows the Agents panel: below a failure or a prompt, above the pipeline, never twice on a page', () => {
    const wf = { workflow: { name: 'review', startedAt: 0 } };
    expect(choose(at(1_000, wf), null, none)).toMatchObject({ k: 'agents', why: 'Workflow running' });
    expect(choose(at(1_000, { ...wf, pipeline: { active: true } }), null, none).k).toBe('agents');
    expect(choose(at(1_000, { ...wf, needs: 1 }), null, none).k).toBe('needs');
    expect(choose(at(1_000, { ...wf, testsFailedAt: 900 }), null, none).k).toBe('tests');
    // the Agents panel is on the page already: the Spotlight leaves it to that
    expect(choose(at(1_000, { ...wf, editAt: 900 }), null, new Set(['agents'])).k).toBe('editing');
    // it does not cut in on what is showing: that keeps its hold
    const tests = choose(at(0, { editAt: 0 }), null, none);
    expect(choose(at(5_000, { ...wf, editAt: 0 }), { spot: tests, since: 0 }, none).k).toBe('editing');
    expect(choose(at(HOLD_MS + 1, { ...wf, editAt: 0 }), { spot: tests, since: 0 }, none).k).toBe('agents');
  });

  it('never shows a panel already on the page; a pin wins', () => {
    expect(choose(at(0, { testsRunning: true, background: 1 }), null, new Set(['tests'])).k).toBe('background');
    expect(choose(at(0, { needs: 1 }), null, none, 'explain:Release 2.4')).toMatchObject({ k: 'explain', title: 'Release 2.4' });
    expect(parseKey(spotKey({ k: 'explain', title: 'a:b' }))).toEqual({ k: 'explain', title: 'a:b' });
    expect(parseKey('nope')).toBeNull();
  });
});

describe('the Spotlight as the view you work in', () => {
  const base = { now: 100_000, needs: 0, testsRunning: false, background: 0 };
  it('holds what it shows while you use it, whatever else happens', () => {
    const cur = { spot: { k: 'changes' as const, why: 'Editing files', prio: 30 }, since: 0 };
    const s = { ...base, testsRunning: true, asked: { k: 'pipeline' as const, at: 99_000 } };
    expect(choose(s, cur, new Set()).k).toBe('pipeline');
    expect(choose(s, cur, new Set(), undefined, 99_000).k).toBe('changes');
    // (long enough after your last touch, it follows again)
    expect(choose(s, cur, new Set(), undefined, 100_000 - USE_HOLD_MS - 1).k).toBe('pipeline');
    // (a pin is yours too, and wins)
    expect(choose(s, cur, new Set(), 'git', 99_000).k).toBe('git');
  });
  it('lists what else is live, most pressing first, each once and never what it shows', () => {
    const s = { ...base, testsRunning: true, testsFailedAt: 99_000, pipeline: { active: true }, background: 2, editAt: 99_500 };
    const shown = { k: 'pipeline' as const, why: '', prio: 60 };
    expect(others(s, shown).map((c) => c.k)).toEqual(['tests', 'editing', 'background']);
  });
  it('says a workflow run failed, over one running', () => {
    expect(candidates({ ...base, workflowFailedAt: 99_000, workflow: { name: 'w', startedAt: 1 } }).filter((c) => c.k === 'agents')).toEqual([{ k: 'agents', why: 'A workflow run failed', prio: 64 }]);
  });
  it('remembers what it showed, newest last, each once', () => {
    let h: string[] = [];
    for (const k of ['changes', 'tests', 'tests', 'changes', 'git']) h = remember(h, k);
    expect(h).toEqual(['tests', 'changes', 'git']);
    expect(remember(['a', 'b', 'c'], 'd', 3)).toEqual(['b', 'c', 'd']);
  });
  it('can be turned to the run tree, the tasks and the journal by a session or by you', () => {
    for (const k of ['agents', 'tasks', 'touching', 'journal']) expect(parseKey(k)).toEqual({ k });
    expect(PICKABLE).not.toContain('needs');
  });
});

describe('more of what the session does', () => {
  const T = 10_000_000;
  const base = { now: T, needs: 0, testsRunning: false, background: 0 };
  it('a new journal entry shows for a few minutes, over edits', () => {
    expect(candidates({ ...base, journalAt: T - 60_000, editAt: T - 1000 }).map((c) => c.k)).toEqual(['journal', 'editing']);
    expect(candidates({ ...base, journalAt: T - 4 * 60_000 })).toEqual([]);
  });
  it('an agent finishing in its own worktree shows the run tree, once, for the most pressing reason', () => {
    expect(candidates({ ...base, worktreeDoneAt: T - 1000 })).toEqual([{ k: 'agents', why: 'An agent finished in its own worktree', prio: 56 }]);
    const both = candidates({ ...base, worktreeDoneAt: T - 1000, workflow: { name: 'w', startedAt: T - 5000 } });
    expect(both).toEqual([{ k: 'agents', why: 'Workflow running', prio: 62 }]);
    expect(candidates({ ...base, worktreeDoneAt: T - 6 * 60_000 })).toEqual([]);
  });
});

describe("the mark on the Spotlight's tab, from a board page", () => {
  const T = 10_000_000;
  const base = { now: T, needs: 0, testsRunning: false, background: 0 };
  it('nothing worth going back for: none (edits and background commands are not)', () => {
    expect(tabMark(base, T)).toBeNull();
    expect(tabMark({ ...base, editAt: T - 1000, background: 2 }, T)).toBeNull();
  });
  it('what waits on you is urgent: an approval, or the question its turn ended on', () => {
    expect(tabMark({ ...base, needs: 2, testsRunning: true }, T)).toEqual({ why: '2 waiting on you', urgent: true });
    expect(tabMark({ ...base, ask: { text: 'Merge it?', since: T - 1000 } }, T)).toEqual({ why: 'Asked: Merge it?', urgent: true });
  });
  it('otherwise the most pressing thing there', () => {
    expect(tabMark({ ...base, testsRunning: true, journalAt: T - 1000 }, T)).toEqual({ why: 'Tests running', urgent: false });
    expect(tabMark({ ...base, journalAt: T - 1000 }, T)).toEqual({ why: 'New journal entry', urgent: false });
  });
  it('a page the session drew is never a candidate: that is its Flux', () => {
    expect(candidates({ ...base, testsRunning: true, journalAt: T - 1000, editAt: T - 1000, background: 1 }).some((c) => c.k === 'explain')).toBe(false);
  });
  it('what Claude asked to show counts only if it asked after you left the Spotlight', () => {
    const asked = { k: 'tests' as const, at: T - 5000, why: 'Watch the run' };
    expect(tabMark({ ...base, asked }, T - 1000)).toBeNull();
    expect(tabMark({ ...base, asked }, T - 9000)).toEqual({ why: 'Watch the run', urgent: false });
  });
});

describe('editing, a plan and a dev server', () => {
  const T = 10_000_000;
  const base = { now: T, needs: 0, testsRunning: false, background: 0 };
  it('edits show the file being changed, by name', () => {
    expect(candidates({ ...base, editAt: T - 1000, editFile: 'app.ts' })).toEqual([{ k: 'editing', why: 'Editing app.ts', prio: 30 }]);
    expect(parseKey('editing')).toEqual({ k: 'editing' });
  });
  it('a plan waiting for your OK outranks what is running; once approved it shows for a while, quietly', () => {
    expect(candidates({ ...base, plan: { at: T - 20 * 60_000, waiting: true }, testsRunning: true }).map((c) => c.k)).toEqual(['plan', 'tests']);
    expect(candidates({ ...base, plan: { at: T - 60_000, waiting: false }, testsRunning: true }).map((c) => c.k)).toEqual(['tests', 'plan']);
    expect(candidates({ ...base, plan: { at: T - 4 * 60_000, waiting: false } })).toEqual([]);
  });
  it('a dev server coming up shows its preview for a few minutes, and marks the tab', () => {
    expect(candidates({ ...base, previewAt: T - 1000, background: 1 }).map((c) => c.k)).toEqual(['preview', 'background']);
    expect(candidates({ ...base, previewAt: T - 4 * 60_000 })).toEqual([]);
    expect(tabMark({ ...base, previewAt: T - 1000 }, T)).toEqual({ why: 'Its dev server is up', urgent: false });
  });
  it('pinned, it stays where you put it when Claude writes an explain or asks for a panel: those are offered beside it', () => {
    const wrote = { ...base, asked: { k: 'explain' as const, title: 'Release plan', why: 'Claude wrote this', at: T - 1000 } };
    expect(spotKey(choose(wrote, null, new Set()))).toBe('explain:Release plan');
    const pinned = choose(wrote, null, new Set(), 'changes');
    expect(pinned).toMatchObject({ k: 'changes', why: 'Pinned' });
    expect(others(wrote, pinned).map(spotKey)).toContain('explain:Release plan');
    // (and the tab's dot says so while you are on a page)
    expect(tabMark(wrote, T - 5000)).toMatchObject({ urgent: false });
  });
  it('each can be picked from the menu and pinned', () => {
    for (const k of ['editing', 'asks', 'plan', 'preview'] as const) {
      expect(PICKABLE).toContain(k);
      expect(parseKey(k)).toEqual({ k });
    }
  });
});
