import { describe, expect, it } from 'vitest';
import { alongsideBrief, continueBrief } from '../src/lib/handoff';

const s = { id: 's1', alias: 'Fix the sink', autoName: null, title: '', project: 'api', ticket: null, transcriptPath: 'C:\\t\\s1.jsonl', waiting: { since: 1, ask: 'Want me to push it?', said: 'Sink fixed; tests pass.' } };

describe('the first message of a session started from another', () => {
  it('alongside: names its neighbour, where that one stands, a worktree of its own, and leaves the task to you', () => {
    const b = alongsideBrief(s);
    expect(b).toContain('"Fix the sink"');
    expect(b).toContain('Where it is: Sink fixed; tests pass.');
    expect(b).toContain('C:\\t\\s1.jsonl');
    expect(b).toContain('worktree of your own');
    expect(b.endsWith('Your task: ')).toBe(true);
  });
  it('taking over: where it stopped, what it asked, and where to read the rest', () => {
    const b = continueBrief(s);
    expect(b).toContain('Where it stopped: Sink fixed; tests pass.');
    expect(b).toContain('It ended by asking: Want me to push it?');
    expect(b).toContain('Read its last part');
  });
  it('says only what is known', () => {
    const bare = { ...s, transcriptPath: '', waiting: null };
    expect(alongsideBrief(bare)).not.toMatch(/Where it is|transcript/);
    expect(continueBrief(bare)).not.toMatch(/Where it stopped|ended by asking|transcript:/);
  });
});
