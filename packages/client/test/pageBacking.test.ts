import { describe, expect, it } from 'vitest';
import { backingFor, DARK_CANVAS, originOf, parseColor, WHITE, withBacking } from '../src/lib/pageBacking';

describe("the colour behind a page (what shows between two pages, and under a page that paints none)", () => {
  it("is the page's own: its root's background, else its body's", () => {
    expect(backingFor({ html: 'rgb(16, 20, 24)', body: 'rgba(0, 0, 0, 0)', dark: false })).toBe('#101418');
    expect(backingFor({ html: 'rgba(0, 0, 0, 0)', body: 'rgb(255, 250, 240)', dark: false })).toBe('#fffaf0');
    expect(backingFor({ html: 'rgb(1, 2, 3)', body: 'rgb(200, 200, 200)', dark: false })).toBe('#010203');
  });
  it('a page that sets none gets what a browser would paint: white, or the dark canvas when it says it is dark', () => {
    expect(backingFor({ html: 'rgba(0, 0, 0, 0)', body: 'rgba(0, 0, 0, 0)', dark: false })).toBe(WHITE);
    expect(backingFor({ html: 'rgba(0, 0, 0, 0)', body: '', dark: true })).toBe(DARK_CANVAS);
    expect(backingFor(null)).toBe(WHITE);
    expect(backingFor({ html: 'transparent', body: 'nonsense', dark: false })).toBe(WHITE);
  });
  it("a mostly see-through background doesn't count; a slightly see-through one is what it looks like over white", () => {
    expect(backingFor({ html: 'rgba(0, 0, 0, 0.2)', body: 'rgb(30, 30, 30)', dark: false })).toBe('#1e1e1e');
    expect(backingFor({ html: 'rgba(0, 0, 0, 0.8)', body: '', dark: false })).toBe('#333333');
  });
  it('reads the colours a page computes', () => {
    expect(parseColor('rgb(16, 20, 24)')).toEqual([16, 20, 24, 1]);
    expect(parseColor('rgba(16, 20, 24, 0.5)')).toEqual([16, 20, 24, 0.5]);
    expect(parseColor('rgb(16 20 24 / 50%)')).toEqual([16, 20, 24, 0.5]);
    expect(parseColor('')).toBeNull();
  });
});

describe("each site's colour, kept", () => {
  it('by its origin (http and https pages only)', () => {
    expect(originOf('https://gitlab.example/group/project?x=1')).toBe('https://gitlab.example');
    expect(originOf('http://localhost:3000/a')).toBe('http://localhost:3000');
    expect(originOf('about:blank')).toBe('');
    expect(originOf('file:///C:/x.html')).toBe('');
  });
  it('the newest last, one a site, the oldest falling off; nothing odd is kept', () => {
    let l: Array<[string, string]> = [];
    l = withBacking(l, 'https://a.test', '#000000');
    l = withBacking(l, 'https://b.test', '#111111');
    l = withBacking(l, 'https://a.test', '#222222');
    expect(l).toEqual([['https://b.test', '#111111'], ['https://a.test', '#222222']]);
    expect(withBacking(l, '', '#000000')).toBe(l);
    expect(withBacking(l, 'https://c.test', 'red; background: url(x)')).toBe(l);
    for (let i = 0; i < 10; i++) l = withBacking(l, `https://n${i}.test`, '#333333', 5);
    expect(l).toHaveLength(5);
    expect(l[0][0]).toBe('https://n5.test');
  });
});
