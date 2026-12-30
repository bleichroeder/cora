import { describe, expect, it } from 'vitest';
import { PRESENT_TOOL, type BrainEvent } from '@cora/shared';
import { cardSize, fluxPages, isCard, MEASURE, pack } from '../src/lib/flux';

describe('what a page is on its Flux, and where its card goes', () => {
  it('a page that fills the frame it was measured in takes the whole space; a narrow or a short one is a card', () => {
    expect(isCard({ w: 550, h: 1400, fill: false }, MEASURE)).toBe(false);
    expect(isCard({ w: 320, h: 180, fill: false }, MEASURE)).toBe(true);
    expect(isCard({ w: 950, h: 220, fill: false }, MEASURE)).toBe(true);
    expect(isCard({ w: 400, h: 2000, fill: false }, MEASURE)).toBe(true);
    expect(isCard({ w: 200, h: 100, fill: true }, MEASURE)).toBe(false);
    expect(isCard({ w: 0, h: 0, fill: false }, MEASURE)).toBe(false);
    expect(isCard(null, MEASURE)).toBe(false);
  });
  it('a card is the size of what is on it, within limits, whatever the window', () => {
    expect(cardSize({ w: 320, h: 180 })).toEqual({ w: 320, h: 180 });
    expect(cardSize({ w: 90, h: 20 })).toEqual({ w: 200, h: 60 });
    expect(cardSize({ w: 400, h: 2000 })).toEqual({ w: 400, h: 900 });
  });
  it('cards go along a row while they fit, then under it; each row is centred', () => {
    const lay = pack([{ w: 300, h: 100 }, { w: 200, h: 160 }, { w: 400, h: 80 }], 600, 16);
    expect(lay.at).toEqual([{ x: 0, y: 0 }, { x: 316, y: 0 }, { x: 58, y: 176 }]);
    expect([lay.w, lay.h]).toEqual([516, 256]);
  });
  it('a card wider than a row has a row of its own; none: nothing', () => {
    const lay = pack([{ w: 900, h: 100 }, { w: 200, h: 50 }], 600, 16);
    expect(lay.at).toEqual([{ x: 0, y: 0 }, { x: 350, y: 116 }]);
    expect(lay.w).toBe(900);
    expect(pack([], 600)).toEqual({ at: [], w: 0, h: 0 });
  });
});

describe('the pages on a Flux', () => {
  let n = 0;
  const ev = (ts: number, name: string, input: unknown = {}): BrainEvent => ({ id: `e${++n}`, sessionId: 's', agentId: 'main', ts, kind: 'tool', phase: 'start', toolUseId: `t${n}`, tool: { name, input }, icon: '', source: 'hook' }) as unknown as BrainEvent;
  const draw = (ts: number, title: string) => ev(ts, PRESENT_TOOL, { title, format: 'markdown', content: 'x' });
  it('each title once, its newest version, newest first', () => {
    const evs = [draw(1, 'Plan'), draw(2, 'Tests'), draw(3, 'plan '), draw(4, 'Budget')];
    expect(fluxPages(evs, 0, undefined).map((p) => [p.title, p.ts])).toEqual([['Budget', 4], ['plan ', 3], ['Tests', 2]]);
  });
  it('nothing from before a clear, yours or the session\'s own', () => {
    const evs = [draw(1, 'Plan'), ev(2, 'mcp__cora__flux_clear'), draw(3, 'Tests'), draw(5, 'Budget')];
    expect(fluxPages(evs, 0, undefined).map((p) => p.title)).toEqual(['Budget', 'Tests']);
    expect(fluxPages(evs, 4, undefined).map((p) => p.title)).toEqual(['Budget']);
  });
  it('one you closed is off it until it is drawn again; no more than the cap', () => {
    const evs = [draw(1, 'Plan'), draw(2, 'Tests')];
    expect(fluxPages(evs, 0, { plan: 5 }).map((p) => p.title)).toEqual(['Tests']);
    expect(fluxPages([...evs, draw(6, 'Plan')], 0, { plan: 5 }).map((p) => p.title)).toEqual(['Plan', 'Tests']);
    const many = fluxPages(Array.from({ length: 15 }, (_, i) => draw(i + 1, `P${i + 1}`)), 0, undefined);
    expect([many.length, many[0].title, many.at(-1)!.title]).toEqual([12, 'P15', 'P4']);
  });
});
