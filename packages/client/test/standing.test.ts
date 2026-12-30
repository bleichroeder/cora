import { describe, expect, it } from 'vitest';
import type { BrainEvent } from '@cora/shared';
import { ownGit, sinceLeft, standingFacts, standingLine, type GitStanding, type StandingInput } from '../src/lib/standing';

const git = (p: Partial<GitStanding> = {}): GitStanding => ({ repo: true, branch: 'work', uncommitted: 0, last: { hash: 'abc1234', subject: 'Fix it', at: 1 }, remote: true, upstream: { name: 'origin/work', ahead: 0, behind: 0 }, heldBy: [], ...p });
const input = (p: Partial<StandingInput> = {}): StandingInput => ({ tasks: { done: 0, total: 0, open: [] }, planWaiting: false, state: 'idle', ...p });
const texts = (i: StandingInput) => standingFacts(i).map((f) => f.text);

describe('where a session stands', () => {
  it('in a shared main checkout: only what is its own', () => {
    expect(ownGit(git({ uncommitted: 1364, mine: { uncommitted: 0, commits: false } }))).toBeNull();
    expect(texts(input({ git: ownGit(git({ uncommitted: 1364, mine: { uncommitted: 2, commits: true } })) }))[0]).toBe('2 files uncommitted');
    expect(ownGit(git({ uncommitted: 5 }))?.uncommitted).toBe(5);
  });
  it('committed, pushed, and where its work has got to', () => {
    expect(texts(input({ git: git() }))).toEqual(['Committed', 'Pushed']);
    expect(texts(input({ git: git({ uncommitted: 2, upstream: { name: 'origin/work', ahead: 3, behind: 0 }, base: { name: 'main', ahead: 3 } }) }))).toEqual(['2 files uncommitted', '3 commits not pushed', 'Not in main']);
    expect(texts(input({ git: git({ upstream: undefined }) }))).toEqual(['Committed', 'Not pushed']);
    expect(texts(input({ git: git({ remote: false, upstream: undefined, heldBy: ['main', 'live', 'x'] }) }))).toEqual(['Committed', 'No remote', 'In main, live +1']);
  });
  it('no repository, or no commit yet: nothing said of git', () => {
    expect(texts(input({ git: { repo: false, uncommitted: 0, remote: false, heldBy: [] } }))).toEqual([]);
    expect(texts(input({ git: git({ last: undefined, uncommitted: 1 }) }))).toEqual(['1 file uncommitted']);
  });
  it('its pipeline', () => {
    expect(texts(input({ pipeline: { status: 'success' } }))).toEqual(['Pipeline passed']);
    expect(texts(input({ pipeline: { status: 'failed' } }))).toEqual(['Pipeline failed']);
  });
  it('what is left, and what it waits on', () => {
    expect(texts(input({ tasks: { done: 2, total: 5, open: ['a', 'b', 'c'] }, planWaiting: true, waiting: { since: 1, ask: 'Merge it?' } }))).toEqual(['3 of 5 tasks left', 'Plan waits for your OK', 'Asked you something']);
    expect(texts(input({ tasks: { done: 2, total: 2, open: [] }, state: 'needs-you' }))).toEqual(['Tasks done', 'Needs your answer']);
    // (while it works, the question its last turn ended on is answered already)
    expect(texts(input({ state: 'working', waiting: { since: 1, ask: 'Merge it?' } }))).toEqual([]);
  });
  it('one line for its row: what is not finished first; else how far its work got', () => {
    expect(standingLine(standingFacts(input({ git: git({ uncommitted: 2, upstream: { name: 'o', ahead: 1, behind: 0 } }), tasks: { done: 0, total: 3, open: [] } })))).toBe('2 uncommitted · 1 unpushed');
    expect(standingLine(standingFacts(input({ git: git({ upstream: undefined }) })))).toBe('unpushed');
    expect(standingLine(standingFacts(input({ git: git({ heldBy: ['main'] }) })))).toBe('in main');
    expect(standingLine(standingFacts(input({ git: git() })))).toBe('pushed');
    expect(standingLine(standingFacts(input({ git: git({ remote: false, upstream: undefined }) })))).toBe('committed');
    expect(standingLine([])).toBe('');
  });
});

describe('what happened while you were away', () => {
  let n = 0;
  const ev = (ts: number, p: Partial<BrainEvent>): BrainEvent => ({ id: `e${++n}`, seq: n, sessionId: 's', agentId: 'main', ts, kind: 'tool', icon: { name: 'x', family: 'x' } as never, source: 'hook', ...p });
  const bash = (ts: number, id: string, command: string, end: Record<string, unknown> = {}) => [ev(ts, { phase: 'start', toolUseId: id, tool: { name: 'Bash', input: { command }, summary: command } }), ev(ts + 1, { phase: 'end', toolUseId: id, tool: { name: 'Bash', input: { command }, summary: command, ...end } })];
  const edit = (ts: number, path: string) => ev(ts, { phase: 'end', toolUseId: `e${ts}`, tool: { name: 'Edit', input: {}, summary: '', change: { path, kind: 'edit', add: 1, del: 0 } } });
  it('only what came after you left, in the order you would ask', () => {
    const events = [
      edit(50, '/r/old.ts'),
      ...bash(60, 'b0', 'git commit -m before'),
      edit(200, '/r/a.ts'),
      edit(210, '/r/A.ts'),
      edit(220, '/r/b.ts'),
      ...bash(300, 'b1', 'npx vitest run', { preview: 'Tests  12 passed (12)' }),
      ...bash(400, 'b2', 'git add -A && git commit -m one && git push'),
      ...bash(500, 'b3', 'cd /repo && git merge --ff-only work'),
      ev(600, { kind: 'turn_end' }),
    ];
    expect(sinceLeft(events, 100)).toEqual(['changed 2 files', 'tests passed', 'made 1 commit', 'merged', 'pushed', 'finished its turn']);
    expect(sinceLeft(events, 700)).toEqual([]);
  });
  it('a failed command did not happen; failing tests did', () => {
    expect(sinceLeft([...bash(10, 'c1', 'git push', { failed: true }), ...bash(20, 'c2', 'npm test', { failed: true })], 0)).toEqual(['tests failed']);
    // (a word that only looks like the command)
    expect(sinceLeft(bash(10, 'c3', 'echo "legit commit"'), 0)).toEqual([]);
  });
});
