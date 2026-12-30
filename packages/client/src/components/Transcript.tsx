import { useEffect, useMemo, useRef, useState } from 'react';
import { loadOlder, useOlder } from '../state/ws';
import { useVirtualizer } from '@tanstack/react-virtual';
import { sessionEvents, useBrain } from '../state/store';
import { buildSteps } from '../lib/steps';
import { buildTurns } from '../lib/turns';
import { agentColor } from '../lib/format';
import { Icon } from './Icon';
import { LiveBlock } from './LiveBlock';
import { useCursorStep } from '../lib/replay';
import { Follow } from '../lib/follow';
import { FoldView, StepView } from './StepView';
import { hitRows, placesIn, showsWhenFolded, stepHit, stepHits } from '../lib/find';
import { keep } from '../lib/kept';
import { TurnView } from './TurnView';

export function Transcript({ sessionId }: { sessionId: string }) {
  const version = useBrain((s) => s.versions[sessionId]);
  const agents = useBrain((s) => s.agents);
  const filter = useBrain((s) => s.agentFilter);
  const setFilter = useBrain((s) => s.setAgentFilter);
  const hosted = useBrain((s) => s.prefs.collapseHosted && s.terminals.some((t) => t.sessionId === sessionId && t.alive));
  useBrain((s) => s.sessions[sessionId]?.color); // re-render when main's colour changes
  const [q, setQ] = useState('');
  const events = sessionEvents(sessionId);

  const sessionAgents = useMemo(
    () => Object.values(agents).filter((a) => a.sessionId === sessionId).sort((a, b) => (a.agentId === 'main' ? -1 : b.agentId === 'main' ? 1 : a.startedAt - b.startedAt)),
    [agents, sessionId],
  );
  // which subagent each spawn started: rebuilt (and the steps with it) only when that changes, not on every agent update
  const spawnSig = sessionAgents.filter((a) => a.parentToolUseId).map((a) => `${a.parentToolUseId}>${a.agentId}`).join('|');
  const childBySpawn = useMemo(() => new Map(spawnSig ? spawnSig.split('|').map((x) => x.split('>') as [string, string]) : []), [spawnSig]);
  // (finding hides nothing: the steps and turns stay as they are, the rows that hold the words are stepped through)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const steps = useMemo(() => buildSteps(events, filter, childBySpawn), [version, filter, childBySpawn]);
  // "All": the transcript as turns (a prompt, its work as one line, the answer); an agent's own tab keeps the steps
  const live = useBrain((st) => ['working', 'thinking', 'needs-you'].includes(st.sessions[sessionId]?.state ?? ''));
  const asTurns = filter === 'all';
  const turns = useMemo(() => (asTurns ? buildTurns(steps, live) : []), [steps, live, asTurns]);
  const count = asTurns ? turns.length : steps.length;
  const rowKey = (i: number) => (asTurns ? turns[i]?.key : steps[i]?.key) ?? i;
  // the rows that hold what you look for, top to bottom, and the one the find is on (it starts at the newest)
  const hits = useMemo(() => (q.trim() ? hitRows(asTurns ? turns : steps, stepHits(steps, q)) : []), [q, steps, turns, asTurns]);
  const [at, setAt] = useState(-1);
  const hitAt = at >= 0 && at < hits.length ? hits[at] : -1;

  const [searching, setSearching] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const sizer = useRef<HTMLDivElement>(null);
  // whether we keep the newest activity in view (lib/follow); `follow` mirrors it for rendering the button
  const [fol] = useState(() => new Follow());
  const [follow, setFollow] = useState(true);
  const [unseen, setUnseen] = useState(false);
  // Row heights are cached per step, not per index: steps shift when events land mid-list or the filter changes.
  // No virt.measure() on expand: it clears every cached height, and only rows that resize get measured again (the
  // rest fall back to the estimate and overlap). The ResizeObserver behind measureElement re-measures changed rows.
  const virt = useVirtualizer({ count, getScrollElement: () => scroller.current, estimateSize: () => (asTurns ? 160 : 90), overscan: 6, getItemKey: rowKey });
  // a place you were taken to (a search hit, an explain's moment): scroll to its step and mark it
  const turnOf = (i: number) => (asTurns ? Math.max(0, turns.findIndex((t) => t.stepKeys.includes(steps[i]?.key))) : i);
  const older = useOlder((o) => !!o[sessionId]);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const atCursor = useCursorStep(sessionId, steps, (i) => virt.scrollToIndex(turnOf(i), { align: asTurns ? 'start' : 'center' }));

  // New activity, or another session / agent: a new view starts following here, in the same effect that scrolls,
  // so it lands at its end even when the last view was scrolled up.
  const view = `${sessionId}\n${filter}`;
  useEffect(() => {
    if (fol.setView(view)) {
      setFollow(true);
      setUnseen(false);
    }
    if (!count) return;
    if (fol.following) virt.scrollToIndex(count - 1, { align: 'end' });
    else setUnseen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count, version, view]);
  // The feed getting shorter (the terminal opening a dialog, live-activity rows) or rows growing after they were
  // measured fire no scroll event and bring no new event: keep the end in view while following.
  useEffect(() => {
    const el = scroller.current;
    const inner = sizer.current;
    if (!el || !inner) return;
    const ro = new ResizeObserver(() => fol.resized(el));
    ro.observe(el);
    ro.observe(inner);
    return () => ro.disconnect();
  }, [fol]);

  // Finding. A new search starts at its newest row; Enter goes to the one before, Shift+Enter to the one after.
  const findBox = useRef<HTMLInputElement>(null);
  const goHit = (i: number) => {
    setAt(i);
    const row = hits[i];
    if (row == null) return;
    // the words are only inside the turn's steps: open them
    const t = asTurns ? turns[row] : undefined;
    if (t && !showsWhenFolded(t, q)) keep(`${t.key}#work`, true);
    fol.following = false;
    setFollow(false);
    virt.scrollToIndex(row, { align: 'center' });
  };
  useEffect(() => {
    if (!q.trim()) return setAt(-1);
    goHit(hits.length - 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, filter, sessionId]);
  const closeFind = () => (setQ(''), setSearching(false));
  // Ctrl+F (Cmd+F) with the transcript on show opens the find (not from a terminal: that key is the shell's there)
  const pane = useRef<HTMLElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'f') return;
      if (!pane.current?.offsetParent || (e.target as Element | null)?.closest?.('.xterm, webview')) return;
      e.preventDefault();
      setSearching(true);
      requestAnimationFrame(() => (findBox.current?.focus(), findBox.current?.select()));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // The words, marked where they show (the browser's own highlights: nothing in the page is changed). Rows come and
  // go as you scroll and folds open: marked again when the feed's content changes.
  useEffect(() => {
    const el = sizer.current;
    const marks = (globalThis as { CSS?: { highlights?: Map<string, unknown> } }).CSS?.highlights;
    const Mark = (globalThis as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
    if (!el || !marks || !Mark) return;
    const clear = () => {
      marks.delete('cora-find');
      marks.delete('cora-find-at');
    };
    if (!q.trim()) return clear();
    const n = q.trim().length;
    let frame = 0;
    const paint = () => {
      frame = 0;
      const all: Range[] = [];
      const here: Range[] = [];
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = walk.nextNode(); node && all.length < 2000; node = walk.nextNode()) {
        const places = placesIn(node.nodeValue ?? '', q);
        if (!places.length) continue;
        const onRow = (node.parentElement?.closest('[data-index]') as HTMLElement | null)?.dataset.index === String(hitAt);
        for (const i of places) {
          const r = document.createRange();
          r.setStart(node, i);
          r.setEnd(node, i + n);
          (onRow ? here : all).push(r);
        }
      }
      marks.set('cora-find', new Mark(...all));
      marks.set('cora-find-at', new Mark(...here));
    };
    const soon = () => (frame ||= requestAnimationFrame(paint));
    soon();
    const mo = new MutationObserver(soon);
    mo.observe(el, { childList: true, subtree: true, characterData: true });
    return () => {
      mo.disconnect();
      cancelAnimationFrame(frame);
      clear();
    };
  }, [q, hitAt]);

  const onScroll = () => {
    const atBottom = fol.scrolled(scroller.current!);
    setFollow(atBottom);
    if (atBottom) setUnseen(false);
  };

  return (
    <aside className="journal" ref={pane}>
      {!searching && !q && !sessionAgents.some((a) => a.agentId !== 'main') ? (
        <button className="jfind jfloat" title="Find in the transcript (Ctrl+F)" aria-label="Find in the transcript" onClick={() => setSearching(true)}>
          <Icon name="Search" size={13} />
        </button>
      ) : (
      <div className="jhead">
        {searching || q ? (
          <div className="jsearch">
            <Icon name="Search" size={13} />
            <input
              ref={findBox}
              autoFocus
              aria-label="Find in the transcript"
              placeholder="Find in the transcript…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') closeFind();
                else if (e.key === 'Enter' && hits.length) (e.preventDefault(), goHit(stepHit(hits.length, at, e.shiftKey ? 1 : -1)));
              }}
            />
            {q.trim() ? (
              <span className="jcount" aria-live="polite">
                {hits.length ? `${at + 1} of ${hits.length}` : 'none'}
              </span>
            ) : null}
            <button className="jx" disabled={!hits.length} title="The one before (Enter)" aria-label="Previous match" onClick={() => goHit(stepHit(hits.length, at, -1))}>
              <Icon name="ChevronUp" size={13} />
            </button>
            <button className="jx" disabled={!hits.length} title="The one after (Shift+Enter)" aria-label="Next match" onClick={() => goHit(stepHit(hits.length, at, 1))}>
              <Icon name="ChevronDown" size={13} />
            </button>
            <button className="jx" title="Close (Esc)" aria-label="Close the find" onClick={closeFind}>
              <Icon name="X" size={12} />
            </button>
          </div>
        ) : (
          <div className="chips">
            <div className="chips-scroll" onWheel={(e) => e.deltaY && (e.currentTarget.scrollLeft += e.deltaY)}>
            <button className={`chip${filter === 'all' ? ' on' : ''}`} aria-pressed={filter === 'all'} title="Everything, as turns" onClick={() => setFilter('all')}>
              All
            </button>
            {sessionAgents.map((a) => (
              <button key={a.agentId} className={`chip${filter === a.agentId ? ' on' : ''}${a.state === 'done' ? ' done' : ''}`} aria-pressed={filter === a.agentId} title={`Only ${a.agentId === 'main' ? 'main' : a.label}'s steps · ${a.state === 'done' ? 'done' : a.state === 'idle' ? 'idle' : 'working'}`} onClick={() => setFilter(a.agentId)}>
                <i style={{ background: agentColor(a) }} />
                {a.agentId === 'main' ? 'main' : a.label}
                {a.state !== 'done' && a.state !== 'idle' ? <span className="cl" /> : null}
              </button>
            ))}
            </div>
            <button className="jfind" title="Find in the transcript (Ctrl+F)" aria-label="Find in the transcript" onClick={() => setSearching(true)}>
              <Icon name="Search" size={13} />
            </button>
          </div>
        )}
      </div>
      )}
      <div className={`feed${filter !== 'all' ? ' single' : ''}`} ref={scroller} onScroll={onScroll}>
        {/* a long session loads its newest events: the ones before them on request (the timeline's strip was the only way) */}
        {older ? (
          <div className="t-older">
            <button
              disabled={loadingOlder}
              onClick={() => {
                setLoadingOlder(true);
                void loadOlder(sessionId).finally(() => setLoadingOlder(false));
              }}
            >
              {loadingOlder ? 'Loading…' : 'Load earlier'}
            </button>
          </div>
        ) : null}
        <div ref={sizer} style={{ height: virt.getTotalSize(), position: 'relative' }}>
          {virt.getVirtualItems().map((vi) => {
            const t = asTurns ? turns[vi.index] : undefined;
            const st = asTurns ? undefined : steps[vi.index];
            const here = t ? !!atCursor && t.stepKeys.includes(atCursor) : st?.key === atCursor;
            return (
              <div key={rowKey(vi.index)} data-index={vi.index} ref={virt.measureElement} className={[here ? 'at-cursor' : '', vi.index === hitAt ? 'find-at' : ''].join(' ').trim() || undefined} style={{ position: 'absolute', top: 0, left: 0, right: 0, transform: `translateY(${vi.start}px)` }}>
                {t ? <TurnView turn={t} sessionId={sessionId} hosted={hosted} newest={vi.index === count - 1} /> : st?.fold ? <FoldView step={st} sessionId={sessionId} hosted={hosted} /> : st ? <StepView step={st} sessionId={sessionId} hosted={hosted} /> : null}
              </div>
            );
          })}
        </div>
        {!steps.length ? <div className="empty">Nothing yet.</div> : null}
      </div>
      <LiveBlock sessionId={sessionId} />
      {!follow && count ? (
        <button
          className={`more${unseen ? ' new' : ''}`}
          title={unseen ? 'There is new activity: go to the end' : 'Go to the end'}
          onClick={() => {
            fol.resume(scroller.current!);
            setFollow(true);
            setUnseen(false);
            virt.scrollToIndex(count - 1, { align: 'end' });
          }}
        >
          <Icon name="ArrowDown" size={12} /> {unseen ? 'new activity' : 'latest'}
        </button>
      ) : null}
    </aside>
  );
}
