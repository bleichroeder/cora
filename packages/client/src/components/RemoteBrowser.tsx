import { useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import type { ServerMsg } from '@cora/shared';
import { Icon } from './Icon';
import './remoteBrowser.css';

/**
 * A session's browser on your other devices: its tabs'
 * pages render on your PC (out of sight, with its browser's logins) and show here live; taps, scrolls and keys go back.
 */
type RTab = Extract<ServerMsg, { t: 'rbrowse' }>['tabs'][number];
export const useRBrowse = create<{ available: boolean; tabs: RTab[]; active: Record<string, string> }>(() => ({ available: false, tabs: [], active: {} }));
export const applyRBrowse = (m: Extract<ServerMsg, { t: 'rbrowse' }>) => useRBrowse.setState({ available: m.available, tabs: m.tabs });

const post = (url: string, body: unknown = {}) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json().catch(() => ({})));
/** A page for a session, in its remote browser (and on show there). */
export async function openRemote(sessionId: string, url: string): Promise<void> {
  const j = (await post('/api/browse/open', { sessionId, url })) as { tab?: RTab };
  if (j.tab) useRBrowse.setState((s) => ({ active: { ...s.active, [sessionId]: j.tab!.id } }));
}
/** A glide keeps this much of its speed each 16 ms, and ends under this many pixels a millisecond. */
const GLIDE_KEEP = 0.95;
const GLIDE_STOP = 0.02;

/** Is a point on one of the page's fields (with a finger's margin)? */
export const onAField = (rects: number[][], x: number, y: number, slop = 8): boolean => rects.some(([l, t, w, h]) => x >= l - slop && x <= l + w + slop && y >= t - slop && y <= t + h + slop);

const withScheme = (s: string) => {
  const t = s.trim();
  if (!t) return '';
  if (/^https?:\/\//i.test(t)) return t;
  return /^[\w-]+(\.[\w-]+)+(:\d+)?(\/|$)/.test(t) ? `https://${t}` : `https://www.google.com/search?q=${encodeURIComponent(t)}`;
};

export function RemoteBrowserView({ sessionId }: { sessionId: string }) {
  const all = useRBrowse((s) => s.tabs);
  const available = useRBrowse((s) => s.available);
  const activeId = useRBrowse((s) => s.active[sessionId]);
  const tabs = useMemo(() => all.filter((t) => t.sessionId === sessionId), [all, sessionId]);
  // '' : a new tab (the address bar, nothing open yet)
  const tab = activeId === '' ? undefined : (tabs.find((t) => t.id === activeId) ?? tabs.at(-1));
  const [addr, setAddr] = useState('');
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) setAddr(tab?.url ?? '');
  }, [tab?.url, editing]);
  const go = () => {
    const url = withScheme(addr);
    setEditing(false);
    if (!url) return;
    if (tab) sockRef.current?.send(JSON.stringify({ t: 'go', url }));
    else void openRemote(sessionId, url);
  };
  // the page: its picture, and what you do to it
  const sockRef = useRef<WebSocket | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const kb = useRef<HTMLTextAreaElement>(null);
  const [frame, setFrame] = useState<{ src: string; w: number; h: number } | null>(null);
  // a field on the page has the focus: this screen's keyboard is for it
  const [editable, setEditable] = useState(false);
  // you asked for the keyboard yourself (its button): shown whatever the page says
  const [forced, setForced] = useState(false);
  // the link dropped (this device slept, the network changed): made again
  const [again, setAgain] = useState(0);
  // what the PC said is under the finger that just came down: a field, or not
  const probe = useRef<{ on: boolean; at: number }>({ on: false, at: 0 });
  // where the page's fields are (the PC says, ahead of any tap), and the tap a click is about to end
  const fields = useRef<number[][]>([]);
  const tap = useRef<{ x: number; y: number; touch: boolean; at: number } | null>(null);
  useEffect(() => {
    setFrame(null);
    fields.current = [];
    setEditable(false);
    setForced(false);
  }, [tab?.id]);
  useEffect(() => {
    if (!tab || !available) return;
    let over = false;
    let url: string | null = null;
    const sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/browse/${tab.id}`);
    sock.binaryType = 'arraybuffer';
    sockRef.current = sock;
    const size = () => {
      const r = box.current?.getBoundingClientRect();
      if (r && sock.readyState === 1) sock.send(JSON.stringify({ t: 'size', w: Math.round(r.width), h: Math.round(r.height) }));
    };
    sock.onopen = size;
    sock.onmessage = (m) => {
      // a picture: the page's size (two numbers), then the JPEG. Said to be here at once, so the PC sends the next
      if (m.data instanceof ArrayBuffer) {
        if (m.data.byteLength < 5) return;
        const v = new DataView(m.data);
        const next = URL.createObjectURL(new Blob([m.data.slice(4)], { type: 'image/jpeg' }));
        const old = url;
        url = next;
        setFrame({ src: next, w: v.getUint16(0), h: v.getUint16(2) });
        if (old) setTimeout(() => URL.revokeObjectURL(old), 1000);
        if (sock.readyState === 1) sock.send('{"t":"ack"}');
        return;
      }
      try {
        const j = JSON.parse(String(m.data)) as { t: string; data?: string; w?: number; h?: number; on?: boolean; rects?: number[][] };
        if (j.t === 'frame' && j.data) setFrame({ src: `data:image/jpeg;base64,${j.data}`, w: j.w ?? 0, h: j.h ?? 0 });
        else if (j.t === 'editable') setEditable(!!j.on);
        else if (j.t === 'probe') probe.current = { on: !!j.on, at: Date.now() };
        else if (j.t === 'fields' && Array.isArray(j.rects)) fields.current = j.rects;
      } catch {
        /* not ours */
      }
    };
    sock.onclose = () => {
      if (!over) setTimeout(() => !over && setAgain((n) => n + 1), 1000);
    };
    // back on this screen after it slept: a dead link is found at once, not at its next message
    const woke = () => document.visibilityState === 'visible' && sock.readyState > 1 && !over && setAgain((n) => n + 1);
    document.addEventListener('visibilitychange', woke);
    const ro = new ResizeObserver(size);
    if (box.current) ro.observe(box.current);
    return () => {
      over = true;
      document.removeEventListener('visibilitychange', woke);
      ro.disconnect();
      sock.close();
      if (sockRef.current === sock) sockRef.current = null;
      if (url) URL.revokeObjectURL(url);
    };
  }, [tab?.id, available, again]);
  const send = (ev: Record<string, unknown>) => sockRef.current?.readyState === 1 && sockRef.current.send(JSON.stringify({ t: 'input', ev }));
  const nav = (action: string) => sockRef.current?.readyState === 1 && sockRef.current.send(JSON.stringify({ t: 'nav', action }));
  /** a point on the picture, as the page's own (the page is as large as its size says, however dense its picture) */
  const at = (cx: number, cy: number) => {
    const r = box.current!.getBoundingClientRect();
    const sx = frame?.w ? frame.w / r.width : 1;
    const sy = frame?.h ? frame.h / r.height : 1;
    return { x: (cx - r.left) * sx, y: (cy - r.top) * sy };
  };
  const drag = useRef<{ x: number; y: number; lx: number; ly: number; lt: number; vx: number; vy: number; moved: boolean; touch: boolean } | null>(null);
  const lastMove = useRef(0);
  const mods = (e: React.KeyboardEvent | React.PointerEvent) => [e.shiftKey && 'shift', e.ctrlKey && 'control', e.altKey && 'alt', e.metaKey && 'meta'].filter(Boolean);
  // scrolling: what a finger moved since the last frame goes as one message; let go, it glides to a stop
  const scroll = useRef<{ x: number; y: number; dx: number; dy: number; raf: number; glide: number }>({ x: 0, y: 0, dx: 0, dy: 0, raf: 0, glide: 0 });
  const flushScroll = () => {
    const s = scroll.current;
    s.raf = 0;
    if (s.dx || s.dy) send({ type: 'wheel', x: s.x, y: s.y, dx: s.dx, dy: s.dy });
    s.dx = s.dy = 0;
  };
  const scrollBy = (p: { x: number; y: number }, dx: number, dy: number) => {
    const s = scroll.current;
    s.x = p.x;
    s.y = p.y;
    s.dx += dx;
    s.dy += dy;
    s.raf ||= requestAnimationFrame(flushScroll);
  };
  const stopGlide = () => {
    cancelAnimationFrame(scroll.current.glide);
    scroll.current.glide = 0;
  };
  const glide = (p: { x: number; y: number }, vx: number, vy: number) => {
    stopGlide();
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(40, now - last);
      last = now;
      // each 16 ms it keeps 95% of its speed
      const k = Math.pow(GLIDE_KEEP, dt / 16);
      vx *= k;
      vy *= k;
      if (Math.abs(vx) < GLIDE_STOP && Math.abs(vy) < GLIDE_STOP) return void (scroll.current.glide = 0);
      scrollBy(p, -vx * dt, -vy * dt);
      scroll.current.glide = requestAnimationFrame(step);
    };
    scroll.current.glide = requestAnimationFrame(step);
  };
  useEffect(() => () => (stopGlide(), cancelAnimationFrame(scroll.current.raf)), []);
  // this screen's keyboard: up while a field on the page has the focus (or you asked for it), down otherwise
  const typing = editable || forced;
  useEffect(() => {
    const el = kb.current;
    if (!el) return;
    if (!typing && document.activeElement === el) el.blur();
  }, [typing]);
  // the keyboard covers the bottom of the screen: the page ends where the keyboard begins (the PC's page is resized to
  // what is left, and brings the field into view)
  const root = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<number | null>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const on = () => {
      const top = root.current?.getBoundingClientRect().top ?? 0;
      const covered = window.innerHeight - vv.height - vv.offsetTop > 80;
      setFit(covered ? Math.max(160, vv.height + vv.offsetTop - top) : null);
    };
    vv.addEventListener('resize', on);
    vv.addEventListener('scroll', on);
    return () => (vv.removeEventListener('resize', on), vv.removeEventListener('scroll', on));
  }, []);

  return (
    <div className="rb" ref={root} style={fit ? { height: fit, maxHeight: fit } : undefined}>
      <div className="rb-tabs">
        {tabs.map((t) => (
          <span key={t.id} className={`rb-tab${t.id === tab?.id ? ' on' : ''}`} onClick={() => useRBrowse.setState((s) => ({ active: { ...s.active, [sessionId]: t.id } }))} title={t.url}>
            {t.loading ? <i className="rb-spin" /> : null}
            <span>{t.title}</span>
            <button aria-label="Close tab" onClick={(e) => (e.stopPropagation(), void post(`/api/browse/${t.id}/close`))}>
              <Icon name="X" size={12} />
            </button>
          </span>
        ))}
        <button className="rb-ib" title="New tab" aria-label="New tab" onClick={() => (setAddr(''), setEditing(true), useRBrowse.setState((s) => ({ active: { ...s.active, [sessionId]: '' } })))}>
          <Icon name="Plus" size={15} />
        </button>
      </div>
      <div className="rb-bar">
        <button className="rb-ib" disabled={!tab?.canBack} onClick={() => nav('back')} aria-label="Back">
          <Icon name="ArrowLeft" size={16} />
        </button>
        <button className="rb-ib" disabled={!tab?.canForward} onClick={() => nav('forward')} aria-label="Forward">
          <Icon name="ArrowRight" size={16} />
        </button>
        <button className="rb-ib" disabled={!tab} onClick={() => nav(tab?.loading ? 'stop' : 'reload')} aria-label="Reload">
          <Icon name={tab?.loading ? 'X' : 'RotateCw'} size={15} />
        </button>
        <input value={addr} placeholder="An address, or words to search" onFocus={() => setEditing(true)} onBlur={() => setEditing(false)} onChange={(e) => setAddr(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && go()} autoCapitalize="off" autoCorrect="off" spellCheck={false} inputMode="url" />
        <button
          className={`rb-ib rb-kbb${typing ? ' on' : ''}`}
          disabled={!tab}
          aria-pressed={typing}
          aria-label={typing ? 'Hide the keyboard' : 'Show the keyboard'}
          title={typing ? 'Hide the keyboard' : 'Type into the page'}
          onClick={() => {
            const el = kb.current;
            if (!el) return;
            if (typing) return void (setForced(false), setEditable(false), el.blur());
            // asked for by hand: the field takes text mode and the focus now, inside this tap
            el.inputMode = 'text';
            setForced(true);
            el.focus({ preventScroll: true });
          }}
        >
          <Icon name="Keyboard" size={16} />
        </button>
        <button className="rb-ib" disabled={!tab} title="Open this page on this device (its own logins)" aria-label="Open this page on this device" onClick={() => tab && window.open(tab.url, '_blank', 'noopener')}>
          <Icon name="ExternalLink" size={15} />
        </button>
      </div>
      <div
        className="rb-page"
        ref={box}
        onPointerDown={(e) => {
          stopGlide();
          drag.current = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, lt: e.timeStamp, vx: 0, vy: 0, moved: false, touch: e.pointerType !== 'mouse' };
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          // a finger: is it on a field? Asked now, so the answer is here when it lifts
          if (e.pointerType !== 'mouse') (probe.current = { on: false, at: 0 }), send({ type: 'probe', ...at(e.clientX, e.clientY) });
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (d?.touch) {
            // a finger dragging: the page scrolls with it
            const dx = e.clientX - d.lx;
            const dy = e.clientY - d.ly;
            if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 8) d.moved = true;
            if (d.moved && (dx || dy)) {
              scrollBy(at(e.clientX, e.clientY), -dx, -dy);
              const dt = Math.max(1, e.timeStamp - d.lt);
              // its speed, smoothed over the last few moves
              d.vx = d.vx * 0.6 + (dx / dt) * 0.4;
              d.vy = d.vy * 0.6 + (dy / dt) * 0.4;
            }
            d.lx = e.clientX;
            d.ly = e.clientY;
            d.lt = e.timeStamp;
          } else if (Date.now() - lastMove.current > 80) {
            // the trackpad's pointer: hovers on the page
            lastMove.current = Date.now();
            send({ type: 'move', ...at(e.clientX, e.clientY) });
          }
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          drag.current = null;
          if (!d) return;
          if (d.moved) {
            // let go while moving: it glides on (a finger that stopped first leaves it where it is)
            if (d.touch && e.timeStamp - d.lt < 60 && Math.abs(d.vx) + Math.abs(d.vy) > 0.15) glide(at(e.clientX, e.clientY), d.vx, d.vy);
            return;
          }
          const p = at(e.clientX, e.clientY);
          send({ type: 'tap', ...p });
          tap.current = { ...p, touch: d.touch, at: Date.now() };
        }}
        onClick={() => {
          // keys go to the hidden field. It takes the focus here, in the click your tap ends with (the one moment a
          // phone brings up a keyboard for it): with a keyboard if the tap is on one of the page's fields, without
          // if not
          const t = tap.current;
          const el = kb.current;
          tap.current = null;
          if (!t || !el || Date.now() - t.at > 700) return;
          const onField = onAField(fields.current, t.x, t.y) || (probe.current.on && Date.now() - probe.current.at < 1500);
          if (onField) (el.inputMode = 'text'), setEditable(true);
          else if (t.touch && !forced) el.inputMode = 'none';
          el.focus({ preventScroll: true });
        }}
        onPointerCancel={() => (drag.current = null)}
        onWheel={(e) => send({ type: 'wheel', ...at(e.clientX, e.clientY), dx: e.deltaX, dy: e.deltaY })}
      >
        <textarea
          ref={kb}
          className="rb-kb"
          aria-label="Type into the page"
          inputMode={typing ? 'text' : 'none'}
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          rows={1}
          onBlur={() => setForced(false)}
          onKeyDown={(e) => {
            if (e.key === 'Meta' || e.key === 'Control' || e.key === 'Shift' || e.key === 'Alt' || e.nativeEvent.isComposing) return;
            const cmd = e.ctrlKey || e.metaKey;
            // paste stays this device's own (its text arrives as input, below)
            if (cmd && e.key.toLowerCase() === 'v') return;
            // a letter with nothing held: it arrives as input, with whatever the keyboard made of it
            if (e.key.length === 1 && !cmd && !e.altKey) return;
            if (e.key === 'Unidentified' || e.key === 'Process') return;
            e.preventDefault();
            // the Mac's command key is this page's control key
            send({ type: 'key', key: e.key, mods: mods(e).map((m) => (m === 'meta' ? 'control' : m)) });
          }}
          onInput={(e) => {
            const el = e.currentTarget;
            if ((e.nativeEvent as InputEvent).isComposing) return;
            if (el.value) send({ type: 'text', text: el.value });
            el.value = '';
          }}
          onCompositionEnd={(e) => {
            const el = e.currentTarget;
            if (el.value) send({ type: 'text', text: el.value });
            el.value = '';
          }}
        />
        {!available ? (
          <div className="rb-empty">
            <Icon name="MonitorOff" size={18} />
            <b>Your PC's browser isn't here</b>
            <span>The pages render in the Cora app on your PC: it needs to be running.</span>
          </div>
        ) : !tab ? (
          <div className="rb-empty">
            <Icon name="Globe" size={18} />
            <b>No pages yet</b>
            <span>Type an address above. Pages this session opens show here too, signed in as on your PC.</span>
          </div>
        ) : frame ? (
          <img className="rb-img" src={frame.src} alt="" draggable={false} />
        ) : (
          <div className="rb-empty">
            <i className="rb-spin big" />
            <span>Opening it on your PC…</span>
          </div>
        )}
      </div>
    </div>
  );
}
