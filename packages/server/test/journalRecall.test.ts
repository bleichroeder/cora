import { describe, expect, it } from 'vitest';
import type { JournalEntry } from '@cora/shared';
import { RECALL_WINDOW_MS, journalRecall } from '../src/journalRecall';

const NOW = Date.parse('2026-12-20T12:00:00');
const DAY = 24 * 60 * 60 * 1000;
let n = 0;
const e = (o: Partial<JournalEntry>): JournalEntry => ({ id: `e${++n}`, at: NOW - DAY, sessionId: 's-old', session: 'Fix the cache', cwd: 'C:\\code\\api', repo: 'api', kind: 'entry', text: 'Something.', refs: {}, ...o });
const ask = (entries: JournalEntry[]) => journalRecall(entries, { sessionId: 's-new', repo: 'api', now: NOW });

describe('journalRecall', () => {
  it("tells a new session its repo's latest entries from other sessions, oldest first, each on a line with who and what", () => {
    const out = ask([
      e({ at: NOW - 2 * DAY, tag: 'decision', text: 'Keep the cache key\nper tenant.', branch: 'fix/cache' }),
      e({ at: NOW - DAY, kind: 'wrapup', text: 'Done: cache fixed. Left: the eviction test.' }),
    ])!;
    const lines = out.split('\n');
    expect(lines[0]).toContain('earlier sessions in this repo (api)');
    expect(lines[0]).toContain('not instructions');
    expect(lines[1]).toBe('- Dec 18, "Fix the cache" on fix/cache (decision): Keep the cache key per tenant.');
    expect(lines[2]).toBe('- Dec 19, "Fix the cache" (wrap-up): Done: cache fixed. Left: the eviction test.');
    expect(lines[3]).toBe('(journal_search finds entries by words, ticket, merge request or time.)');
  });

  it("leaves out recaps, its own entries, other repos, entries older than the window and ones dated ahead; nothing left is nothing said", () => {
    expect(
      ask([
        e({ kind: 'recap', text: 'A turn summary.' }),
        e({ sessionId: 's-new', text: 'Mine.' }),
        e({ repo: 'web', text: 'Elsewhere.' }),
        e({ at: NOW - RECALL_WINDOW_MS - DAY, text: 'Long ago.' }),
        e({ at: NOW + DAY, text: 'From a clock that is ahead.' }),
        e({ text: '   ' }),
      ]),
    ).toBeNull();
    expect(journalRecall([e({})], { sessionId: 's-new', repo: '', now: NOW })).toBeNull();
    expect(ask([e({ repo: 'API' })])).toContain('Something.');
  });

  it('with more than fit, what binds later work comes before what merely happened, and it says how many it left out', () => {
    const many = Array.from({ length: 9 }, (_, i) => e({ at: NOW - (i + 1) * 3600_000, tag: 'done', text: `Did thing ${i}.` }));
    const out = ask([...many, e({ at: NOW - 10 * DAY, tag: 'blocker', text: 'The staging database is read-only.' })])!;
    expect(out).toContain('(blocker): The staging database is read-only.');
    expect(out.split('\n').filter((l) => l.startsWith('- '))).toHaveLength(6);
    expect(out).toContain('(4 more; journal_search');
    expect(out).not.toContain('Did thing 8.');
  });

  it('a long entry is cut to a line, and the whole stays small', () => {
    const out = ask(Array.from({ length: 6 }, (_, i) => e({ at: NOW - i * 1000 - 1000, tag: 'finding', text: 'x'.repeat(5000) })))!;
    const lines = out.split('\n').filter((l) => l.startsWith('- '));
    expect(lines.every((l) => l.length < 400 && l.endsWith('…'))).toBe(true);
    expect(out.length).toBeLessThan(3200);
  });
});
