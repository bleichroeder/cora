import { describe, expect, it } from 'vitest';
import { rulesFileFor, rulesThere, type RulesFile } from '@cora/shared';

const file = (destination: RulesFile['destination'], allow: string[] = []): RulesFile => ({ destination, path: `/x/${destination}.json`, exists: true, allow, ask: [], deny: [] });

describe('the rules a place already has', () => {
  it('says how many, in words that fit one and none', () => {
    expect(rulesThere(12)).toBe('12 rules there already');
    expect(rulesThere(1)).toBe('1 rule there already');
    expect(rulesThere(0)).toBe('No rules there yet');
  });

  it("finds a destination's file; the session has none, nor a repo file with no session", () => {
    const files = [file('userSettings', ['Read']), file('localSettings', ['Bash(npm test:*)'])];
    expect(rulesFileFor(files, 'localSettings')?.allow).toEqual(['Bash(npm test:*)']);
    expect(rulesFileFor(files, 'userSettings')?.path).toBe('/x/userSettings.json');
    expect(rulesFileFor(files, 'projectSettings')).toBeUndefined();
    expect(rulesFileFor(files, 'session')).toBeUndefined();
  });
});
