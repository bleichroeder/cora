import { useEffect, type RefObject } from 'react';

/**
 * The colour behind a page in Cora's browser. A <webview>'s page is see-through until it paints (and stays so where it
 * sets no background of its own), so what shows between two pages is whatever Cora paints behind it. That was white,
 * always: on a dark site every click flashed white. Now the backing follows the page:
 * - once a page has loaded, its own background is read and painted behind it, and kept for its site;
 * - when a page of a site Cora has seen commits, that site's colour is behind it at once: nothing flashes in between;
 * - a site not seen before starts on white, as a browser does, and so does a page that sets no background of its own
 *   (it's drawn for white, and must keep getting it).
 */

/** A page's backgrounds as it computes them (`html`, `body`), and whether it says it's drawn for dark. */
export type BackingSample = { html: string; body: string; dark: boolean };

export const WHITE = '#ffffff';
/** What Chromium paints behind a page that says it's dark and sets no background. */
export const DARK_CANVAS = '#121212';

/** Run in the page: its root's and body's computed backgrounds, and its colour scheme. */
export const SAMPLE_JS = `(() => {
  try {
    const h = getComputedStyle(document.documentElement), b = document.body ? getComputedStyle(document.body) : null;
    const dark = /\\bdark\\b/.test(h.colorScheme || '') && !/\\blight\\b/.test((h.colorScheme || '').split(' ')[0] || '') && matchMedia('(prefers-color-scheme: dark)').matches;
    return { html: h.backgroundColor, body: b ? b.backgroundColor : '', dark };
  } catch (e) { return null; }
})()`;

/** A computed colour as [r, g, b, a], or null when it isn't one (or is see-through). */
export function parseColor(c: string): [number, number, number, number] | null {
  const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec((c ?? '').trim());
  if (!m) return null;
  const a = m[4] == null ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
  return [Number(m[1]), Number(m[2]), Number(m[3]), a];
}

const hex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;

/**
 * The colour to paint behind a page: its root's background, else its body's (as a browser spreads them over the
 * canvas); mostly see-through ones don't count. With neither, what a browser would paint: white, or its dark canvas
 * for a page that says it's dark.
 */
export function backingFor(s: BackingSample | null | undefined): string {
  if (!s) return WHITE;
  for (const c of [s.html, s.body]) {
    const p = parseColor(c);
    if (!p || p[3] < 0.5) continue;
    // (a little see-through: over the white or dark it would sit on)
    const under = s.dark ? 18 : 255;
    return hex(p[0] * p[3] + under * (1 - p[3]), p[1] * p[3] + under * (1 - p[3]), p[2] * p[3] + under * (1 - p[3]));
  }
  return s.dark ? DARK_CANVAS : WHITE;
}

export function originOf(url: string): string {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.origin : '';
  } catch {
    return '';
  }
}

// ---- each site's colour, kept (this PC's browser storage; the most recent few hundred)

const KEY = 'cora.pageBacking';
export const KEPT = 300;
let memory: Map<string, string> | null = null;

/** The kept colours with one more (the newest last; the oldest fall off). Pure: `load` and `save` use it. */
export function withBacking(list: Array<[string, string]>, origin: string, color: string, most = KEPT): Array<[string, string]> {
  if (!origin || !/^#[0-9a-f]{6}$/.test(color)) return list;
  return [...list.filter(([o]) => o !== origin), [origin, color] as [string, string]].slice(-most);
}

const load = (): Map<string, string> => {
  if (memory) return memory;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    memory = new Map(Array.isArray(raw) ? raw.filter((x): x is [string, string] => Array.isArray(x) && typeof x[0] === 'string' && /^#[0-9a-f]{6}$/.test(String(x[1]))) : []);
  } catch {
    memory = new Map();
  }
  return memory;
};

export const recallBacking = (url: string): string | undefined => load().get(originOf(url));

export function rememberBacking(url: string, color: string): void {
  const o = originOf(url);
  if (!o || load().get(o) === color) return;
  memory = new Map(withBacking([...load()], o, color));
  try {
    localStorage.setItem(KEY, JSON.stringify([...memory]));
  } catch {
    /* storage full or off: kept for now only */
  }
}

/** What the hook needs of a <webview>. */
type BackedView = HTMLElement & { getURL(): string; executeJavaScript(code: string): Promise<unknown> };

/**
 * Keep the colour behind a <webview>'s page right (see the top of this file). `firstUrl`: where it starts.
 */
export function usePageBacking(el: RefObject<HTMLElement | null>, firstUrl: string): void {
  useEffect(() => {
    const w = el.current as BackedView | null;
    if (!w) return;
    const paint = (c: string) => void (w.style.background = c);
    paint(recallBacking(firstUrl) ?? WHITE);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sample = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        let url = '';
        try {
          url = w.getURL();
        } catch {
          return; // not attached yet
        }
        if (!originOf(url)) return;
        void w
          .executeJavaScript(SAMPLE_JS)
          .then((s) => {
            // (it may have moved on while it answered)
            if (!s || w.getURL() !== url) return;
            const c = backingFor(s as BackingSample);
            paint(c);
            rememberBacking(url, c);
          })
          .catch(() => {});
      }, 60);
    };
    // a page committed: its site's colour behind it at once (a site not seen before: white, as a browser starts)
    const committed = () => {
      try {
        paint(recallBacking(w.getURL()) ?? WHITE);
      } catch {
        /* not attached yet */
      }
    };
    const on: Array<[string, () => void]> = [
      ['did-navigate', committed],
      ['dom-ready', sample],
      ['did-stop-loading', sample],
      // (a page that changes its theme, or its whole look, without loading again)
      ['did-navigate-in-page', sample],
    ];
    for (const [k, f] of on) w.addEventListener(k, f);
    return () => {
      clearTimeout(timer);
      for (const [k, f] of on) w.removeEventListener(k, f);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}
