import { describe, expect, it } from 'vitest';
import { chooseCompanion, companionOffers, type CompSession } from '../src/lib/companion';

const now = 1_000_000;
const S = (id: string, state: string, p: Partial<CompSession> = {}): CompSession => ({ id, state, ...p });
const asked = (since: number, ask = 'Merge it?') => ({ since, ask });
const map = (...l: CompSession[]) => Object.fromEntries(l.map((s) => [s.id, s]));
const base = { focus: 'a', prev: null, pin: null, pick: null, now };

describe('which session the companion shows', () => {
  it('the one you just left, while it works or waits on you', () => {
    const sessions = map(S('a', 'idle'), S('b', 'working'), S('c', 'idle', { waiting: asked(now - 600_000) }));
    expect(chooseCompanion({ ...base, prev: 'b', sessions })).toEqual({ id: 'b', why: 'left' });
    expect(chooseCompanion({ ...base, prev: 'c', sessions })).toEqual({ id: 'c', why: 'left' });
  });
  it('else the one that has waited on you longest; else the one you left; else nothing', () => {
    const sessions = map(S('a', 'idle'), S('b', 'idle'), S('c', 'idle', { waiting: asked(now - 60_000) }), S('d', 'idle', { waiting: asked(now - 600_000) }));
    expect(chooseCompanion({ ...base, prev: 'b', sessions })).toEqual({ id: 'd', why: 'waiting' });
    expect(chooseCompanion({ ...base, prev: 'b', sessions: map(S('a', 'idle'), S('b', 'idle')) })).toEqual({ id: 'b', why: 'left' });
    expect(chooseCompanion({ ...base, sessions: map(S('a', 'idle'), S('b', 'working')) })).toBeNull();
  });
  it('never the session you are in, an ended one or one put away', () => {
    const sessions = map(S('a', 'idle', { waiting: asked(now - 900_000) }), S('b', 'ended'), S('c', 'working', { dismissedAt: 5 }));
    expect(chooseCompanion({ ...base, prev: 'b', pin: 'a', pick: 'c', sessions })).toBeNull();
  });
  it('a pin holds over a chip you clicked, and both over its own choice', () => {
    const sessions = map(S('a', 'idle'), S('b', 'working'), S('c', 'idle'), S('d', 'idle'));
    expect(chooseCompanion({ ...base, prev: 'b', pick: 'c', sessions })).toEqual({ id: 'c', why: 'picked' });
    expect(chooseCompanion({ ...base, prev: 'b', pick: 'c', pin: 'd', sessions })).toEqual({ id: 'd', why: 'pinned' });
    // (pinned to the session you moved into: its own choice meanwhile)
    expect(chooseCompanion({ ...base, focus: 'd', prev: 'b', pin: 'd', sessions })).toEqual({ id: 'b', why: 'left' });
  });
});

describe('the other sessions it offers', () => {
  it('needing an answer, then asked (longest first), then working; not the one you are in or the one on show', () => {
    const sessions = map(S('a', 'working'), S('b', 'working'), S('c', 'idle', { waiting: asked(now - 60_000) }), S('d', 'idle', { waiting: asked(now - 600_000) }), S('e', 'needs-you'), S('f', 'working', { lastTs: 9 }), S('g', 'idle'), S('h', 'idle', { waiting: { since: now - 5, ask: undefined as never } }));
    expect(companionOffers({ focus: 'a', showing: 'b', sessions, now }).map((o) => `${o.id}:${o.kind}`)).toEqual(['e:needs', 'd:asked', 'c:asked', 'f:working']);
    expect(companionOffers({ focus: 'a', showing: 'b', sessions, now }, 2)).toHaveLength(2);
  });
});
