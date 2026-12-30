import { useEffect, useMemo, useRef, useState } from 'react';
import { useVideos } from '../../state/videos';
import { dockSpotlight } from '../../state/boardDock';
import { ciActive } from '@cora/shared';
import { useBrain, sessionEvents } from '../../state/store';
import { choose, others, parseKey, remember, spotKey, spotName, ASKABLE, PICKABLE, USE_HOLD_MS, type Spot, type SpotKind, type SpotSignals } from '../../lib/spotlight';
import { TEST_CMD, testCounts } from '../../lib/testRuns';
import { useFollowed } from '../CiStrip';
import { Icon } from '../Icon';
import { AskedStrip } from '../WaitingQueue';
import { useLive } from '../../state/live';
import { usePreviews, useWatchPreview } from '../../state/preview';
import type { BoardData } from '../LiveBoard';

/**
 * The Spotlight: whatever matters in the session now (lib/spotlight decides), shown with the panel it is and a word on
 * why. It reads the session as it goes: test runs, the pipeline, a workflow run, live explains,
 * edits, background commands, and Claude's asks (the spotlight tool).
 *
 * Its bar says what else is live (a click turns it to one), steps back to what it showed before, and opens anything
 * else by name; turned by hand it stays there until you say Follow. It never changes under your hands: while you
 * scroll, click or type in what it shows, it holds. What waits on you (an approval, a question) shows in a band above
 * what you're looking at, not in its place, unless there is nothing else to look at.
 */
const onPage: ReadonlySet<string> = new Set();

/** What the Spotlight goes by, read from the session as it goes (the board reads it too, for the mark on the Spotlight's tab). */
export function useSpotSignals(sessionId: string, data: BoardData): SpotSignals {
  const version = useBrain((s) => s.versions[sessionId]);
  const needs = useBrain((s) => s.pending.filter((p) => p.sessionId === sessionId).length);
  const recapAt = useBrain((s) => s.sessions[sessionId]?.recap?.at);
  // a workflow run going (the newest): the run tree, which opens on it
  const workflow = useBrain((s) => s.workflows[sessionId]?.findLast((r) => r.state === 'running'));
  const failedRun = useBrain((s) => {
    const r = s.workflows[sessionId]?.at(-1);
    return r?.state === 'failed' ? (r.endedAt ?? r.startedAt) : undefined;
  });
  const f = useFollowed(sessionId, 3600_000);
  const tick = Math.floor(data.now / 5000);
  const seen = useMemo(() => {
    let asked: SpotSignals['asked'];
    let editAt: number | undefined;
    let editFile: string | undefined;
    let plan: SpotSignals['plan'];
    let planId: string | undefined;
    let testsFailedAt: number | undefined;
    let journalAt: number | undefined;
    const tests = new Map<string, boolean>();
    for (const e of sessionEvents(sessionId)) {
      if (e.kind !== 'tool' || !e.tool) continue;
      const name = e.tool.name;
      if (e.phase === 'start') {
        if (name === 'ExitPlanMode' && typeof (e.tool.input as { plan?: unknown } | undefined)?.plan === 'string') (plan = { at: e.ts, waiting: true }), (planId = e.toolUseId);
        if (/__spotlight$/.test(name)) {
          const i = (e.tool.input ?? {}) as { panel?: string; explain?: string; reason?: string };
          // (a page the session drew is on its Flux, never here: asking for one brings the Flux forward, in App)
          if (i.panel !== 'explain' && ASKABLE.includes(i.panel as SpotKind)) asked = { k: i.panel as SpotKind, ...(i.explain ? { title: i.explain } : {}), ...(i.reason ? { why: i.reason } : {}), at: e.ts };
        }
        if ((name === 'Bash' || name === 'PowerShell') && e.toolUseId && TEST_CMD.test(String((e.tool.input as { command?: unknown } | undefined)?.command ?? e.tool.summary ?? ''))) tests.set(e.toolUseId, true);
      } else {
        if (e.tool.change && !e.tool.failed) (editAt = e.ts), (editFile = e.tool.change.path.split(/[\\/]/).pop());
        if (name === 'ExitPlanMode' && plan && e.toolUseId === planId) plan = { ...plan, waiting: false };
        if (/__journal$/.test(name) && !e.tool.failed) journalAt = e.ts;
        if (e.toolUseId && tests.has(e.toolUseId)) {
          tests.set(e.toolUseId, false);
          if (e.tool.failed || (testCounts(String(e.tool.preview ?? ''))?.fail ?? 0) > 0) testsFailedAt = e.ts;
          else testsFailedAt = undefined;
        }
      }
    }
    return { asked, editAt, ...(editFile ? { editFile } : {}), ...(plan ? { plan } : {}), testsFailedAt, ...(journalAt ? { journalAt } : {}), testsRunning: [...tests.values()].some(Boolean) };
  }, [sessionId, version, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  // its newest debrief video (being made, or just made)
  const video = useVideos((v) => v.jobs.filter((j) => j.sessionId === sessionId).at(-1));
  // what the session draws (its explains, its live pages) is its Flux's, not the Spotlight's: this panel follows
  // the work itself (tests, the pipeline, its plan, its edits)
  const asked = seen.asked;
  // an agent given its own worktree finished: what it left there is its result
  const worktreeDoneAt = data.d.agents.reduce<number | undefined>((at, x) => (x.a.worktree && x.a.endedAt && x.a.endedAt > (at ?? 0) ? x.a.endedAt : at), undefined);
  // its turn is over and it asked you something
  const waiting = useBrain((s) => (s.sessions[sessionId]?.state === 'idle' ? s.sessions[sessionId]?.waiting : null));
  // the dev server it started, once its output names an address
  useWatchPreview(sessionId, data.d.tasks);
  const previewAt = usePreviews((p) => p.of[sessionId]?.foundAt);
  const signals: SpotSignals = {
    now: data.now,
    needs,
    ...seen,
    ...(asked ? { asked } : {}),
    ...(f ? { pipeline: { active: ciActive(f.p.status), ...(f.p.status === 'failed' && f.p.finishedAt ? { failedAt: f.p.finishedAt } : {}) } } : {}),
    background: data.d.tasks.filter((t) => t.status === 'running').length,
    ...(recapAt ? { recapAt } : {}),
    ...(workflow ? { workflow: { name: workflow.name, startedAt: workflow.startedAt } } : {}),
    ...(failedRun ? { workflowFailedAt: failedRun } : {}),
    ...(worktreeDoneAt ? { worktreeDoneAt } : {}),
    ...(previewAt ? { previewAt } : {}),
    ...(waiting?.ask ? { ask: { text: waiting.ask, since: waiting.since } } : {}),
    ...(video ? { video: { making: video.stage !== 'ready' && video.stage !== 'failed', ...(video.stage === 'ready' ? { readyAt: video.createdAt } : {}) } } : {}),
  };
  return signals;
}

export function SpotlightPanel({ sessionId, data, signals, pin, onPin, render }: { sessionId: string; data: BoardData; signals: SpotSignals; /** what you turned it to */ pin?: string; onPin(pin?: string): void; render(spot: Spot): React.ReactNode }) {
  // (a page pinned here before pages moved to the Flux is no longer a pin)
  if (pin?.startsWith('explain:')) pin = undefined;
  const item = { pin };
  const needs = signals.needs;
  // (a guest watching does not answer for you)
  const guest = useLive((l) => l.role === 'guest');
  // while it's up, explains land here rather than opening over the board
  useEffect(() => dockSpotlight(sessionId), [sessionId]);
  // what it shows, and since when (kept while the panel is up)
  const cur = useRef<{ spot: Spot; since: number } | null>(null);
  // when you last used what it shows: it holds under your hands
  const used = useRef(0);
  const body = useRef<HTMLDivElement>(null);
  const inside = useRef(false);
  // (a page in a frame keeps its own clicks and keys: the keyboard being in it, with the pointer over it, is use)
  const a = document.activeElement;
  if (inside.current && a && (a.tagName === 'IFRAME' || a.tagName === 'WEBVIEW') && body.current?.contains(a)) used.current = Date.now();
  const inUse = !!cur.current && Date.now() - used.current < USE_HOLD_MS;
  // what waits on you goes beside what you're looking at, not over it
  const needsHere = needs > 0 && !onPage.has('needs');
  let spot = choose({ ...signals, needs: 0 }, cur.current, onPage, item.pin, inUse ? data.now : undefined);
  // (with nothing else to look at, it is the thing to look at)
  if (needsHere && !item.pin && !inUse && spot.prio === 0) spot = { k: 'needs', why: needs === 1 ? 'Waiting on you' : `${needs} waiting on you`, prio: 100 };
  const band = needsHere && spot.k !== 'needs';
  const key = spotKey(spot);
  // what it showed before (for Back)
  const hist = useRef<string[]>([]);
  if (!cur.current || spotKey(cur.current.spot) !== key) {
    if (cur.current) hist.current = remember(hist.current, spotKey(cur.current.spot));
    cur.current = { spot, since: data.now };
  } else cur.current.spot = spot;
  const before = hist.current.filter((k) => k !== key && (!k.startsWith('explain:') || data.explains.some((x) => x.title === k.slice(8)))).at(-1);
  const back = before ? parseKey(before) : null;
  const more = others({ ...signals, needs: 0 }, spot).filter((c) => !onPage.has(c.k) || c.prio >= 90);
  const [menu, setMenu] = useState(false);
  const menuEl = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const off = (e: PointerEvent) => !menuEl.current?.contains(e.target as Node) && setMenu(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false);
    document.addEventListener('pointerdown', off, true);
    document.addEventListener('keydown', esc);
    return () => (document.removeEventListener('pointerdown', off, true), document.removeEventListener('keydown', esc));
  }, [menu]);
  const turn = (k: string) => {
    used.current = 0;
    setMenu(false);
    onPin(k);
  };
  const touch = () => (used.current = Date.now());
  return (
    <div className={`lb-spot${item.pin ? ' pinned' : ''}`}>
      <div className="lb-spot-h">
        {back ? (
          <button className="ib" title={`Back to ${spotName(back)}`} aria-label={`Back to ${spotName(back)}`} onClick={() => ((hist.current = hist.current.filter((k) => k !== before)), turn(before!))}>
            <Icon name="ArrowLeft" size={13} />
          </button>
        ) : null}
        <span className={`dot${spot.prio >= 60 ? ' hot' : ''}`} />
        <b>{spotName(spot)}</b>
        <span className="why">{inUse && !item.pin ? 'Holding while you use it' : spot.why}</span>
        <span className="sp" />
        {/* what else is live: a click turns it there */}
        <div className="lb-spot-more" role="list" aria-label="Also live">
          {more.slice(0, 4).map((c) => (
            <button key={spotKey(c)} role="listitem" className={`lb-spot-chip${c.prio >= 60 ? ' hot' : ''}`} title={`${c.why}: show it`} onClick={() => turn(spotKey(c))}>
              <i />
              <span>{spotName(c)}</span>
            </button>
          ))}
        </div>
        {item.pin ? (
          <button className="lb-spot-follow" title="Follow what happens again" onClick={() => ((used.current = 0), onPin(undefined))}>
            <Icon name="Radio" size={12} /> Follow
          </button>
        ) : (
          <button className="ib" title="Keep showing this" aria-label="Keep showing this" onClick={() => onPin(key)}>
            <Icon name="Pin" size={12} />
          </button>
        )}
        <div className="lb-spot-menu-w" ref={menuEl}>
          <button className={`ib${menu ? ' on' : ''}`} title="Show something else" aria-label="Show something else" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
            <Icon name="ChevronDown" size={13} />
          </button>
          {menu ? (
            <div className="lb-spot-menu" role="menu">
              {PICKABLE.filter((k) => !onPage.has(k)).map((k) => (
                <button key={k} role="menuitem" className={k === spot.k ? 'on' : ''} onClick={() => turn(k)}>
                  {spotName({ k })}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>
      {band ? (
        <div className="lb-spot-band">{render({ k: 'needs', why: '', prio: 100 })}</div>
      ) : signals.ask && spot.k !== 'needs' && !guest ? (
        // its turn ended on a question: the question, how long it has waited, and Yes
        <div className="lb-spot-band ask">
          <AskedStrip sessionId={sessionId} />
        </div>
      ) : null}
      <div key={key} ref={body} className="lb-spot-b" onPointerDownCapture={touch} onWheelCapture={touch} onKeyDownCapture={touch} onPointerEnter={() => (inside.current = true)} onPointerLeave={() => (inside.current = false)}>
        {render(spot)}
      </div>
    </div>
  );
}
