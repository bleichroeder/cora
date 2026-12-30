import { describe, expect, it } from 'vitest';
import { joinPage, lookOf, messagePage, pairPage } from '../src/standalonePage';

describe('the pages served outside the app', () => {
  it('take your Cora colour and scheme from what your screens sync, and the defaults from anything else', () => {
    expect(lookOf(JSON.stringify({ coraColor: '#38BDF8', scheme: 'graphite' }))).toEqual({ color: '#38bdf8', scheme: 'graphite' });
    for (const bad of [undefined, '', 'not json', '[]', 'null', JSON.stringify({ coraColor: 'red;}body{display:none', scheme: '"><script>' })]) expect(lookOf(bad)).toEqual({ color: '#818cf8', scheme: 'graphite' });
  });

  it("wear the scheme's surfaces and that colour, fit a phone, and never carry a name or a message as markup", () => {
    const look = lookOf(JSON.stringify({ coraColor: '#38bdf8', scheme: 'graphite' }));
    const join = joinPage(look, `<img src=x onerror=alert(1)>'s "PC"`);
    expect(join).toContain('--bg:#09090b');
    expect(join).toContain('--cora:#38bdf8');
    expect(join).not.toContain('#818cf8');
    expect(join).not.toContain('<img');
    expect(join).toContain('&lt;img src=x onerror=alert(1)&gt;');
    for (const page of [join, pairPage(look), messagePage(look, 'Not live', 'It <b>ended</b>.', { off: true })]) {
      expect(page).toContain('viewport-fit=cover');
      expect(page).toContain('100dvh');
      expect(page).toContain('env(safe-area-inset-bottom)');
      expect(page).not.toMatch(/letter-spacing:\.0|text-transform/);
    }
    expect(messagePage(look, 'Not live', 'It <b>ended</b>.')).toContain('It &lt;b&gt;ended&lt;/b&gt;.');
    expect(pairPage(look)).toContain('autocomplete="one-time-code"');
  });
});

describe("the app's font on the server's pages", () => {
  it("finds the client build's Inter file among its assets", async () => {
    const { fontIn } = await import('../src/standalonePage');
    expect(fontIn(['index-abc.js', 'inter-latin-ext-wght-normal-DCwSJGxG.woff2', 'inter-latin-wght-normal-D_ZTVpCC.woff2'])).toBe('/assets/inter-latin-wght-normal-D_ZTVpCC.woff2');
    expect(fontIn(['index-abc.js', 'inter-latin-wght-normal-"><x.woff2'])).toBeUndefined();
    expect(fontIn([])).toBeUndefined();
  });
  it('names it first when there is one, and only the system font when there is none', () => {
    const base = lookOf(undefined);
    const withFont = messagePage({ ...base, font: '/assets/inter-latin-wght-normal-D_ZTVpCC.woff2' }, 'T', 'x');
    expect(withFont).toContain("@font-face{font-family:'Inter Variable'");
    expect(withFont).toContain("--ui:'Inter Variable',system-ui");
    const without = messagePage(base, 'T', 'x');
    expect(without).not.toContain('@font-face');
    expect(without).toContain('--ui:system-ui');
  });
});
