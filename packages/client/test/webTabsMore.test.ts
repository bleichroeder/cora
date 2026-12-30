import { describe, expect, it } from 'vitest';
import * as W from '../src/lib/webTabs';

const three = () => {
  let st = W.newTab(W.EMPTY_WEB, 's1', 'https://a.test/');
  st = W.newTab(st, 's1', 'https://b.test/');
  st = W.newTab(st, 's1', 'https://c.test/');
  return st;
};
const urls = (st: W.WebState, sid = 's1') => st.sessions[sid].tabs.map((id) => st.tabs[id].url);

describe('a closed tab, back', () => {
  it('opens again where it was', () => {
    const st = three();
    const b = st.sessions.s1.tabs[1];
    const c = W.closedOf(st, b)!;
    expect(c).toMatchObject({ sessionId: 's1', url: 'https://b.test/', at: 1 });
    const r = W.reopen(W.closeTab(st, b), [c], 's1');
    expect(urls(r.st)).toEqual(['https://a.test/', 'https://b.test/', 'https://c.test/']);
    expect(r.rest).toEqual([]);
  });
  it('is the last one closed in that browser, not another', () => {
    const st = three();
    const closed: W.ClosedTab[] = [
      { sessionId: 's1', url: 'https://old.test/', at: 0 },
      { sessionId: 's2', url: 'https://theirs.test/', at: 0 },
    ];
    const r = W.reopen(st, closed, 's1');
    expect(urls(r.st)[0]).toBe('https://old.test/');
    expect(r.rest).toEqual([closed[1]]);
    expect(W.reopen(st, [closed[1]], 's1').st).toBe(st);
  });
  it('remembers nothing of an empty tab or a Playwright tab', () => {
    const blank = W.newTab(W.EMPTY_WEB, 's1');
    expect(W.closedOf(blank, blank.order[0])).toBeNull();
    const agent = W.newTab(W.EMPTY_WEB, 's1', 'https://a.test/', { agent: true });
    expect(W.closedOf(agent, agent.order[0])).toBeNull();
  });
});

describe('the tab a number means', () => {
  it('is that place in the strip, and 9 the last', () => {
    const st = three();
    const t = st.sessions.s1.tabs;
    expect(W.nthTab(st, 's1', 1)).toBe(t[0]);
    expect(W.nthTab(st, 's1', 3)).toBe(t[2]);
    expect(W.nthTab(st, 's1', 9)).toBe(t[2]);
    expect(W.nthTab(st, 's1', 5)).toBeNull();
  });
});

describe('pages let go', () => {
  it('are the ones longest out of sight, past the limit, never a kept one', () => {
    const seen = { a: 1, b: 2, c: 3, d: 4 };
    expect(W.toDiscard(['a', 'b', 'c', 'd'], seen, new Set(), 4)).toEqual([]);
    expect(W.toDiscard(['a', 'b', 'c', 'd'], seen, new Set(), 2)).toEqual(['a', 'b']);
    expect(W.toDiscard(['a', 'b', 'c', 'd'], seen, new Set(['a']), 2)).toEqual(['b', 'c']);
    expect(W.toDiscard(['a', 'b'], seen, new Set(['a', 'b']), 1)).toEqual([]);
  });
});
