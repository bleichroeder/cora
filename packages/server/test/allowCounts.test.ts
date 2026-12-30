import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALLOW_WINDOW_MS, AllowCounts } from '../src/allowCounts';
import { Audit } from '../src/audit';
import { PendingManager } from '../src/pending';

const DAY = 24 * 60 * 60 * 1000;
const rules = [{ toolName: 'Bash', ruleContent: 'npm view *' }];
const tmp = () => join(mkdtempSync(join(tmpdir(), 'ab-allows-')), 'allow-counts.json');

describe('AllowCounts', () => {
  it('counts per repo and rule set, whatever the order or the case of the path, and is kept across a restart', () => {
    const file = tmp();
    let now = 1_000_000;
    const a = new AllowCounts(file, () => now);
    expect(a.seen('C:\\code\\api', rules)).toBeUndefined();
    a.allowed('C:\\code\\api', rules);
    now += 5000;
    a.allowed('c:\\CODE\\api', rules);
    a.allowed('C:\\code\\web', rules);
    const two = [{ toolName: 'Bash', ruleContent: 'b' }, { toolName: 'Bash', ruleContent: 'a' }];
    a.allowed('C:\\code\\api', two);
    expect(a.seen('C:\\code\\api', rules)).toEqual({ count: 2, since: 1_000_000 });
    expect(a.seen('C:\\code\\web', rules)?.count).toBe(1);
    const b = new AllowCounts(file, () => now);
    expect(b.seen('C:\\code\\api', rules)).toEqual({ count: 2, since: 1_000_000 });
    expect(b.seen('C:\\code\\api', [...two].reverse())?.count).toBe(1);
  });

  it('a kept rule ends the count; allows that went quiet for the whole window no longer argue, and a new one starts over', () => {
    let now = 0;
    const a = new AllowCounts(tmp(), () => now);
    a.allowed('/r', rules);
    a.allowed('/r', rules);
    a.kept('/r', rules);
    expect(a.seen('/r', rules)).toBeUndefined();
    a.allowed('/r', rules);
    now += ALLOW_WINDOW_MS + DAY;
    expect(a.seen('/r', rules)).toBeUndefined();
    a.allowed('/r', rules);
    expect(a.seen('/r', rules)).toEqual({ count: 1, since: now });
  });

  it('a file that is not what it wrote starts the count over, and nothing without a repo or a rule is counted', () => {
    const file = tmp();
    writeFileSync(file, '{"rows":[{"repo":7},null,{"repo":"/r","rules":["Bash(x)"],"count":"many"}]');
    const a = new AllowCounts(file);
    a.allowed('', rules);
    a.allowed('/r', []);
    expect(a.seen('/r', [{ toolName: 'Bash', ruleContent: 'x' }])).toBeUndefined();
    a.allowed('/r', rules);
    expect(JSON.parse(readFileSync(file, 'utf8')).rows).toHaveLength(1);
  });
});

describe('a prompt says how often you allowed it', () => {
  const asked = (id: string) => ({ session_id: 's1', cwd: process.cwd(), tool_name: 'Bash', tool_input: { command: 'npm view left-pad version' }, tool_use_id: id, permission_suggestions: [{ type: 'addRules', rules, behavior: 'allow', destination: 'localSettings' }] });
  const setup = () => {
    const allows = new AllowCounts(tmp());
    const pm = new PendingManager({ holdMs: 1000, hasClients: () => true, onChange: () => {}, audit: new Audit(null), askAnswering: false, allows });
    return { pm, allows };
  };

  it('your own Allow of the prompt as asked counts; a deny, an edited input and Cora\'s agent do not; Always allow ends it', () => {
    const { pm } = setup();
    void pm.request('permission', asked('t1'));
    expect(pm.list()[0].suggest?.allowed).toBeUndefined();
    pm.resolve(pm.list()[0].id, { decision: 'allow' });
    void pm.request('permission', asked('t2'));
    expect(pm.list()[0].suggest?.allowed?.count).toBe(1);
    pm.resolve(pm.list()[0].id, { decision: 'deny' });
    void pm.request('permission', asked('t3'));
    pm.resolve(pm.list()[0].id, { decision: 'allow', updatedInput: { command: 'npm view other version' } });
    void pm.request('permission', asked('t4'));
    pm.resolve(pm.list()[0].id, { decision: 'allow' }, { via: 'orchestrator', rule: 'x' });
    void pm.request('permission', asked('t5'));
    expect(pm.list()[0].suggest?.allowed?.count).toBe(1);
    pm.resolve(pm.list()[0].id, { decision: 'allow', always: 'localSettings' });
    void pm.request('permission', asked('t6'));
    expect(pm.list()[0].suggest?.allowed).toBeUndefined();
  });
});
