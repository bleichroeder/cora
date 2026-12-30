import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { shortToolName } from '@cora/shared';
import { sessionEvents, useBrain } from '../state/store';
import { decide } from '../state/ws';
import { useCi } from '../state/ci';
import { sessionColor, sessionName, prettyModel } from '../lib/format';
import { sessionNow } from '../lib/sessionNow';
import { cardState } from '../lib/cardState';
import { useSessionVoices, useVoiceList, voiceOf, voicePool, type Voice } from '../lib/sessionVoices';
import { speak, startListening, stopListening, useVoice } from '../lib/voice';
import { wantsTo } from '../lib/asks';
import { openSettings } from './SettingsModal';
import { CoraOrb } from './CoraOrb';
import { useWidth } from './OrbReach';
import { webChangeText } from '@cora/shared';
import { webChangeLink } from '../state/webChanges';
import { useWeb } from '../state/web';
import type { CoraState } from '../state/orchestrator';
import { DebriefAsk } from './DebriefAsk';
import { Icon } from './Icon';
import { useCardSize } from '../lib/cardSize';
import './sessionCard.css';

const clock = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
};
const age = (ms: number) => (ms < 3_600_000 ? `${Math.max(1, Math.round(ms / 60_000))}m` : ms < 86_400_000 ? `${Math.floor(ms / 3_600_000)}h ${Math.round((ms % 3_600_000) / 60_000)}m` : `${Math.round(ms / 86_400_000)}d`);
/** A cell around the orb: a small label over its value. */
type Cell = { k: string; v: ReactNode; title?: string };
/** A pipeline's status in a word, and its colour. */
const PIPE: Partial<Record<string, [string, string]>> = { success: ['passed', 'ok'], failed: ['failed', 'bad'], running: ['running', 'run'], pending: ['pending', 'run'], created: ['pending', 'run'], preparing: ['pending', 'run'], waiting_for_resource: ['waiting', 'run'], manual: ['manual', 'idle'], canceled: ['canceled', 'idle'], skipped: ['skipped', 'idle'], scheduled: ['scheduled', 'idle'] };
const at = (ts: number) => new Date(ts).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

/**
 * The session's own card, above its Transcript, Explains and Changes: its orb (Cora's, in the session's colour, with
 * all its moves: thinking, working, waiting on you, speaking in the session's own voice), its name and state, and the
 * facts about it; what it's waiting on, with your answer. Hold the orb to talk to it. Two sizes: compact (one strip and
 * a line of facts, the default) and full (the large orb with its facts around it).
 */
export function SessionCard({ sessionId }: { sessionId: string }) {
  const s = useBrain((st) => st.sessions[sessionId]);
  const version = useBrain((st) => st.versions[sessionId]);
  // (the store's list as it is: a filtered copy would be new every time and redraw without end)
  const allPending = useBrain((st) => st.pending);
  const pending = useMemo(() => allPending.filter((p) => p.sessionId === sessionId), [allPending, sessionId]);
  const hosted = useBrain((st) => st.terminals.some((t) => t.sessionId === sessionId && t.alive));
  const branch = useCi((c) => c.links[sessionId]?.repo?.branch);
  const pipe = useCi((c) => {
    const l = c.links[sessionId]?.pipelines;
    const k = l?.length ? l.reduce((a, b) => (b.at > a.at ? b : a)).key : null;
    return k ? c.pipelines[k] : undefined;
  });
  const agents = useBrain((st) => Object.values(st.agents).filter((a) => a.sessionId === sessionId && a.agentId !== 'main' && !a.endedAt).length);
  const voice = useVoice((v) => v.settings);
  const reading = useVoice((v) => (v.reading?.sessionId === sessionId && !v.reading.id.startsWith('cora') ? v.reading : null));
  const listening = useVoice((v) => v.ptt.sessionId === sessionId && (v.ptt.phase === 'listening' || v.ptt.phase === 'finishing'));
  const kept = useSessionVoices((v) => v.by);
  const voiceList = useVoiceList((v) => v.list);
  const [voices, setVoices] = useState(false);
  // its size: compact unless you opened it up (Settings › Appearance, or the card's own corner button)
  const size = useCardSize((st) => st.session);
  const was = useBrain((st) => st.prefs.sessionCard);
  const compact = (size ?? was) !== 'full';
  const resize = (to: 'compact' | 'full') => useCardSize.getState().set('session', to);
  // the voice menu stays while you move about it: it goes on a pick, a click anywhere else, or Esc (as the Board's do)
  const voiceBox = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!voices) return;
    const away = (e: MouseEvent) => !voiceBox.current?.contains(e.target as Node) && setVoices(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopPropagation(), setVoices(false));
    window.addEventListener('mousedown', away);
    window.addEventListener('keydown', esc, true);
    return () => {
      window.removeEventListener('mousedown', away);
      window.removeEventListener('keydown', esc, true);
    };
  }, [voices]);
  const [, tick] = useState(0);
  const glow = useRef<HTMLDivElement>(null);
  const cardW = useWidth(glow);
  // the clocks move between events
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const now = useMemo(() => sessionNow(sessionEvents(sessionId), s?.model), [sessionId, version, s?.model]); // eslint-disable-line react-hooks/exhaustive-deps
  // its latest change on the web
  const webLast = useMemo(() => sessionEvents(sessionId).findLast((e) => e.kind === 'tool' && e.phase === 'end' && !!e.tool?.web), [sessionId, version]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!s) return null;
  const ask = pending[0];
  const color = sessionColor(s);
  const orbState: CoraState = listening ? 'listening' : ask || s.state === 'needs-you' ? 'needs-you' : s.state === 'thinking' ? 'thinking' : s.state === 'ended' ? 'off' : 'idle';
  // its state in a word, with one clock: a limit that stopped it and a compaction are said as themselves
  const st = cardState({ listening, speaking: !!reading, ...(ask ? { askedAt: ask.createdAt } : {}), state: s.state, limit: s.limit, compacting: s.compacting, doing: !!now.doing, turn: now.turn });
  const t = Date.now();
  const line = ask
    ? { text: `${shortToolName(ask.toolName)} ${wantsTo(ask.toolName)}`, time: `waiting ${clock(t - ask.createdAt)}` }
    : now.doing
      ? { text: now.doing.label, time: clock(t - now.doing.since) }
      : s.state === 'thinking'
        ? { text: 'Thinking…', time: '' }
        : s.state === 'ended'
          ? { text: 'Ended', time: at(s.lastTs) }
          : { text: now.restedAt ? `Idle since ${at(now.restedAt)}` : 'Idle', time: '' };
  // its voice: the one you picked on this card, else one from your set (Settings › Voice), else the sessions' one
  const pool = voicePool(voice);
  const open = () => Object.values(useBrain.getState().sessions).filter((x) => x.state !== 'ended').map((x) => x.id);
  const mine = voiceOf(sessionId, voice, kept, open());
  const voiceName = mine?.name || voice.voiceName;
  const picked = !!mine && !mine.auto;
  const pickVoice = (v: Voice | null) => {
    useSessionVoices.getState().set(sessionId, v);
    setVoices(false);
    void speak(`voice-preview:${sessionId}`, `This is ${v?.name ?? 'my voice'}, for ${sessionName(s)}.`, 5000, true, sessionId, { now: true });
  };
  const pm = prettyModel(s.model);
  const talk = voice.enabled ? (on: boolean) => void (on ? startListening(sessionId) : stopListening()) : undefined;
  const command = (ask?.toolInput as { command?: unknown } | undefined)?.command;
  // (its canvas the card's width: Cora reaching it, or it reaching Cora, the arm goes to the card's edge)
  const orb = (size: number) => <CoraOrb state={orbState} size={size} agent={sessionId} color={color} speaking={!!reading} onHold={talk} glow={glow} reach={size > 40 ? 'session' : undefined} wide={size > 40 ? cardW : undefined} />;

  // around its orb, what it is: where (branch, ticket, pipeline) on the left, how (context, model, its last turn) on the
  // right. Each keeps its side in every session (a side with nothing is left empty), so the eye finds it in one place
  const pipeWord = pipe ? (PIPE[pipe.status] ?? pipe.status) : null;
  const left = ([
    branch ? { k: 'Branch', v: branch } : null,
    s.ticket ? { k: 'Ticket', v: s.ticket.key, title: s.ticket.summary ?? undefined } : s.issue ? { k: 'Issue', v: `#${s.issue.iid}` } : null,
    pipe && pipeWord ? { k: 'Pipeline', v: <><i className={`sc-dot ${pipeWord[1]}`} />{pipeWord[0]}</>, title: pipe.url } : null,
    !hosted && s.state !== 'ended' ? { k: 'Runs in', v: 'another terminal' } : null,
  ] as (Cell | null)[]).filter((c): c is Cell => !!c);
  const ctxCls = now.ctx ? (now.ctx.share < 0.6 ? 'ok' : now.ctx.share < 0.8 ? 'mid' : 'hi') : '';
  const right = ([
    now.ctx
      ? {
          k: 'Context',
          v: (
            <>
              {Math.round(now.ctx.share * 100)}%<span className={`sc-bar ${ctxCls}`}><i style={{ width: `${now.ctx.share * 100}%` }} /></span>
            </>
          ),
          title: `Context: ${Math.round(now.ctx.used / 1000)}k of ${Math.round(now.ctx.max / 1000)}k tokens`,
        }
      : null,
    pm ? { k: 'Model', v: pm.name } : null,
    now.turn?.until ? { k: 'Last turn', v: clock(now.turn.until - now.turn.since), title: `From your prompt at ${at(now.turn.since)}` } : null,
  ] as (Cell | null)[]).filter((c): c is Cell => !!c);
  // under it, how far it has come: what it changed, and for how long it's been going
  const ch = now.changed;
  const webLink = webLast ? webChangeLink(webLast) : null;
  const foot = ([
    { k: 'Changed', v: ch.files ? `${ch.files} file${ch.files === 1 ? '' : 's'}` : 'nothing yet' },
    ch.files ? { k: 'Lines', v: <><span className="add">+{ch.add}</span> <span className="del">−{ch.del}</span></> } : null,
    agents ? { k: 'Agents', v: `${agents} at work` } : null,
    webLast && t - webLast.ts < 30 * 60_000
      ? {
          k: 'On the web',
          v: (
            <button className="sc-web" disabled={!webLink} title={webLink ?? undefined} onClick={() => webLink && (useWeb.getState().open(sessionId, webLink, { reload: true }), useWeb.getState().setShown(sessionId, true))}>
              {webChangeText(webLast.tool!.web!)}
            </button>
          ),
        }
      : null,
    { k: 'Up', v: age(t - s.startedAt) },
    // it changed something: it can walk you through it (Quick or Teach me), in the IDE panel
    ch.files && hosted && s.state !== 'ended' ? { k: 'Debrief', v: <DebriefAsk sessionId={sessionId} inline /> } : null,
  ] as (Cell | null)[]).filter((c): c is Cell => !!c);
  const cells = (cs: Cell[], cls: string) => (
    <div className={`sc-cells ${cls}`}>
      {cs.map((c) => (
        <span className="sc-cell" key={c.k} title={c.title}>
          <small>{c.k}</small>
          <span className="v">{c.v}</span>
        </span>
      ))}
    </div>
  );
  const voiceButton = voice.enabled ? (
        <span className="sc-vw" ref={voiceBox}>
          <button
            className={`sc-ib sc-voice${voices ? ' on' : ''}${picked ? ' own' : ''}`}
            title={`Its voice: ${voiceName}${picked ? '' : mine ? ' (given from your set)' : " (the sessions' voice)"}. Change it`}
            onClick={() => (voices ? setVoices(false) : (useVoiceList.getState().load(), setVoices(true)))}
          >
            <Icon name="AudioLines" size={13} />
          </button>
          {voices ? (
            <span className="sc-vmenu">
              {/* automatic: from your set (the least in use), or the sessions' voice */}
              <button className={picked ? '' : 'on'} onClick={() => pickVoice(null)} title={pool.length ? 'A voice from your set in Settings › Voice' : "The sessions' voice (Settings › Voice)"}>
                <span>
                  Automatic <small>{picked ? (pool.length ? 'from your set' : voice.voiceName) : voiceName}</small>
                </span>
                {picked ? null : <Icon name="Check" size={12} />}
              </button>
              {(() => {
                const all = voiceList ?? pool;
                const row = (o: Voice) => (
                  <button key={o.id} className={picked && o.id === mine?.id ? 'on' : ''} onClick={() => pickVoice(o)}>
                    {o.name}
                    {picked && o.id === mine?.id ? <Icon name="Check" size={12} /> : null}
                  </button>
                );
                const inSet = pool.filter((p) => p.id !== voice.coraVoiceId);
                const rest = all.filter((o) => o.id !== voice.coraVoiceId && !pool.some((p) => p.id === o.id));
                return (
                  <>
                    {inSet.length ? <span className="head">Your set</span> : null}
                    {inSet.map(row)}
                    <span className="head">{inSet.length ? 'All voices' : 'Your voices'}</span>
                    {voiceList == null ? <span className="note">Loading…</span> : rest.map(row)}
                  </>
                );
              })()}
            </span>
          ) : null}
        </span>
      ) : null;
  const stateLine = (
      <span className={`sc-st ${st.cls}`} title={now.doing ? `${now.doing.label} (${clock(t - now.doing.since)})` : (s.limit?.text ?? undefined)}>
        {st.word}
        {st.since != null ? <em>{clock(t - st.since)}</em> : st.note ? <em>{st.note}</em> : null}
      </span>
  );
  const askStrip = ask ? (
        <div className="sc-ask">
          <span className="q">{typeof command === 'string' ? <code>{command.slice(0, 160)}</code> : line.text}</span>
          {ask.kind === 'permission' ? (
            <span className="sc-yn">
              <button className="sc-no" onClick={() => void decide(ask.id, { decision: 'deny' })}>
                Deny
              </button>
              <button className="sc-ok" onClick={() => void decide(ask.id, { decision: 'allow' })}>
                Allow
              </button>
            </span>
          ) : null}
        </div>
  ) : null;
  const nameLine = (
    <b className="sc-name" title={sessionName(s)}>
      {sessionName(s)}
    </b>
  );
  // compact (the default): one strip with its orb, name and state (it drags the window, and clears the window's
  // buttons), and under it every fact in one wrapping line. All the full card says, at a third of its height
  if (compact)
    return (
      <div className="scard compact" ref={glow} style={{ ['--sc' as string]: color }}>
        <div className="sc-head">
          <div className="sc-orb" title={talk ? 'Hold to talk to this session' : undefined}>
            {orb(40)}
          </div>
          {nameLine}
          {stateLine}
          <span className="sc-sp" />
          {voiceButton}
          <button className="sc-ib sc-size" title="The full card: the large orb, with its facts around it" aria-label="Make the session's card larger" onClick={() => resize('full')}>
            <Icon name="Maximize2" size={12} />
          </button>
        </div>
        {cells([...left, ...right, ...(ask ? [] : foot)], 'c')}
        {askStrip}
      </div>
    );
  return (
    <div className="scard" ref={glow} style={{ ['--sc' as string]: color }}>
      {voiceButton}
      <button className="sc-ib sc-size" title="A smaller card: more room for the transcript" aria-label="Make the session's card smaller" onClick={() => resize('compact')}>
        <Icon name="Minimize2" size={12} />
      </button>
      <div className="sc-top">
        {cells(left, 'l')}
        <div className="sc-orb" title={talk ? 'Hold to talk to this session' : undefined}>
          {orb(84)}
        </div>
        {cells(right, 'r')}
      </div>
      {nameLine}
      {stateLine}
      {/* waiting on you: what it wants, and your answer (the rest of its words are in the transcript below) */}
      {askStrip ?? cells(foot, 'f')}
    </div>
  );
}
