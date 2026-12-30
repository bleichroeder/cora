import { afterEach, describe, expect, it, vi } from 'vitest';
import { usageTotal } from '@cora/shared';
import { Hub } from '../src/hub';
import { createPipeline } from '../src/pipeline';
import { Registry } from '../src/registry';
import { RunTree } from '../src/runTree';
import { startSim } from '../src/sim';
import { Store } from '../src/store';

afterEach(() => vi.useRealTimers());

describe("the simulator's run tree", () => {
  it('shows a workflow run in two phases with four labelled agents, a fork and an agent in a worktree, each with a brief, a report and its spend', async () => {
    vi.useFakeTimers();
    const store = new Store(':memory:');
    const registry = new Registry(store, () => {});
    const tree = new RunTree({ store, publishAgent: () => {}, publishWorkflow: () => {}, agentDone: (sid, aid, ts) => registry.agentStopped(sid, aid, ts), coalesceMs: 0 });
    const pipeline = createPipeline(store, registry, new Hub(store, () => []), undefined, { runTree: tree });
    const stop = startSim(pipeline);
    try {
      await vi.advanceTimersByTimeAsync(150_000);
      const sid = 'sim-api-0001';
      const run = tree.list().find((r) => r.sessionId === sid)!;
      expect(run).toMatchObject({ name: 'verify-claims', phases: ['Explore', 'Verify'], state: 'done', counts: { done: 4, error: 0, skipped: 0 } });
      expect(run.resultPreview).toContain('docs/hooks-audit.md');
      const agents = store.listAgents(sid);
      const flow = run.agentIds.map((id) => agents.find((a) => a.agentId === id)!);
      expect(flow.map((a) => [a.label, a.workflow?.phase, a.kind, a.state])).toEqual([['hooks-reader', 'Explore', 'workflow', 'done'], ['transcript-reader', 'Explore', 'workflow', 'done'], ['claim-checker', 'Verify', 'workflow', 'done'], ['summary-writer', 'Verify', 'workflow', 'done']]);
      for (const a of flow) {
        expect(a.parentToolUseId).toBe(run.toolUseId);
        expect(a.briefPreview && a.reportPreview).toBeTruthy();
        expect(usageTotal(a.usage)).toBeGreaterThan(10_000);
        expect(a.toolCalls).toBeGreaterThanOrEqual(3);
      }
      expect((await tree.detail(sid, flow[0].agentId))!.brief).toMatch(/^Read src\/hooks and list every field/);
      const fork = agents.find((a) => a.kind === 'fork')!;
      expect(fork).toMatchObject({ label: 'Try the fix in payloadFor', state: 'done' });
      // its parent's reply (the session's whole context) is not its own spend: only what it read after
      expect(fork.toolCalls).toBeGreaterThanOrEqual(4);
      expect(fork.reportPreview).toContain('smaller diff');
      const wt = agents.find((a) => a.worktree)!;
      expect(wt).toMatchObject({ kind: 'subagent', label: 'Fix the flaky sink test', model: 'claude-haiku-5-5', worktree: { path: 'C:\\code\\orion-api\\.claude\\worktrees\\fix-flaky-sink-test', branch: 'worktree-fix-flaky-sink-test' } });
      // the other sessions keep to plain subagents
      expect(tree.list().every((r) => r.sessionId === sid)).toBe(true);
    } finally {
      stop();
      tree.close();
    }
  });
});
