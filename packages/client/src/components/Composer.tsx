import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { desktop } from '../lib/desktop';
import { useLive } from '../state/live';
import { useBrain, sessionEvents } from '../state/store';
import { attachFile, composerInbox, draftOf, loadCommands, previews, sendToSession, stepMode, useComposer, interruptSession } from '../state/composer';
import { buildPrompt, caretOnEdge, filterCommands, keyAction, promptHistory, sizesItself, slashQuery, stepHistory, type Attachment, type SlashCommand, stopKey } from '../lib/composer';
import { useShells, watchCommand } from '../state/shells';
import { Icon } from './Icon';
import { removeSession } from './SessionMenu';
import { startListening, stopListening, useVoice } from '../lib/voice';
import { AskedStrip } from './WaitingQueue';
import { setInputMode, useInputMode } from '../state/inputMode';
import './composer.css';

/** Over to the terminal (Esc): its input, when it's on show. */
const focusTerminal = () => (document.querySelector('.term-window:not(.hidden) .xterm-helper-textarea') as HTMLTextAreaElement | null)?.focus();

/**
 * A roomy prompt box for sessions hosted here (composer mode): write (several lines, files, `/` commands), then it's
 * typed into Claude Code's input and submitted. Claude Code's own menus and questions still happen in its terminal,
 * which shows itself above for them.
 */
/** a touch screen away from the desktop app (an iPad): the composer waits for a tap */
const touchScreen = !desktop && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1;
/** How long after sending Esc takes the prompt back (as the server allows) */
const RECALL_MS = 10_000;

export function Composer({ sessionId }: { sessionId: string }) {
  const live = useBrain((s) => s.terminals.some((t) => t.sessionId === sessionId && t.alive));
  // Claude Code won't start until it's told whether to trust its folder: asked here, whatever the input mode
  const trust = useBrain((s) => s.terminals.find((t) => t.sessionId === sessionId && t.alive && t.asksTrust && t.mode !== 'shell'));
  const on = useInputMode(sessionId) === 'composer';
  // a guest: they prompt only in an interactive share (and only through the composer)
  const guestMode = useLive((s) => (s.role === 'guest' ? (s.live?.mode ?? 'view') : null));
  const host = useLive((s) => s.live?.host ?? 'They');
  if (trust && !guestMode) return <TrustCard key={trust.terminalId} terminalId={trust.terminalId} sessionId={sessionId} folder={trust.cwd} />;
  if (guestMode === 'view' && live)
    return (
      <div className="live-watching">
        <Icon name="Eye" size={13} /> Watching. {host} can let you prompt sessions (Interactive).
      </div>
    );
  return live && (on || guestMode) ? (
    <>
      {guestMode ? null : <AskedStrip sessionId={sessionId} />}
      <ComposerBox key={sessionId} sessionId={sessionId} />
    </>
  ) : null;
}

/**
 * The box you write a session's prompts in. `beside`: the same box in the companion pane, for a session you are not
 * in: it never takes the keyboard by itself, and what Claude Code asks in its terminal is answered by going there.
 */
export function ComposerBox({ sessionId, beside }: { sessionId: string; beside?: boolean }) {
  const draft = useComposer((s) => s.drafts[sessionId]);
  const text = draft?.text ?? '';
  const attachments = draft?.attachments ?? [];
  const setDraft = (d: Partial<{ text: string; attachments: Attachment[] }>) => useComposer.getState().setDraft(sessionId, d);
  // on a touch screen Enter is a new line, as in every messaging app there (the send button sends; a keyboard's
  // Ctrl+Enter still does): the setting is for a keyboard you type on all day
  const enterPref = useBrain((s) => s.prefs.composerEnter);
  const enterMode = touchScreen ? 'ctrl-enter' : enterPref;
  const commands = useComposer((s) => s.commands[sessionId]?.list);
  // Claude Code is asking something in its terminal (shown above): answer there first
  const asking = useShells((s) => !!s.asking[sessionId]);
  // a `/` command you sent opened a screen of Claude Code's (shown above, with the keys)
  const dialog = useShells((s) => s.dialog[sessionId]);
  const ta = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // that screen closed: the keyboard comes back here
  useEffect(() => {
    if (beside) return;
    const back = (e: Event) => (e as CustomEvent<string>).detail === sessionId && ta.current?.focus();
    window.addEventListener('cora:composer-focus', back);
    return () => window.removeEventListener('cora:composer-focus', back);
  }, [sessionId]);
  // switched to this session: the keyboard goes here (unless you're typing somewhere else, say the palette)
  useEffect(() => {
    const el = document.activeElement;
    const typing = (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) && !el.classList.contains('xterm-helper-textarea');
    // (not on a touch screen: focusing calls up its keyboard bar, which takes over the screen; you tap to type)
    if (!typing && !touchScreen && !beside) requestAnimationFrame(() => ta.current?.focus());
  }, []);
  // Claude is at work (what you send queues for its next step; the button stops it), or a limit stopped it
  const working = useBrain((s) => ['working', 'thinking'].includes(s.sessions[sessionId]?.state ?? ''));
  const paused = useBrain((s) => !!s.sessions[sessionId]?.limit);
  // the prompt Claude Code suggests next (the dimmed text in its own input box), while it's idle and shows one
  const suggestion = useBrain((s) => s.terminals.find((t) => t.sessionId === sessionId && t.alive && t.mode !== 'shell')?.suggestion ?? null);
  // you pressed stop: said until Claude has stopped (or a few seconds, if it carries on)
  const [stopping, setStopping] = useState(false);
  useEffect(() => {
    if (!stopping) return;
    if (!working) return setStopping(false);
    const t = setTimeout(() => setStopping(false), 6000);
    return () => clearTimeout(t);
  }, [stopping, working]);
  const [focused, setFocused] = useState(false);
  const [caret, setCaret] = useState(0);
  const [sel, setSel] = useState(0);
  const [menuClosed, setMenuClosed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [error, setError] = useState<{ text: string; choice?: boolean; command?: string; /** a prompt that did not go */ send?: true } | null>(null);
  const [drag, setDrag] = useState(false);
  // a word under the box for a moment (a prompt taken back)
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 5000);
    return () => clearTimeout(t);
  }, [note]);
  // the last prompt sent from here, as it was in the box (Esc right after takes it back)
  const lastSend = useRef<{ text: string; attachments: Attachment[]; at: number } | null>(null);
  // ↑/↓ history: where we are in it (null: your own text) and what you'd written before stepping in
  const hist = useRef<{ at: number | null; own: string; shown: string | null }>({ at: null, own: '', shown: null });
  // showing an earlier prompt (unchanged): the arrows keep stepping, even through one that starts with /
  const browsing = hist.current.at != null && hist.current.shown === text;

  // the / menu
  const query = focused ? slashQuery(text, caret) : null;
  const items = useMemo(() => (query == null || !commands ? [] : filterCommands(commands, query)), [query, commands]);
  const menuOpen = query != null && items.length > 0 && menuClosed !== text && !browsing;
  useEffect(() => {
    if (query != null) void loadCommands(sessionId);
  }, [query != null, sessionId]);
  useEffect(() => setSel(0), [query]);

  // The box grows with its text up to a third of the window, then scrolls: it sizes itself (CSS field-sizing), so
  // nothing measures it on every keystroke. Where it can't (an older browser), it's measured.
  const selfSized = useMemo(sizesItself, []);
  useLayoutEffect(() => {
    const el = ta.current;
    if (selfSized || !el) return;
    el.style.height = 'auto';
    const h = el.scrollHeight;
    el.style.height = `${Math.min(h + 2, Math.max(120, window.innerHeight * 0.33))}px`;
  }, [text, selfSized]);

  // push-to-talk puts its words here for review
  useEffect(() => {
    if (beside) return;
    const take = (words: string) => {
      const cur = draftOf(sessionId).text;
      const next = cur.trim() ? `${cur.replace(/\s+$/, '')} ${words}` : words;
      setDraft({ text: next });
      requestAnimationFrame(() => {
        ta.current?.focus();
        ta.current?.setSelectionRange(next.length, next.length);
      });
    };
    composerInbox.set(sessionId, take);
    return () => void (composerInbox.get(sessionId) === take && composerInbox.delete(sessionId));
  }, [sessionId]);

  // talking into it (when voice is set up)
  const voiceOn = useVoice((v) => v.settings.enabled && !!v.key?.set);
  const listening = useVoice((v) => (v.ptt.phase === 'listening' || v.ptt.phase === 'finishing') && v.ptt.sessionId === sessionId);

  const history = () =>
    promptHistory(
      sessionEvents(sessionId)
        .filter((e) => e.kind === 'prompt' && e.agentId === 'main' && !e.queue && e.text)
        .map((e) => ({ text: e.text!, ts: e.ts })),
      useComposer.getState().sent[sessionId] ?? [],
    );

  const edit = (next: string, at = next.length) => {
    setDraft({ text: next });
    setError(null);
    requestAnimationFrame(() => {
      ta.current?.setSelectionRange(at, at);
      setCaret(at);
    });
  };

  // Enter again before the last send was through: sent as soon as it is
  const again = useRef(false);
  useEffect(() => {
    if (busy || !again.current) return;
    again.current = false;
    void send();
  }, [busy]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Send what's in the box (or `command`, picked from the menu). */
  const send = async (force = false, command?: string) => {
    const prompt = command ?? buildPrompt(text, attachments);
    if (!prompt.trim() || uploading) return;
    if (busy) return void (again.current = true);
    // the box empties at once, so you can start on the next prompt; a failed send puts it back (if still empty)
    const before = { text, attachments };
    setDraft(command == null ? { text: '', attachments: [] } : { text: '' });
    hist.current = { at: null, own: '', shown: null };
    setBusy(true);
    setError(null);
    const r = await sendToSession(sessionId, prompt, force);
    setBusy(false);
    if (r.ok) {
      lastSend.current = command == null ? { ...before, at: Date.now() } : null;
      if (prompt.startsWith('/')) watchCommand(sessionId, prompt);
      return;
    }
    const now = draftOf(sessionId);
    if (!now.text && !now.attachments.length) setDraft(before);
    setError({ text: r.error, choice: r.choice, command, send: true });
  };

  /** Take a command from the menu: one that takes arguments is completed; one that doesn't runs. */
  const pick = (c: SlashCommand, run: boolean) => {
    const rest = text.slice(caret).replace(/^\S*/, '');
    if (run && !c.hint && !rest.trim()) return void send(false, `/${c.name}`);
    const head = `/${c.name}${rest.startsWith(' ') ? '' : ' '}`;
    edit(head + rest, head.length);
  };

  const addFiles = async (files: File[]) => {
    if (!files.length) return;
    setUploading((n) => n + files.length);
    for (const f of files) {
      try {
        const a = await attachFile(sessionId, f);
        const cur = draftOf(sessionId).attachments;
        if (!cur.some((x) => x.path === a.path)) setDraft({ attachments: [...cur, a] });
      } catch (e) {
        setError({ text: `${f.name || 'file'}: ${(e as Error).message}` });
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };

  const showSuggestion = !!suggestion && !text && !attachments.length && !working && !asking && !dialog;

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget;
    if (menuOpen) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setSel((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length);
        return;
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey)) {
        e.preventDefault();
        return pick(items[Math.min(sel, items.length - 1)], e.key === 'Enter');
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        return setMenuClosed(text);
      }
    }
    // the terminal's keys: Esc and Ctrl+C (nothing selected) stop the work; what you've written stays
    const stop = stopKey({ ...e, isComposing: e.nativeEvent.isComposing }, { selection: el.selectionStart !== el.selectionEnd });
    const drafted = !!text || attachments.length > 0;
    if (stop) {
      e.preventDefault();
      // Esc just after sending: take that prompt back (Claude Code cancels it; it comes back here to change)
      const took = stop === 'esc' && lastSend.current && Date.now() - lastSend.current.at < RECALL_MS ? lastSend.current : null;
      void interruptSession(sessionId, stop, !!took).then((r) => {
        if (r.recalled && took) {
          lastSend.current = null;
          const now = draftOf(sessionId);
          // written something meanwhile: the prompt goes back above it
          setDraft(now.text.trim() || now.attachments.length ? { text: `${took.text}\n\n${now.text}`, attachments: [...took.attachments, ...now.attachments.filter((a) => !took.attachments.some((b) => b.path === a.path))] } : { text: took.text, attachments: took.attachments });
          setError(null);
          setNote('Cancelled. Your prompt is back here to change or send again.');
          requestAnimationFrame(() => ta.current?.focus());
          return;
        }
        if (r.sent) return (setStopping(true), setError(null));
        // nothing running: Esc on an empty box goes to the terminal, as it always has (with a draft it stays put);
        // Ctrl+C says so
        if (stop === 'esc') {
          if (drafted || beside) return;
          el.blur();
          focusTerminal();
        } else setError({ text: r.why });
      });
      return;
    }
    if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.altKey && showSuggestion) {
      e.preventDefault();
      return edit(suggestion!);
    }
    const act = keyAction({ ...e, isComposing: e.nativeEvent.isComposing }, enterMode);
    if (act === 'send') {
      e.preventDefault();
      return void send();
    }
    // ↑ in an empty box steps back through your prompts; while one is shown (unchanged) ↑/↓ keep stepping once the
    // caret is on its first/last line. Text of your own: the arrows just move the caret.
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
      const h = hist.current;
      const list = history();
      if (!browsing) h.at = null;
      if (!browsing && text) return;
      // prompts may have arrived meanwhile: find the one on show again
      if (h.at != null && list[h.at] !== text) h.at = list.lastIndexOf(text) >= 0 ? list.lastIndexOf(text) : null;
      const dir = e.key === 'ArrowUp' ? -1 : 1;
      if (!caretOnEdge(text, el.selectionStart, el.selectionEnd, dir)) return;
      const next = stepHistory(list.length, h.at, dir);
      if (next === undefined) return;
      e.preventDefault();
      if (h.at == null) h.own = text;
      h.at = next;
      h.shown = next == null ? null : list[next];
      edit(next == null ? h.own : list[next]);
    }
  };

  const canSend = !uploading && !!buildPrompt(text, attachments).trim();
  // nothing to send and Claude at work: the button stops it
  const canStop = working && !canSend && !busy;
  const stop = () => {
    setStopping(true);
    void interruptSession(sessionId, 'esc').then((r) => r.sent || (setStopping(false), setError({ text: r.why })));
  };
  const placeholder = drag
    ? 'Drop to attach'
    : stopping
      ? 'Stopping Claude…'
      : paused
      ? touchScreen || beside
        ? 'Paused: your message waits'
        : 'Paused on a limit: your message waits'
      : working
          ? touchScreen || beside
            ? 'Working: your message queues'
            : 'Working: what you send queues for its next step'
          : touchScreen || beside
            ? 'Message Claude…'
            : 'Message Claude…  / for commands';
  const hintSend = enterMode === 'enter' ? 'Enter sends · Shift+Enter new line' : 'Ctrl+Enter sends · Enter new line';
  return (
    <div
      className={`composer${focused ? ' cmp-on' : ''}${drag ? ' cmp-drag' : ''}${beside ? ' cmp-stack' : ''}`}
      onDragOver={(e) => {
        if (![...e.dataTransfer.types].includes('Files')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setDrag(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDrag(false)}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        setDrag(false);
        void addFiles([...e.dataTransfer.files]);
        ta.current?.focus();
      }}
    >
      <Paused sessionId={sessionId} />
      {menuOpen ? <CommandMenu items={items} sel={Math.min(sel, items.length - 1)} onPick={(c) => pick(c, true)} onHover={setSel} /> : null}
      {attachments.length || uploading ? (
        <div className="cmp-chips">
          {attachments.map((a) => (
            <span key={a.path} className="cmp-chip" title={a.path}>
              {a.image && previews.get(a.path) ? <img src={previews.get(a.path)} alt="" /> : <Icon name={a.image ? 'Image' : 'File'} size={12} />}
              <span className="cmp-chip-n">{a.name}</span>
              <button className="cmp-chip-x" title="Remove" aria-label={`Remove ${a.name}`} onClick={() => setDraft({ attachments: attachments.filter((x) => x.path !== a.path) })}>
                <Icon name="X" size={11} />
              </button>
            </span>
          ))}
          {uploading ? <span className="cmp-chip busy">adding {uploading} file{uploading > 1 ? 's' : ''}…</span> : null}
        </div>
      ) : null}
      {showSuggestion ? (
        <button className="cmp-suggest" title="Claude Code's suggested next prompt: Tab (or click) puts it in the box to change or send" onClick={() => (edit(suggestion!), ta.current?.focus())}>
          <kbd>Tab</kbd>
          <span>{suggestion}</span>
        </button>
      ) : null}
      <div className="cmp-row">
        <textarea
          ref={ta}
          rows={1}
          value={text}
          spellCheck
          aria-label="Message Claude"
          placeholder={placeholder}
          onChange={(e) => {
            setDraft({ text: e.target.value });
            setCaret(e.target.selectionStart);
          }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={onKeyDown}
          onPaste={(e) => {
            const files = [...e.clipboardData.files];
            // a screenshot (no text with it) becomes an attachment; text pastes as text
            if (files.length && !e.clipboardData.getData('text/plain')) {
              e.preventDefault();
              void addFiles(files);
            }
          }}
        />
        <ModeChip sessionId={sessionId} />
        <button className="cmp-btn" type="button" title="Attach files" aria-label="Attach files" onClick={() => fileInput.current?.click()}>
          <Icon name="Paperclip" size={14} />
        </button>
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          tabIndex={-1}
          onChange={(e) => {
            void addFiles([...(e.target.files ?? [])]);
            e.target.value = '';
          }}
        />
        {voiceOn && !beside ? (
          <button className={`cmp-btn${listening ? ' on' : ''}`} title={listening ? 'Stop listening' : 'Talk (your words land here to check)'} aria-label={listening ? 'Stop listening' : 'Talk'} aria-pressed={listening} onClick={() => (listening ? void stopListening() : void startListening(sessionId, { hands: true }))}>
            <Icon name={listening ? 'MicOff' : 'Mic'} size={14} />
          </button>
        ) : null}
        {/* Claude at work: a way to stop it, also with something written (on a phone there is no Esc); with nothing to
            send it takes the send button's place */}
        <span className="cmp-go">
        {working && !busy ? (
          <button className={`cmp-btn cmp-send cmp-stop${stopping ? ' going' : ''}`} disabled={stopping} title={stopping ? 'Stopping…' : 'Stop Claude (Esc)'} aria-label={stopping ? 'Stopping Claude' : 'Stop Claude'} onClick={stop}>
            <Icon name={stopping ? 'LoaderCircle' : 'Square'} size={stopping ? 14 : 12} />
          </button>
        ) : null}
        {canStop ? null : (
          <button className="cmp-btn cmp-send" disabled={!canSend} title={working ? `Queue it for Claude's next step · ${hintSend}` : hintSend} aria-label={working ? "Queue it for Claude's next step" : 'Send'} onClick={() => void send()}>
            <Icon name={busy ? 'LoaderCircle' : 'ArrowUp'} size={15} />
          </button>
        )}
        </span>
      </div>
      {/* what went wrong stays until you close it or send again (typing does not clear it), and does not hide what
          Claude Code is asking */}
      {error ? (
        <div className="cmp-err" role="alert">
          <Icon name="TriangleAlert" size={12} /> <span>{error.text}</span>
          {error.choice ? (
            <button className="mini" onClick={() => void send(true, error.command)} title="Type it in anyway (it may answer the choice)">
              send anyway
            </button>
          ) : !error.send || beside ? null : (
            <button className="mini" onClick={() => setInputMode(sessionId, 'terminal')} title="Write to this session in Claude's terminal instead (this session only; the terminal bar switches back)">
              use the terminal
            </button>
          )}
          <button className="cmp-chip-x" title="Dismiss" aria-label="Dismiss" onClick={() => setError(null)}>
            <Icon name="X" size={11} />
          </button>
        </div>
      ) : null}
      {note ? (
        <div className="cmp-hint cmp-note">
          <Icon name="Undo2" size={12} /> {note}
        </div>
      ) : dialog ? (
        <div className="cmp-hint cmp-ask">
          <Icon name="ArrowUp" size={12} /> {beside ? `/${dialog} is open in its terminal: go to the session to use it` : `/${dialog} is open in the terminal above: use it there (Esc closes it)`}
        </div>
      ) : asking ? (
        <div className="cmp-hint cmp-ask">
          <Icon name="ArrowUp" size={12} /> {beside ? 'Claude Code is asking in its terminal: go to the session to answer' : 'Claude Code is asking in the terminal above: answer it there (Esc takes you to it)'}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Claude Code's "do you trust this folder?" question, before it starts. In composer mode its terminal is hidden, so
 * without this the session sat there looking started, never wrote a transcript, and couldn't be resumed. Trust answers
 * yes (in its own folder only); Don't start answers no (Claude Code exits) and takes the session off the list.
 */
function TrustCard({ terminalId, sessionId, folder }: { terminalId: string; sessionId: string; folder: string }) {
  const [busy, setBusy] = useState<'yes' | 'no' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const answer = async (yes: boolean) => {
    setBusy(yes ? 'yes' : 'no');
    setError(null);
    try {
      const r = await fetch(`/api/terminals/${encodeURIComponent(terminalId)}/trust`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ trust: yes }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? `failed (${r.status})`);
      // not started: nothing to keep (it never wrote a transcript), once it has exited
      if (!yes) setTimeout(() => void removeSession(sessionId), 1500);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="composer cmp-trust" role="alertdialog" aria-label="Trust this folder?">
      <div className="ct-row">
        <Icon name="ShieldQuestion" size={18} />
        <div className="ct-text">
          <b>Claude Code needs your OK to work in this folder</b>
          <span className="ct-dir" title={folder}>{folder}</span>
          <span className="ct-why">It reads, edits and runs files here. It won't start until you answer.</span>
        </div>
        <button className="btn ct-yes" disabled={!!busy} onClick={() => void answer(true)}>
          <Icon name={busy === 'yes' ? 'LoaderCircle' : 'ShieldCheck'} size={14} /> Trust this folder
        </button>
        <button className="btn" disabled={!!busy} onClick={() => void answer(false)}>
          Don't start
        </button>
      </div>
      {error ? (
        <div className="cmp-err">
          <Icon name="TriangleAlert" size={12} /> <span>{error}</span>
        </div>
      ) : null}
    </div>
  );
}

function CommandMenu({ items, sel, onPick, onHover }: { items: SlashCommand[]; sel: number; onPick(c: SlashCommand): void; onHover(i: number): void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    (box.current?.children[sel] as HTMLElement | undefined)?.scrollIntoView({ block: 'nearest' });
  }, [sel]);
  return (
    <div className="cmp-menu" ref={box} role="listbox">
      {items.map((c, i) => (
        <div
          key={c.name}
          role="option"
          aria-selected={i === sel}
          className={`cmp-item${i === sel ? ' on' : ''}`}
          // mousedown, not click: the textarea keeps its focus
          onMouseDown={(e) => {
            e.preventDefault();
            onPick(c);
          }}
          onMouseMove={() => i !== sel && onHover(i)}
        >
          <span className="cmp-name">/{c.name}</span>
          {c.hint ? <span className="cmp-arg">{c.hint}</span> : null}
          <span className="cmp-desc">{c.description}</span>
          {c.kind !== 'builtin' ? <span className="cmp-src">{c.source === 'user' || c.source === 'project' ? `${c.source} ${c.kind}` : c.source}</span> : null}
          {/* what Enter does with it: one that takes arguments is written in for you to finish; the rest go at once */}
          {i === sel ? <span className="cmp-do">{c.hint ? '↵ add arguments' : '↵ run'}</span> : null}
        </div>
      ))}
    </div>
  );
}

const MODE: Record<string, { label: string; title: string }> = {
  default: { label: 'asks', title: 'Claude asks before it edits files or runs commands' },
  plan: { label: 'plan', title: "Claude reads and plans; it won't change files until you approve the plan" },
  auto: { label: 'auto', title: 'Claude decides what needs your OK on its own' },
  acceptEdits: { label: 'edits on', title: 'Claude edits files without asking' },
  bypassPermissions: { label: 'no checks', title: 'Claude runs everything without asking' },
};

/**
 * Claude Code's permission mode, by the composer's buttons. A click opens what the mode means and a button that steps
 * it to the next (its Shift+Tab): two deliberate clicks, since one step can turn its checks off. The card stays open
 * while you step, saying what each mode is.
 */
function ModeChip({ sessionId }: { sessionId: string }) {
  // what its status bar says now; before that's been read, what its transcript last said
  const mode = useBrain((s) => s.terminals.find((t) => t.sessionId === sessionId && t.alive && t.mode !== 'shell')?.claudeMode ?? s.sessions[sessionId]?.permissionMode ?? null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', off, true);
    document.addEventListener('keydown', esc);
    return () => (document.removeEventListener('pointerdown', off, true), document.removeEventListener('keydown', esc));
  }, [open]);
  const m = mode ? MODE[mode] : undefined;
  if (!m) return null;
  const step = async () => {
    setBusy(true);
    setErr(await stepMode(sessionId));
    setBusy(false);
  };
  return (
    <span className="cmp-mode-w" ref={box}>
      <button className={`cmp-mode m-${mode}`} title={`${m.title}. Click to change.`} aria-label={`Permission mode: ${m.label}. ${m.title}.`} aria-haspopup="dialog" aria-expanded={open} onClick={() => (setErr(null), setOpen(!open))}>
        {m.label}
      </button>
      {open ? (
        <span className="cmp-mode-pop" role="dialog" aria-label="Permission mode">
          <b className={`m-${mode}`}>{m.label}</b>
          <span>{m.title}.</span>
          {err ? <span className="bad">{err}</span> : null}
          <button className="btn" disabled={busy} onClick={() => void step()} title="Claude Code's Shift+Tab: the next mode in its own order">
            <Icon name={busy ? 'LoaderCircle' : 'ArrowRight'} size={13} /> Next mode
          </button>
        </span>
      ) : null}
    </span>
  );
}

/** A session a limit stopped: said where you write, over the box. */
function Paused({ sessionId }: { sessionId: string }) {
  const limit = useBrain((s) => s.sessions[sessionId]?.limit ?? null);
  if (!limit) return null;
  return (
    <div className="cmp-paused" role="status">
      <Icon name="OctagonPause" size={13} />
      <span>
        <b>Paused: Claude Code stopped on a limit.</b> {limit.text}
      </span>
    </div>
  );
}
