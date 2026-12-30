import { describe, expect, it } from 'vitest';
import { endingAsk, waitingQueue, WAITING_SHOWN_MS } from '../src/waiting';

describe('the question a reply ends with', () => {
  it('is its last paragraph when that ends in a question mark', () => {
    expect(endingAsk('Fixed.\n\nWant me to **merge** `feat/x` and restart?')).toBe('Want me to merge feat/x and restart?');
    expect(endingAsk('Fixed.\n\nWant me to merge?\n\nDebrief? · Quick · Teach me\n\n<!-- say: done -->')).toBe('Want me to merge?');
  });
  it('is nothing when the reply ends otherwise', () => {
    for (const r of [null, '', 'Merged.', 'Is it right?\n\nYes, it is.', 'Two questions:\n- Same repo?\n- Or another?', 'x\n\n| a? |', 'q\n\n' + 'long '.repeat(90) + '?', 'A?\nsecond line of the same paragraph?']) expect(endingAsk(r)).toBeNull();
  });
});

describe('the queue of sessions waiting on you', () => {
  const now = 10 * 24 * 3600_000;
  const s = (id: string, ago: number, more: object = {}) => ({ id, state: 'idle', waiting: { since: now - ago, ask: null }, ...more });
  it('lists the longest wait first, and only sessions that still wait', () => {
    const q = waitingQueue([s('new', 1000), s('old', 60_000), s('working', 5000, { state: 'working' }), s('ended', 5000, { state: 'ended' }), s('away', WAITING_SHOWN_MS + 1), s('put-away', 5000, { dismissedAt: now }), { id: 'never', state: 'idle' }], now);
    expect(q.map((x) => x.id)).toEqual(['old', 'new']);
  });
});

describe('how a reply began', () => {
  it('is its first paragraph of prose, as one plain line, cut when long', async () => {
    const { openingOf, SAID_MAX } = await import('../src/waiting');
    expect(openingOf('# Heading\n\n**Merged** and `restarted`:\nall good.\n\nMore.')).toBe('Merged and restarted: all good.');
    expect(openingOf('<!-- say: x -->')).toBeNull();
    expect(openingOf('word '.repeat(100))!.length).toBe(SAID_MAX);
  });
});
