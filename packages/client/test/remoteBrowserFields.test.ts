import { describe, expect, it } from 'vitest';
import { onAField } from '../src/components/RemoteBrowser';

describe("a tap on one of the page's fields", () => {
  const rects = [[50, 100, 200, 40]];
  it('is one inside it, or within a finger of its edge', () => {
    expect(onAField(rects, 150, 120)).toBe(true);
    expect(onAField(rects, 45, 96)).toBe(true);
    expect(onAField(rects, 150, 160)).toBe(false);
    expect(onAField([], 150, 120)).toBe(false);
  });
});
