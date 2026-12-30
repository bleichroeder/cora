import { describe, expect, it } from 'vitest';
import { hitRows, placesIn, showsWhenFolded, stepHit, stepHits } from '../src/lib/find';
import type { Step } from '../src/lib/steps';

const step = (key: string, text: string, prompt?: string): Step => ({ key, agentId: 'main', ts: 1, cont: false, items: [], fingerprint: [], text, ...(prompt ? { prompt } : {}) }) as Step;

describe('finding in the transcript', () => {
  const steps = [step('a', 'Read the config'), step('b', 'Nothing here', 'fix the Config loader'), step('c', 'done')];
  it('finds the steps that hold the words, whatever their case; none for no words', () => {
    expect([...stepHits(steps, 'config')]).toEqual(['a', 'b']);
    expect(stepHits(steps, '  ').size).toBe(0);
  });
  it('counts the rows that hold them: turns by their steps, steps by themselves', () => {
    const hits = stepHits(steps, 'config');
    expect(hitRows([{ stepKeys: ['a', 'c'] }, { stepKeys: ['c'] }, { stepKeys: ['b'] }], hits)).toEqual([0, 2]);
    expect(hitRows(steps, hits)).toEqual([0, 1]);
  });
  it('knows whether a folded turn shows the words', () => {
    expect(showsWhenFolded({ prompt: { text: 'fix the Config', ts: 1 } }, 'config')).toBe(true);
    expect(showsWhenFolded({ answer: { key: 'k', text: 'all good' } }, 'config')).toBe(false);
  });
  it('steps through the hits and round', () => {
    expect(stepHit(3, 2, 1)).toBe(0);
    expect(stepHit(3, 0, -1)).toBe(2);
    expect(stepHit(0, 0, 1)).toBe(-1);
  });
  it('gives every place in a text', () => {
    expect(placesIn('Config and config, CONFIG', 'config')).toEqual([0, 11, 19]);
    expect(placesIn('aaaa', 'aa')).toEqual([0, 2]);
  });
});
