import { onExplainMessage } from '../state/explainActions';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { BrainEvent } from '@cora/shared';
import { sessionEvents, useBrain } from '../state/store';
import { ago, sessionColor, sessionName } from '../lib/format';
import { onPoint } from '../state/surface';
import './viewer.css';
import './surface.css';
import { morphKit, safeColour, type AskAbout, type MorphSnap } from '../lib/morph';
import { askAbout } from '../lib/askAbout';

import { CARD_MAX, cardSize, isCard, MEASURE } from '../lib/flux';

const kit = morphKit();

import { fetchToolDetail } from '../state/ws';
import { desktop } from '../lib/desktop';
import { Markdown } from './Markdown';
import { Icon } from './Icon';
import { explainShim, themeVars } from '../lib/explainShim';
import { versionsOf } from '../lib/explainVersions';
import { liveKey, loadLiveData, useLiveData } from '../state/liveExplains';

export { PRESENT_TOOL } from '@cora/shared';
import { artifactUrl, isPresentTool, shareFileName } from '@cora/shared';
export type Explain = {
  sessionId: string;
  toolUseId: string;
  title: string;
  format: 'markdown' | 'html';
  content?: string;
  /** opened from another session's list: shown over whatever session is focused, closed when focus changes */
  pinned?: boolean;
  /** a live explain's folder name: its data comes in as the session writes it */
  live?: string;
  /** you stepped back to an older version: a new one doesn't replace it on screen */
  held?: boolean;
};

/** Content-Security-Policy for model-written HTML: no network except fonts and two script CDNs. */
const CSP =
  "default-src 'none'; img-src data: blob: https:; media-src data: blob:; style-src 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net https://cdnjs.cloudflare.com; " +
  "font-src https://fonts.gstatic.com data:; script-src 'unsafe-inline' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com; connect-src 'none'; form-action 'none'; base-uri 'none'";

const BASE_STYLE = `<style>html{color-scheme:dark}body{margin:0;padding:24px;background:#0b0f17;color:#e2e8f0;font:14px/1.55 system-ui,-apple-system,Segoe UI,sans-serif}</style>`;

/** Wrap HTML (fragment or full document) with the CSP; it is only ever rendered sandboxed. `extra`: Cora's shim. */
export function sandboxedHtml(html: string, extra = ''): string {
  const meta = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}">${extra}`;
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (m) => `${m}${meta}`);
  if (/<html[^>]*>/i.test(html)) return html.replace(/<html[^>]*>/i, (m) => `${m}<head>${meta}${BASE_STYLE}</head>`);
  return `<!doctype html><html><head>${meta}${BASE_STYLE}</head><body>${html}</body></html>`;
}

const DOC_STYLE = `<style>
html{color-scheme:dark}body{margin:0 auto;max-width:900px;padding:32px 28px;background:#0b0f17;color:#e2e8f0;font:15px/1.6 system-ui,-apple-system,Segoe UI,sans-serif}
h1,h2,h3{color:#f8fafc;line-height:1.25}a{color:#38bdf8}code{font:.9em ui-monospace,Consolas,monospace;background:#111a28;border:1px solid #1e293b;border-radius:4px;padding:.05em .35em;color:#fde68a}
pre{background:#070b12;border:1px solid #1e293b;border-radius:8px;padding:12px;overflow:auto}pre code{background:none;border:none;color:#cbd5e1}
table{border-collapse:collapse}th,td{border:1px solid #263246;padding:6px 10px;text-align:left}th{background:#0f1724}blockquote{border-left:3px solid #334155;margin:0;padding:0 1em;color:#94a3b8}
</style>`;

/** A full HTML document, whatever the format field says (models sometimes label HTML as markdown). */
export const looksLikeHtmlDoc = (s: string) => /^\s*(<!doctype html|<html[\s>])/i.test(s);

export function explainFrom(e: BrainEvent): Explain | null {
  if (!isPresentTool(e.tool?.name) || !e.toolUseId) return null;
  const inp = (e.tool.input ?? {}) as { title?: string; format?: string; content?: unknown; _truncated?: boolean; preview?: string; live?: unknown };
  // Explains stored before inputs were kept whole are truncated to a JSON preview: title and format are near the
  // start of it, and the content is fetched from the transcript when the viewer opens.
  const preview = inp._truncated && typeof inp.preview === 'string' ? inp.preview : '';
  const rawTitle = preview.match(/"title":"((?:[^"\\]|\\.)*)"/)?.[1];
  const title = inp.title ?? (rawTitle != null ? (JSON.parse(`"${rawTitle}"`) as string) : undefined);
  const content = typeof inp.content === 'string' && !inp._truncated ? inp.content : undefined;
  const format = inp.format ?? preview.match(/"format":"(\w+)"/)?.[1];
  return {
    sessionId: e.sessionId,
    toolUseId: e.toolUseId,
    title: String(title ?? 'Document'),
    format: format === 'html' || (content != null && looksLikeHtmlDoc(content)) ? 'html' : 'markdown',
    content,
    ...(typeof inp.live === 'string' && /^[\w-]{1,60}$/.test(inp.live) ? { live: inp.live } : {}),
  };
}

/**
 * A page as one of several on a session's Flux (FluxStack): the room there is, whether this is the one you are on (the
 * keys, the session's pointing and your asking go to it), whether others are shown beside it, and whether it is out of
 * sight for now (being measured, or behind a page that takes the whole space).
 */
export interface InStack {
  /** The Flux's own size (a page shown over the whole of it is measured in that). */
  room: { w: number; h: number };
  active: boolean;
  off: boolean;
  /** It has gone from the Flux: it fades where it is. */
  leaving?: boolean;
  /** It can be taken off on its own: a card, or a page with cards behind it. */
  canClose: boolean;
  /** The size its card had when it was last measured (it was shown before). */
  was?: { w: number; h: number };
  /** Where its card is on the canvas (none: not placed yet). */
  at?: { x: number; y: number };
  /** How it sits: a card of this size, the whole space (false), not known yet (null). */
  onSize(card: { w: number; h: number } | false | null): void;
  onPick(): void;
  onClose(): void;
}

export function Viewer({ p, stack }: { p: Explain; stack?: InStack }) {
  const on = useRef(true);
  on.current = !stack || stack.active;
  const stackNow = useRef(stack);
  stackNow.current = stack;
  const close = () => useBrain.getState().setViewer(null);
  // a live explain: its newest data (posted into the page as it comes, no reload), and where you'd scrolled to
  const key = p.live ? liveKey(p.sessionId, p.live) : '';
  const liveData = useLiveData((s) => (key ? s[key] : undefined));
  const frame = useRef<HTMLIFrameElement>(null);
  const scroll = useRef(0);
  // the page as shown (what a button's press is judged against)
  const shownPage = useRef<string | null>(null);
  const dataNow = useRef<unknown>(undefined);
  dataNow.current = liveData;
  // what its page looked like: a new version of it changes in place, and so does what another page of the session
  // shares with it (a heading, a row, a number go to where they now are)
  const stood = useRef<{ title: string; snap: MorphSnap } | null>(null);
  const titleNow = useRef('');
  titleNow.current = `${p.sessionId}|${p.title.trim().toLowerCase()}`;
  useEffect(() => {
    if (p.live) void loadLiveData(p.sessionId, p.live);
  }, [p.sessionId, p.live]);
  useEffect(() => {
    if (p.live && liveData !== undefined) frame.current?.contentWindow?.postMessage({ cora: 'data', data: liveData }, '*');
  }, [liveData, p.live]);
  useEffect(() => {
    const m = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      if (e.data?.cora === 'scroll' && typeof e.data.y === 'number') scroll.current = e.data.y;
      // the page as it stands (its frame tells us once it settles): what its next version is compared with
      else if (e.data?.cora === 'snap' && e.data.snap && typeof e.data.snap === 'object') stood.current = { title: titleNow.current, snap: e.data.snap as MorphSnap };
      else if (e.data?.cora === 'pointed') pointedBack.current?.(e.data.ok === true);
      // the room its content takes
      else if (e.data?.cora === 'size') sized.current(e.data);
      else if (e.data?.cora === 'focus') stackNow.current?.onPick();
      // you asked about something on it; a pick ended; [ or ] pressed in it
      else if (e.data?.cora === 'ask') asked.current(e.data.q);
      else if (e.data?.cora === 'picked') setPicking(false);
      else if (e.data?.cora === 'step' && (e.data.d === -1 || e.data.d === 1)) stepKey.current(e.data.d);
      // something on the page changed in place (its data, or the page itself at a button's press)
      else if (e.data?.cora === 'changed') say.current('data');
      // a button pressed in the page (a dashboard's): Cora decides what comes of it
      else if (e.data?.cora === 'action' && shownPage.current) void onExplainMessage({ sessionId: p.sessionId, content: shownPage.current }, e.data, (m) => frame.current?.contentWindow?.postMessage(m, '*'));
    };
    window.addEventListener('message', m);
    return () => window.removeEventListener('message', m);
  }, []);
  // its versions (the same title in that session), oldest first
  const sessionVersion = useBrain((s) => s.versions[p.sessionId]);
  const versions = useMemo(
    () => versionsOf(sessionEvents(p.sessionId).flatMap((e) => (e.kind === 'tool' && e.phase === 'start' ? (explainFrom(e) ? [{ ...explainFrom(e)!, ts: e.ts }] : []) : [])), { sessionId: p.sessionId, title: p.title, ts: 0 }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [p.sessionId, p.title, sessionVersion],
  );
  const at = versions.findIndex((v) => v.toolUseId === p.toolUseId);
  const goTo = (i: number) => {
    const v = versions[i];
    if (!v || i === at) return;
    const { ts: _ts, ...next } = v;
    // stepping back holds this version on screen; back at the newest, it follows again
    useBrain.getState().setViewer({ ...next, pinned: p.pinned, held: i < versions.length - 1 });
  };
  const step = (d: -1 | 1) => goTo(at + d);
  // its versions as a line under the page: [ and ] step along it (and bring it up), from Cora or from inside the page
  const [scrub, setScrub] = useState(false);
  const stepKey = useRef((_d: -1 | 1) => {});
  stepKey.current = (d) => {
    if (p.pinned || versions.length < 2 || at < 0 || !on.current) return;
    setScrub(true);
    step(d);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.ctrlKey || e.metaKey || e.altKey || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable) return;
      if (e.key === '[' || e.key === ']') stepKey.current(e.key === '[' ? -1 : 1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  // the room the page takes. A page that needs less than the Flux is shown at the size of what is on it, on the grid;
  // one that fills the space is shown as it always was. Its width is settled once, while it is laid out at full width
  // (measured again at its own width it could only shrink); its height follows what is on it.
  const [nat, setNat] = useState<{ k: string; w: number; h: number; fill: boolean } | null>(null);
  const pageKeyNow = useRef('');
  // the width its card is shown at (0: not a card on show)
  const cardW = useRef(0);
  const sized = useRef((_d: { fill?: unknown; w?: unknown; h?: unknown; resized?: unknown; sw?: unknown; sh?: unknown; vw?: unknown; vh?: unknown }) => {});
  sized.current = (d) => {
    const k = pageKeyNow.current;
    const w = Number(d.w) || 0;
    const h = Number(d.h) || 0;
    // what does not fit in the frame it has (it would scroll): the card grows to it, so a card has no scrollbars
    // until it is as big as a card gets
    const over = { w: Number(d.sw) > Number(d.vw) + 1 ? Number(d.sw) : 0, h: Number(d.sh) > Number(d.vh) + 1 ? Number(d.sh) : 0 };
    // (said from a frame that is not at its card's width yet: its text wraps differently there)
    const at = cardW.current;
    const settled = !at || Math.abs(Number(d.vw) - at) <= 1;
    setNat((was) => {
      if (was && was.k === k && !settled) return was;
      if (!was || was.k !== k) return { k, w: Math.max(w, over.w), h: Math.max(h, over.h), fill: !!d.fill || !w || !h };
      // It grows to what would scroll, whenever the page says so. It gets shorter only when what is on it got
      // clearly shorter (a page measured at its own size reads a little under or over: following that would have it
      // flap between two heights, a scrollbar coming and going); a measure taken because Cora resized it never does
      const nh = d.resized || h >= was.h - 24 ? Math.max(was.h, h, over.h) : Math.max(h, over.h);
      const nw = Math.max(was.w, over.w);
      return was.fill === !!d.fill && was.h === nh && was.w === nw ? was : { ...was, w: nw, h: nh, fill: !!d.fill };
    });
  };
  // you ask the session about something on its page: it goes into your message to it, quoted, for you to finish
  const [picking, setPicking] = useState(false);
  const asked = useRef((_q: unknown) => {});
  asked.current = (q) => {
    if (p.pinned) return;
    askAbout(p.sessionId, { title: p.title, ...(at >= 0 && at < versions.length - 1 ? { version: [at + 1, versions.length] as [number, number] } : {}) }, q as AskAbout);
    setPicking(false);
  };
  const pick = (on: boolean) => {
    setPicking(on);
    frame.current?.contentWindow?.postMessage({ cora: 'pick', on }, '*');
    docAsk.current?.pick(on);
  };
  const docAsk = useRef<{ pick(on: boolean): void; off(): void } | null>(null);
  const wide = useBrain((s) => s.viewerWide);
  // the session's own page, beside the session: it is the session's surface, not a document in a viewer. No title bar;
  // what you can do with it (copy, share, save, its versions) is behind one button
  const bare = !p.pinned && !wide;
  const [tools, setTools] = useState(false);
  // what was loaded, and for which page: a page that has just replaced another must never be shown with the other's
  // text (an HTML page drew the last markdown raw for a moment)
  const pageKey = `${p.sessionId}|${p.toolUseId}`;
  const [got, setGot] = useState<{ k: string; c: string | null }>({ k: pageKey, c: p.content ?? null });
  const content = got.k === pageKey ? got.c : (p.content ?? null);
  const [err, setErr] = useState<string | null>(null);
  // asking the transcript for it again (it wasn't there yet)
  const [again, setAgain] = useState(0);
  // what the last button did, for a moment ("Copied", "Saved")
  const [done, setDone] = useState<{ what: 'copy' | 'save' | 'link'; text: string } | null>(null);
  shownPage.current = content;
  pageKeyNow.current = pageKey;
  const html = p.format === 'html' || (content != null && looksLikeHtmlDoc(content));
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(null), done.what === 'save' ? 4000 : 1800);
    return () => clearTimeout(t);
  }, [done]);

  useEffect(() => {
    setGot({ k: pageKey, c: p.content ?? null });
    setErr(null);
    if (p.content) return;
    void fetchToolDetail(p.sessionId, p.toolUseId).then((d) => {
      const c = (d?.input as { content?: string } | undefined)?.content;
      if (typeof c === 'string') setGot({ k: pageKey, c });
      else setErr('Could not load this document from the transcript yet.');
    });
  }, [p.sessionId, p.toolUseId, p.content, again]);
  // a button's failure ("Couldn't copy it") is said for a moment, not left over the document
  useEffect(() => {
    if (!err || content == null) return;
    const t = setTimeout(() => setErr(null), 6000);
    return () => clearTimeout(t);
  }, [err, content]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      // not when something else took the key (a menu closing), nor while typing (a note, a field)
      if (e.key === 'Escape' && on.current && !e.defaultPrevented && t.tagName !== 'TEXTAREA' && t.tagName !== 'INPUT' && !t.isContentEditable) close();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  // sharing: its session (running here) publishes a copy as a claude.ai artifact; the link is in that publish
  const hosted = useBrain((s) => s.terminals.some((t) => t.sessionId === p.sessionId && t.alive));
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const publish = useMemo(() => {
    const name = shareFileName(p.title).toLowerCase();
    const ev = sessionEvents(p.sessionId)
      .filter((e) => e.kind === 'tool' && e.phase === 'end' && e.tool?.name === 'Artifact' && !e.tool.failed && e.toolUseId)
      .filter((e) => String((e.tool!.input as { file_path?: unknown } | undefined)?.file_path ?? '').replace(/\\/g, '/').toLowerCase().endsWith(`/${name}`))
      .at(-1);
    return ev?.toolUseId ?? null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.sessionId, p.title, sessionVersion]);
  useEffect(() => {
    setShareUrl(null);
    if (!publish) return;
    let on = true;
    void fetchToolDetail(p.sessionId, publish).then((d) => {
      const url = d && !d.isError ? artifactUrl(d.result) : null;
      if (on && url) {
        setShareUrl(url);
        setSharing(false);
      }
    });
    return () => void (on = false);
  }, [p.sessionId, publish]);
  useEffect(() => setSharing(false), [p.sessionId, p.title]);
  const share = (url?: string) => {
    if (content == null) return;
    const copy = html ? sandboxedHtml(content, explainShim({ vars: themeVars((n) => getComputedStyle(document.documentElement).getPropertyValue(n)), live: !!p.live, data: dataNow.current })) : standalone();
    setSharing(true);
    void fetch('/api/explains/share', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionId: p.sessionId, title: p.title, html: copy, ...(url ? { url } : {}) }) })
      .then(async (r) => (r.ok ? null : (((await r.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${r.status}`)))
      .catch((e) => String(e))
      .then((e) => {
        if (e) {
          setSharing(false);
          setErr(`Couldn't share it: ${e}`);
        }
      });
  };

  // when it was written, and by which session (when that isn't the one on show)
  const ev = sessionEvents(p.sessionId).find((e) => e.toolUseId === p.toolUseId);
  const when = ev ? `${ago(ev.ts)} ago` : '';
  const owner = useBrain((s) => (s.sessions[p.sessionId] ? sessionName(s.sessions[p.sessionId]) : ''));
  const colour = useBrain((s) => (s.sessions[p.sessionId] ? sessionColor(s.sessions[p.sessionId]) : undefined));
  // the session's hand on its page: it just drew this (a new page, a new version of it) or changed its data. Said
  // while it happens, in its colour; a page you opened yourself from a list arrives quietly
  const [writing, setWriting] = useState<'swap' | 'new' | 'data' | null>(null);
  const drawn = useRef<{ id: string; data: unknown; title: string } | null>(null);
  const dataAt = useRef(0);
  const writingOff = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const say = useRef((how: 'swap' | 'new' | 'data') => {
    setWriting(how);
    // its own timer (not an effect's: the next tick would cancel it and leave the line up)
    clearTimeout(writingOff.current);
    writingOff.current = setTimeout(() => setWriting(null), how === 'data' ? 1800 : 2600);
  });
  useEffect(() => () => clearTimeout(writingOff.current), []);
  useEffect(() => {
    const was = drawn.current;
    drawn.current = { id: p.toolUseId, data: liveData, title: titleNow.current };
    if (!was) return;
    const swap = was.id !== p.toolUseId;
    const justNow = !!ev && Date.now() - ev.ts < 8000;
    // another version of what was there changes in place; something else altogether unfolds from the session
    const how = swap ? (justNow && !p.held ? (was.title === titleNow.current ? 'swap' : 'new') : null) : was.data !== undefined && was.data !== liveData ? 'data' : null;
    // a page that ticks says so once, not on every tick
    const ticking = how === 'data' && Date.now() - dataAt.current < 5000;
    if (how === 'data') dataAt.current = Date.now();
    if (!how || ticking) return;
    say.current(how);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.toolUseId, liveData]);

  // the page as it's shown: Cora's theme in every HTML explain; a live one's data and scroll as they were when it (re)loads
  const page = useMemo(
    () => (content != null && html ? sandboxedHtml(content, explainShim({ vars: themeVars((n) => getComputedStyle(document.documentElement).getPropertyValue(n)), live: !!p.live, data: dataNow.current, colour, ask: !p.pinned, prev: stood.current?.title.split('|')[0] === p.sessionId ? stood.current.snap : null, scroll: scroll.current })) : ''),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [content, html, p.live],
  );

  // the session points at something on its page (its point tool, asked through Cora's server): the page goes there and
  // outlines it, and the session is told whether it was found
  const active = !stack || stack.active;
  const [pointing, setPointing] = useState<string | null>(null);
  const timers = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const pointedBack = useRef<((ok: boolean) => void) | null>(null);
  useEffect(
    () =>
      !active ? undefined : onPoint(p.sessionId, (find, note) => {
        setPointing(note || find);
        timers.current.push(setTimeout(() => setPointing(null), 7000));
        const w = frame.current?.contentWindow;
        if (!w) return Promise.resolve(doc.current ? kit.point(doc.current, find, { colour: safeColour(colour), note }) : false);
        // its frame finds it and says so (a page still loading says nothing: not found)
        return new Promise<boolean>((resolve) => {
          const t = setTimeout(() => ((pointedBack.current = null), resolve(false)), 1500);
          pointedBack.current = (ok) => (clearTimeout(t), (pointedBack.current = null), resolve(ok));
          w.postMessage({ cora: 'point', find, note }, '*');
        });
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [p.sessionId, colour, active],
  );

  // a markdown explain is Cora's own rendering: the same change-in-place, played here
  const doc = useRef<HTMLDivElement>(null);
  const docStood = useRef<{ title: string; snap: MorphSnap } | null>(null);
  useLayoutEffect(() => {
    const el = doc.current;
    if (!el || content == null || html) return;
    const was = docStood.current;
    // (another page of the same session too: what the two share moves to where it now is; with little in common, nothing plays)
    if (was && was.title.split('|')[0] === p.sessionId) kit.play(el, was.snap, { colour: safeColour(colour), delay: 200 });
    const t = setTimeout(() => doc.current && (docStood.current = { title: titleNow.current, snap: kit.snap(doc.current) }), 900);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content, html]);

  // a markdown page is measured here, laid out at full width (the state is cleared first, so it is)
  useLayoutEffect(() => {
    const el = doc.current;
    if (!el || content == null || html) return;
    if (nat && nat.k === pageKey) return;
    const md = el.querySelector('.md') ?? el;
    const e = kit.extent(md);
    setNat({ k: pageKey, w: e.w ? e.w + 56 : 0, h: e.h ? e.h + 48 : 0, fill: !e.w || !e.h });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content, html, pageKey, nat]);

  // (a markdown page is Cora's own rendering: asking about it is wired here)
  useEffect(() => {
    const el = doc.current;
    if (!el || content == null || html || p.pinned) return;
    const a = kit.ask(el, { colour: safeColour(colour), send: (q) => asked.current(q), done: () => setPicking(false) });
    docAsk.current = a;
    return () => (a.off(), void (docAsk.current = null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content, html, p.pinned, colour]);
  useEffect(() => setPicking(false), [pageKey]);

  // (with the theme's colours: a page written against Cora's variables has none of its own)
  const standalone = () =>
    html
      ? sandboxedHtml(content ?? '', explainShim({ vars: themeVars((n) => getComputedStyle(document.documentElement).getPropertyValue(n)), live: !!p.live, data: dataNow.current }))
      : sandboxedHtml(`<!doctype html><html><head><title>${p.title.replace(/</g, '&lt;')}</title>${DOC_STYLE}</head><body>${renderToStaticMarkup(<Markdown text={content ?? ''} chips={false} />)}</body></html>`);

  // (a page not measured yet waits a moment out of sight, so a small one never shows stretched first)
  const [late, setLate] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setLate(pageKey), 400);
    return () => clearTimeout(t);
  }, [pageKey]);
  const mine = nat && nat.k === pageKey ? nat : null;
  // what it is on its Flux: a card of its own size, or the whole space. Decided once for a page (its title), from the
  // frame it was measured in; a new version of a card keeps the card (never narrower than it was) and changes in place
  const decided = useRef<{ t: string; id: string; card: boolean; w: number; size: { w: number; h: number } | null } | null>(null);
  const [docH, setDocH] = useState(0);
  let size: { w: number; h: number } | null = null;
  let known = false;
  if (stack && bare && content != null) {
    const t = titleNow.current;
    // (shown before: it starts as the card it was, and is not measured from nothing)
    if (!decided.current && stack.was) decided.current = { t, id: p.toolUseId, card: true, w: stack.was.w, size: stack.was };
    const d = decided.current?.t === t ? decided.current : null;
    if (mine) {
      const card = !mine.fill && (d ? d.card : isCard(mine, stack.off ? MEASURE : stack.room));
      if (card) {
        const c = cardSize(mine);
        // (measured at its own width it can read a pixel over: that is not wider)
        size = { w: d && c.w - d.w <= 2 ? d.w : c.w, h: !html && docH ? Math.min(CARD_MAX.h, docH) : c.h };
        // (the same version, measured again in a frame of its own height, reads a little short: it keeps its height)
        if (html && d?.id === p.toolUseId && d.size && d.size.h > size.h && d.size.h - size.h <= 24) size.h = d.size.h;
      }
      decided.current = { t, id: p.toolUseId, card, w: size?.w ?? 0, size };
      known = true;
    } else if (d) {
      size = d.size;
      known = true;
    }
  }
  const waiting = bare && html && content != null && !known && late !== pageKey;
  const sizeKey = size ? `${size.w}x${size.h}` : known || err || late === pageKey ? 'full' : '';
  useEffect(() => {
    if (stack && bare) stackNow.current?.onSize(size ?? (sizeKey ? false : null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sizeKey, pageKey]);
  const card = !!stack && bare && !!size && !stack.off && !!stack.at;
  const place = !stack || !bare ? '' : stack.off || (size && !stack.at) ? ' fx-off' : card ? ` fx-card${stack.active ? ' on' : ''}${size!.h >= CARD_MAX.h ? ' capped' : ''}${stack.leaving ? ' leaving' : ''}` : ' fx-full';
  cardW.current = card ? size!.w : 0;
  const cardStyle = card ? { width: size!.w, height: size!.h, transform: `translate(${stack!.at!.x}px, ${stack!.at!.y}px)` } : undefined;
  // (its frame is told it is a card: no scrollbar in it until it is as big as a card gets)
  const snug = card && size!.h < CARD_MAX.h;
  const snugNow = useRef(snug);
  snugNow.current = snug;
  useLayoutEffect(() => {
    frame.current?.contentWindow?.postMessage({ cora: 'card', on: snug }, '*');
  }, [snug, pageKey]);
  // (a markdown card is as tall as its text at the card's width)
  useLayoutEffect(() => {
    const el = doc.current;
    if (!el || !card || html) return;
    // (its laid-out height, a whole pixel over: rounded down it would leave a pixel to scroll)
    const read = () => setDocH(el.offsetHeight + 1);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [card, html, pageKey]);

  return (
    <div
      className={`viewer${bare ? ' bare' : ''}${place}${bare && tools ? ' tools' : ''}${writing ? ` writing ${writing}` : pointing ? ' writing point' : ''}`}
      style={{ ...(colour ? { ['--sc' as string]: colour } : {}), ...cardStyle }}
      data-flux={stack ? p.title.trim().toLowerCase() : undefined}
      aria-hidden={stack?.off || undefined}
      onPointerDownCapture={stack && !stack.active ? () => stack.onPick() : undefined}
    >
      <div className="viewer-h">
        {/* its format's tile, as in the Explains list */}
        <span className={`vw-tile ${html ? 'html' : 'md'}`}>
          <Icon name={html ? 'Monitor' : 'FileText'} size={14} />
        </span>
        <span className="vw-t">
          <b>{p.title}</b>
          <span>{[html ? 'HTML' : 'markdown', when, owner].filter(Boolean).join(' · ')}</span>
        </span>
        <span className="spacer" />
        {versions.length > 1 && at >= 0 ? (
          <span className="vw-ver" title="Earlier versions of this explain">
            <button className="vw-i" disabled={at === 0} onClick={() => step(-1)} title="An earlier version" aria-label="An earlier version">
              <Icon name="ChevronLeft" size={14} />
            </button>
            <button className="vw-n" onClick={() => setScrub(!scrub)} title="Its versions as a line under the page ([ and ] step along it)">
              {at + 1}/{versions.length}
            </button>
            <button className="vw-i" disabled={at === versions.length - 1} onClick={() => step(1)} title="A later version" aria-label="A later version">
              <Icon name="ChevronRight" size={14} />
            </button>
          </span>
        ) : null}
        {content ? (
          <button
            className={`vw-b${done?.what === 'copy' ? ' done' : ''}`}
            onClick={() =>
              void navigator.clipboard
                ?.writeText(content)
                .then(() => setDone({ what: 'copy', text: 'Copied' }))
                .catch(() => setErr("Couldn't copy it"))
            }
            title="Copy source"
          >
            <Icon name={done?.what === 'copy' ? 'Check' : 'Copy'} size={14} /> {done?.what === 'copy' ? 'Copied' : 'Copy'}
          </button>
        ) : null}
        {content && shareUrl ? (
          <>
            <button
              className={`vw-b${done?.what === 'link' ? ' done' : ''}`}
              onClick={() =>
                void navigator.clipboard
                  ?.writeText(shareUrl)
                  .then(() => setDone({ what: 'link', text: 'Copied' }))
                  .catch(() => setErr("Couldn't copy it"))
              }
              title={`Shared as a claude.ai artifact: ${shareUrl}. Copy the link to send it`}
            >
              <Icon name={done?.what === 'link' ? 'Check' : 'Link'} size={14} /> {done?.what === 'link' ? 'Copied' : 'Copy link'}
            </button>
            <button className="vw-i" disabled={sharing} onClick={() => share(shareUrl)} aria-label="Update the shared copy" title={sharing ? 'Its session is updating the shared copy…' : 'Update the shared copy to this version (its session republishes it)'}>
              <Icon name="RefreshCw" size={14} />
            </button>
          </>
        ) : content && hosted ? (
          <button className="vw-b" disabled={sharing} onClick={() => share()} title={sharing ? 'Its session is publishing it (you may be asked to allow it there)…' : 'Share as a claude.ai artifact: its session publishes a private copy you can send a link to'}>
            <Icon name="Share2" size={14} /> {sharing ? 'Sharing…' : 'Share'}
          </button>
        ) : null}
        {desktop?.saveExplain && content ? (
          <button
            className={`vw-b${done?.what === 'save' ? ' done' : ''}`}
            onClick={() =>
              void desktop!.saveExplain!(p.title, html ? 'html' : 'md', html && !looksLikeHtmlDoc(content) ? sandboxedHtml(content) : content).then((r) =>
                r.path ? setDone({ what: 'save', text: r.path }) : setErr(`Couldn't save it: ${r.error ?? 'unknown'}`),
              )
            }
            title={done?.what === 'save' ? done.text : 'Save as a file in Documents\\Cora\\Explains and show it in File Explorer'}
          >
            <Icon name={done?.what === 'save' ? 'Check' : 'FolderOpen'} size={14} /> {done?.what === 'save' ? 'Saved' : 'Save'}
          </button>
        ) : null}
        {desktop && content ? (
          <button className="vw-i" onClick={() => desktop!.popout(p.title, standalone())} title="Pop out into its own window" aria-label="Pop out into its own window">
            <Icon name="SquareArrowOutUpRight" size={14} />
          </button>
        ) : null}
        {bare ? (
          <button className="vw-b" onClick={() => (setTools(false), useBrain.getState().clearPage(p.sessionId))} title="Take this off the Flux. It stays in Explains, and what the session draws next shows here">
            <Icon name="Eraser" size={13} /> Clear
          </button>
        ) : null}
        <button className="vw-i vw-wide" onClick={() => useBrain.getState().setViewerWide(!wide)} title={wide ? 'Back beside the session' : 'Use the whole window'} aria-label={wide ? 'Back beside the session' : 'Use the whole window'}>
          <Icon name={wide ? 'Minimize2' : 'Maximize2'} size={14} />
        </button>
        <button className="vw-i" onClick={close} title="Close (Esc)" aria-label="Close">
          <Icon name="X" size={15} />
        </button>
      </div>
      {/* the session's hand on its page, said over it while it happens */}
      <span className="sf-hand" aria-live="polite">
        <i />
        {writing ? `${owner || 'The session'} ${writing === 'new' ? 'drew this' : 'changed this'}` : pointing ? `${owner || 'The session'} points: ${pointing}` : ''}
      </span>
      {bare && content != null ? (
        <button className={`sf-more sf-pick${picking ? ' on' : ''}`} aria-pressed={picking} title={picking ? 'Click the part of the page you mean (Esc: never mind)' : 'Ask about something on this page: pick it here, or select text, or Alt+click it'} aria-label="Pick something on this page to ask about" onClick={() => pick(!picking)}>
          <Icon name="MousePointerClick" size={15} />
        </button>
      ) : null}
      {stack && bare && stack.canClose && !stack.off ? (
        <button className="sf-more sf-close" title="Take this one off the Flux. It stays in Explains, and comes back if the session draws it again" aria-label={`Take ${p.title} off the Flux`} onClick={() => stack!.onClose()}>
          <Icon name="X" size={15} />
        </button>
      ) : null}
      {bare ? (
        <button className="sf-more" aria-expanded={tools} title={tools ? 'Hide these' : `${p.title}: copy, share, save, earlier versions`} aria-label="What you can do with this page" onClick={() => setTools(!tools)}>
          <Icon name={tools ? 'X' : 'Ellipsis'} size={15} />
        </button>
      ) : null}
      <div className="viewer-body">
        {err ? (
          <div className="ny-err">
            {err}
            {content == null ? (
              <button className="vw-b" onClick={() => setAgain((n) => n + 1)}>
                Try again
              </button>
            ) : null}
          </div>
        ) : null}
        {content == null && !err ? <div className="dim pad">loading…</div> : null}
        {content != null && !html ? (
          <div className="doc" ref={doc}>
            <Markdown text={content} />
          </div>
        ) : null}
        {content != null && html ? (
          // allow-scripts WITHOUT allow-same-origin: an opaque origin with no access to the dashboard, its cookie or its APIs.
          <iframe ref={frame} className="html-frame" title={p.title} sandbox="allow-scripts" srcDoc={page} style={waiting ? { opacity: 0 } : undefined}
            // data that came while the page was still loading was posted to a frame with nobody listening: give it again
            onLoad={() => {
              frame.current?.contentWindow?.postMessage({ cora: 'card', on: snugNow.current }, '*');
              if (p.live && dataNow.current !== undefined) frame.current?.contentWindow?.postMessage({ cora: 'data', data: dataNow.current }, '*');
            }}
          />
        ) : null}
      </div>
      {/* its versions, oldest to newest: a dot each. Stepping changes the page in place, as the session's own change does */}
      {scrub && !p.pinned && versions.length > 1 && at >= 0 ? (
        <div className="sf-scrub" role="group" aria-label="Versions of this page">
          <button className="vw-i" disabled={at === 0} onClick={() => step(-1)} title="An earlier version ([)" aria-label="An earlier version">
            <Icon name="ChevronLeft" size={14} />
          </button>
          <div className="sf-track">
            {versions.map((v, i) => (
              <button key={v.toolUseId} className={`sf-dot${i === at ? ' on' : ''}${i > at ? ' later' : ''}`} style={{ left: `${(i / (versions.length - 1)) * 100}%` }} title={`Version ${i + 1}, ${new Date(v.ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`} aria-label={`Version ${i + 1}`} aria-current={i === at} onClick={() => goTo(i)} />
            ))}
          </div>
          <button className="vw-i" disabled={at === versions.length - 1} onClick={() => step(1)} title="A later version (])" aria-label="A later version">
            <Icon name="ChevronRight" size={14} />
          </button>
          <span className="sf-when">
            {new Date(versions[at].ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · {at + 1} of {versions.length}
          </span>
          {at < versions.length - 1 ? (
            <button className="sf-now" onClick={() => goTo(versions.length - 1)}>
              Back to now
            </button>
          ) : null}
          <button className="vw-i" onClick={() => setScrub(false)} title="Hide the versions" aria-label="Hide the versions">
            <Icon name="X" size={13} />
          </button>
        </div>
      ) : null}
    </div>
  );
}
