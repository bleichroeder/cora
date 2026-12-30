import { describe, expect, it } from 'vitest';
import { peekPlace, wanting } from '../src/lib/askPeek';

describe("a session's ask, popped off its row in the nav", () => {
  it('the sessions waiting on you, the longest-waiting first; one asking only on its own screen comes after', () => {
    const pending = [
      { id: 'p2', sessionId: 'b', createdAt: 200 },
      { id: 'p1', sessionId: 'a', createdAt: 300 },
      { id: 'p3', sessionId: 'b', createdAt: 100 },
    ];
    const asks = { text: ['Do you want to proceed?'], options: [{ n: 1, label: 'Yes' }] };
    const terminals = [
      { terminalId: 't1', sessionId: 'c', alive: true, asks },
      // Cora holds a prompt for it: that's its card, not its screen's
      { terminalId: 't2', sessionId: 'a', alive: true, asks },
      { terminalId: 't3', sessionId: 'd', alive: false, asks },
      { terminalId: 't4', sessionId: 'e', alive: true },
    ];
    expect(wanting(pending, terminals).map((w) => [w.sessionId, w.key])).toEqual([['b', 'p2,p3'], ['a', 'p1'], ['c', 'screen:t1']]);
    expect(wanting([], [])).toEqual([]);
  });
  it('goes beside the nav by its row, kept on screen, its arrow on the row', () => {
    expect(peekPlace({ top: 300, height: 44 }, 300, 200, 1000)).toEqual({ left: 312, top: 290, arrow: 27 });
    // a row near the bottom: the card stays on screen, the arrow follows the row down it
    expect(peekPlace({ top: 940, height: 44 }, 300, 200, 1000)).toEqual({ left: 312, top: 788, arrow: 169 });
    // a row at the very top: under the title bar
    expect(peekPlace({ top: 20, height: 44 }, 300, 200, 1000)).toEqual({ left: 312, top: 48, arrow: 12 });
  });
});
