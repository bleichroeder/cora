import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePeeked } from '../state/peeked';
import { useBrain } from '../state/store';
import { peekPlace, wanting, type PeekPlace } from '../lib/askPeek';
import { sessionColor, sessionName } from '../lib/format';
import { Icon } from './Icon';
import { NeedsYou } from './NeedsYou';
import './askPeek.css';

type At = PeekPlace & { sessionId: string };
const same = (a: At | null, b: At | null) => a === b || (!!a && !!b && a.sessionId === b.sessionId && a.left === b.left && a.top === b.top && a.arrow === b.arrow);

/**
 * A session that needs your answer while you're somewhere else: its card (allow, deny, answer: the same card its own
 * view shows) pops off its row in the nav, so you answer without leaving what you're in. Not for a session whose card
 * is already in front of you (its own view, a board panel), nor one with no row showing (folded away: its toast and
 * its group's count say so). One at a time, the longest-waiting first.
 */
export function AskPeek() {
  const pending = useBrain((s) => s.pending);
  const terminals = useBrain((s) => s.terminals);
  const sessions = useBrain((s) => s.sessions);
  const setFocus = useBrain((s) => s.setFocus);
  const [away, setAway] = useState<string[]>([]);
  const all = useMemo(() => wanting(pending, terminals), [pending, terminals]);
  const list = useMemo(() => all.filter((w) => !away.includes(w.key)), [all, away]);
  const [at, setAt] = useState<At | null>(null);
  const box = useRef<HTMLDivElement>(null);

  const place = useCallback(() => {
    let next: At | null = null;
    // a tablet held upright or a phone has no nav on show to pop the card off: it sits under the top bar, no arrow
    const rails = [...document.querySelectorAll<HTMLElement>('.rail, .tb-rail')].filter((e) => !e.closest('.tb-drawer') && e.getClientRects().length > 0);
    for (const w of list) {
      const id = CSS.escape(w.sessionId);
      // its card is already in front of you: no second copy
      if ([...document.querySelectorAll<HTMLElement>(`.needs-you[data-ny="${id}"]:not(.peek)`)].some((e) => e.getClientRects().length > 0)) continue;
      if (!rails.length) {
        next = { sessionId: w.sessionId, left: Math.max(12, Math.round((window.innerWidth - 440) / 2)), top: 52, arrow: -1 };
        break;
      }
      const row = rails.map((r) => r.querySelector<HTMLElement>(`[data-ping="ses:${id}"]`)).find((r) => r?.getClientRects().length);
      const nav = row?.closest('.rail, .tb-rail')?.getBoundingClientRect();
      if (!row || !nav) continue;
      const r = row.getBoundingClientRect();
      // scrolled out of sight in the nav: point at the edge of the list it's past
      const sc = row.closest('.rail-scroll, .tb-sessions')?.getBoundingClientRect();
      const top = sc ? Math.max(sc.top - r.height / 2, Math.min(r.top, sc.bottom - r.height / 2)) : r.top;
      next = { sessionId: w.sessionId, ...peekPlace({ top, height: r.height }, nav.right, box.current?.offsetHeight ?? 220, window.innerHeight) };
      break;
    }
    setAt((prev) => (same(prev, next) ? prev : next));
  }, [list]);
  // after every render (the card's own height is known then), and as the nav scrolls, folds or the window changes
  useLayoutEffect(place);
  useEffect(() => {
    const t = setInterval(place, 600);
    window.addEventListener('resize', place);
    document.addEventListener('scroll', place, true);
    return () => (clearInterval(t), window.removeEventListener('resize', place), document.removeEventListener('scroll', place, true));
  }, [place]);
  const shown = at?.sessionId ?? null;
  useEffect(() => {
    usePeeked.setState({ sessionId: shown });
    return () => usePeeked.setState({ sessionId: null });
  }, [shown]);

  const w = at && list.find((x) => x.sessionId === at.sessionId);
  const s = at ? sessions[at.sessionId] : undefined;
  if (!at || !w) return null;
  const more = list.length - 1;
  return createPortal(
    <div ref={box} className={`ask-peek${at.arrow < 0 ? ' free' : ''}`} style={{ left: at.left, top: at.top, ['--arrow' as never]: `${at.arrow}px`, ['--sc' as never]: s ? sessionColor(s) : 'var(--ink3)' }} role="dialog" aria-label={`${s ? sessionName(s) : 'A session'} needs you`}>
      <div className="ap-h">
        <i />
        <b>{s ? sessionName(s) : 'A session'}</b>
        <span>needs you{more > 0 ? ` · ${more} more waiting` : ''}</span>
        <span className="ap-sp" />
        <button title="Open the session" aria-label="Open the session" onClick={() => setFocus(at.sessionId)}>
          <Icon name="ArrowUpRight" size={13} />
        </button>
        <button title="Put this away (it's still waiting: its row says so)" aria-label="Put this away" onClick={() => setAway((a) => [...a.slice(-40), w.key])}>
          <Icon name="X" size={13} />
        </button>
      </div>
      <NeedsYou sessionId={at.sessionId} peek />
    </div>,
    document.body,
  );
}
