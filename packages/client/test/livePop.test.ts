import { describe, expect, it } from 'vitest';
import { popAt } from '../src/components/Live';

describe("the live card's place", () => {
  it("goes under the header's chip, its right edge with the chip's", () => {
    expect(popAt({ top: 10, bottom: 40, left: 900, right: 980 }, 1200, 800)).toEqual({ top: 46, right: 220 });
  });
  it("goes over the nav foot's button, from its left edge, kept on screen", () => {
    expect(popAt({ top: 760, bottom: 790, left: 200, right: 228 }, 1200, 800)).toEqual({ bottom: 46, left: 200 });
    expect(popAt({ top: 760, bottom: 790, left: 2, right: 30 }, 400, 800)).toEqual({ bottom: 46, left: 8 });
  });
});
