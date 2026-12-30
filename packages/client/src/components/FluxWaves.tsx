import { useEffect, useRef } from 'react';

/** A card on the Flux, as the waves see it: where it is in the window onto the canvas, and which version it shows. */
export interface WaveCard {
  k: string;
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

const LINES = 22;
const STEP = 10;
/** How fast it rolls (slow), and how strong it is drawn (soft). */
const SPEED = 0.5;
const SOFT = 0.6;

/**
 * What a Flux is before anything is drawn on it, and what stays behind its cards: fine lines in the session's colour,
 * rolling slowly, like silk in a current. It answers to what is on the Flux: the lines swell around each card, follow
 * it when it moves, and a ring runs through them from a card that has just come or that the session just changed.
 * It runs from the clock, so an empty Flux and one with cards are the same water. It stops while it is out of sight,
 * and is a still picture when the system asks for less motion.
 */
export function FluxWaves({ colour, cards }: { colour?: string; cards?: WaveCard[] }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const now = useRef<WaveCard[]>([]);
  now.current = cards ?? [];
  const col = useRef(colour);
  col.current = colour;

  useEffect(() => {
    const el = cv.current;
    const g = el?.getContext('2d');
    if (!el || !g) return;
    let W = 0;
    let H = 0;
    const size = () => {
      const d = window.devicePixelRatio || 1;
      W = el.clientWidth;
      H = el.clientHeight;
      el.width = Math.round(W * d);
      el.height = Math.round(H * d);
      g.setTransform(d, 0, 0, d, 0, 0);
      draw();
    };
    // the cards as the lines feel them: each eases to where it is, so the lines follow a card that glides
    const felt = new Map<string, WaveCard & { in: number }>();
    const rings: Array<{ x: number; y: number; t: number }> = [];
    const born = performance.now() / 1000;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    const feel = (t: number) => {
      const seen = new Set<string>();
      for (const c of now.current) {
        seen.add(c.k);
        const f = felt.get(c.k);
        if (!f) {
          felt.set(c.k, { ...c, in: still ? 1 : 0 });
          // (not for the cards that were already there when it started)
          if (!still && t - born > 0.8) rings.push({ x: c.x + c.w / 2, y: c.y + c.h / 2, t });
          continue;
        }
        if (f.id !== c.id) (f.id = c.id), still || rings.push({ x: c.x + c.w / 2, y: c.y + c.h / 2, t });
        const e = still ? 1 : 0.12;
        f.x += (c.x - f.x) * e;
        f.y += (c.y - f.y) * e;
        f.w += (c.w - f.w) * e;
        f.h += (c.h - f.h) * e;
        f.in += (1 - f.in) * (still ? 1 : 0.06);
      }
      for (const [k, f] of felt) {
        if (seen.has(k)) continue;
        f.in -= still ? 1 : 0.05;
        if (f.in <= 0.01) felt.delete(k);
      }
      while (rings.length && t - rings[0].t > 2.6) rings.shift();
    };

    const draw = () => {
      if (!W || !H) return;
      const t = (performance.now() / 1000) * SPEED;
      const real = performance.now() / 1000;
      feel(real);
      g.clearRect(0, 0, W, H);
      const c = col.current || getComputedStyle(el).getPropertyValue('--cora').trim() || '#8b93ff';
      // its colour, faint, rising from below
      const wash = g.createLinearGradient(0, 0, 0, H);
      wash.addColorStop(0, 'transparent');
      wash.addColorStop(1, c);
      g.globalAlpha = 0.1 * SOFT;
      g.fillStyle = wash;
      g.fillRect(0, 0, W, H);
      g.strokeStyle = c;
      g.lineWidth = 1;
      const fs = [...felt.values()];
      for (let i = 0; i < LINES; i++) {
        const u = i / (LINES - 1);
        g.globalAlpha = (0.05 + 0.1 * Math.sin(u * Math.PI)) * SOFT * 1.6;
        g.beginPath();
        let px = 0;
        let py = 0;
        for (let x = -STEP; x <= W + STEP; x += STEP) {
          const tt = t + u * 0.9;
          const mid = H * 0.6 + H * 0.1 * (Math.sin((x / W) * 3.2 + tt * 0.42) + 0.45 * Math.sin((x / W) * 6.1 - tt * 0.27));
          const thick = H * 0.16 * (0.35 + 0.65 * (0.5 + 0.5 * Math.sin((x / W) * 2.3 - t * 0.3)));
          let y = mid + (u - 0.5) * thick * 2.2;
          // the lines swell around a card: those near its top go over it and those near its bottom go under, more the
          // nearer they are; one through its middle runs straight on behind it. It is one smooth push, the same
          // whichever side a line is on, so a line that drifts across a card never jumps
          for (const f of fs) {
            const hw = f.w / 2;
            const hh = f.h / 2;
            const dx = Math.max(0, Math.abs(x - (f.x + hw)) - hw);
            const side = Math.exp(-((dx / 110) ** 2));
            if (side < 0.01) continue;
            const dy = y - (f.y + hh);
            const reach = hh + 90;
            y += side * f.in * (hh * 0.55 + 16) * Math.tanh(dy / (hh * 0.7 + 12)) * Math.exp(-((dy / reach) ** 2));
          }
          // a ring through them, from a card that has just come or changed
          for (const r of rings) {
            const age = real - r.t;
            const d = Math.hypot(x - r.x, y - r.y);
            const at = age * 300;
            const env = Math.exp(-(((d - at) / 80) ** 2)) * (1 - age / 2.6);
            if (env > 0.01) y += env * 12 * Math.sin((d - at) / 26);
          }
          // (drawn as one curve through the midpoints, not as straight pieces)
          if (x === -STEP) g.moveTo(x, y);
          else g.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2);
          px = x;
          py = y;
        }
        g.lineTo(px, py);
        g.stroke();
      }
      g.globalAlpha = 1;
    };

    const ro = new ResizeObserver(size);
    ro.observe(el);
    size();
    let raf = 0;
    let last = 0;
    const tick = (ms: number) => {
      raf = requestAnimationFrame(tick);
      // (about thirty a second is plenty for something this slow; nothing while it is out of sight)
      if (ms - last < 30 || document.visibilityState !== 'visible' || !el.offsetParent) return;
      last = ms;
      draw();
    };
    if (!still) raf = requestAnimationFrame(tick);
    // (a still picture is drawn again when what is on the Flux changes)
    const again = still ? window.setInterval(draw, 600) : 0;
    return () => (cancelAnimationFrame(raf), window.clearInterval(again), ro.disconnect());
  }, []);

  return <canvas ref={cv} className="fx-waves" aria-hidden />;
}
