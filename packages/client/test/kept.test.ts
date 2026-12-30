import { describe, expect, it } from 'vitest';
import { keep, keptValue } from '../src/lib/kept';

describe('a fold kept beyond its row', () => {
  it('is what it was last set to, by its key; unknown keys start as given', () => {
    expect(keptValue('turn:a', false)).toBe(false);
    keep('turn:a', true);
    expect(keptValue('turn:a', false)).toBe(true);
    expect(keptValue('turn:b', null)).toBeNull();
    keep('turn:a', false);
    expect(keptValue('turn:a', true)).toBe(false);
  });
  it('lets the oldest go when there are very many', () => {
    for (let i = 0; i < 4200; i++) keep(`k${i}`, true);
    expect(keptValue('k0', false)).toBe(false);
    expect(keptValue('k4199', false)).toBe(true);
  });
});
