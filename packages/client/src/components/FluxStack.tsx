import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useBrain, sessionEvents } from '../state/store';
import { FIT_EDGE, FLUX_CAP, fluxPages, pack, titleKey } from '../lib/flux';
import { Viewer, type Explain } from './Viewer';
import { FluxWaves } from './FluxWaves';
import { sessionColor } from '../lib/format';

/**
 * A session's Flux: the pages it has drawn there. A page that needs the whole space has it, as one page always did (a
 * dashboard, a web page, an app: anything). Small pages are cards on a canvas: each is the size of what is on it,
 * whatever the window, and is placed by what is already there (after the others: beside them when there is room, under
 * them when there is not). When the cards take more room than the window shows, the canvas is moved about by dragging
 * its grid (or the wheel), and a small map shows where you are. The same title drawn again changes its card in place.
 * The one you are on (the newest, or the one you last pressed) is where the keys, the session's pointing and your
 * asking go. Each can be closed; past twelve, the oldest is off the Flux (all of them stay in Explains).
 */
export function FluxStack({ p }: { p: Explain }) {
  const wide = useBrain((s) => s.viewerWide);
  if (p.pinned || wide) return <Viewer p={p} />;
  return <Stack key={p.sessionId} p={p} />;
}

/** How long a card that leaves takes to fade (surface.css has the same). */
const FADE = 200;

type Size = { w: number; h: number };
type Sat = { id: string; size: Size | false };
/** How each session's pages sat when you were last on its Flux: coming back, they are in their places at once. */
const satThen = new Map<string, Record<string, Sat>>();

function Stack({ p }: { p: Explain }) {
  const sid = p.sessionId;
  const version = useBrain((s) => s.versions[sid]);
  const cleared = useBrain((s) => s.pageCleared[sid] ?? 0);
  const closed = useBrain((s) => s.pageClosed[sid]);
  const mineKey = titleKey(p.title);
  const colour = useBrain((s) => (s.sessions[sid] ? sessionColor(s.sessions[sid]) : undefined));
  const others = useMemo(
    () => fluxPages(sessionEvents(sid), cleared, closed, FLUX_CAP + 1).filter((x) => titleKey(x.title) !== mineKey).slice(0, FLUX_CAP - 1),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sid, version, cleared, closed, mineKey],
  );

  // the window onto it
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => setRoom((r) => (r.w === el.offsetWidth && r.h === el.offsetHeight ? r : { w: el.offsetWidth, h: el.offsetHeight }));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // how each page sits, as its own view measured it (for the version it measured)
  const [sat, setSat] = useState<Record<string, Sat>>(() => {
    const then = satThen.get(sid) ?? {};
    // (only for the very version it was measured for)
    return Object.fromEntries([p, ...others].flatMap((x) => (then[titleKey(x.title)]?.id === x.toolUseId ? [[titleKey(x.title), then[titleKey(x.title)]]] : [])));
  });
  useEffect(() => void satThen.set(sid, sat), [sid, sat]);
  const say = useCallback((k: string, id: string, size: Size | false | null) => {
    setSat((was) => {
      if (size == null) return was;
      const o = was[k];
      const same = o && o.id === id && (o.size === false ? size === false : size !== false && o.size.w === size.w && o.size.h === size.h);
      return same ? was : { ...was, [k]: { id, size } };
    });
  }, []);
  // (a card whose new version is not measured yet is still that card; one that took the whole space is measured again)
  const sits = (x: Explain): Size | false | null => {
    const s = sat[titleKey(x.title)];
    return !s ? null : s.id === x.toolUseId ? s.size : s.size ? s.size : null;
  };

  // each page keeps its own view while it is here (a view that moved would load again). A page that took the whole
  // space hands its view to the one that replaces it, so what the two share moves across, as it always has
  const slots = useRef<{ of: Map<string, number>; n: number; last: string }>({ of: new Map(), n: 0, last: '' });
  const sl = slots.current;
  // (in the order they were drawn: a new one goes after what is there, which stays where it is)
  if (!sl.last) for (const o of [...others].reverse()) if (!sl.of.has(titleKey(o.title))) sl.of.set(titleKey(o.title), ++sl.n);
  if (!sl.of.has(mineKey)) {
    const before = sl.last && sl.last !== mineKey ? sat[sl.last] : undefined;
    const from = sl.last && sl.last !== mineKey && sl.of.has(sl.last) && !before?.size ? sl.last : '';
    if (from) (sl.of.set(mineKey, sl.of.get(from)!), sl.of.delete(from));
    else sl.of.set(mineKey, ++sl.n);
  }
  sl.last = mineKey;
  for (const o of others) if (!sl.of.has(titleKey(o.title))) sl.of.set(titleKey(o.title), ++sl.n);

  const mine = sits(p);
  // (while the page you are on is not measured yet, things stay as they were)
  const was = useRef<boolean>(false);
  const cards = mine != null ? !!mine : was.current;
  if (mine != null) was.current = !!mine;
  const shown = others.filter((o) => sits(o) !== false);
  // a card that has gone (closed, or the oldest past the cap) fades where it is; only then do the others close the gap
  const [, tick] = useState(0);
  const gone = useRef({ last: new Map<string, Explain>(), going: new Map<string, Explain>() });
  const here = new Set([p, ...others].map((x) => titleKey(x.title)));
  const { last, going } = gone.current;
  for (const [key, x] of last) if (cards && !here.has(key) && !going.has(key)) going.set(key, x);
  for (const key of [...going.keys()]) if (!cards || here.has(key)) going.delete(key);
  gone.current.last = new Map(cards ? [p, ...shown].filter((x) => sits(x)).map((x) => [titleKey(x.title), x]) : []);
  const leaving = [...going.keys()].join('|');
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(() => {
      // (drawn again later, it is a new card: after the others)
      for (const key of gone.current.going.keys()) sl.of.delete(key);
      gone.current.going.clear();
      tick((n) => n + 1);
    }, FADE);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving]);
  const all = [p, ...shown, ...going.values()].sort((a, b) => sl.of.get(titleKey(a.title))! - sl.of.get(titleKey(b.title))!);

  // where the cards are: placed in turn, by the room there is
  const placed = all.filter((x) => sits(x));
  const lay = pack(placed.map((x) => sits(x) as Size), Math.max(200, room.w - 2 * FIT_EDGE));
  // (a card that only just fits the window gives up some of its margin before the canvas has to be moved for it)
  const edge = lay.w + 2 * FIT_EDGE <= room.w || lay.w + 16 > room.w ? FIT_EDGE : 8;
  const ox = Math.max(edge, Math.round((room.w - lay.w) / 2));
  // in the middle of the window, spreading outward as more come; from the top once they are taller than it
  const oy = Math.max(FIT_EDGE, Math.round((room.h - lay.h) / 2));
  const spot = new Map(placed.map((x, i) => [titleKey(x.title), { x: ox + lay.at[i].x, y: oy + lay.at[i].y }]));
  // the canvas, and how far it can be moved
  const total = { w: Math.max(room.w, ox + lay.w + edge), h: Math.max(room.h, oy + lay.h + FIT_EDGE) };
  const max = { x: total.w - room.w, y: total.h - room.h };
  const [panAt, setPan] = useState({ x: 0, y: 0 });
  const pan = cards ? { x: Math.min(max.x, Math.max(0, panAt.x)), y: Math.min(max.y, Math.max(0, panAt.y)) } : { x: 0, y: 0 };
  const roams = cards && (max.x > 0 || max.y > 0);
  const live = useRef({ pan, max, total, room });
  live.current = { pan, max, total, room };
  const moveTo = (x: number, y: number) => setPan({ x: Math.min(live.current.max.x, Math.max(0, x)), y: Math.min(live.current.max.y, Math.max(0, y)) });

  // a card that has just come is brought into view
  const had = useRef(new Set<string>());
  useEffect(() => {
    const now = new Set(spot.keys());
    for (const k of now) {
      if (had.current.has(k) || !had.current.size) continue;
      const at = spot.get(k)!;
      const s = sat[k]?.size;
      if (!s) continue;
      const { pan: pn, room: rm } = live.current;
      const x = at.x < pn.x ? at.x - FIT_EDGE : at.x + s.w > pn.x + rm.w ? at.x + s.w + FIT_EDGE - rm.w : pn.x;
      const y = at.y < pn.y ? at.y - FIT_EDGE : at.y + s.h > pn.y + rm.h ? Math.min(at.y - FIT_EDGE, at.y + s.h + FIT_EDGE - rm.h) : pn.y;
      moveTo(x, y);
    }
    had.current = now;
  });

  // moved by its grid (not by a card: what is on a card is the card's), and by the wheel
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const [grab, setGrab] = useState(false);
  const down = (e: React.PointerEvent) => {
    if (!roams || e.button !== 0 || (e.target as HTMLElement).closest('.viewer, .fx-map')) return;
    drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setGrab(true);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (d) moveTo(d.px - (e.clientX - d.x), d.py - (e.clientY - d.y));
  };
  const up = () => ((drag.current = null), setGrab(false));
  const wheel = (e: React.WheelEvent) => {
    if (roams) moveTo(pan.x + (e.shiftKey ? e.deltaY : e.deltaX), pan.y + (e.shiftKey ? 0 : e.deltaY));
  };

  // the map: the whole canvas small, its cards, and the part you see
  const MAP = 132;
  const k = Math.min(MAP / total.w, 96 / total.h);
  const mapTo = (e: React.PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    moveTo((e.clientX - r.left) / k - room.w / 2, (e.clientY - r.top) / k - room.h / 2);
  };

  const st = useBrain.getState;
  const close = (x: Explain) => {
    st().closePage(sid, x.title);
    if (titleKey(x.title) !== mineKey) return;
    // the one you were on: the next card is, or the Flux is clear
    const next = shown.find((o) => sits(o));
    if (next) st().setViewer(stripTs(next));
    else st().clearPage(sid);
  };

  return (
    <div
      className={`fx-stack${cards ? ' cards' : ''}${roams ? ' roams' : ''}${grab ? ' grab' : ''}`}
      ref={box}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onWheel={wheel}
    >
      {/* its water, behind the cards: it parts around them and answers when one comes or changes */}
      {cards ? <FluxWaves colour={colour} cards={placed.filter((x) => !going.has(titleKey(x.title))).map((x) => { const key = titleKey(x.title); const at = spot.get(key)!; const s = sits(x) as Size; return { k: key, id: x.toolUseId, x: at.x - pan.x, y: at.y - pan.y, w: s.w, h: s.h }; })} /> : null}
      <div className={`fx-canvas${grab ? ' grab' : ''}`} style={cards ? { transform: `translate(${-pan.x}px, ${-pan.y}px)` } : undefined}>
        {all.map((x) => {
          const key = titleKey(x.title);
          const me = key === mineKey;
          const s = sits(x);
          // out of sight: behind a page that has the whole space, or not measured yet
          const off = me ? mine == null && cards : !cards || !s;
          return (
            <Viewer
              key={sl.of.get(key)}
              p={me ? p : stripTs(x)}
              stack={{
                room,
                active: me,
                off,
                leaving: going.has(key),
                canClose: cards || shown.some((o) => sits(o)),
                at: cards ? spot.get(key) : undefined,
                was: s || undefined,
                onSize: (size) => say(key, x.toolUseId, size),
                onPick: () => !me && st().setViewer(stripTs(x)),
                onClose: () => close(x),
              }}
            />
          );
        })}
      </div>
      {roams ? (
        <div
          className="fx-map"
          style={{ width: Math.round(total.w * k), height: Math.round(total.h * k) }}
          title="The whole Flux: press or drag to go there"
          onPointerDown={(e) => ((e.currentTarget as HTMLElement).setPointerCapture(e.pointerId), mapTo(e))}
          onPointerMove={(e) => e.buttons === 1 && mapTo(e)}
        >
          {placed.map((x) => {
            const key = titleKey(x.title);
            const at = spot.get(key)!;
            const s = sits(x) as Size;
            return <i key={key} className={key === mineKey ? 'on' : ''} style={{ left: at.x * k, top: at.y * k, width: Math.max(3, s.w * k), height: Math.max(3, s.h * k) }} />;
          })}
          <b style={{ left: pan.x * k, top: pan.y * k, width: room.w * k, height: room.h * k }} />
        </div>
      ) : null}
    </div>
  );
}

const stripTs = (x: Explain & { ts?: number }): Explain => {
  const { ts: _ts, ...page } = x;
  return page;
};
