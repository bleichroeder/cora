import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useMenuAway } from '../lib/menuAway';
import { stuckWords, type Approval, type BrainEvent, type FollowUp } from '@cora/shared';
import { sessionEvents, useBrain } from '../state/store';
import { composerInbox } from '../state/composer';
import { briefMe, newCora, coraKey, decideApproval, endTalk, cancelFollowUp, restartCora, sayToCora, setCommandOpen, setConsoleOpen, setControl, standDown, awayTitle, STAND_DOWN_TITLE, useCoraState, useOrch } from '../state/orchestrator';
import { useBrain as useBrainStore } from '../state/store';
import { useSlack } from '../state/slack';
import { speak, startListening, stopListening, useVoice } from '../lib/voice';
import { voiceCues } from '../lib/voiceAuto';
import { openSettings } from './SettingsModal';
import { desktop } from '../lib/desktop';
import { Markdown } from './Markdown';
import { CoraMark } from './CoraEye';
import { Icon } from './Icon';
import { CoraSentInline } from './SlackOutbox';
import { JiraAlertsInline, JiraStartCard } from './JiraAlerts';
import { NeedsYou } from './NeedsYou';
import './cora.css';
import './console.css';

const NEW_CONVERSATION = 'Start a new conversation with Cora? It keeps what it remembers, your instructions and the Slack threads it watches.';

const KIND_ICON: Record<Approval['kind'], string> = { start: 'Play', send: 'SendHorizontal', end: 'Square', ask: 'CircleHelp', worktree: 'GitBranchPlus', cleanup: 'Trash2' };

/** The conversation from the agent's events: your prompts, its replies, and what it did in between. */
type Line = { id: string; kind: 'you' | 'cora' | 'act'; text: string; failed?: boolean };
function linesOf(evs: BrainEvent[]): Line[] {
  const out: Line[] = [];
  for (const e of evs.slice(-400)) {
    if (e.agentId !== 'main') continue;
    if (e.kind === 'prompt' && !e.queue && e.text) out.push({ id: e.id, kind: 'you', text: e.text });
    else if (e.kind === 'say' && e.text?.trim()) out.push({ id: e.id, kind: 'cora', text: e.text });
    else if (e.kind === 'tool' && e.phase === 'start' && e.tool) out.push({ id: e.id, kind: 'act', text: `${e.tool.name.replace(/^mcp__cora__/, '')}${e.tool.summary ? ` · ${e.tool.summary}` : ''}` });
    else if (e.kind === 'tool' && e.phase === 'end' && e.tool?.failed) out.push({ id: e.id, kind: 'act', text: `${e.tool.name.replace(/^mcp__cora__/, '')} failed`, failed: true });
  }
  return out.slice(-160);
}

/**
 * The Cora console: talk to Cora (type, or hold the mic), see what it did, and answer what it asks before it acts.
 * It opens over the scene from the left nav; its conversation is Cora's own session (kept out of the session list).
 */
export function CoraConsole() {
  const status = useOrch((s) => s.status);
  // Cora's Slack bot, which is what Away sends through (null: not known yet)
  const bot = useSlack((s) => (s.bot ? s.bot.connected : null));
  const open = useOrch((s) => s.open);
  const agent = status?.sessionId ?? null;
  const version = useBrain((s) => (agent ? s.versions[agent] : 0));
  const state = useCoraState();
  const ptt = useVoice((v) => v.ptt);
  const voiceOn = useVoice((v) => v.settings.enabled && !!v.key?.set);
  const [text, setText] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const menuBox = useMenuAway<HTMLSpanElement>(menu, () => setMenu(false));
  const body = useRef<HTMLDivElement>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  const lines = useMemo(() => (agent ? linesOf(sessionEvents(agent)) : []), [agent, version]);
  const listening = (ptt.phase === 'listening' || ptt.phase === 'finishing') && ptt.sessionId === agent;

  // newest at the bottom
  useLayoutEffect(() => {
    const el = body.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines.length, open, status?.approvals.length]);

  // what you said by voice comes here to review (or goes straight to Cora, as your voice settings say)
  useEffect(() => {
    if (!agent) return;
    const take = (words: string) => {
      if (useOrch.getState().command) {
        useOrch.setState((s) => ({ cmdDraft: s.cmdDraft.trim() ? `${s.cmdDraft.replace(/\s+$/, '')} ${words}` : words }));
        return;
      }
      setConsoleOpen(true);
      setText((cur) => (cur.trim() ? `${cur.replace(/\s+$/, '')} ${words}` : words));
      requestAnimationFrame(() => ta.current?.focus());
    };
    composerInbox.set(agent, take);
    return () => void (composerInbox.get(agent) === take && composerInbox.delete(agent));
  }, [agent]);

  // its replies' spoken lines, said aloud (only what it says from now on)
  const since = useRef(Date.now());
  const seen = useRef(new Set<string>());
  useEffect(() => {
    if (!agent) return;
    const cues = voiceCues(sessionEvents(agent), since.current, seen.current);
    if (!status?.speak || !voiceOn || useVoice.getState().settings.coraMuted) return;
    for (const c of cues) if (c.kind === 'said') void speak(`cora:${c.id}`, c.text, 600, true);
  }, [agent, version]);

  // Ctrl+Space: talk to Cora (hold, then let go), from anywhere in the app
  useEffect(() => {
    if (!agent || !status?.enabled) return;
    let held = false;
    const down = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || !e.ctrlKey || e.shiftKey || e.altKey || e.metaKey) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat || held) return;
      held = true;
      // Cora listens where it is (its card shows your words); the console isn't opened for it
      void startListening(agent);
    };
    const up = (e: KeyboardEvent) => {
      if (!held || (e.code !== 'Space' && e.key !== 'Control')) return;
      held = false;
      e.preventDefault();
      void stopListening();
    };
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    return () => {
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
    };
  }, [agent, status?.enabled]);

  // Ctrl+Alt+Space from anywhere (the desktop app): Cora comes up and listens; again to stop
  useEffect(() => {
    if (!agent || !status?.enabled || !desktop?.setCoraHotkey) return;
    desktop.setCoraHotkey(true);
    const off = desktop.onCoraPtt?.(() => {
      const p = useVoice.getState().ptt;
      if ((p.phase === 'listening' || p.phase === 'finishing') && p.sessionId === agent) void stopListening();
      else void startListening(agent, { hands: true });
    });
    return () => {
      off?.();
      desktop?.setCoraHotkey?.(false);
    };
  }, [agent, status?.enabled]);

  // Ctrl+Shift+Enter: command mode (Cora, full screen), and back
  useEffect(() => {
    if (!status?.enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || !e.ctrlKey || !e.shiftKey || e.altKey) return;
      e.preventDefault();
      e.stopPropagation();
      setCommandOpen(!useOrch.getState().command);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [status?.enabled]);

  // Ctrl+Alt+Backspace: stand down (from anywhere in the app; the desktop app also listens globally)
  useEffect(() => {
    if (!status?.enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Backspace' || !e.ctrlKey || !e.altKey) return;
      e.preventDefault();
      e.stopPropagation();
      void standDown();
    };
    window.addEventListener('keydown', onKey, true);
    const off = desktop?.onCoraStandDown?.(() => void standDown());
    return () => {
      window.removeEventListener('keydown', onKey, true);
      off?.();
    };
  }, [status?.enabled]);

  // Esc closes it (not while typing in it)
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || useOrch.getState().command || useBrain.getState().inbox) return;
      if ((e.target as HTMLElement | null)?.closest?.('.cora-console textarea')) return;
      setConsoleOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  useEffect(() => {
    if (open) requestAnimationFrame(() => ta.current?.focus());
  }, [open]);
  // Ask Cora (from the Inbox): the item in the box, the cursor after it for your question
  const prefill = useOrch((s) => s.prefill);
  useEffect(() => {
    if (prefill == null) return;
    setText(prefill);
    useOrch.setState({ prefill: null });
    requestAnimationFrame(() => {
      ta.current?.focus();
      ta.current?.setSelectionRange(prefill.length, prefill.length);
      if (ta.current) ta.current.scrollTop = ta.current.scrollHeight;
    });
  }, [prefill]);

  if (!status?.enabled) return null;

  const send = async () => {
    const t = text.trim();
    if (!t) return;
    setErr(null);
    setText('');
    const e = await sayToCora(t);
    if (e) {
      setErr(e);
      setText(t);
    }
  };
  // a switch or a button that didn't take (the server said no, or wasn't reached): said by the box, not dropped
  const run = (did: Promise<string | null>) => void did.then((e) => e && setErr(e));
  const mic = () => (listening ? void stopListening() : agent && void startListening(agent, { hands: true }));

  return (
    <div className={`cora-console${open ? ' on' : ''}`} aria-hidden={!open}>
      <div className="cc-h">
        <CoraMark state={state} size={22} />
        <b>Cora</b>
        <span className="cc-st">{status.error ? 'stopped' : state === 'thinking' ? 'thinking…' : state === 'listening' ? 'listening…' : state === 'starting' ? 'waking up…' : status.model}</span>
        <span className="spacer" />
        <button
          className={`cc-away${status.control ? ' on' : ''}`}
          role="switch"
          aria-checked={status.control}
          title={awayTitle(status.control, bot)}
          onClick={() => run(setControl(!status.control))}
        >
          <i className="cc-knob" /> Away
        </button>
        {status.control ? (
          <button className="cc-stand" title={STAND_DOWN_TITLE} onClick={() => run(standDown())}>
            <Icon name="OctagonX" size={12} /> Stand down
          </button>
        ) : null}
        <button className="icon-btn" title="Command mode: Cora, full screen (Ctrl+Shift+Enter)" aria-label="Command mode: Cora, full screen" onClick={() => setCommandOpen(true)}>
          <Icon name="Maximize2" size={13} />
        </button>
        <span className="cc-more" ref={menuBox}>
          <button className={`icon-btn${menu ? ' on' : ''}`} title="More" aria-label="More" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>
            <Icon name="Ellipsis" size={15} />
          </button>
          {menu ? (
            <span className="cc-menu" role="menu">
              <button disabled={!status.running} onClick={() => (setMenu(false), void briefMe('now').then((e) => setErr(e)))}>
                <Icon name="Sunrise" size={14} /> Brief me <span className="cc-mk">what changed</span>
              </button>
              <button disabled={!status.running} onClick={() => (setMenu(false), void briefMe('wrap').then((e) => setErr(e)))}>
                <Icon name="Sunset" size={14} /> Wrap up <span className="cc-mk">today</span>
              </button>
              <i />
              <button
                disabled={!status.enabled}
                onClick={() => {
                  setMenu(false);
                  if (window.confirm(NEW_CONVERSATION)) void newCora().then((e) => setErr(e));
                }}
              >
                <Icon name="MessageSquarePlus" size={14} /> New conversation <span className="cc-mk">fresh start</span>
              </button>
              <button onClick={() => (setMenu(false), openSettings('orchestrator'))}>
                <Icon name="Settings2" size={14} /> Cora's settings
              </button>
            </span>
          ) : null}
        </span>
        <button className="icon-btn" title="Close (Esc)" aria-label="Close" onClick={() => setConsoleOpen(false)}>
          <Icon name="X" size={14} />
        </button>
      </div>
      {status.error ? (
        <div className="cc-err">
          <Icon name="TriangleAlert" size={13} /> <span>{status.error}</span>
          <button className="btn" onClick={() => run(restartCora())}>
            Start again
          </button>
        </div>
      ) : null}
      {!status.error && status.stuck ? (
        <div className="cc-err">
          <Icon name="TriangleAlert" size={13} /> <span>{stuckWords(status.stuck)}</span>
          <button className="btn" onClick={() => run(restartCora())}>
            Restart
          </button>
          {status.stuck.restarted ? (
            <button className="btn" onClick={() => {
                if (window.confirm(NEW_CONVERSATION)) void newCora().then((e) => setErr(e));
              }}
            >
              Start fresh
            </button>
          ) : null}
        </div>
      ) : null}
      <Talks talks={status.talks ?? []} />
      <FollowUpsRow items={status.followUps ?? []} />
      <div className="cc-body" ref={body}>
        {!lines.length ? (
          <div className="cc-empty">
            <CoraMark state={state} size={64} />
            <p>
              Ask me what your sessions are doing, to start one on a ticket, to show you something, or to tell a session what to do next. I'll ask before I act.
            </p>
            <p className="dim cc-keys">Type below, or hold Ctrl+Space and talk.</p>
          </div>
        ) : (
          lines.map((l, i) =>
            l.kind === 'you' ? (
              <div key={l.id} className="cc-you">
                <span className="cc-l">You</span>
                {l.text}
              </div>
            ) : (
              <Fragment key={l.id}>
                {/* Cora's turn opens with its head, like a step in the transcript */}
                {i === 0 || lines[i - 1].kind === 'you' ? (
                  <div className="cc-sh">
                    <i />
                    CORA
                    <span className="cc-rule" />
                  </div>
                ) : null}
                {l.kind === 'cora' ? (
                  <div className="cc-cora">
                    <Markdown text={l.text} />
                  </div>
                ) : (
                  <div className={`cc-act${l.failed ? ' failed' : ''}`}>
                    <Icon name={l.failed ? 'TriangleAlert' : 'CornerDownRight'} size={12} />
                    <span>{l.text}</span>
                  </div>
                )}
              </Fragment>
            ),
          )
        )}
        {state === 'thinking' ? (
          <div className="cc-think">
            <span className="cc-dots">
              <i />
              <i />
              <i />
            </span>
          </div>
        ) : null}
      </div>
      <JiraAlertsInline />
      <CoraSentInline />
      {/* its own permission prompts, answered here (audit B8): Cora's card says "answer it in Cora's console" */}
      {agent ? (
        <div className="cc-needs">
          <NeedsYou sessionId={agent} />
        </div>
      ) : null}
      {status.asking?.length ? <Asking lines={status.asking} trust={!!status.askingTrust} /> : null}
      {status.approvals.length ? (
        <div className="cc-approvals">
          {status.approvals.map((a) => (a.ticket ? <JiraStartCard key={a.id} a={a} inline /> : <ApprovalCard key={a.id} a={a} />))}
        </div>
      ) : null}
      <div className="cc-in">
        {err ? <div className="cc-inerr">{err}</div> : null}
        {listening ? (
          <div className="cc-heard" role="status">
            <span className="cc-heard-to">
              <Icon name="Mic" size={12} /> To Cora
            </span>
            <span className="cc-heard-t">
              {ptt.text || ptt.interim ? (
                <>
                  {ptt.text} <span className="interim">{ptt.interim}</span>
                </>
              ) : (
                <span className="interim">{ptt.phase === 'finishing' ? 'Sending…' : 'Listening…'}</span>
              )}
            </span>
          </div>
        ) : null}
        <div className="cc-row">
          <textarea
            ref={ta}
            rows={1}
            value={text}
            placeholder={listening ? 'Listening…' : 'Talk to Cora…'}
            aria-label="Talk to Cora"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void send();
              } else if (e.key === 'Escape') setConsoleOpen(false);
            }}
          />
          <button className={`cc-mic${listening ? ' on' : ''}`} title={voiceOn ? (listening ? 'Stop listening' : 'Talk (or hold Ctrl+Space)') : 'Set up voice in Settings → Voice'} aria-label={listening ? 'Stop listening' : 'Talk'} disabled={!voiceOn} onClick={mic}>
            <Icon name={listening ? 'MicOff' : 'Mic'} size={15} />
          </button>
          <button className="cc-send" title="Send (Enter)" aria-label="Send" disabled={!text.trim()} onClick={() => void send()}>
            <Icon name="ArrowUp" size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}

/** Something Cora wants to do: OK it (as is, or with your changes to its text), or say no. */
export function ApprovalCard({ a }: { a: Approval }) {
  const [text, setText] = useState(a.text ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const decide = async (ok: boolean, with_?: string) => {
    setBusy(true);
    setErr(null);
    const e = await decideApproval(a.id, ok, with_ !== undefined ? with_ : a.text !== undefined ? text : undefined);
    setBusy(false);
    if (e) setErr(e);
  };
  const answer = (o: string) => decide(true, o);
  return (
    <div className={`cc-card k-${a.kind}`}>
      <div className="cc-card-h">
        <Icon name={KIND_ICON[a.kind]} size={13} />
        <b>{a.title}</b>
        {!a.waiting ? <span className="cc-later">Cora moved on</span> : null}
      </div>
      {a.detail ? <div className="cc-card-d">{a.detail}</div> : null}
      {a.kind === 'ask' && a.options?.length ? (
        <div className="cc-opts">
          {a.options.map((o) => (
            <button key={o} className="btn" disabled={busy} onClick={() => void answer(o)}>
              {o}
            </button>
          ))}
        </div>
      ) : null}
      {a.text !== undefined ? (
        <textarea
          className="cc-card-t"
          placeholder={a.kind === 'ask' ? 'Or answer in your own words…' : undefined}
          value={text}
          rows={Math.min(8, Math.max(2, text.split('\n').length))}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              void decide(true);
            }
          }}
        />
      ) : null}
      {err ? <div className="cc-inerr">{err}</div> : null}
      <div className="cc-card-a">
        {/* a question answered by its options alone has no box, so no Answer (it could never be pressed) */}
        {a.kind === 'ask' && a.text === undefined ? null : (
        <button className="btn allow" disabled={busy || (a.kind === 'ask' && !text.trim())} onClick={() => void decide(true)} title="Ctrl+Enter">
          {a.kind === 'start' ? 'Start it' : a.kind === 'send' ? 'Send it' : a.kind === 'ask' ? 'Answer' : a.kind === 'worktree' ? 'Make it' : a.kind === 'cleanup' ? 'Remove them' : 'End it'}
        </button>
        )}
        <button className="btn ghost" disabled={busy} onClick={() => void decide(false)}>
          {a.kind === 'ask' ? 'Dismiss' : 'No'}
        </button>
      </div>
    </div>
  );
}

/** Cora's own terminal is asking something (the first start: whether to trust its folder): answer it here. */
export function Asking({ lines, trust }: { lines: string[]; trust: boolean }) {
  const options = lines.flatMap((l) => {
    const m = /^[❯›]?\s*(\d)\.\s+(.+)$/u.exec(l.trim());
    return m ? [{ key: m[1], label: m[2] }] : [];
  });
  const question = lines.filter((l) => !/^[❯›]?\s*\d\.\s/u.test(l.trim()));
  return (
    <div className="cc-ask">
      <div className="cc-ask-h">
        <Icon name="CircleHelp" size={13} /> Cora&apos;s Claude Code is asking
      </div>
      <pre>{question.join('\n')}</pre>
      <div className="cc-ask-a">
        {/* "trust this folder?": its options have no numbers and "No, exit" is highlighted: say yes outright */}
        {trust ? (
          <button className="btn allow" onClick={() => void coraKey('trust')}>
            Yes, trust this folder
          </button>
        ) : null}
        {options.map((o) => (
          <button key={o.key} className={`btn${o.key === '1' ? ' allow' : ' ghost'}`} onClick={() => void coraKey(o.key)}>
            {o.label}
          </button>
        ))}
        {!options.length ? (
          <>
            {/* options without numbers: move the highlight, then Enter picks it */}
            <button className="btn ghost" title="Move the highlight up" onClick={() => void coraKey('up')}>
              ↑
            </button>
            <button className="btn ghost" title="Move the highlight down" onClick={() => void coraKey('down')}>
              ↓
            </button>
            <button className="btn ghost" title="Pick the highlighted option (❯)" onClick={() => void coraKey('enter')}>
              Enter
            </button>
          </>
        ) : null}
        <button className="btn ghost" onClick={() => void coraKey('esc')}>
          Esc
        </button>
      </div>
    </div>
  );
}

/** The sessions Cora is talking with (you OKed a conversation): it messages them without asking until the time runs out. */
/** What Cora will check back on (you asked her to): each with when, and × to cancel it. */
export function FollowUpsRow({ items }: { items: FollowUp[] }) {
  const sessions = useBrainStore((s) => s.sessions);
  if (!items.length) return null;
  const when = (f: FollowUp) => {
    if (f.on === 'turn') return 'when its turn ends';
    const t = new Date(f.next ?? 0).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    return f.everyMs ? `${t}, then every ${Math.round(f.everyMs / 60_000)}m` : `at ${t}`;
  };
  return (
    <div className="cc-talks" title="Cora checks back on these because you asked her to; × cancels one">
      <Icon name="BellRing" size={12} />
      <span className="dim">Following up</span>
      {items.map((f) => {
        const s = f.sessionId ? sessions[f.sessionId] : undefined;
        const name = s ? s.alias || s.autoName || s.project : null;
        return (
          <span key={f.id} className="cc-talk" title={f.about}>
            <span className="ct-name">{name ?? f.about.slice(0, 40)}</span>
            <span className="ct-left">{when(f)}</span>
            <button className="ct-end" title="Cancel: Cora won't check back on this" aria-label="Cancel: Cora won't check back on this" onClick={() => void cancelFollowUp(f.id)}>
              <Icon name="X" size={10} />
            </button>
          </span>
        );
      })}
    </div>
  );
}

export function Talks({ talks }: { talks: Array<{ sessionId: string; until: number }> }) {
  const sessions = useBrainStore((s) => s.sessions);
  const setFocus = useBrainStore((s) => s.setFocus);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!talks.length) return;
    const t = setInterval(() => tick((n) => n + 1), 20_000);
    return () => clearInterval(t);
  }, [talks.length]);
  const now = Date.now();
  const live = talks.filter((t) => t.until > now);
  if (!live.length) return null;
  return (
    <div className="cc-talks" title="Cora may message these sessions without asking you again until the time runs out">
      <Icon name="MessagesSquare" size={12} />
      <span className="dim">Talking with</span>
      {live.map((t) => {
        const s = sessions[t.sessionId];
        return (
          <span key={t.sessionId} className="cc-talk">
            <button className="ct-name" onClick={() => s && setFocus(t.sessionId)}>
              {s?.alias || s?.autoName || s?.project || t.sessionId.slice(0, 8)}
            </button>
            <span className="ct-left">{Math.max(1, Math.round((t.until - now) / 60_000))}m</span>
            <button className="ct-end" title="End the conversation: Cora asks you before its next message to this session" aria-label="End the conversation: Cora asks you before its next message to this session" onClick={() => void endTalk(t.sessionId)}>
              <Icon name="X" size={10} />
            </button>
          </span>
        );
      })}
    </div>
  );
}
