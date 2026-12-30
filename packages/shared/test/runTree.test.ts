import { describe, expect, it } from 'vitest';
import { addUsage, usageTotal, workflowMeta } from '../src/index';

describe('workflowMeta', () => {
  it("reads a script's name, description and phase titles from its meta literal", () => {
    const script = `export const meta = {
  name: 'review-changes',
  description: "Review changed files, verify each finding",
  phases: [{ title: 'Review' }, { title: 'Verify', detail: 'one per reviewer' }],
}
const x = { title: 'not a phase' }
await phase('Review', async () => {})`;
    expect(workflowMeta(script)).toEqual({ name: 'review-changes', description: 'Review changed files, verify each finding', phases: ['Review', 'Verify'] });
  });
  it('a script without the literal, or with one that never closes, has no phases', () => {
    expect(workflowMeta('const a = 1')).toEqual({ phases: [] });
    expect(workflowMeta("export const meta = { name: 'x', phases: [{ title: 'A' }")).toEqual({ phases: [] });
  });
  it('a brace inside a string does not end the literal', () => {
    expect(workflowMeta("export const meta = { name: 'a}b', phases: [{ title: 'One {1}' }] }").phases).toEqual(['One {1}']);
  });
});

describe('usage', () => {
  it('adds and totals, with either side missing', () => {
    const u = addUsage({ input: 1, output: 2, cacheRead: 3, cacheWrite: 4 }, undefined);
    expect(usageTotal(addUsage(u, u))).toBe(20);
    expect(usageTotal(undefined)).toBe(0);
  });
});
