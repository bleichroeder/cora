import { saveSecret } from '../state/secrets';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ALLOWED_OFTEN, DESTINATION_NAMES, RULE_DESTINATIONS, iconFor, ruleText, shortToolName, type PendingRequest, type RuleDestination, type SessionInfo, type TerminalInfo } from '@cora/shared';
import { answerOpen, useOpenAsks, type OpenAsk } from '../state/openTab';
import { declineKubeAsk, openKubePaste, useEnvs } from '../state/envs';
import { answerVpn, useNetMenu, useVpn } from '../state/vpn';
import { dismissOops, useOops } from '../state/oops';
import { agentKey, useBrain } from '../state/store';
import { decide, jump, releasePending } from '../state/ws';
import { maskSecrets } from '../lib/mask';
import { Icon, Tile } from './Icon';
import { MiniDiff } from './DiffView';
import { RulesThere } from './PermissionRules';
import { proposedChange } from '../lib/proposed';
import { askAnswer, formCheck, wantsTo } from '../lib/asks';
import { sessionColor, sessionName } from '../lib/format';
import { usePeeked } from '../state/peeked';
import './needs.css';

/** The countdown shows for a prompt's last minutes here; before that, how long it has waited. */
const WAIT_SHOWN_S = 300;

function Countdown({ from, until }: { from: number; until: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.round((until - now) / 1000));
  const left = until > from ? Math.max(0, Math.min(1, (until - now) / (until - from))) : 0;
  // a prompt stays here close to an hour: until its last minutes it says how long it has waited, not how long is left
  if (s > WAIT_SHOWN_S) {
    const waited = Math.floor((now - from) / 60_000);
    return waited >= 1 ? (
      <span className="countdown waited" title="Waiting for your answer, here or in the terminal: whichever comes first">
        {waited}m
      </span>
    ) : null;
  }
  return (
    <span className={`countdown${s <= 15 ? ' soon' : ''}`} title={`Goes back to the terminal in ${s}s`} style={{ ['--left' as any]: `${left * 100}%` }}>
      <i />
      {s >= 120 ? `${Math.round(s / 60)}m` : `${s}s`}
    </span>
  );
}

/** Who asked and in which session: "main · canvas". */
function From({ p, agent }: { p: PendingRequest; agent?: string }) {
  const s = useBrain((st) => st.sessions[p.sessionId]);
  return (
    <span className="ny-from">
      {p.agentId === 'main' ? 'main' : (agent ?? p.agentId)}
      {s ? ` · ${sessionName(s)}` : ''}
    </span>
  );
}

export function JumpButton({ sessionId, short }: { sessionId: string; short?: boolean }) {
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span className="jump">
      <button
        className="btn ghost"
        title="Jump to its terminal window"
        onClick={async () => {
          const r = await jump(sessionId);
          if (r.ok) setMsg('switched');
          else if (r.fallback) {
            await navigator.clipboard?.writeText(r.fallback).catch(() => {});
            setMsg(`couldn't find the window (${r.reason}); resume command copied`);
          } else setMsg(r.reason ? `couldn't jump: ${r.reason}` : "couldn't find its window");
          setTimeout(() => setMsg(null), 4000);
        }}
      >
        <Icon name="SquareArrowOutUpRight" size={12} /><span className="bt-l"> {short ? 'Jump' : 'Jump to terminal'}</span>
      </button>
      {msg ? <span className="dim"> {msg}</span> : null}
    </span>
  );
}

/** The permission card the shortcuts answer: the first one on show (a copy in a panel or popped off the nav comes after the session's own). */
function shortcutCard(): Element | null {
  return [...document.querySelectorAll('.needs-you .ny-card[data-perm]')].find((e) => e.getClientRects().length > 0) ?? null;
}

function inputText(input: unknown): { text: string; isCommand: boolean } {
  if (input && typeof input === 'object' && typeof (input as any).command === 'string') return { text: (input as any).command, isCommand: true };
  return { text: JSON.stringify(input, null, 2), isCommand: false };
}

function PermissionCard({ p }: { p: PendingRequest }) {
  const agent = useBrain((s) => s.agents[agentKey(p.sessionId, p.agentId)]);
  const { text, isCommand } = inputText(p.toolInput);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(text);
  const [reveal, setReveal] = useState(false);
  const [denying, setDenying] = useState(false);
  const [reason, setReason] = useState('');
  // Always allow: the rule Claude Code suggested for this prompt, and where to keep it
  const [always, setAlways] = useState(false);
  const [where, setWhere] = useState<RuleDestination>(p.suggest?.destination ?? 'localSettings');
  const often = p.suggest?.allowed && p.suggest.allowed.count >= ALLOWED_OFTEN ? p.suggest.allowed : null;
  const [err, setErr] = useState<string | null>(null);
  // a secret's first use in this session ("Use secret NAME"): its name
  const secretName = p.yours ? (/^Use secret ([A-Za-z_][A-Za-z0-9_]*)$/.exec(p.toolName)?.[1] ?? null) : null;
  const icon = iconFor(p.toolName, p.toolInput);
  // an Edit/Write: show the change itself, not its JSON
  const proposed = useMemo(() => proposedChange(p.toolName, p.toolInput), [p.toolName, p.toolInput]);
  const [showInput, setShowInput] = useState(false);
  const masked = maskSecrets(text);

  // one answer at a time: a second click while the first is on its way would send it twice
  const [busy, setBusy] = useState(false);
  const send = async (d: Parameters<typeof decide>[1]) => {
    if (busy) return;
    setBusy(true);
    setErr(null);
    const r = await decide(p.id, d);
    if (!r.ok) setErr(r.error ?? "Couldn't send it: answer in the terminal");
    setBusy(false);
  };
  // the other ways to allow (edit it first, stop asking): behind More, so the row is Allow and Deny
  const [more, setMore] = useState(false);
  // Ctrl+Enter allows and Ctrl+Backspace denies the card in front of you: the first one on show, and never while
  // you are typing somewhere else (a terminal, the composer, a field)
  const card = useRef<HTMLDivElement>(null);
  const keys = useRef({ allow: () => {}, deny: () => {} });
  keys.current = { allow: () => void send({ decision: 'allow' }), deny: () => setDenying(true) };
  const plain = !editing && !always && !denying;
  useEffect(() => {
    if (!plain) return;
    const on = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || (e.key !== 'Enter' && e.key !== 'Backspace')) return;
      const el = card.current;
      if (!el || shortcutCard() !== el) return;
      const t = e.target as HTMLElement | null;
      if (t && !el.contains(t) && (t.closest('.xterm, webview') || t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      e.preventDefault();
      if (e.key === 'Enter') keys.current.allow();
      else keys.current.deny();
    };
    document.addEventListener('keydown', on);
    return () => document.removeEventListener('keydown', on);
  }, [plain]);
  const allowEdited = () => {
    let updatedInput: unknown;
    try {
      updatedInput = isCommand ? { ...(p.toolInput as object), command: draft } : JSON.parse(draft);
    } catch {
      setErr('edited input is not valid JSON');
      return;
    }
    void send({ decision: 'allow', updatedInput });
  };

  const extra = !p.yours || !!secretName || !!p.suggest;
  return (
    <div className="ny-card" ref={card} data-perm="">
      <div className="ny-h">
        <Tile name={icon.name} family={icon.family} size={28} />
        <div className="ny-t">
          <b>
            {shortToolName(p.toolName)} {wantsTo(p.toolName)}
          </b>
          <From p={p} agent={agent?.label} />
        </div>
        <Countdown from={p.createdAt} until={p.expiresAt} />
        <CloseCard id={p.id} />
      </div>
      {proposed && !editing && !showInput ? (
        <div className="ny-diff">
          <div className="ny-diff-h">
            <span title={proposed.path}>{proposed.path.split(/[\\/]/).pop()}</span>
            {proposed.note ? <span className="dim"> · {proposed.note}</span> : null}
            <span className="spacer" />
            <button className="reveal" onClick={() => setShowInput(true)}>raw input</button>
          </div>
          <MiniDiff hunks={proposed.hunks} path={proposed.path} />
        </div>
      ) : editing ? (
        <textarea className="ny-edit" value={draft} onChange={(e) => setDraft(e.target.value)} rows={isCommand ? 3 : 8} spellCheck={false} />
      ) : (
        <pre className="ny-input">
          {reveal ? text : masked.text}
          {masked.masked ? (
            <button className="reveal" onClick={() => setReveal(!reveal)}>
              {reveal ? 'hide' : 'reveal'}
            </button>
          ) : null}
        </pre>
      )}
      {always && p.suggest ? (
        <div className="ny-always">
          <div className="ny-al-t">Don’t ask again for</div>
          <div className="ny-al-rules">
            {p.suggest.rules.map((r) => (
              <code key={ruleText(r)}>{ruleText(r)}</code>
            ))}
          </div>
          <div className="seg ny-al-where" role="radiogroup" aria-label="Where to keep the rule">
            {RULE_DESTINATIONS.map((d) => (
              <button key={d} role="radio" aria-checked={where === d} className={`seg-b${where === d ? ' on' : ''}`} title={DESTINATION_NAMES[d].hint} onClick={() => setWhere(d)}>
                {DESTINATION_NAMES[d].name}
              </button>
            ))}
          </div>
          <div className="ny-al-hint">{DESTINATION_NAMES[where].hint}</div>
          <RulesThere sessionId={p.sessionId} where={where} />
        </div>
      ) : null}
      {/* your own answers as the case for a rule: said once you have allowed the same thing a few times */}
      {often && !always && !editing && !denying ? (
        <button className="ny-often" title="Stop asking for this: choose where to keep the rule" onClick={() => setAlways(true)}>
          You have allowed this {often.count} times in this repo. <span>Always allow</span> <code>{p.suggest!.rules.map(ruleText).join(', ')}</code>
        </button>
      ) : null}
      {denying ? (
        <input
          className="ny-reason"
          placeholder="Reason (optional, Claude will see it). Enter denies"
          aria-label="Why you are denying it"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void send({ decision: 'deny', message: reason || undefined });
            else if (e.key === 'Escape') (e.stopPropagation(), setDenying(false));
          }}
          autoFocus
        />
      ) : null}
      <div className={`ny-actions${busy ? ' busy' : ''}`}>
        {editing ? (
          <>
            <button className="btn allow" onClick={allowEdited}>Allow edited</button>
            <button className="btn ghost" onClick={() => { setEditing(false); setDraft(text); }}>Cancel edit</button>
          </>
        ) : always && p.suggest ? (
          <>
            <button className="btn allow" onClick={() => send({ decision: 'allow', always: where })}><Icon name="Check" size={13} /> Always allow</button>
            <button className="btn ghost" onClick={() => setAlways(false)}>Back</button>
          </>
        ) : denying ? (
          <>
            <button className="btn deny" onClick={() => send({ decision: 'deny', message: reason || undefined })}>Deny</button>
            <button className="btn ghost" onClick={() => setDenying(false)}>Back</button>
          </>
        ) : (
          <>
            <button className="btn allow" title="Allow (Ctrl+Enter)" onClick={() => send({ decision: 'allow' })}><Icon name="Check" size={13} /> {p.yours ? 'Allow for this session' : 'Allow'}</button>
            <button className="btn ghost no" title="Deny, with a reason if you like (Ctrl+Backspace)" onClick={() => setDenying(true)}><Icon name="X" size={13} /> Deny…</button>
            {extra ? (
              <button className={`btn ghost ny-more${more ? ' on' : ''}`} aria-expanded={more} title="Other ways to allow it" onClick={() => setMore(!more)}>
                <Icon name="Ellipsis" size={13} /><span className="bt-l"> More</span>
              </button>
            ) : null}
            {/* a secret's use: its command is what it is (no editing it here) */}
            {more && !p.yours ? <button className="btn ghost" onClick={() => setEditing(true)}><Icon name="Pencil" size={12} /> Allow + edit</button> : null}
            {/* a secret you keep allowing: stop asking for it (Settings › Secrets turns asking back on) */}
            {more && p.yours && secretName ? (
              <button className="btn ghost" title={`Allow it, and let the sessions ${secretName} is shared with use it without asking. Settings › Secrets turns asking back on.`} onClick={() => void saveSecret({ name: secretName, noAsk: true }).then((e) => (e ? setErr(e) : send({ decision: 'allow' })))}>
                <Icon name="ShieldCheck" size={12} /> Allow, stop asking
              </button>
            ) : null}
            {more && p.suggest ? <button className="btn ghost" title="Allow it, and stop asking for commands like it" onClick={() => setAlways(true)}><Icon name="ShieldCheck" size={12} /> Always…</button> : null}
          </>
        )}
        <span className="spacer" />
        <JumpButton sessionId={p.sessionId} />
      </div>
      {err ? <div className="ny-err">{err}</div> : null}
    </div>
  );
}

type Question = { question: string; header?: string; multiSelect?: boolean; options?: Array<{ label: string; description?: string }> };

function QuestionCard({ p }: { p: PendingRequest }) {
  const qs = ((p.toolInput as any)?.questions ?? []) as Question[];
  // per question: the options picked, and your own words under Other (open once you click it)
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [other, setOther] = useState<Record<string, string | undefined>>({});
  const [err, setErr] = useState<string | null>(null);
  const answers = Object.fromEntries(qs.map((q) => [q.question, askAnswer(picked[q.question] ?? [], other[q.question] ?? '', !!q.multiSelect)]));
  const complete = qs.every((q) => answers[q.question]);
  const [busy, setBusy] = useState(false);
  const sendAnswers = async () => {
    if (busy || !complete || !p.canAnswer) return;
    setBusy(true);
    setErr(null);
    const r = await decide(p.id, { decision: 'allow', answers });
    if (!r.ok) setErr(r.error ?? "Couldn't send it: answer in the terminal");
    setBusy(false);
  };
  const left = qs.filter((q) => !answers[q.question]).length;
  const pick = (q: Question, label: string) => {
    const now = picked[q.question] ?? [];
    if (q.multiSelect) return setPicked({ ...picked, [q.question]: now.includes(label) ? now.filter((l) => l !== label) : [...now, label] });
    setPicked({ ...picked, [q.question]: [label] });
    setOther({ ...other, [q.question]: undefined });
  };
  const own = (q: Question) => {
    if (other[q.question] !== undefined) return setOther({ ...other, [q.question]: undefined });
    setOther({ ...other, [q.question]: '' });
    if (!q.multiSelect) setPicked({ ...picked, [q.question]: [] });
  };
  return (
    <div className="ny-card ask">
      <div className="ny-h">
        <Tile name="MessageCircleQuestion" family="human" size={28} />
        <div className="ny-t">
          <b>Claude is asking you</b>
          {!p.canAnswer ? <span className="ny-from">Answer in the terminal (answering from Cora is turned off)</span> : <From p={p} />}
        </div>
        <Countdown from={p.createdAt} until={p.expiresAt} />
        <CloseCard id={p.id} />
      </div>
      {qs.map((q) => (
        <div key={q.question} className="ny-q">
          <div className="ny-qt">
            {q.header && qs.length > 1 ? <span className="ny-qh">{q.header}</span> : null}
            {q.question}
            {q.multiSelect ? <span className="ny-multi"> · pick any</span> : null}
          </div>
          {/* what an option means is under it (it was a tooltip: not there on a phone, and missed with a pointer) */}
          <div className={`ny-opts${(q.options ?? []).some((o) => o.description) ? ' said' : ''}`} role="group" aria-label={q.question}>
            {(q.options ?? []).map((o) => (
              <button key={o.label} disabled={!p.canAnswer} aria-pressed={!!picked[q.question]?.includes(o.label)} className={`opt${picked[q.question]?.includes(o.label) ? ' on' : ''}`} onClick={() => pick(q, o.label)}>
                <b>{o.label}</b>
                {o.description ? <span>{o.description}</span> : null}
              </button>
            ))}
            <button disabled={!p.canAnswer} aria-pressed={other[q.question] !== undefined} className={`opt${other[q.question] !== undefined ? ' on' : ''}`} title="Answer in your own words" onClick={() => own(q)}>
              <b>Other…</b>
            </button>
          </div>
          {other[q.question] !== undefined ? (
            <input
              className="ny-other"
              autoFocus
              placeholder={q.multiSelect ? 'Add your own…' : 'Your answer…'}
              value={other[q.question]}
              maxLength={2000}
              aria-label="Your own answer"
              onChange={(e) => setOther({ ...other, [q.question]: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void sendAnswers();
              }}
            />
          ) : null}
        </div>
      ))}
      <div className="ny-actions">
        {p.canAnswer ? (
          <button className="btn allow" disabled={!complete || busy} title={complete ? undefined : `${left} still to answer`} onClick={() => void sendAnswers()}>
            {qs.length > 1 ? 'Send answers' : 'Send answer'}
          </button>
        ) : null}
        {p.canAnswer && !complete && qs.length > 1 ? <span className="ny-from">{left} still to answer</span> : null}
        <span className="spacer" />
        <JumpButton sessionId={p.sessionId} />
      </div>
      {err ? <div className="ny-err">{err}</div> : null}
    </div>
  );
}

function ElicitationCard({ p }: { p: PendingRequest }) {
  const schema = (p.elicitation?.schema ?? {}) as { properties?: Record<string, { type?: string; title?: string; description?: string; enum?: string[] }>; required?: string[] };
  const props = Object.entries(schema.properties ?? {});
  const [vals, setVals] = useState<Record<string, unknown>>({});
  const [err, setErr] = useState<string | null>(null);
  const { missing, content } = formCheck(schema, vals);
  const send = async (decision: 'accept' | 'decline' | 'cancel') => {
    const r = await decide(p.id, { decision, ...(decision === 'accept' ? { content } : {}) });
    if (!r.ok) setErr(r.error ?? "Couldn't send it: answer in the terminal");
  };
  return (
    <div className="ny-card">
      <div className="ny-h">
        <Tile name="Plug" family="mcp" size={28} />
        <div className="ny-t">
          <b>{p.elicitation?.server} needs input</b>
          <span className="ny-from">{p.elicitation?.message}</span>
        </div>
        <Countdown from={p.createdAt} until={p.expiresAt} />
        <CloseCard id={p.id} />
      </div>
      {props.map(([k, s]) => (
        <label key={k} className="ny-field" title={s.description}>
          <span>{s.title ?? k}{schema.required?.includes(k) ? ' *' : ''}</span>
          {s.enum ? (
            <select onChange={(e) => setVals({ ...vals, [k]: e.target.value })} defaultValue="">
              <option value="" disabled>choose…</option>
              {s.enum.map((o) => <option key={o}>{o}</option>)}
            </select>
          ) : s.type === 'boolean' ? (
            <input type="checkbox" onChange={(e) => setVals({ ...vals, [k]: e.target.checked })} />
          ) : (
            <input type={s.type === 'number' || s.type === 'integer' ? 'number' : 'text'} step={s.type === 'integer' ? 1 : undefined} placeholder={s.description} onChange={(e) => setVals({ ...vals, [k]: e.target.value })} />
          )}
        </label>
      ))}
      <div className="ny-actions">
        <button className="btn allow" disabled={missing.length > 0} title={missing.length ? `Still needed: ${missing.join(', ')}` : undefined} onClick={() => void send('accept')}>Accept</button>
        <button className="btn ghost no" title="Tell it no: it carries on without this" onClick={() => void send('decline')}>Decline</button>
        <button className="btn ghost" title="Call off what it was doing" onClick={() => void send('cancel')}>Cancel</button>
        <span className="spacer" />
        <JumpButton sessionId={p.sessionId} />
      </div>
      {err ? <div className="ny-err">{err}</div> : null}
    </div>
  );
}

/** Out of the way: hands it back to the terminal, where the same prompt is waiting. */
function CloseCard({ id }: { id: string }) {
  return (
    <button className="ny-x" title="Close (answer in the terminal instead)" aria-label="Close: answer in the terminal instead" onClick={() => void releasePending(id)}>
      <Icon name="X" size={13} />
    </button>
  );
}

/**
 * A prompt waiting in its terminal that Cora wasn't told of the usual way (one she held and let go back there after
 * two minutes, or one Claude Code never sent her): what its screen says, and its answers as buttons (each presses that
 * answer's number there; one without a number is picked by moving the mark to it and confirming).
 */
function ScreenAskCard({ t }: { t: TerminalInfo }) {
  const asks = t.asks!;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [reveal, setReveal] = useState(false);
  const masked = maskSecrets(asks.text.join('\n'));
  const press = async (body: object) => {
    setBusy(true);
    setErr(null);
    const r = await fetch(`/api/terminals/${encodeURIComponent(t.terminalId)}/choose`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    if (!r?.ok) setErr(j.error ?? "Couldn't answer it from here: answer it in its terminal.");
    setBusy(false);
  };
  const no = (label: string) => /^no\b/i.test(label);
  return (
    <div className="ny-card screen">
      <div className="ny-h">
        <Tile name="SquareTerminal" family="human" size={28} />
        <div className="ny-t">
          <b>Waiting in its terminal</b>
          <span className="ny-from">read off its screen</span>
        </div>
      </div>
      {asks.text.length ? (
        <pre className="ny-input ny-screen">
          {reveal ? asks.text.join('\n') : masked.text}
          {masked.masked ? (
            <button className="reveal" onClick={() => setReveal(!reveal)}>
              {reveal ? 'hide' : 'reveal'}
            </button>
          ) : null}
        </pre>
      ) : null}
      <div className="ny-actions ny-picks">
        {asks.options.map((o, i) => (
          <button key={`${o.n}:${o.label}`} className={`btn${no(o.label) ? ' ghost no' : i === 0 ? ' allow' : ''}${o.n ? '' : ' plain'}`} disabled={busy} title={o.n ? `Press ${o.n} in its terminal` : 'Pick this answer in its terminal'} onClick={() => void press({ n: o.n, label: o.label })}>
            {o.n ? <kbd>{o.n}</kbd> : null} {o.label}
          </button>
        ))}
        {asks.options.length ? null : <span className="ny-from">Answer it in its terminal.</span>}
        <button className="btn ghost" disabled={busy} title="Press Esc in its terminal" onClick={() => void press({ cancel: true })}>
          Esc
        </button>
      </div>
      {err ? <div className="ny-err">{err}</div> : null}
    </div>
  );
}

/** `peek`: shown off its row in the nav (AskPeek), not in the session's own view. */
export function NeedsYou({ sessionId, peek }: { sessionId: string; peek?: boolean }) {
  const pending = useBrain((s) => s.pending).filter((p) => p.sessionId === sessionId);
  // nothing Cora holds for it, and its terminal is showing a choice: that one, read off its screen
  const asking = useBrain((s) => s.terminals.find((t) => t.sessionId === sessionId && t.alive && !!t.asks));
  if (!pending.length && !asking) return null;
  if (!pending.length)
    return (
      <div className={`needs-you${peek ? ' peek' : ''}`} data-ny={sessionId}>
        <ScreenAskCard t={asking!} />
      </div>
    );
  return (
    <div className={`needs-you${peek ? ' peek' : ''}`} data-ny={sessionId}>
      {pending.map((p) =>
        p.kind === 'question' ? <QuestionCard key={p.id} p={p} /> : p.kind === 'elicitation' ? <ElicitationCard key={p.id} p={p} /> : <PermissionCard key={p.id} p={p} />,
      )}
    </div>
  );
}

export function Toasts() {
  const toasts = useBrain((s) => s.toasts);
  const sessions = useBrain((s) => s.sessions);
  const setFocus = useBrain((s) => s.setFocus);
  const dismiss = useBrain((s) => s.dismissToast);
  const asks = useOpenAsks((s) => s.asks);
  const kubeAsks = useEnvs((e) => e.asks);
  const vpn = useVpn((v) => v.s);
  const oopses = useOops((s) => s.list);
  // its ask is popped off its row in the nav now: no toast saying the same
  const peeked = usePeeked((s) => s.sessionId);
  return (
    <div className="toasts">
      {oopses.map((o) => (
        <div key={o.id} className={`toast ask${o.info ? '' : ' oops'}`} role={o.info ? 'status' : 'alert'}>
          <span className="dl-tile">
            <Icon name={o.info ? 'Info' : 'TriangleAlert'} size={14} />
          </span>
          <span className="toast-t">
            <b>{o.title}</b>
            {o.detail ? <span title={o.detail}>{o.detail}</span> : null}
          </span>
          <span className="toast-acts">
            <button className="x" title="Close" aria-label="Close" onClick={() => dismissOops(o.id)}>
              <Icon name="X" size={13} />
            </button>
          </span>
        </div>
      ))}
      {asks.map((a) => (
        <OpenAskRow key={a.id} a={a} s={sessions[a.sessionId]} />
      ))}
      {kubeAsks.map((a) => (
        <NetAskRow key={a.id} icon="KeyRound" s={sessions[a.sessionId]} title={`${a.session} needs a kubeconfig`} detail={`${a.cluster}: ${a.why}`} act="Paste it" onAct={() => openKubePaste({ askId: a.id })} onNo={() => void declineKubeAsk(a.id)} />
      ))}
      {vpn.available && vpn.on
        ? vpn.requests.map((r) => {
            const to = vpn.profiles.find((p) => p.id === r.profileId);
            // which sessions a switch cuts off, and which profile when it couldn't tell: the network menu's card says
            return <NetAskRow key={r.id} icon="Shield" s={sessions[r.sessionId]} title={`${r.session} asks for ${to?.name ?? r.asked}`} detail={r.why} act="Review" onAct={() => useNetMenu.setState({ open: true })} onNo={() => void answerVpn(r.id, false)} />;
          })
        : null}
      {toasts.filter((t) => t.sessionId !== peeked).map((t) => (
        <ToastRow key={t.id} t={t} s={sessions[t.sessionId]} onOpen={() => setFocus(t.sessionId)} onDismiss={() => dismiss(t.id)} />
      ))}
    </div>
  );
}

/** A session wants to open a site Cora doesn't know yet (its open_tab): Open, or Not now. */
function OpenAskRow({ a, s }: { a: OpenAsk; s?: SessionInfo }) {
  const name = s ? sessionName(s) : 'A session';
  return (
    <div className="toast ask" title={a.url}>
      <span className="dl-tile" style={{ ['--sc' as any]: s ? sessionColor(s) : '#475569' }}>
        <Icon name="Globe" size={14} />
      </span>
      <span className="toast-t">
        <b>{name} wants to open a site</b>
        <span>{a.host}</span>
      </span>
      <span className="toast-acts">
        <button className="btn allow" onClick={() => answerOpen(a.id, true)}>
          Open
        </button>
        <button className="x" title="Not now" aria-label="Not now" onClick={() => answerOpen(a.id, false)}>
          <Icon name="X" size={13} />
        </button>
      </span>
    </div>
  );
}

/** A session asks for something on the network (a kubeconfig, a VPN): what and why, the way to answer it, X for not now. */
function NetAskRow({ icon, s, title, detail, act, onAct, onNo }: { icon: string; s?: SessionInfo; title: string; detail: string; act: string; onAct(): void; onNo(): void }) {
  return (
    <div className="toast ask" title={detail}>
      <span className="dl-tile" style={{ ['--sc' as any]: s ? sessionColor(s) : '#475569' }}>
        <Icon name={icon} size={14} />
      </span>
      <span className="toast-t">
        <b>{title}</b>
        <span>{detail}</span>
      </span>
      <span className="toast-acts">
        <button className="btn allow" onClick={onAct}>
          {act}
        </button>
        <button className="x" title="Not now" aria-label="Not now" onClick={onNo}>
          <Icon name="X" size={13} />
        </button>
      </span>
    </div>
  );
}

function ToastRow({ t, s, onOpen, onDismiss }: { t: { id: string; text: string }; s?: SessionInfo; onOpen(): void; onDismiss(): void }) {
  const name = s ? sessionName(s) : 'A session';
  return (
    <div
      className="toast"
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) (e.preventDefault(), onOpen());
      }}
      title="Open it"
    >
      <span className="dl-tile need" style={{ ['--sc' as any]: s ? sessionColor(s) : '#475569' }}>
        {(name.match(/[A-Za-z0-9]/)?.[0] ?? '·').toUpperCase()}
        <i />
      </span>
      <span className="toast-t">
        <b>{name} needs you</b>
        <span>{t.text}</span>
      </span>
      <button
        className="x"
        title="Dismiss"
        aria-label="Dismiss"
        onClick={(e) => {
          e.stopPropagation();
          onDismiss();
        }}
      >
        <Icon name="X" size={13} />
      </button>
    </div>
  );
}
