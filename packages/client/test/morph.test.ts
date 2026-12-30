import { describe, expect, it } from 'vitest';
import { MORPH_JS, safeColour } from '../src/lib/morph';
import { explainShim } from '../src/lib/explainShim';

// the comparing itself needs a real page (layout): it is checked in a browser (the simulator pass), not here
describe('how a page changes in place: what goes into the page', () => {
  it('the kit as text defines itself in a page', () => {
    const w: { __coraMorph?: { snap: unknown; play: unknown; diff: unknown } } = {};
    new Function('window', MORPH_JS)(w);
    expect(typeof w.__coraMorph?.snap).toBe('function');
    expect(typeof w.__coraMorph?.play).toBe('function');
    expect(MORPH_JS).not.toContain('</script');
  });

  it('the shim carries it with the session colour and the page before, and nothing in them can end its script', () => {
    const shim = explainShim({ vars: {}, colour: '#22d3ee', prev: { k: { 'LI|a</script><script>alert(1)': [0, 0, 1, 1] }, t: {}, n: 1 } });
    expect(shim).toContain('"#22d3ee"');
    expect(shim.split('</script>')).toHaveLength(2);
    expect(explainShim({ vars: {}, colour: 'red;}</style>' })).toContain('"#818cf8"');
  });

  it('a colour is a hex, an rgb or an hsl, else the default', () => {
    expect(safeColour('hsl(210 80% 60%)')).toBe('hsl(210 80% 60%)');
    expect(safeColour('#abc')).toBe('#abc');
    expect(safeColour('url(x)')).toBe('#818cf8');
    expect(safeColour(undefined)).toBe('#818cf8');
  });
});
