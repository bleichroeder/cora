import { describe, expect, it } from 'vitest';
import { offeredOn, COORDINATION_PANELS, PANELS, savedLayouts, withoutGonePages, CORA_BOARD, CORA_LAYOUT, boardFor, fitsBoard, COLS, DEFAULT_BOARD, ROWS, shellsOf, addLayoutPage, duplicatePage, moveName, movePage, movedTo, addPanel, asLayout, fromLayout, namesWithout, crossings, moveMeet, dropEdge, dropOn, keepBoards, lineAt, lines, merge, moveEdge, moveLine, normalize, pageCount, popExplain, removePage, removePanel, scrollToShow, sendToPage, shareOut, template, tile, tiles, visible, type BoardItem, type PanelKind } from '../src/lib/boardLayout';

/** a board of four panels to move things around on (the default before the Spotlight led it) */
const FOUR: BoardItem[] = [
  { id: 'agents', k: 'agents', x: 0, y: 0, w: 14, h: 16 },
  { id: 'touching', k: 'touching', x: 14, y: 0, w: 10, h: 12 },
  { id: 'explains', k: 'explains', x: 14, y: 12, w: 10, h: 12 },
  { id: 'tasks', k: 'tasks', x: 0, y: 16, w: 14, h: 8 },
];

const at = (items: BoardItem[]) => Object.fromEntries(items.map((i) => [i.id, [i.x, i.y, i.w, i.h]]));
const it_ = (id: string, x: number, y: number, w: number, h: number): BoardItem => ({ id, k: 'agents', x, y, w, h });

describe("the live board's grid", () => {
  it('the default tiles the 24 by 24 area exactly', () => {
    expect(tiles(FOUR)).toBe(true);
    expect(tile(FOUR)).toBe(FOUR);
  });

  it('any layout is laid out over the whole area: holes filled, overhangs brought in, shares kept', () => {
    // a hole on the right, and a board taller than the area
    const t = tile([it_('a', 0, 0, 6, 8), it_('b', 0, 8, 6, 16)]);
    expect(tiles(t)).toBe(true);
    expect(at(t)).toEqual({ a: [0, 0, 24, 8], b: [0, 8, 24, 16] });
    // overlapping panels: laid out side by side, in reading order
    expect(tiles(tile([it_('a', 0, 0, 6, 6), it_('b', 3, 3, 6, 6)]))).toBe(true);
    // four pinwheeled round a hole: no straight cut, still tiled
    expect(tiles(tile([it_('a', 0, 0, 8, 4), it_('b', 8, 0, 4, 8), it_('c', 4, 8, 8, 4), it_('d', 0, 4, 4, 8)]))).toBe(true);
  });

  it('shares cells fairly, each part at least its least', () => {
    expect(shareOut(24, [1, 1, 1], [3, 3, 3])).toEqual([8, 8, 8]);
    expect(shareOut(24, [10, 1], [3, 3])).toEqual([21, 3]);
    expect(shareOut(24, [1, 1, 1, 1, 1], [3, 3, 3, 3, 3]).reduce((a, b) => a + b)).toBe(24);
  });

  it('a line moves like a split bar: every panel along it, both sides, as far as each stays 3 wide', () => {
    expect(at(moveEdge(FOUR, 'agents', 'x', 18))).toEqual({
      agents: [0, 0, 18, 16],
      touching: [18, 0, 6, 12],
      explains: [18, 12, 6, 12],
      tasks: [0, 16, 18, 8],
    });
    expect(at(moveEdge(FOUR, 'tasks', 'x', 24)).agents).toEqual([0, 0, 21, 16]);
    // the line between Agents and Tasks runs only under Agents
    expect(at(moveEdge(FOUR, 'agents', 'y', 12))).toMatchObject({ agents: [0, 0, 14, 12], tasks: [0, 12, 14, 12], touching: [14, 0, 10, 12] });
    expect(moveEdge(FOUR, 'agents', 'x', 14)).toBe(FOUR);
  });

  it('every line between panels can be dragged (never the edges of the area), and where two meet, both', () => {
    const ls = lines(FOUR);
    expect(ls.map((l) => [l.axis, l.at, l.from, l.to])).toEqual(
      expect.arrayContaining([
        ['x', 14, 0, 24],
        ['y', 16, 0, 14],
        ['y', 12, 14, 24],
      ]),
    );
    expect(ls).toHaveLength(3);
    // the line between Touching and Explains is Explains' top too: dragging it from either side is the same line
    const tx = ls.find((l) => l.axis === 'y' && l.at === 12)!;
    const moved = moveLine(FOUR, tx, 8);
    expect(at(moved)).toMatchObject({ touching: [14, 0, 10, 8], explains: [14, 8, 10, 16] });
    expect(lineAt(moved, tx)).toBe(8);
    // a T where a line ends on another: both move
    const ms = crossings(ls);
    expect(ms.map((m) => [m.x, m.y])).toEqual(expect.arrayContaining([[14, 16], [14, 12]]));
    const m = ms.find((c) => c.y === 16)!;
    const both = moveMeet(FOUR, m, 18, 20);
    expect(at(both)).toMatchObject({ agents: [0, 0, 18, 20], tasks: [0, 20, 18, 4] });
    // as far as it goes, and no further
    expect(lineAt(moveLine(FOUR, m.vs[0], 24), m.vs[0])).toBe(21);
  });

  it('lines that line up meet at one point, one handle for all of them (never two on top of each other)', () => {
    // two columns, each split at the same height: the up-and-down line meets two across lines at one point
    const four = [it_('a', 0, 0, 12, 12), it_('b', 0, 12, 12, 12), it_('c', 12, 0, 12, 12), it_('d', 12, 12, 12, 12)];
    const ms = crossings(lines(four));
    expect(ms).toHaveLength(1);
    expect(ms[0]).toMatchObject({ x: 12, y: 12 });
    expect(ms[0].hs).toHaveLength(2);
    // dragging it moves the whole cross
    expect(at(moveMeet(four, ms[0], 16, 8))).toEqual({ a: [0, 0, 16, 8], b: [0, 8, 16, 16], c: [16, 0, 8, 8], d: [16, 8, 8, 16] });
    // and after it, still one
    expect(crossings(lines(moveMeet(four, ms[0], 16, 8)))).toHaveLength(1);
  });

  it('dropped on another panel: its middle swaps them, an edge takes that half (its own place taken up)', () => {
    expect(at(dropOn(FOUR, 'tasks', 'touching', 'swap'))).toMatchObject({ tasks: [14, 0, 10, 12], touching: [0, 16, 14, 8] });
    const split = dropOn(FOUR, 'tasks', 'touching', 'bottom');
    expect(tiles(split)).toBe(true);
    expect(at(split)).toMatchObject({ agents: [0, 0, 14, 24], touching: [14, 0, 10, 6], tasks: [14, 6, 10, 6], explains: [14, 12, 10, 12] });
    expect(at(dropOn(FOUR, 'explains', 'agents', 'left'))).toMatchObject({ explains: [0, 0, 7, 16], agents: [7, 0, 7, 16], touching: [14, 0, 10, 24] });
    expect(dropOn(FOUR, 'tasks', 'tasks', 'swap')).toBe(FOUR);
  });

  it("dropped on the board's own edge: the full width (or height) along it, as deep as it was", () => {
    // two stacked on the left, one the full height on the right: the bottom left one goes the full width
    const b = [it_('a', 0, 0, 12, 12), it_('b', 0, 12, 12, 12), it_('c', 12, 0, 12, 24)];
    expect(at(dropEdge(b, 'b', 'bottom'))).toEqual({ a: [0, 0, 12, 12], b: [0, 12, 24, 12], c: [12, 0, 12, 12] });
    // never more than half the board; the rest keep their shares
    const r = dropEdge(FOUR, 'agents', 'right');
    expect(tiles(r)).toBe(true);
    expect(at(r).agents).toEqual([12, 0, 12, 24]);
    expect(at(dropEdge(FOUR, 'tasks', 'top')).tasks).toEqual([0, 0, 24, 8]);
  });

  it('adds a panel once, in half of the biggest; removing gives its place to its neighbours', () => {
    let b = removePanel(FOUR, 'tasks');
    expect(at(b).agents).toEqual([0, 0, 14, 24]);
    b = addPanel(b, 'tasks');
    expect(tiles(b)).toBe(true);
    expect(at(b).agents).toEqual([0, 0, 14, 12]);
    expect(b.find((i) => i.k === 'tasks')).toMatchObject({ x: 0, y: 12, w: 14, h: 12 });
    expect(addPanel(b, 'tasks')).toBe(b);
    expect(removePanel([it_('a', 0, 0, 24, 24)], 'a')).toEqual([]);
    expect(normalize([])).toBe(DEFAULT_BOARD);
  });

  it('stays tiled whatever you do to it (a thousand random moves)', () => {
    let seed = 7;
    const rnd = (n: number) => ((seed = (seed * 16807) % 2147483647), seed % n);
    const kinds: PanelKind[] = ['agents', 'touching', 'explains', 'tasks', 'journal', 'usage', 'changes', 'git', 'tests', 'notes'];
    let b: BoardItem[] = FOUR;
    for (let i = 0; i < 1000; i++) {
      const op = rnd(5);
      const pick = () => b[rnd(b.length)];
      if (op === 4 && rnd(3) === 0) b = dropEdge(b, pick().id, (['left', 'right', 'top', 'bottom'] as const)[rnd(4)]);
      else if (op === 0 && b.length < 8) b = addPanel(b, kinds[rnd(kinds.length)] as Exclude<PanelKind, 'explain'>);
      else if (op === 1 && b.length > 2) b = removePanel(b, pick().id);
      else if (op === 2 && b.length > 1) {
        const [a, t] = [pick(), pick()];
        b = dropOn(b, a.id, t.id, (['swap', 'left', 'right', 'top', 'bottom'] as const)[rnd(5)]);
      } else {
        const ls = lines(b);
        if (ls.length) b = moveLine(b, ls[rnd(ls.length)], rnd(25));
      }
      expect(tiles(b), `after step ${i}`).toBe(true);
    }
  });

  it("a popped-out explain shows in its session only; the others' boards close the gap", () => {
    const b = popExplain(FOUR, 's1', 'Release 2.4');
    expect(popExplain(b, 's1', 'Release 2.4')).toBe(b);
    expect(tiles(b)).toBe(true);
    expect(visible(b, 's1').map((i) => i.k)).toContain('explain');
    expect(visible(b, 's2')).toEqual(FOUR);
    // a change in s2 keeps s1's explain
    const s2 = dropOn(visible(b, 's2'), 'tasks', 'agents', 'swap');
    expect(merge(b, 's2', s2).filter((i) => i.k === 'explain')).toHaveLength(1);
  });

  it('from the preferences: odd entries dropped, laid out over the area; earlier layouts carried over', () => {
    expect(normalize(undefined)).toBe(DEFAULT_BOARD);
    expect(normalize([{ id: 'a', k: 'nope', x: 0, y: 0, w: 2, h: 2 }])).toBe(DEFAULT_BOARD);
    expect(at(normalize([{ id: 'a', k: 'agents', x: 30, y: -2, w: 99, h: 1 }]))).toEqual({ a: [0, 0, COLS, ROWS] });
    // the columns layout from before the grid
    const cols = normalize([
      { w: 2, panels: [{ id: 'agents', k: 'agents', h: 3 }, { id: 'tasks', k: 'tasks', h: 1 }] },
      { w: 1, panels: [{ id: 'touching', k: 'touching', h: 1 }] },
    ]);
    expect(at(cols)).toEqual({ agents: [0, 0, 16, 18], tasks: [0, 18, 16, 6], touching: [16, 0, 8, 24] });
    // a layout from before the finer grid (12 by 12): read at twice the size
    const old = [it_('agents', 0, 0, 7, 8), it_('touching', 7, 0, 5, 6), it_('explains', 7, 6, 5, 6), it_('tasks', 0, 8, 7, 4)];
    expect(at(normalize(old))).toEqual(at(FOUR));
  });

  it('a saved layout with a panel of a kind that is gone loads without it, the others taking its place', () => {
    const saved = [
      { id: 'agents', k: 'agents', x: 0, y: 0, w: 12, h: 24 },
      { id: 'gone', k: 'autopilot', x: 12, y: 0, w: 12, h: 12 },
      { id: 'tasks', k: 'tasks', x: 12, y: 12, w: 12, h: 12 },
    ];
    const read = normalize(saved);
    expect(read.map((p) => p.id)).toEqual(['agents', 'tasks']);
    expect(read.reduce((n, p) => n + p.w * p.h, 0)).toBe(COLS * ROWS);
    // the same in the earlier columns layout
    const cols = normalize([{ w: 1, panels: [{ id: 'agents', k: 'agents', h: 1 }, { id: 'gone', k: 'autopilot', h: 1 }] }, { w: 1, panels: [{ id: 'gone2', k: 'autopilot', h: 1 }] }]);
    expect(cols.map((p) => p.id)).toEqual(['agents']);
    expect(at(cols)).toEqual({ agents: [0, 0, COLS, ROWS] });
  });

  it('pages: each laid out on its own; a panel sent to another lands there, its place here filled', () => {
    expect(pageCount(FOUR)).toBe(1);
    expect(pageCount(FOUR, 3)).toBe(3);
    const b = sendToPage(FOUR, 's1', 'tasks', 0, 1);
    expect(pageCount(b)).toBe(2);
    expect(at(visible(b, 's1', 0)).agents).toEqual([0, 0, 14, 24]);
    expect(visible(b, 's1', 1)).toEqual([expect.objectContaining({ id: 'tasks', x: 0, y: 0, w: COLS, h: ROWS, pg: 1 })]);
    // a change on page 1 keeps page 0
    const b2 = merge(b, 's1', addPanel(visible(b, 's1', 1), 'journal'), 1);
    expect(visible(b2, 's1', 0)).toEqual(visible(b, 's1', 0));
    expect(b2.find((p) => p.id === 'tasks')).toMatchObject({ w: 12, h: 24, pg: 1 });
    expect(at(normalize([{ ...it_('a', 0, 0, 24, 24) }, { ...it_('b', 0, 0, 24, 24), pg: 1 }]))).toEqual({ a: [0, 0, 24, 24], b: [0, 0, 24, 24] });
    const three = [it_('a', 0, 0, 24, 24), { ...it_('b', 0, 0, 24, 24), pg: 1 }, { ...it_('c', 0, 0, 24, 24), pg: 2 }];
    expect(removePage(three, 1)).toEqual([it_('a', 0, 0, 24, 24), { ...it_('c', 0, 0, 24, 24), pg: 1 }]);
  });

  it('a layout of yours is added as a new page after the last, with new panels that tile it', () => {
    const mine = [
      { k: 'ide' as const, x: 0, y: 0, w: 15, h: 17 },
      { k: 'terminal' as const, x: 0, y: 17, w: 15, h: 7 },
      { k: 'changes' as const, x: 15, y: 0, w: 9, h: 15 },
      { k: 'tests' as const, x: 15, y: 15, w: 9, h: 9 },
    ];
    expect(tiles(fromLayout(mine))).toBe(true);
    const r = addLayoutPage(FOUR, 1, mine)!;
    expect(r.page).toBe(1);
    expect(visible(r.items, 's1', 0)).toEqual(FOUR);
    const page = visible(r.items, 's1', 1);
    expect(page.map((p) => p.k)).toEqual(['ide', 'terminal', 'changes', 'tests']);
    expect(tiles(DEFAULT_BOARD)).toBe(true);
    expect(page.some((p) => FOUR.some((d) => d.id === p.id))).toBe(false);
    // made pages count: after them
    expect(addLayoutPage(FOUR, 3, mine)!.page).toBe(3);
    // at the most pages: none
    expect(addLayoutPage(FOUR, 9, mine)).toBeNull();
  });

  it('pages move (the ones between shift over, names with them) and copy (new panels, a terminal without its shell)', () => {
    const three = [it_('a', 0, 0, 24, 24), { ...it_('b', 0, 0, 24, 24), pg: 1 }, { ...it_('c', 0, 0, 24, 24), pg: 2 }];
    expect(movePage(three, 0, 2).map((p) => [p.id, p.pg ?? 0])).toEqual([['a', 2], ['b', 0], ['c', 1]]);
    expect(movePage(three, 2, 0).map((p) => [p.id, p.pg ?? 0])).toEqual([['a', 1], ['b', 2], ['c', 0]]);
    expect([0, 1, 2].map((p) => movedTo(p, 0, 2))).toEqual([2, 0, 1]);
    expect(moveName(['One', null, 'Three'], 0, 2)).toEqual([null, 'Three', 'One']);
    expect(moveName(['One'], 0, 2)).toEqual([null, null, 'One']);
    const withShell = [{ ...it_('t', 0, 0, 24, 24), k: 'terminal' as const, term: 'x1' }];
    const d = duplicatePage(withShell, 's1', 0, 1)!;
    expect(d.page).toBe(1);
    expect(visible(d.items, 's1', 1)).toEqual([expect.objectContaining({ k: 'terminal', pg: 1 })]);
    expect(visible(d.items, 's1', 1)[0].term).toBeUndefined();
    expect(visible(d.items, 's1', 1)[0].id).not.toBe('t');
  });

  it('a page kept as a layout leaves its explains out; page names follow a removed page', () => {
    const b = popExplain(FOUR, 's1', 'Release');
    const kept = asLayout(visible(b, 's1'));
    expect(kept.some((p) => p.k === 'explain')).toBe(false);
    expect(tiles(fromLayout(kept))).toBe(true);
    expect(namesWithout(['Coding', null, 'Shipping'], 1)).toEqual(['Coding', 'Shipping']);
    expect(namesWithout(undefined, 1)).toBeUndefined();
  });

  it("each session's own board; new ones start from the chosen layout, without another session's explains", () => {
    expect(template(undefined)).toBe(DEFAULT_BOARD);
    const chosen = popExplain(moveEdge(FOUR, 'agents', 'x', 18), 's1', 'Release');
    const t = template(chosen);
    expect(t.some((p) => p.k === 'explain')).toBe(false);
    expect(tiles(t)).toBe(true);
    expect(at(t).agents).toEqual([0, 0, 18, 16]);
    // a Terminal panel's shell stays with its session: a new one starts its own
    const withShell = FOUR.map((p) => (p.id === 'tasks' ? { ...p, k: 'terminal' as const, term: 'term-1' } : p));
    expect(normalize(withShell).find((p) => p.k === 'terminal')?.term).toBe('term-1');
    expect(template(withShell).find((p) => p.k === 'terminal')?.term).toBeUndefined();
    // tabs of shells: kept with the board, never carried to another session's
    const tabs = FOUR.map((p) => (p.id === 'tasks' ? { ...p, k: 'terminal' as const, terms: ['a', 'b', 7], term: 'b' } : p));
    expect(shellsOf(normalize(tabs).find((p) => p.k === 'terminal')!)).toEqual(['a', 'b']);
    expect(shellsOf(template(tabs).find((p) => p.k === 'terminal')!)).toEqual([]);
    expect(shellsOf({ ...withShell[3] })).toEqual(['term-1']);
    const boards = keepBoards({ gone: { items: [] }, s1: { items: FOUR } }, 's2', { items: t, page: 1 }, (id) => id !== 'gone');
    expect(Object.keys(boards)).toEqual(['s1', 's2']);
    expect(boards.s2.page).toBe(1);
  });
});

describe("the bar's strip of page tabs", () => {
  it('scrolls only as far as it takes to show a tab whole, clear of the fade', () => {
    // a 300-wide strip scrolled to 100: 100..400 shows
    expect(scrollToShow(100, 300, 150, 120, 18)).toBe(100);
    // cut on the right: brought in so its end clears the fade
    expect(scrollToShow(100, 300, 350, 120, 18)).toBe(188);
    // cut on the left: its start clears the fade, but never past the strip's start
    expect(scrollToShow(100, 300, 60, 120, 18)).toBe(42);
    expect(scrollToShow(100, 300, 0, 120, 18)).toBe(0);
  });

  it('a tab wider than the strip shows from its start', () => {
    expect(scrollToShow(0, 100, 200, 176, 18)).toBe(182);
  });
});

describe("a project's board", () => {
  it('starts with the crew and its Work queue under it, Needs you and the conversation, filling the grid', () => {
    const start = boardFor(undefined, 'project:p1', null);
    expect(start.map((p) => p.k)).toEqual(['members', 'work', 'loops', 'thread']);
    expect(tiles(start)).toBe(true);
    expect(start.every((p) => fitsBoard(p.k, 'project:p1'))).toBe(true);
    // a board the user saved keeps what it has (no Work panel added to it)
    const saved: BoardItem[] = [{ id: 'm', k: 'members', x: 0, y: 0, w: 24, h: 24 }];
    expect(boardFor(saved, 'project:p1', null).map((p) => p.k)).toEqual(['members']);
  });

  it('a saved board with a Team or Team map panel (kinds that are gone) loads without it, the rest filling the page', () => {
    for (const k of ['team', 'teammap']) {
      const saved = [
        { id: 'members', k: 'members', x: 0, y: 0, w: 9, h: 24 },
        { id: 'gone', k, x: 9, y: 0, w: 7, h: 24 },
        { id: 'thread', k: 'thread', x: 16, y: 0, w: 8, h: 24 },
      ];
      const read = boardFor(saved, 'project:p1', null);
      expect(read.map((p) => p.k)).toEqual(['members', 'thread']);
      expect(tiles(read)).toBe(true);
      // the same in the earlier columns layout
      const cols = boardFor([{ w: 1, panels: [{ id: 'members', k: 'members', h: 1 }, { id: 'gone', k, h: 1 }] }, { w: 1, panels: [{ id: 'gone2', k, h: 1 }] }], 'project:p1', null);
      expect(cols.map((p) => p.k)).toEqual(['members']);
      expect(tiles(cols)).toBe(true);
      // its own page: the page stays, empty, and the other pages keep their panels
      const paged = boardFor([{ id: 'members', k: 'members', x: 0, y: 0, w: 24, h: 24 }, { id: 'gone', k, x: 0, y: 0, w: 24, h: 24, pg: 1 }], 'project:p1', null);
      expect(paged.map((p) => p.k)).toEqual(['members']);
    }
    // a board that held nothing else starts over as a project's board (never a session's default panels)
    const only = [
      { id: 'a', k: 'team', x: 0, y: 0, w: 10, h: 24 },
      { id: 'b', k: 'teammap', x: 10, y: 0, w: 14, h: 24 },
    ];
    expect(boardFor(only, 'project:p1', null).map((p) => p.k)).toEqual(['members', 'work', 'loops', 'thread']);
    expect(boardFor([{ w: 1, panels: [{ id: 'a', k: 'team', h: 1 }] }], 'project:p1', null).map((p) => p.k)).toEqual(['members', 'work', 'loops', 'thread']);
  });
});

describe("Cora's board", () => {
  it('panels fit their board: session ones on sessions, Cora ones on Cora, some on both', () => {
    expect(fitsBoard('agents', 's1')).toBe(true);
    expect(fitsBoard('agents', CORA_BOARD)).toBe(false);
    expect(fitsBoard('worktrees', CORA_BOARD)).toBe(true);
    expect(fitsBoard('worktrees', 's1')).toBe(false);
    expect(fitsBoard('needs', CORA_BOARD) && fitsBoard('needs', 's1')).toBe(true);
    expect(fitsBoard('explain', CORA_BOARD)).toBe(false);
  });

  it('starts with Sessions, Worktrees and Needs you; a saved one keeps only what fits', () => {
    expect(boardFor(undefined, CORA_BOARD, null).map((p) => p.k)).toEqual(['wall', 'worktrees', 'needs']);
    const saved: BoardItem[] = [{ id: 'w', k: 'wall', x: 0, y: 0, w: 12, h: 12 }, { id: 'a', k: 'agents', x: 12, y: 0, w: 12, h: 12 }];
    expect(boardFor(saved, CORA_BOARD, null).map((p) => p.k)).toEqual(['wall']);
    expect(boardFor([{ id: 'a', k: 'agents', x: 0, y: 0, w: 12, h: 12 }], CORA_BOARD, null).map((p) => p.k)).toEqual(['wall', 'worktrees', 'needs']);
    expect(boardFor(undefined, 's1', null)).toEqual(template(null));
  });

  it("is kept when sessions' boards come and go", () => {
    const boards = keepBoards({ [CORA_BOARD]: { items: CORA_LAYOUT }, s1: { items: FOUR } }, 's2', { items: FOUR }, (id) => id === 's1');
    expect(Object.keys(boards)).toEqual([CORA_BOARD, 's1', 's2']);
    expect(Object.keys(keepBoards(boards, CORA_BOARD, { items: CORA_LAYOUT, page: 0 }, () => false))).toEqual([CORA_BOARD]);
  });
});

describe('a page whose panels are all of a kind that is gone', () => {
  const p = (id: string, k: string, pg: number) => ({ id, k, x: 0, y: 0, w: 24, h: 24, ...(pg ? { pg } : {}) }) as unknown as BoardItem;
  it('is dropped; the pages after it move up, with their names and the page showing', () => {
    const b = withoutGonePages({ items: [p('agents', 'agents', 0), p('team', 'teammap', 1), p('explains', 'explains', 2)], pages: 3, page: 2, names: ['Work', 'Team', 'Docs'] })!;
    expect(b.items.map((x) => [x.id, x.pg ?? 0])).toEqual([['agents', 0], ['explains', 1]]);
    expect([b.pages, b.page, b.names]).toEqual([2, 1, ['Work', 'Docs']]);
  });
  it('leaves a page you left empty, a page with one panel still known, and a board with nothing known', () => {
    const empty = { items: [p('agents', 'agents', 0), p('explains', 'explains', 2)], pages: 3, page: 1 };
    expect(withoutGonePages(empty)).toBe(empty);
    const mixed = { items: [p('agents', 'agents', 0), p('team', 'teammap', 1), p('explains', 'explains', 1)], pages: 2, page: 1 };
    expect(withoutGonePages(mixed)).toBe(mixed);
    const none = { items: [p('team', 'teammap', 0)], pages: 1, page: 0 };
    expect(withoutGonePages(none)).toBe(none);
    expect(withoutGonePages(undefined)).toBeUndefined();
  });
});

describe('the Spotlight is not a panel any more', () => {
  const raw = (k: string, x: number, y: number, w: number, h: number, pg = 0) => ({ id: `${k}${pg}`, k, x, y, w, h, ...(pg ? { pg } : {}) });
  it('a saved board that held one loses it, its place going to its neighbours', () => {
    const items = normalize([raw('spotlight', 0, 0, 14, 24), raw('touching', 14, 0, 10, 12), raw('tasks', 14, 12, 10, 12)]);
    expect(items.map((p) => p.k).sort()).toEqual(['tasks', 'touching']);
    expect(tiles(items)).toBe(true);
  });
  it('a board that was the Spotlight alone starts as a new one does', () => {
    expect(normalize([raw('spotlight', 0, 0, 24, 24)])).toBe(DEFAULT_BOARD);
    expect(DEFAULT_BOARD.some((p) => (p.k as string) === 'spotlight')).toBe(false);
  });
  it('other pages keep their panels', () => {
    const items = normalize([raw('spotlight', 0, 0, 24, 24), raw('journal', 0, 0, 12, 24, 1), raw('spotlight', 12, 0, 12, 24, 1)]);
    expect(items.map((p) => [p.k, p.pg ?? 0])).toEqual([['journal', 1]]);
    expect(items[0]).toMatchObject({ x: 0, y: 0, w: COLS, h: ROWS });
  });
});

describe('panels that are gone', () => {
  const raw = (k: string, x: number, y: number, w: number, h: number) => ({ id: k, k, x, y, w, h });
  it('leave a saved board, their places going to their neighbours', () => {
    const items = normalize([raw('agents', 0, 0, 12, 24), raw('goal', 12, 0, 12, 8), raw('recap', 12, 8, 12, 8), raw('sessions', 12, 16, 6, 8), raw('videos', 18, 16, 6, 8)]);
    expect(items.map((p) => p.k)).toEqual(['agents']);
    expect(items[0]).toMatchObject({ x: 0, y: 0, w: COLS, h: ROWS });
  });
  it('a Context panel becomes Usage, unless the page has Usage already', () => {
    const one = normalize([raw('agents', 0, 0, 12, 24), raw('context', 12, 0, 12, 24)]);
    expect(one.map((p) => p.k)).toEqual(['agents', 'usage']);
    expect(one[1]).toMatchObject({ x: 12, w: 12, h: ROWS });
    const both = normalize([raw('usage', 0, 0, 12, 24), raw('context', 12, 0, 12, 24)]);
    expect(both.map((p) => p.k)).toEqual(['usage']);
    expect(tiles(both)).toBe(true);
  });
  it('are not offered on any board', () => {
    for (const k of ['goal', 'recap', 'videos', 'sessions', 'context', 'constellation', 'activity', 'spotlight']) expect(k in PANELS).toBe(false);
  });
});

describe('what the review of the Spotlight move found', () => {
  const p = (id: string, k: string, pg = 0) => ({ id, k, x: 0, y: 0, w: 24, h: 24, ...(pg ? { pg } : {}) }) as unknown as BoardItem;
  it('saved layouts lose panels of kinds that are gone; one left with nothing is not offered', () => {
    const out = savedLayouts([
      { id: 'a', name: 'Mine', items: [p('s', 'spotlight'), p('t', 'tests'), p('c', 'context')] },
      { id: 'b', name: 'Old', items: [p('s', 'spotlight'), p('g', 'goal')] },
      { id: 'c', name: 'Both', items: [p('u', 'usage'), p('c', 'context')] },
      { nonsense: true },
    ]);
    expect(out.map((l) => [l.name, l.items.map((x) => x.k)])).toEqual([['Mine', ['tests', 'usage']], ['Both', ['usage']]]);
    expect(savedLayouts(undefined)).toEqual([]);
  });
  it('a page holding only a Context panel stays (it becomes Usage)', () => {
    const b = { items: [p('a', 'agents'), p('c', 'context', 1)], pages: 2, page: 1 };
    expect(withoutGonePages(b)).toBe(b);
    expect(normalize(b.items).map((x) => [x.k, x.pg ?? 0])).toEqual([['agents', 0], ['usage', 1]]);
  });
  it('several pages with nothing known on any: one page, the first', () => {
    const b = withoutGonePages({ items: [p('s', 'spotlight'), p('r', 'recap', 1)], pages: 2, page: 1, names: ['A', 'B'] })!;
    expect([b.pages, b.page, b.names]).toEqual([1, 0, undefined]);
  });
  it("a session's board left with nothing starts from your template, as a new session's does", () => {
    const mine = [{ id: 'tests', k: 'tests', x: 0, y: 0, w: 24, h: 24 }];
    expect(boardFor([p('s', 'spotlight')], 's1', mine).map((x) => x.k)).toEqual(['tests']);
    expect(boardFor([p('s', 'spotlight')], 's1', undefined)).toBe(DEFAULT_BOARD);
  });
});

describe('a project that does not coordinate', () => {
  it('is not offered coordination panels, and starts without them; a session board and a coordinating project are as before', () => {
    for (const k of COORDINATION_PANELS) {
      expect(offeredOn(k, 'project:p1', false)).toBe(false);
      expect(offeredOn(k, 'project:p1', true)).toBe(true);
    }
    expect(offeredOn('members', 'project:p1', false)).toBe(true);
    expect(offeredOn('changes', 'project:p1', false)).toBe(true);
    expect(offeredOn('changes', 's1', false)).toBe(true);
    const quiet = boardFor(undefined, 'project:p1', null, false).map((p) => p.k);
    expect(quiet).toEqual(['members', 'repos']);
    expect(boardFor(undefined, 'project:p1', null).map((p) => p.k)).toContain('thread');
    // panels it already has stay
    expect(boardFor([{ w: 1, panels: [{ id: 'thread', k: 'thread', h: 1 }] }], 'project:p1', null, false).map((p) => p.k)).toEqual(['thread']);
  });
});
