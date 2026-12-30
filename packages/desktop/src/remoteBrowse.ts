import { BrowserWindow, type NativeImage } from 'electron';
import { readFileSync } from 'node:fs';
import { WEB_PARTITION, webSession } from './browser';

/**
 * A session's browser on your other devices: when a
 * remote screen (the iPad) watches a tab, Cora's server asks for its page here; it's rendered out of sight (never a
 * window on this PC's screen) with the PC browser's logins, its picture sent back a few times a second, the screen's
 * taps, scrolls and keys put into it. Nothing here runs unless a remote screen asks; the PC's own browser is untouched.
 */
type Cmd =
  | { t: 'open'; id: string; url: string; w: number; h: number }
  | { t: 'size'; id: string; w: number; h: number }
  | { t: 'close'; id: string }
  | { t: 'nav'; id: string; action: 'back' | 'forward' | 'reload' | 'stop' }
  | { t: 'go'; id: string; url: string }
  | { t: 'ack'; id: string }
  | { t: 'input'; id: string; ev: Record<string, unknown> };

/** The least time between two pictures, the most they are asked for a second, and how long to wait for a screen's word that it has one. */
const FRAME_GAP_MS = 45;
const FPS = 24;
const ACK_WAIT_MS = 600;
/** Pages render at twice their size: a phone's screen is that dense or denser. */
const SCALE = 2;
/** With this much unsent on the link to the server, a picture is skipped (the next one is newer anyway). */
const BACKLOG = 1_500_000;
const JPEG_QUALITY = 70;

type Page = { win: BrowserWindow; last: NativeImage | null; /** a picture is out, not yet seen */ waiting: boolean; sentAt: number; timer: ReturnType<typeof setTimeout> | null; /** a field that takes text has the focus */ editable: boolean; /** the fields last told to the screen, and the wait to look again */ fields: string; fieldsTimer: ReturnType<typeof setTimeout> | null };

/** Is what has the focus in the page something you type into? (asked after a tap or a key; told to the screen, which shows its keyboard) */
const TAKES_TEXT = `if (!e) return false; if (e.isContentEditable) return true; const t = e.tagName; if (t === 'TEXTAREA') return !e.readOnly; if (t !== 'INPUT') return false; return !e.readOnly && !['button','checkbox','radio','submit','reset','file','range','color','image','hidden'].includes((e.type || 'text').toLowerCase());`;
const EDITABLE_JS = `(() => { let e = document.activeElement; while (e && e.shadowRoot && e.shadowRoot.activeElement) e = e.shadowRoot.activeElement; ${TAKES_TEXT} })()`;
/**
 * Where the page's fields are, as [left, top, width, height] in its own pixels: sent to the screen ahead of any tap. A
 * phone brings up its keyboard only for a focus made inside the tap itself, so the screen has to know a tap is on a
 * field at that instant, with no question to the PC in between.
 */
const FIELDS_JS = `(() => { const out = []; const vw = innerWidth, vh = innerHeight; const skip = ['button','checkbox','radio','submit','reset','file','range','color','image','hidden']; for (const e of document.querySelectorAll('input, textarea, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"], [role="textbox"], [role="searchbox"]')) { if (out.length >= 150) break; if (e.disabled || e.readOnly) continue; if (e.tagName === 'INPUT' && skip.includes((e.type || 'text').toLowerCase())) continue; const r = e.getBoundingClientRect(); if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) continue; out.push([Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]); } return out; })()`;
const FIELDS_AFTER_MS = 180;
/** The same of what is under a point (a finger just came down there: the screen wants to know before it lifts). */
const editableAt = (x: number, y: number) => `(() => { let e = document.elementFromPoint(${x}, ${y}); while (e && e.shadowRoot) { const d = e.shadowRoot.elementFromPoint(${x}, ${y}); if (!d || d === e) break; e = d; } if (e && e.tagName === 'LABEL' && e.control) e = e.control; ${TAKES_TEXT} })()`;

export function startRemoteBrowse(o: { base: string; tokenFile: string }): () => void {
  const pages = new Map<string, Page>();
  let ws: WebSocket | null = null;
  let stopped = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const send = (m: object) => ws?.readyState === 1 && ws.send(JSON.stringify(m));

  /** Send a page's newest picture, if the screen is ready for one. A picture is bytes: the tab's id, the page's size, the JPEG. */
  const pump = (id: string) => {
    const p = pages.get(id);
    if (!p || !p.last || p.win.isDestroyed() || ws?.readyState !== 1) return;
    const now = Date.now();
    if (p.waiting && now - p.sentAt < ACK_WAIT_MS) {
      // (no word from the screen: try again when the wait is up)
      p.timer ??= setTimeout(() => ((p.timer = null), pump(id)), ACK_WAIT_MS - (now - p.sentAt) + 5);
      return;
    }
    const wait = FRAME_GAP_MS - (now - p.sentAt);
    if (wait > 0) {
      p.timer ??= setTimeout(() => ((p.timer = null), pump(id)), wait);
      return;
    }
    if (ws.bufferedAmount > BACKLOG) {
      p.timer ??= setTimeout(() => ((p.timer = null), pump(id)), 120);
      return;
    }
    const image = p.last;
    p.last = null;
    const [w, h] = p.win.getContentSize();
    const jpeg = image.toJPEG(JPEG_QUALITY);
    const idb = Buffer.from(id, 'utf8');
    const head = Buffer.alloc(1 + idb.length + 4);
    head.writeUInt8(idb.length, 0);
    idb.copy(head, 1);
    head.writeUInt16BE(Math.min(65535, w), 1 + idb.length);
    head.writeUInt16BE(Math.min(65535, h), 3 + idb.length);
    ws.send(Buffer.concat([head, jpeg]));
    p.waiting = true;
    p.sentAt = now;
  };
  /** The screen has the last picture: the next may go. */
  const acked = (id: string) => {
    const p = pages.get(id);
    if (!p) return;
    p.waiting = false;
    pump(id);
  };
  /** Tell the screen where the page's fields are, when that changed. */
  const fields = (id: string, force = false) => {
    const p = pages.get(id);
    if (!p || p.win.isDestroyed()) return;
    void p.win.webContents
      .executeJavaScript(FIELDS_JS, true)
      .then((rects) => {
        if (pages.get(id) !== p || !Array.isArray(rects)) return;
        const s = JSON.stringify(rects);
        if (s === p.fields && !force) return;
        p.fields = s;
        send({ t: 'fields', id, rects });
      })
      .catch(() => {});
  };
  /** Tell the screen whether a field has the focus (it shows or hides its keyboard), and keep that field in view. `say`: even if that is as it was. */
  const focusCheck = (id: string, reveal = false, say = false) => {
    const p = pages.get(id);
    if (!p || p.win.isDestroyed()) return;
    void p.win.webContents
      .executeJavaScript(EDITABLE_JS, true)
      .then((on) => {
        if (pages.get(id) !== p) return;
        const now = on === true;
        if (now !== p.editable || say) send({ t: 'editable', id, on: (p.editable = now) });
        if (now && reveal && !p.win.isDestroyed()) void p.win.webContents.executeJavaScript(`document.activeElement && document.activeElement.scrollIntoView({ block: 'center', inline: 'nearest' })`, true).catch(() => {});
      })
      .catch(() => {});
  };

  const state = (id: string) => {
    const p = pages.get(id);
    if (!p || p.win.isDestroyed()) return;
    const wc = p.win.webContents;
    send({ t: 'state', id, url: wc.getURL(), title: wc.getTitle(), canBack: wc.navigationHistory.canGoBack(), canForward: wc.navigationHistory.canGoForward(), loading: wc.isLoading() });
  };
  const open = (c: Extract<Cmd, { t: 'open' }>) => {
    if (pages.has(c.id) || !/^https?:\/\//i.test(c.url)) return;
    webSession(WEB_PARTITION);
    const win = new BrowserWindow({ show: false, width: c.w, height: c.h, webPreferences: { offscreen: { deviceScaleFactor: SCALE }, partition: WEB_PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false } });
    const p: Page = { win, last: null, waiting: false, sentAt: 0, timer: null, editable: false, fields: '', fieldsTimer: null };
    pages.set(c.id, p);
    const wc = win.webContents;
    wc.setFrameRate(FPS);
    // its sound would play on the PC, where nobody is listening
    wc.setAudioMuted(true);
    // its picture: the newest one, sent at once; the next goes when the screen says it has that one (or after a wait,
    // if it never says), so a slow link gets fewer pictures and never a queue of old ones
    wc.on('paint', (_e, _dirty, image) => {
      p.last = image;
      pump(c.id);
      // the page changed (loaded, scrolled, laid out again): once it settles, where its fields are now
      if (p.fieldsTimer) clearTimeout(p.fieldsTimer);
      p.fieldsTimer = setTimeout(() => ((p.fieldsTimer = null), fields(c.id)), FIELDS_AFTER_MS);
    });
    for (const ev of ['did-navigate', 'did-navigate-in-page', 'page-title-updated', 'did-start-loading', 'did-stop-loading'] as const) wc.on(ev as never, () => state(c.id));
    // another page: whatever had the focus is gone
    wc.on('did-navigate', () => focusCheck(c.id));
    // a page opening another: a tab of its own on the remote screen (never a window here)
    wc.setWindowOpenHandler(({ url }) => (/^https?:\/\//i.test(url) && send({ t: 'popup', id: c.id, url }), { action: 'deny' }));
    void win.loadURL(c.url).catch(() => {});
  };
  const close = (id: string) => {
    const p = pages.get(id);
    pages.delete(id);
    if (p?.timer) clearTimeout(p.timer);
    if (p?.fieldsTimer) clearTimeout(p.fieldsTimer);
    if (p && !p.win.isDestroyed()) p.win.destroy();
  };
  const input = (id: string, ev: Record<string, unknown>) => {
    const p = pages.get(id);
    if (!p || p.win.isDestroyed()) return;
    const wc = p.win.webContents;
    const x = Math.round(Number(ev.x) || 0);
    const y = Math.round(Number(ev.y) || 0);
    const mods = (Array.isArray(ev.mods) ? ev.mods : []).filter((m): m is 'shift' | 'control' | 'alt' | 'meta' => ['shift', 'control', 'alt', 'meta'].includes(String(m)));
    if (ev.type === 'probe') {
      void wc
        .executeJavaScript(editableAt(x, y), true)
        .then((on) => send({ t: 'probe', id, on: on === true }))
        .catch(() => {});
    } else if (ev.type === 'tap') {
      wc.sendInputEvent({ type: 'mouseMove', x, y });
      wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
      wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
      // what it tapped may be a field: the screen shows its keyboard for one (said either way: the screen guessed
      // from where the fields are, and may have guessed wrong)
      setTimeout(() => focusCheck(id, false, true), 90);
    } else if (ev.type === 'move') wc.sendInputEvent({ type: 'mouseMove', x, y });
    else if (ev.type === 'wheel') wc.sendInputEvent({ type: 'mouseWheel', x, y, deltaX: -(Number(ev.dx) || 0), deltaY: -(Number(ev.dy) || 0), canScroll: true } as Electron.MouseWheelInputEvent);
    // typed, pasted or dictated on the screen: into the field that has the focus, as one piece
    else if (ev.type === 'text' && typeof ev.text === 'string') void wc.insertText(ev.text.slice(0, TEXT_MAX)).catch(() => {});
    else if (ev.type === 'key' && typeof ev.key === 'string') {
      const key = KEYS[ev.key] ?? (ev.key.length === 1 ? ev.key : null);
      if (!key) return;
      wc.sendInputEvent({ type: 'keyDown', keyCode: key, modifiers: mods });
      if (ev.key.length === 1 && !mods.some((m) => m === 'control' || m === 'meta' || m === 'alt')) wc.sendInputEvent({ type: 'char', keyCode: ev.key, modifiers: mods });
      wc.sendInputEvent({ type: 'keyUp', keyCode: key, modifiers: mods });
      // Tab and Enter move the focus (to another field, or off one)
      if (ev.key === 'Tab' || ev.key === 'Enter' || ev.key === 'Escape') setTimeout(() => focusCheck(id), 90);
    }
  };
  const onCmd = (c: Cmd) => {
    if (c.t === 'open') open(c);
    else if (c.t === 'close') close(c.id);
    else if (c.t === 'size') {
      const p = pages.get(c.id);
      if (!p || p.win.isDestroyed()) return;
      p.win.setSize(Math.round(c.w), Math.round(c.h));
      // a screen that came (back) to it wants its picture now, even if nothing on the page changed; and a screen that
      // shrank for its keyboard wants the field it types into in view
      p.waiting = false;
      p.win.webContents.invalidate();
      send({ t: 'editable', id: c.id, on: p.editable });
      fields(c.id, true);
      if (p.editable) setTimeout(() => focusCheck(c.id, true), 120);
    } else if (c.t === 'ack') acked(c.id);
    else if (c.t === 'input') input(c.id, c.ev);
    else if (c.t === 'go') void pages.get(c.id)?.win.loadURL(c.url).catch(() => {});
    else if (c.t === 'nav') {
      const wc = pages.get(c.id)?.win.webContents;
      if (!wc) return;
      if (c.action === 'back' && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
      else if (c.action === 'forward' && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
      else if (c.action === 'reload') wc.reload();
      else if (c.action === 'stop') wc.stop();
    }
  };

  const connect = () => {
    if (stopped) return;
    let key = '';
    try {
      key = readFileSync(o.tokenFile, 'utf8').trim();
    } catch {
      retry = setTimeout(connect, 5000);
      return;
    }
    const sock = new WebSocket(`${o.base.replace(/^http/, 'ws')}/api/local/browse?key=${encodeURIComponent(key)}`);
    ws = sock;
    sock.onmessage = (m) => {
      try {
        onCmd(JSON.parse(String(m.data)) as Cmd);
      } catch {
        /* not one of ours */
      }
    };
    sock.onclose = () => {
      if (ws === sock) ws = null;
      // the server went (a restart): the pages too; it asks again when it's back
      for (const id of [...pages.keys()]) close(id);
      if (!stopped) retry = setTimeout(connect, 5000);
    };
    sock.onerror = () => {};
  };
  connect();
  return () => {
    stopped = true;
    clearTimeout(retry);
    ws?.close();
    for (const id of [...pages.keys()]) close(id);
  };
}

/** The most text taken in one piece (a paste). */
const TEXT_MAX = 20_000;

/** The remote screen's key names, as Electron's input events name them. */
const KEYS: Record<string, string> = { Enter: 'Enter', Backspace: 'Backspace', Tab: 'Tab', Escape: 'Escape', Delete: 'Delete', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', ' ': 'Space' };
