import { describe, expect, it } from 'vitest';
import { quoteOf } from '../src/lib/askAbout';
import { explainShim } from '../src/lib/explainShim';

describe('asking about something on a page', () => {
  it('quotes what it says, and where: the page, the heading, its name', () => {
    expect(quoteOf({ title: 'Load test' }, { text: ' GET /export  1,840 ms ', under: 'Routes', key: 'export' })).toBe('> On your page "Load test", under "Routes", part `export`:\n> GET /export 1,840 ms');
    expect(quoteOf({ title: 'Load test', version: [2, 4] }, { text: 'p95' })).toBe('> On your page "Load test", version 2 of 4:\n> p95');
  });
  it('what a page sends is only text, cut to size; nothing to quote is nothing', () => {
    expect(quoteOf({ title: 't' }, { text: '   ' })).toBeNull();
    expect(quoteOf({ title: 't' }, { text: 42 as never })).toBeNull();
    expect(quoteOf({ title: 't' }, null)).toBeNull();
    const q = quoteOf({ title: 't' }, { text: 'a\nb\n\n> c ' + 'x'.repeat(900), under: { toString: () => 'x' } as never })!;
    expect(q.split('\n')).toHaveLength(2);
    expect(q.length).toBeLessThan(700);
  });
  it('only the session\'s own Flux asks: a shared or saved copy has no Ask button and no version keys', () => {
    expect(explainShim({ vars: {}, ask: true })).toContain("if(true){if(document.body)asks()");
    expect(explainShim({ vars: {} })).toContain("if(false){if(document.body)asks()");
  });
});
