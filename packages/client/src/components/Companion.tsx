import { useEffect, useMemo, useRef, useState } from 'react';
import { ComposerBox } from './Composer';
import { useBrain } from '../state/store';
import { useLive } from '../state/live';
import { loadSession } from '../state/ws';
import { swapCompanion, useCompanion } from '../state/companion';
import { chooseCompanion, companionOffers, type CompanionWhy } from '../lib/companion';
import { sessionColor, sessionName } from '../lib/format';
import { shortAge } from '../lib/navRow';
import { SpotBody, useBoardData } from './LiveBoard';
import { SpotlightPanel, useSpotSignals } from './board/Spotlight';
import { Facts, useStanding } from './board/Standing';
import { Icon } from './Icon';
import './companion.css';

/**
 * The companion pane: one other session beside the one you are in. It fills itself (lib/companion): the session you
 * just left while that one works or waits on you, else the one that has waited longest. It shows where that session
 * stands and its Spotlight, with what waits on you answerable in place, and a box to write to it. It changes when you
 * move to another session, never under your hands: the others worth a look are chips. Its name is where you choose
 * it yourself: any other session, which stays until you choose again, or Cora's choice.
 */
const WHY: Record<CompanionWhy, string> = { pinned: 'you chose it', picked: 'you turned it here', left: 'you just left it', waiting: 'waiting on you' };
const STATE: Record<string, string> = { working: 'working', thinking: 'working', 'needs-you': 'needs you', idle: 'idle', ended: 'ended' };

function useNow(ms: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export function Companion({ focus }: { focus: string }) {
  const sessions = useBrain((s) => s.sessions);
  const { prev, pin, pick, setPin, setPick, toggle } = useCompanion();
  const now = useNow(20_000);
  const choice = useMemo(() => chooseCompanion({ focus, prev, pin, pick, sessions, now }), [focus, prev, pin, pick, sessions, now]);
  // what it shows stays while you are in this session: its own choice is made as you arrive (and when that one is gone)
  const [held, setHeld] = useState<{ focus: string; id: string; why: CompanionWhy } | null>(null);
  const own = choice && (choice.why === 'left' || choice.why === 'waiting');
  const heldOk = held && held.focus === focus && held.id !== focus && sessions[held.id] && sessions[held.id].state !== 'ended' && !sessions[held.id].dismissedAt;
  const showing = !choice ? null : own && heldOk ? { id: held.id, why: held.why } : choice;
  useEffect(() => {
    if (showing && own && (!held || held.focus !== focus || held.id !== showing.id)) setHeld({ focus, ...showing });
  }, [focus, own, showing?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const offers = useMemo(() => companionOffers({ focus, showing: showing?.id ?? null, sessions, now }), [focus, showing?.id, sessions, now]);
  const s = showing ? sessions[showing.id] : null;
  // choosing it here: every other session in the list (what you choose stays until you choose again)
  const [choosing, setChoosing] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const others = useMemo(() => Object.values(sessions).filter((x) => x.id !== focus && x.state !== 'ended' && !x.dismissedAt).sort((a, b) => sessionName(a).localeCompare(sessionName(b))), [sessions, focus]);
  useEffect(() => {
    if (!choosing) return;
    const down = (e: MouseEvent) => !(e.target as HTMLElement).closest?.('.comp-pick, .comp-name') && setChoosing(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setChoosing(false);
    window.addEventListener('mousedown', down);
    window.addEventListener('keydown', key);
    return () => (window.removeEventListener('mousedown', down), window.removeEventListener('keydown', key));
  }, [choosing]);
  return (
    <aside className="comp" aria-label="Companion: another session beside this one">
      <div className="comp-h" style={s ? { ['--sc' as string]: sessionColor(s) } : undefined}>
        {/* which session is here: this is where you choose it (any other session, or leave it to Cora) */}
        <button className="comp-name" aria-haspopup="listbox" aria-expanded={choosing} onClick={() => setChoosing(!choosing)} title="Choose the session shown here">
          {s ? <i /> : null}
          <b>{s ? sessionName(s) : 'Choose a session'}</b>
          <Icon name="ChevronDown" size={12} />
        </button>
        {s && showing ? (
          <>
            <span className={`comp-state s-${s.state}`}>{STATE[s.state] ?? s.state}</span>
            <small className="comp-why">{WHY[showing.why]}</small>
            <button className="comp-b" title="Go to this session (the one you are in comes here)" aria-label="Go to this session" onClick={() => swapCompanion(s.id)}>
              <Icon name="ArrowLeftRight" size={13} />
            </button>
            <button className={`comp-b${pin === s.id ? ' on' : ''}`} aria-pressed={pin === s.id} title={pin === s.id ? 'Unpin: Cora chooses again' : 'Keep this session here'} onClick={() => setPin(pin === s.id ? null : s.id)}>
              <Icon name={pin === s.id ? 'PinOff' : 'Pin'} size={13} />
            </button>
          </>
        ) : (
          <span className="comp-why" />
        )}
        <button className="comp-b" title="Close the companion pane (\)" aria-label="Close the companion pane" onClick={() => toggle(false)}>
          <Icon name="X" size={13} />
        </button>
      </div>
      {choosing ? (
        <div className="comp-pick" role="listbox" aria-label="Session shown here" ref={list}>
          <button role="option" aria-selected={!pin} className={`comp-opt${pin ? '' : ' on'}`} onClick={() => (setPin(null), setChoosing(false))}>
            <Icon name="Sparkles" size={13} />
            <b>Cora chooses</b>
            <small>the one you left, or one waiting on you</small>
          </button>
          {others.map((x) => (
            <button key={x.id} role="option" aria-selected={pin === x.id} className={`comp-opt${pin === x.id ? ' on' : ''}`} style={{ ['--sc' as string]: sessionColor(x) }} onClick={() => (setPin(x.id), setChoosing(false))}>
              <i />
              <b>{sessionName(x)}</b>
              <small className={`s-${x.state}`}>{STATE[x.state] ?? x.state}</small>
            </button>
          ))}
          {others.length ? null : <div className="comp-opt none">No other session is open.</div>}
        </div>
      ) : null}
      {s ? (
        <Beside key={s.id} sessionId={s.id} />
      ) : (
        <div className="comp-empty">
          <Icon name="PanelRight" size={18} />
          <span>No other session to show. It fills with the session you leave, or one that waits on you.</span>
        </div>
      )}
      {offers.length ? (
        <div className="comp-offers" role="list" aria-label="Other sessions">
          {offers.map((o) => {
            const x = sessions[o.id];
            return (
              <button key={o.id} role="listitem" className={`comp-offer k-${o.kind}`} style={{ ['--sc' as string]: sessionColor(x) }} onClick={() => setPick(o.id)} title="Show this session here">
                <i />
                <b>{sessionName(x)}</b>
                <small>{o.kind === 'needs' ? 'needs you' : o.kind === 'asked' ? `asked ${shortAge(Math.max(0, now - (o.since ?? now)))}` : 'working'}</small>
              </button>
            );
          })}
        </div>
      ) : null}
    </aside>
  );
}

/** The session beside you: where it stands, its Spotlight, and a box to write to it. */
function Beside({ sessionId }: { sessionId: string }) {
  useEffect(() => void loadSession(sessionId), [sessionId]);
  const data = useBoardData(sessionId);
  const signals = useSpotSignals(sessionId, data);
  const { facts } = useStanding(sessionId, data);
  const [spotPin, setSpotPin] = useState<string | undefined>();
  const guest = useLive((l) => l.role === 'guest');
  return (
    <>
      {facts.length ? (
        <div className="comp-facts">
          <Facts facts={facts} />
        </div>
      ) : null}
      <div className="comp-spot">
        {/* (the Spotlight's styles are the board's) */}
        <div className="live-board comp-board">
          <SpotlightPanel sessionId={sessionId} data={data} signals={signals} pin={spotPin} onPin={setSpotPin} render={(sp) => <SpotBody spot={sp} sessionId={sessionId} data={data} />} />
        </div>
      </div>
      {guest ? null : <Reply sessionId={sessionId} />}
    </>
  );
}

/** A line to that session, without going to it. */
/** Writing to it from here: the composer itself (its draft, files, `/` commands, earlier prompts, stop), under it. */
function Reply({ sessionId }: { sessionId: string }) {
  const live = useBrain((b) => b.terminals.some((t) => t.sessionId === sessionId && t.alive));
  if (!live) return <div className="comp-reply off">Its terminal is not running here. Go to it to resume.</div>;
  return (
    <div className="comp-reply box">
      <ComposerBox key={sessionId} sessionId={sessionId} beside />
    </div>
  );
}
