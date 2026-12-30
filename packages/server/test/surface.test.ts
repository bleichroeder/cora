import { describe, expect, it } from 'vitest';
import type { SurfaceMsg } from '@cora/shared';
import { SurfaceAsks } from '../src/surface';
import { loadsUpFront } from '../src/mcp';

describe("a session's acts on its Flux", () => {
  it('the window answers: seen and found, or not', async () => {
    const sent: SurfaceMsg[] = [];
    const a = new SurfaceAsks((m) => (sent.push(m), true), 200);
    const p = a.ask('sess-1', { do: 'point', at: 'row 3', note: 'look' });
    expect(sent[0]).toMatchObject({ t: 'surface', sessionId: 'sess-1', do: 'point', at: 'row 3', note: 'look' });
    expect(a.answer(sent[0].reqId, { seen: true, ok: true })).toBe(true);
    expect(await p).toEqual({ seen: true, ok: true });
    // answered once: a second answer is nobody's
    expect(a.answer(sent[0].reqId, { seen: true, ok: true })).toBe(false);
    const q = a.ask('sess-1', { do: 'point', at: 'nothing' });
    a.answer(sent[1].reqId, { seen: 'yes', ok: 1 });
    expect(await q).toEqual({ seen: false, ok: false });
  });
  it('no window, or one that does not answer in time: null', async () => {
    expect(await new SurfaceAsks(() => false, 200).ask('s', { do: 'clear' })).toBeNull();
    expect(await new SurfaceAsks(() => true, 30).ask('s', { do: 'clear' })).toBeNull();
  });
  it('which tools a session carries on every turn', () => {
    expect(['point', 'live_explain', 'journal', 'secret_run', 'environment'].map((n) => loadsUpFront(n))).toEqual([true, true, true, true, true]);
    expect(['slack_send', 'gmail_read', 'notes_add', 'board_draw', 'boards_list', 'journal_search', 'project_read'].map((n) => loadsUpFront(n))).toEqual([false, false, false, false, false, false, false]);
    expect(loadsUpFront('project_read', true)).toBe(true);
  });
});
