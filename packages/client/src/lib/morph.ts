/**
 * How a session's page changes in front of you. When the session redraws its page (new data in a live page, a new
 * version of an explain), nothing is swapped wholesale: Cora compares what was there with what is there now and
 * moves only what changed. A row that moved slides to its new place, a new one grows in, a number counts to its new
 * value, changed words light up for a moment, and a mark in the session's colour goes to the first change before it
 * happens, so you see where the session's hand is.
 *
 * `morphKit` runs in two places: inside the page's sandboxed frame (as text: it must not use anything outside its
 * own body) and in Cora itself for markdown explains. It never changes what the page says, only how it arrives.
 */

export type MorphSnap = { k: Record<string, [number, number, number, number]>; t: Record<string, string>; n: number };
/** What you asked about on a page: what it says, the heading it is under, and its name when the page gave it one. */
export type AskAbout = { text: string; under?: string; key?: string };
export type MorphKit = {
  /** What is on the page now: where each thing is, and what each piece of text says. */
  snap(root: Element): MorphSnap;
  /** Play the difference between `prev` and the page as it is now. Returns how many things changed (-1: too different to compare: another page). */
  play(root: Element, prev: MorphSnap | null | undefined, o?: { colour?: string; delay?: number; /** a page that ticks (new data every second or two): things still move and count, without the mark or the glow each time */ quiet?: boolean }): number;
  /** The session points at something on its page: found by its name (data-cora-key, id) or by words it says. The page scrolls to it, the session's mark goes there, and its note is said beside it. False: nothing like that on the page. */
  point(root: Element, find: string, o?: { colour?: string; note?: string }): boolean;
  /**
   * You ask the session about something on its page: text you select gets an "Ask about this" button beside it, and a
   * part of the page (a row, a card, a number) is picked with Alt+click, or a plain click while `pick(true)` is on.
   * `send` gets what it says and where it is; picking ends after one (`done`). `off` takes it all away.
   */
  ask(root: Element, o: { colour?: string; send(q: AskAbout): void; done?(): void }): { pick(on: boolean): void; off(): void };
  /**
   * The room a page's content takes: how wide and how tall what is drawn on it is (its text, its pictures, anything
   * with a fill or an edge), with the margin it keeps. A page that takes less than the space it is given is shown at
   * this size.
   */
  extent(root: Element): { w: number; h: number };
  /** What changed, without playing it (for tests, and to decide how loud to be). */
  diff(root: Element, prev: MorphSnap): { moved: string[]; entered: string[]; changed: string[]; same: number };
};

export function morphKit(): MorphKit {
  var ROWISH = 'li,tr,section,article,figure,details,h1,h2,h3,h4,[data-cora-key],[class*="card"],[class*="row"],[class*="item"],[class*="tile"],[class*="stat"],[class*="step"],[class*="block"],[class*="panel"]';
  var MAX = 500;
  var norm = function (t: string | null) {
    return (t || '').replace(/\s+/g, ' ').trim();
  };
  // the same row with another number in it is still that row: numbers are not part of who it is
  var label = function (el: Element) {
    return norm(el.textContent).replace(/[\d.,:%]+/g, '#').slice(0, 48);
  };
  var collect = function (root: Element) {
    var keyed: Array<{ key: string; el: Element }> = [];
    var seen: Record<string, number> = {};
    var keyOf = new Map<Element, string>();
    var els = root.querySelectorAll(ROWISH);
    for (var i = 0; i < els.length && keyed.length < MAX; i++) {
      var el = els[i];
      var own = el.getAttribute('data-cora-key') || el.id;
      var k = own ? '#' + own : el.tagName + '|' + label(el);
      seen[k] = (seen[k] || 0) + 1;
      if (seen[k] > 1) k += '|' + seen[k];
      keyed.push({ key: k, el: el });
      keyOf.set(el, k);
    }
    // each piece of text, named by the thing it sits in and its place inside it (so a row added above renames nothing)
    var leaves: Array<{ key: string; el: Element }> = [];
    var all = root.querySelectorAll('*');
    var count: Record<string, number> = {};
    for (var j = 0; j < all.length && leaves.length < MAX * 2; j++) {
      var leaf = all[j];
      if (leaf.childElementCount || !norm(leaf.textContent) || /^(SCRIPT|STYLE|OPTION|TITLE)$/.test(leaf.tagName)) continue;
      var up: Element | null = leaf;
      var home = '';
      while (up && up !== root) {
        var hk = keyOf.get(up);
        if (hk) {
          home = hk;
          break;
        }
        up = up.parentElement;
      }
      var lk = home + '>' + leaf.tagName + '.' + (leaf.getAttribute('class') || '').split(' ')[0];
      count[lk] = (count[lk] || 0) + 1;
      leaves.push({ key: lk + '|' + count[lk], el: leaf });
    }
    return { keyed: keyed, leaves: leaves };
  };
  var rectOf = function (el: Element): [number, number, number, number] {
    var r = el.getBoundingClientRect();
    var w = el.ownerDocument.defaultView;
    return [Math.round(r.left + (w ? w.scrollX : 0)), Math.round(r.top + (w ? w.scrollY : 0)), Math.round(r.width), Math.round(r.height)];
  };
  var snap = function (root: Element): MorphSnap {
    var c = collect(root);
    var k: MorphSnap['k'] = {};
    var t: MorphSnap['t'] = {};
    for (var i = 0; i < c.keyed.length; i++) k[c.keyed[i].key] = rectOf(c.keyed[i].el);
    for (var j = 0; j < c.leaves.length; j++) t[c.leaves[j].key] = norm(c.leaves[j].el.textContent).slice(0, 200);
    return { k: k, t: t, n: c.keyed.length };
  };
  var compare = function (root: Element, prev: MorphSnap) {
    var c = collect(root);
    var moved: Array<{ key: string; el: Element; dx: number; dy: number }> = [];
    var entered: Array<{ key: string; el: Element }> = [];
    var changed: Array<{ key: string; el: Element; from: string; to: string }> = [];
    var same = 0;
    for (var i = 0; i < c.keyed.length; i++) {
      var it = c.keyed[i];
      var was = prev.k[it.key];
      if (!was) {
        entered.push(it);
        continue;
      }
      same++;
      var r = rectOf(it.el);
      if (Math.abs(was[0] - r[0]) + Math.abs(was[1] - r[1]) > 3) moved.push({ key: it.key, el: it.el, dx: was[0] - r[0], dy: was[1] - r[1] });
    }
    for (var j = 0; j < c.leaves.length; j++) {
      var lf = c.leaves[j];
      var before = prev.t[lf.key];
      var now = norm(lf.el.textContent).slice(0, 200);
      if (before !== undefined && before !== now) changed.push({ key: lf.key, el: lf.el, from: before, to: now });
    }
    // something that is new as a whole says so once, not once per word inside it
    var inside = function (el: Element) {
      for (var n = 0; n < entered.length; n++) if (entered[n].el !== el && entered[n].el.contains(el)) return true;
      return false;
    };
    entered = entered.filter(function (e) {
      return !inside(e.el);
    });
    moved = moved.filter(function (m) {
      // a thing carried along by its parent's move is not moving on its own
      for (var n = 0; n < moved.length; n++) if (moved[n].el !== m.el && moved[n].el.contains(m.el) && moved[n].dx === m.dx && moved[n].dy === m.dy) return false;
      return true;
    });
    return { moved: moved, entered: entered, changed: changed, same: same, total: c.keyed.length };
  };
  var NUM = /^([^\d-]*)(-?[\d,]*\.?\d+)(.*)$/;
  var count = function (el: Element, from: string, to: string, delay: number) {
    var a = NUM.exec(from);
    var b = NUM.exec(to);
    if (!a || !b || a[1] !== b[1] || a[3] !== b[3]) return false;
    var x = parseFloat(a[2].replace(/,/g, ''));
    var y = parseFloat(b[2].replace(/,/g, ''));
    if (!isFinite(x) || !isFinite(y) || x === y) return false;
    var dec = (b[2].split('.')[1] || '').length;
    var commas = b[2].indexOf(',') >= 0;
    var w = el.ownerDocument.defaultView;
    if (!w || !w.requestAnimationFrame) return false;
    var fmt = function (v: number) {
      var s = v.toFixed(dec);
      if (commas) s = s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
      return b![1] + s + b![3];
    };
    el.textContent = fmt(x);
    var t0 = 0;
    var step = function (ts: number) {
      if (!el.isConnected) return;
      if (!t0) t0 = ts + delay;
      var p = Math.max(0, Math.min(1, (ts - t0) / 600));
      var e = 1 - Math.pow(1 - p, 3);
      el.textContent = p >= 1 ? to : fmt(x + (y - x) * e);
      if (p < 1) w!.requestAnimationFrame(step);
    };
    w.requestAnimationFrame(step);
    return true;
  };
  var play = function (root: Element, prev: MorphSnap | null | undefined, o?: { colour?: string; delay?: number; quiet?: boolean }) {
    if (!prev) return 0;
    var doc = root.ownerDocument;
    var w = doc.defaultView;
    if (!w || typeof (root as HTMLElement).animate !== 'function') return 0;
    if (w.matchMedia && w.matchMedia('(prefers-reduced-motion: reduce)').matches) return 0;
    var d = compare(root, prev);
    var n = d.moved.length + d.entered.length + d.changed.length;
    if (!n) return 0;
    // hardly anything it had is still here: another page altogether, which arrives as a whole (Cora plays that)
    if (prev.n > 3 && d.same < prev.n * 0.25) return -1;
    // motion only: things slide to their place, new ones rise in, numbers count, changed words settle. No marks drawn
    // on the page (a dot, a ring, a glow read as cheap, and sat on the content)
    var quiet = !!(o && o.quiet);
    var ease = 'cubic-bezier(.2,.7,.2,1)';
    for (var i = 0; i < d.moved.length; i++) {
      var m = d.moved[i];
      (m.el as HTMLElement).animate([{ transform: 'translate(' + m.dx + 'px,' + m.dy + 'px)' }, { transform: 'none' }], { duration: 480, easing: ease });
    }
    for (var j = 0; j < d.entered.length; j++) {
      (d.entered[j].el as HTMLElement).animate(
        [
          { opacity: 0, transform: 'translateY(8px)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 420, delay: (quiet ? 0 : 120) + Math.min(j, 8) * 40, easing: ease, fill: 'backwards' },
      );
    }
    for (var k = 0; k < d.changed.length; k++) {
      var c = d.changed[k];
      count(c.el, c.from, c.to, 0);
      if (quiet) continue;
      (c.el as HTMLElement).animate([{ opacity: 0.3 }, { opacity: 1 }], { duration: 520, easing: 'ease-out' });
    }
    return n;
  };
  var diff = function (root: Element, prev: MorphSnap) {
    var d = compare(root, prev);
    var keys = function (a: Array<{ key: string }>) {
      return a.map(function (x) {
        return x.key;
      });
    };
    return { moved: keys(d.moved), entered: keys(d.entered), changed: keys(d.changed), same: d.same };
  };
  var point = function (root: Element, find: string, o?: { colour?: string; note?: string }) {
    var doc = root.ownerDocument;
    var w = doc.defaultView;
    var want = norm(find).toLowerCase();
    if (!w || !want || !doc.body) return false;
    var hit: Element | null = null;
    var named = root.querySelectorAll('[data-cora-key],[id]');
    for (var i = 0; i < named.length && !hit; i++) if ((named[i].getAttribute('data-cora-key') || named[i].id).toLowerCase() === want) hit = named[i];
    if (!hit) {
      // the smallest thing that says it
      var all = root.querySelectorAll('*');
      var best = Infinity;
      for (var j = 0; j < all.length; j++) {
        var el = all[j];
        if (/^(SCRIPT|STYLE|TITLE)$/.test(el.tagName)) continue;
        var t = norm(el.textContent).toLowerCase();
        if (t.length < best && t.indexOf(want) >= 0 && el.getBoundingClientRect().width > 0) {
          best = t.length;
          hit = el;
        }
      }
      // the row or card it is in, when that is close by: the whole thing is what is meant
      var up = hit ? hit.parentElement : null;
      for (var n = 0; hit && up && up !== root && n < 3; n++, up = up.parentElement) {
        if (up.matches(ROWISH) && norm(up.textContent).length < 400) {
          hit = up;
          break;
        }
      }
    }
    if (!hit) return false;
    var target = hit as HTMLElement;
    var colour = (o && o.colour) || '#818cf8';
    var calm = !!(w.matchMedia && w.matchMedia('(prefers-reduced-motion: reduce)').matches);
    // bring it to the middle of what scrolls it, and nothing else: scrollIntoView would move Cora itself around a page's frame
    var box: Element | null = target.parentElement;
    while (box && box !== doc.documentElement) {
      var oy = w.getComputedStyle(box).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && box.scrollHeight > box.clientHeight + 4) break;
      box = box.parentElement;
    }
    var tr = target.getBoundingClientRect();
    var how: ScrollBehavior = calm ? 'auto' : 'smooth';
    if (box && box !== doc.documentElement && box !== doc.body) {
      var br = box.getBoundingClientRect();
      box.scrollTo({ top: box.scrollTop + tr.top - br.top - (box.clientHeight - tr.height) / 2, behavior: how });
    } else if (doc.defaultView !== doc.defaultView!.top || root === doc.body) {
      w.scrollTo({ top: w.scrollY + tr.top - (w.innerHeight - tr.height) / 2, behavior: how });
    }
    w.setTimeout(
      function () {
        if (!target.isConnected) return;
        var r = target.getBoundingClientRect();
        var old = doc.querySelectorAll('[data-cora-point]');
        for (var x = 0; x < old.length; x++) old[x].remove();
        var ring = doc.createElement('div');
        ring.setAttribute('data-cora-point', '');
        ring.setAttribute('aria-hidden', 'true');
        ring.style.cssText = 'position:fixed;z-index:2147483646;pointer-events:none;border-radius:10px;left:' + (r.left - 6) + 'px;top:' + (r.top - 6) + 'px;width:' + (r.width + 12) + 'px;height:' + (r.height + 12) + 'px;border:1.5px solid color-mix(in srgb,' + colour + ' 80%,transparent);background:color-mix(in srgb,' + colour + ' 5%,transparent);box-sizing:border-box;';
        doc.body.appendChild(ring);
        var note = o && o.note ? norm(o.note).slice(0, 200) : '';
        var tag: HTMLElement | null = null;
        if (note) {
          tag = doc.createElement('div');
          tag.setAttribute('data-cora-point', '');
          tag.setAttribute('role', 'status');
          tag.textContent = note;
          var below = r.bottom + 44 < w!.innerHeight;
          tag.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;max-width:min(340px,80vw);padding:7px 11px 7px 12px;border-radius:8px;font:500 12.5px/1.4 system-ui,sans-serif;color:#f4f4f5;background:#1b1c22;border-left:2px solid ' + colour + ';box-shadow:0 8px 28px rgba(0,0,0,.55),0 0 0 1px rgba(255,255,255,.07);left:' + Math.max(8, Math.min(r.left - 6, w!.innerWidth - 348)) + 'px;' + (below ? 'top:' + (r.bottom + 12) + 'px' : 'bottom:' + (w!.innerHeight - r.top + 12) + 'px');
          doc.body.appendChild(tag);
        }
        var gone = function () {
          ring.remove();
          if (tag) tag.remove();
          w!.removeEventListener('scroll', gone, true);
        };
        // they sit over the page where it is now: scrolling takes them away
        w!.addEventListener('scroll', gone, { capture: true, passive: true, once: true });
        w!.setTimeout(gone, 7000);
        if (calm || typeof ring.animate !== 'function') return;
        ring.animate(
          [
            { opacity: 0, transform: 'scale(1.04)' },
            { opacity: 1, transform: 'scale(1)', offset: 0.06 },
            { opacity: 1, transform: 'scale(1)', offset: 0.9 },
            { opacity: 0, transform: 'scale(1)' },
          ],
          { duration: 7000, easing: 'ease-out' },
        );
        if (tag) tag.animate([{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none', offset: 0.08 }, { opacity: 1, offset: 0.92 }, { opacity: 0 }], { duration: 7000, easing: 'ease-out' });
      },
      calm ? 0 : 420,
    );
    return true;
  };
  var ask = function (root: Element, o: { colour?: string; send(q: AskAbout): void; done?(): void }) {
    var doc = root.ownerDocument;
    var w = doc.defaultView!;
    var colour = o.colour || '#818cf8';
    var picking = false;
    var alt = false;
    var btn: HTMLElement | null = null;
    var ring: HTMLElement | null = null;
    var over: Element | null = null;
    var where = function (el: Element | null, text: string): AskAbout {
      var q: AskAbout = { text: norm(text).slice(0, 600) };
      // the heading it is under: the last one before it on the page
      var hs = root.querySelectorAll('h1,h2,h3,h4');
      for (var i = hs.length - 1; i >= 0 && el; i--) {
        if (hs[i] === el || hs[i].contains(el)) continue;
        if (hs[i].compareDocumentPosition(el) & 4) {
          q.under = norm(hs[i].textContent).slice(0, 80);
          break;
        }
      }
      var up: Element | null = el;
      while (up && up !== root) {
        var k = up.getAttribute('data-cora-key') || up.id;
        if (k) {
          q.key = k.slice(0, 80);
          break;
        }
        up = up.parentElement;
      }
      return q;
    };
    var hide = function () {
      if (btn) btn.remove();
      btn = null;
    };
    var unring = function () {
      if (ring) ring.remove();
      ring = null;
      over = null;
    };
    // what a pick takes: the row, card or cell under the pointer, never the whole page
    var part = function (t: EventTarget | null): Element | null {
      var el = t as Element | null;
      if (!el || !el.closest || !root.contains(el) || el === root || el.closest('[data-cora-ask],[data-cora-point]')) return null;
      var row = el.closest(ROWISH);
      var pick = row && root.contains(row) && row !== root && norm(row.textContent).length <= 600 ? row : el;
      return norm(pick.textContent) ? pick : null;
    };
    var selected = function () {
      hide();
      var sel = w.getSelection();
      var text = sel ? norm(sel.toString()) : '';
      if (!sel || !text || !sel.rangeCount || !sel.anchorNode || !root.contains(sel.anchorNode)) return;
      var r = sel.getRangeAt(0).getBoundingClientRect();
      if (!r.width && !r.height) return;
      var node: Node | null = sel.anchorNode;
      var el = node && node.nodeType === 1 ? (node as Element) : node ? node.parentElement : null;
      btn = doc.createElement('button');
      btn.setAttribute('data-cora-ask', '');
      btn.textContent = 'Ask about this';
      var below = r.bottom + 40 < w.innerHeight;
      btn.style.cssText = 'position:fixed;z-index:2147483647;left:' + Math.max(8, Math.min(r.left, w.innerWidth - 140)) + 'px;top:' + (below ? r.bottom + 6 : Math.max(6, r.top - 34)) + 'px;height:28px;padding:0 11px;border:0;border-radius:8px;cursor:pointer;font:500 12.5px/28px system-ui,sans-serif;color:#f4f4f5;background:#1b1c22;border-left:2px solid ' + colour + ';box-shadow:0 10px 28px rgba(0,0,0,.45)';
      // (pressing it must not take the selection away before it is read)
      btn.addEventListener('mousedown', function (e) {
        e.preventDefault();
      });
      btn.addEventListener('click', function () {
        o.send(where(el, text));
        hide();
        if (sel) sel.removeAllRanges();
      });
      doc.body.appendChild(btn);
    };
    var up = function (e: Event) {
      if (btn && e.target === btn) return;
      w.setTimeout(selected, 0);
    };
    var move = function (e: MouseEvent) {
      alt = e.altKey;
      if (!picking && !alt) return unring();
      var el = part(e.target);
      if (el === over) return;
      unring();
      if (!el) return;
      over = el;
      var r = el.getBoundingClientRect();
      ring = doc.createElement('div');
      ring.setAttribute('data-cora-ask', '');
      ring.style.cssText = 'position:fixed;z-index:2147483646;pointer-events:none;border-radius:8px;left:' + (r.left - 4) + 'px;top:' + (r.top - 4) + 'px;width:' + (r.width + 8) + 'px;height:' + (r.height + 8) + 'px;border:1.5px solid ' + colour + ';background:color-mix(in srgb,' + colour + ' 7%,transparent)';
      doc.body.appendChild(ring);
    };
    var click = function (e: MouseEvent) {
      if (!picking && !e.altKey) return;
      var el = part(e.target);
      if (!el) return;
      e.preventDefault();
      e.stopPropagation();
      o.send(where(el, el.textContent || ''));
      unring();
      if (picking) {
        picking = false;
        doc.documentElement.style.cursor = '';
        if (o.done) o.done();
      }
    };
    var key = function (e: KeyboardEvent) {
      if (e.key === 'Escape' && picking) {
        picking = false;
        doc.documentElement.style.cursor = '';
        unring();
        if (o.done) o.done();
      }
      if (e.key === 'Alt' && e.type === 'keyup') unring();
    };
    var gone = function () {
      hide();
      unring();
    };
    doc.addEventListener('mouseup', up, true);
    doc.addEventListener('mousemove', move, true);
    doc.addEventListener('click', click, true);
    doc.addEventListener('keydown', key, true);
    doc.addEventListener('keyup', key, true);
    w.addEventListener('scroll', gone, { capture: true, passive: true });
    return {
      pick: function (on: boolean) {
        picking = on;
        if (!on) unring();
        root.ownerDocument.documentElement.style.cursor = on ? 'crosshair' : '';
      },
      off: function () {
        gone();
        doc.documentElement.style.cursor = '';
        doc.removeEventListener('mouseup', up, true);
        doc.removeEventListener('mousemove', move, true);
        doc.removeEventListener('click', click, true);
        doc.removeEventListener('keydown', key, true);
        doc.removeEventListener('keyup', key, true);
        w.removeEventListener('scroll', gone, true);
      },
    };
  };
  var extent = function (root: Element) {
    var doc = root.ownerDocument;
    var w = doc.defaultView!;
    var base = root.getBoundingClientRect();
    var l = Infinity;
    var r = -Infinity;
    var t = Infinity;
    var b = -Infinity;
    var take = function (x: DOMRect) {
      if (!x.width || !x.height) return;
      if (x.left < l) l = x.left;
      if (x.right > r) r = x.right;
      if (x.top < t) t = x.top;
      if (x.bottom > b) b = x.bottom;
    };
    var clear = function (c: string) {
      return !c || c === 'transparent' || /,\s*0\)$/.test(c);
    };
    var all = root.querySelectorAll('*');
    var range = doc.createRange();
    for (var i = 0; i < all.length && i < 3000; i++) {
      var el = all[i];
      if (/^(SCRIPT|STYLE|TITLE|META|LINK|TEMPLATE)$/.test(el.tagName) || el.hasAttribute('data-cora-ask') || el.hasAttribute('data-cora-point')) continue;
      if (/^(IMG|SVG|svg|CANVAS|VIDEO|INPUT|BUTTON|TEXTAREA|SELECT|IFRAME|HR)$/.test(el.tagName)) {
        take(el.getBoundingClientRect());
        continue;
      }
      var cs = w.getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position === 'fixed') continue;
      // what it paints of its own: a fill or an edge
      if (!clear(cs.backgroundColor) || cs.backgroundImage !== 'none' || (parseFloat(cs.borderTopWidth) > 0 && !clear(cs.borderTopColor)) || (parseFloat(cs.borderBottomWidth) > 0 && !clear(cs.borderBottomColor))) take(el.getBoundingClientRect());
      // and its own words, as wide as they run (not as wide as the box they sit in)
      for (var n = el.firstChild; n; n = n.nextSibling) {
        if (n.nodeType !== 3 || !norm(n.nodeValue)) continue;
        range.selectNodeContents(n);
        take(range.getBoundingClientRect());
      }
    }
    if (r < l || b < t) return { w: 0, h: 0 };
    // the margin it keeps on the left and at the top is kept on the other side too
    var mx = Math.max(0, Math.min(40, l - base.left));
    var my = Math.max(0, Math.min(40, t - base.top));
    // (a pixel over: at exactly its width, rounding could wrap its longest line)
    return { w: Math.ceil(r - l + 2 * mx) + 1, h: Math.ceil(b - t + 2 * my) };
  };
  return { snap: snap, play: play, diff: diff, point: point, ask: ask, extent: extent };
}

/** The kit as text, for a page's frame: defines `window.__coraMorph`. */
export const MORPH_JS = `window.__coraMorph=(${morphKit.toString()})();`;

/** A colour safe to write into a page's script (a session's colour): hex, or nothing. */
export const safeColour = (c: string | undefined): string => (c && /^(#[0-9a-f]{3,8}|(hsl|rgb)a?\([\d\s.,%/deg]+\))$/i.test(c.trim()) ? c.trim() : '#818cf8');
