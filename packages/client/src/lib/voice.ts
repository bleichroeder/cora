import { screenSays } from './diag';
import { create } from 'zustand';
import { sessionVoice } from './sessionVoices';
import { enqueueLine, nextUp, type Line } from './voiceQueue';
import { DEFAULT_VOICE, type VoiceKeyInfo, type VoiceSettings } from '@cora/shared';
import { sentenceAt, sentences, speakable } from './speakable';
import { sessionEvents, useBrain } from '../state/store';
import { fileOf } from './derive';
import { desktop } from './desktop';
import { composerInbox } from '../state/composer';
import { sessionName } from './format';
import { speechVolume, useSpeechVolume } from './speechVolume';

/**
 * Live levels for the 3D scene, read every frame (no React), and whose they are: the session being read aloud or
 * talked to (only that session's main orb shows it).
 */
export const voiceLevels = { listen: 0, speak: 0, listening: false, speaking: false, speakFor: null as string | null, listenFor: null as string | null };

export type PttPhase = 'idle' | 'listening' | 'finishing' | 'review';
type Ptt = { phase: PttPhase; text: string; interim: string; error: string | null; sessionId: string | null };
type VoiceState = {
  settings: VoiceSettings;
  key: VoiceKeyInfo | null;
  /** what's being read aloud: a transcript step key (or "announce"), the sentence, how far through */
  /** what's being read aloud (and, when it's a session's, which one: its row shows it) */
  reading: { id: string; sentence: string; progress: number; sessionId?: string } | null;
  ptt: Ptt;
  /** a short message about the last voice problem (shown near the mic) */
  notice: string | null;
};
const IDLE: Ptt = { phase: 'idle', text: '', interim: '', error: null, sessionId: null };
export const useVoice = create<VoiceState>(() => ({ settings: DEFAULT_VOICE, key: null, reading: null, ptt: IDLE, notice: null }));
const setPtt = (p: Partial<Ptt>) => useVoice.setState((s) => ({ ptt: { ...s.ptt, ...p } }));
let noticeTimer: ReturnType<typeof setTimeout> | undefined;
export function notice(text: string | null) {
  clearTimeout(noticeTimer);
  useVoice.setState({ notice: text });
  if (text) noticeTimer = setTimeout(() => useVoice.setState({ notice: null }), 6000);
}

export async function loadVoice(): Promise<void> {
  const [s, k] = await Promise.all([
    fetch('/api/settings').then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch('/api/voice').then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]);
  useVoice.setState({ settings: { ...DEFAULT_VOICE, ...(s?.voice ?? {}) }, key: k });
}

// ---------------------------------------------------------------- speaking
let audio: HTMLAudioElement | null = null;
let outCtx: AudioContext | null = null;
let outAn: AnalyserNode | null = null;
let readSeq = 0;
/** A phone's clip, held by the page until the next one. */
let clipUrl = '';

/** A phone or tablet's browser (not the desktop app, not a PC's browser with a mouse). */
const TOUCH_DEVICE = !desktop && typeof navigator !== 'undefined' && typeof matchMedia === 'function' && (matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 1);

function player(): HTMLAudioElement {
  if (!audio) {
    audio = new Audio();
    audio.setAttribute('playsinline', '');
    // a phone plays the element as it is: sound sent through an AudioContext there goes quiet whenever the phone
    // suspends the context (the page left, a call, the screen locked), and the element alone is what a tap unlocks
    if (!TOUCH_DEVICE) {
      outCtx = new AudioContext();
      outAn = outCtx.createAnalyser();
      outAn.fftSize = 512;
      outCtx.createMediaElementSource(audio).connect(outAn);
      outAn.connect(outCtx.destination);
    }
  }
  return audio;
}

// ---------------------------------------------------------------- sound in a browser: nothing plays until you've touched the page
/**
 * The desktop app may play sound whenever it likes. A browser may not: a phone's plays nothing until you've tapped the
 * page, and then only from a player that was started in that tap. So the first tap (or key) anywhere starts the player
 * on a moment of silence: from then on Cora speaks on its own here too. A line that comes before that waits for it.
 */
let unlocked = !!desktop;
/** The player is being started on its silence (nothing else may touch it meanwhile). */
let priming: Promise<void> | null = null;
/** A line is waiting for your tap. */
let blocked = false;
const TAP_NOTICE = 'Tap anywhere to let Cora speak on this device';
const UNLOCK_EVENTS = ['pointerup', 'touchend', 'click', 'keydown'] as const;
/** A moment of silence, as a WAV small enough to carry in the page (the one players are commonly unlocked with). */
const SILENCE = (() => {
  // a tenth of a second (one sample was too little for some phones to ever say it had played)
  const n = 800;
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const text = (at: number, t: string) => [...t].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'), v.setUint32(4, 36 + n * 2, true), text(8, 'WAVEfmt ');
  v.setUint32(16, 16, true), v.setUint16(20, 1, true), v.setUint16(22, 1, true), v.setUint32(24, 8000, true);
  v.setUint32(28, 16000, true), v.setUint16(32, 2, true), v.setUint16(34, 16, true), text(36, 'data'), v.setUint32(40, n * 2, true);
  let bin = '';
  new Uint8Array(buf).forEach((b) => (bin += String.fromCharCode(b)));
  return `data:audio/wav;base64,${typeof btoa === 'function' ? btoa(bin) : ''}`;
})();
function unlock(): void {
  if (unlocked || priming) return;
  // something is already playing: sound is allowed here
  if (playing && audio && !audio.paused) return unlockedNow();
  if (playing) return;
  try {
    const a = player();
    void outCtx?.resume();
    a.src = SILENCE;
    // only "not allowed" means it's still held back (a browser that can't play the silence was still started by the tap)
    // (not waited on for good: on some phones the silence never reports that it started, and every line after it
    // waited on that for ever, so nothing was ever heard. The tap did start the player: that is what counts)
    const started = a.play();
    priming = Promise.race([started.then(() => 'ok' as const), new Promise<'slow'>((res) => setTimeout(() => res('slow'), 500))])
      .then(
        (how) => void ((unlocked = true), how === 'slow' && screenSays('voice-prime-slow')),
        (e) => void ((unlocked = (e as Error)?.name !== 'NotAllowedError'), screenSays('voice-prime-failed', { name: (e as Error)?.name })),
      )
      .finally(() => {
        a.pause();
        a.removeAttribute('src');
        a.load();
        priming = null;
        // (the silence's own late answer, once its player has been given something else: nothing to act on)
        started.catch(() => {});
        if (unlocked) unlockedNow();
      });
  } catch {
    priming = null;
  }
}
function unlockedNow(): void {
  unlocked = true;
  screenSays('voice-unlocked', { queued: queue.length });
  for (const ev of UNLOCK_EVENTS) window.removeEventListener(ev, unlock, true);
  if (blocked) {
    blocked = false;
    if (useVoice.getState().notice === TAP_NOTICE) notice(null);
  }
  drain();
}
function watchForTap(): void {
  if (typeof window === 'undefined') return;
  for (const ev of UNLOCK_EVENTS) window.addEventListener(ev, unlock, { capture: true, passive: true });
}
if (!unlocked) watchForTap();
/** Sound isn't allowed yet: what's waiting waits for your tap (said then, if it hasn't gone stale). */
function waitForTap(line?: Line): void {
  if (line) queue = [line, ...queue];
  unlocked = false;
  watchForTap();
  screenSays('voice-wait-tap', { queued: queue.length, was: blocked });
  if (!blocked) notice(TAP_NOTICE);
  blocked = true;
}

/** Gives up on a line that never starts, or plays on far longer than it should: nothing may block the queue for good. */
let watchdog: ReturnType<typeof setTimeout> | undefined;

/** Stop speaking: what's being said and everything waiting (Esc, mute, a speaker button's stop). */
export function stopSpeaking(): void {
  queue = [];
  endLine();
}

/** What's being said stops; what's waiting waits (you started talking: it goes on once you've finished). */
function hush(): void {
  endLine();
}

/** The line being said ends (finished, stopped, failed): the player and levels reset. */
function endLine(): void {
  readSeq++;
  clearTimeout(watchdog);
  playing = null;
  if (audio && !priming) {
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
  }
  voiceLevels.speaking = false;
  voiceLevels.speakFor = null;
  if (useVoice.getState().reading) useVoice.setState({ reading: null });
}

// what's waiting to be said (lib/voiceQueue: its turn, short ones together, nothing said late), and what's playing
let queue: Line[] = [];
let playing: Line | null = null;

/** The next line, when nothing is being said and you're not talking. */
function drain(): void {
  if (playing || priming || useVoice.getState().ptt.phase !== 'idle') return;
  // a phone that hasn't been tapped yet plays nothing: the lines wait for the tap (not asked for, then thrown away)
  if (!unlocked && (blocked || TOUCH_DEVICE)) return void (queue.length && waitForTap());
  const { line, rest } = nextUp(queue, Date.now());
  queue = rest;
  if (line) void play(line);
}
// the volume moved while it speaks: heard at once
useSpeechVolume.subscribe((st) => {
  if (audio) audio.volume = st.volume;
});
// you finished talking: what waited goes on
useVoice.subscribe((st, prev) => {
  if (st.ptt.phase === 'idle' && prev.ptt.phase !== 'idle') drain();
});

/**
 * Read aloud. `id` marks what's being read (a transcript step's key) so its button shows stop and its line
 * follows along. Markdown is made speakable and capped unless `raw`.
 */
/** Is it Cora speaking (its console's lines and notes have `cora` ids; its own session is known to the orchestrator)? */
let coraSession: (sessionId: string) => boolean = () => false;
export function setCoraSession(f: (sessionId: string) => boolean): void {
  coraSession = f;
}
/** How Cora sends what you said (marks it as yours, as typing in its console does); `said`: what its quick line already said aloud. */
type CoraSend = (text: string, said?: string) => Promise<string | null>;
let coraSend: CoraSend | null = null;
export function setCoraSend(f: CoraSend): void {
  coraSend = f;
}

/**
 * Click-to-talk: has the speaker finished? They've said something (the mic was loud, or the words grew), and since
 * then it's been quiet for `quietMs`. Before they start, nothing ends it (until `noSpeechMs` passes with no words).
 */
export function finishedSpeaking(o: { heard: boolean; lastSpeech: number; started: number; now: number; quietMs: number; noSpeechMs?: number }): boolean {
  if (o.heard) return o.now - o.lastSpeech >= o.quietMs;
  return o.now - o.started >= (o.noSpeechMs ?? NO_SPEECH_MS);
}

/** Is this line Cora's (its console, its notes, its own session)? */
export const coraLine = (id: string, sessionId?: string) => id.startsWith('cora') || (!!sessionId && coraSession(sessionId));
/** Is what's being read aloud Cora's own (so its lens moves), not a session's? */
export const coraReading = (r: VoiceState['reading']) => !!r && coraLine(r.id, r.sessionId);
/** The voice for a line: Cora's own, when it has one and it's Cora speaking; else the session's (picked on its card, or given from your set), else the sessions' (the server's default). */
export function voiceFor(id: string, sessionId?: string): string | undefined {
  const v = useVoice.getState().settings;
  if (coraLine(id, sessionId)) return v.coraVoiceId || undefined;
  // the voice you picked on the session's card, else one given from your set (Settings › Voice), else the sessions' one
  return sessionId ? sessionVoice(sessionId, v, () => Object.values(useBrain.getState().sessions).filter((s) => s.state !== 'ended').map((s) => s.id))?.id : undefined;
}

/** A spoken line finished on its own (not stopped): who wants to know (the wake word's follow-up). */
const endListeners = new Set<(id: string, sessionId?: string) => void>();
export function onSpeechEnd(cb: (id: string, sessionId?: string) => void): () => void {
  endListeners.add(cb);
  return () => void endListeners.delete(cb);
}

/**
 * Say something. It waits its turn (never over another line): short announcements waiting together are said as one,
 * and lines left waiting too long are dropped. `now`: you asked for it (a "read aloud" button): it cuts in at once.
 * `group`: a newer line of the same group replaces one still waiting.
 */
export async function speak(id: string, markdown: string, cap = 4800, raw = false, sessionId?: string, opts: { now?: boolean; group?: string } = {}): Promise<void> {
  const text = (raw ? markdown : speakable(markdown, cap)).slice(0, 5000);
  if (!text) return;
  const line: Line = { id, text, ...(sessionId ? { sessionId } : {}), at: Date.now(), voice: voiceFor(id, sessionId) ?? '', short: raw && text.length <= 220, ...(opts.group ? { group: opts.group } : {}), keepMs: coraLine(id, sessionId) ? 180_000 : 90_000 };
  if (opts.now) {
    endLine();
    return play(line);
  }
  queue = enqueueLine(queue, line, playing?.id);
  screenSays('voice-line', { kind: id.split(':')[0].slice(0, 12), queued: queue.length, unlocked, blocked, playing: !!playing, ptt: useVoice.getState().ptt.phase, hidden: typeof document !== 'undefined' && document.hidden });
  drain();
}

async function play(line: Line): Promise<void> {
  const { id, text, sessionId } = line;
  playing = line;
  const my = readSeq;
  const list = sentences(text);
  useVoice.setState({ reading: { id, sentence: list[0], progress: 0, ...(sessionId ? { sessionId } : {}) } });
  const est = text.length / (15 * useVoice.getState().settings.speed);
  // not started within 10s (the speech request hanging, or the browser holding sound back): give up on it, go on
  const giveUp = () => my === readSeq && (screenSays('voice-gave-up', { ready: audio?.readyState, net: audio?.networkState, paused: audio?.paused, err: audio?.error?.code ?? 0 }), endLine(), drain());
  watchdog = setTimeout(giveUp, 10_000);
  try {
    const voiceId = voiceFor(id, sessionId);
    const r = await fetch('/api/voice/speech', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, ...(voiceId ? { voiceId } : {}), ...(coraLine(id, sessionId) ? { cora: true } : {}) }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error ?? `speech failed (${r.status})`);
    screenSays('voice-got', { stale: my !== readSeq, priming: !!priming });
    if (my !== readSeq) return;
    // the tap that asked for this is starting the player: after it
    if (priming) await priming;
    const a = player();
    // (a browser holds the context back until you've touched the page: not waited on for long)
    if (outCtx && outCtx.state !== 'running') await Promise.race([outCtx.resume(), new Promise((res) => setTimeout(res, 300))]);
    // replaced or stopped while waiting: a stale call must never touch the shared player (that played lines twice)
    if (my !== readSeq) return;
    // streamed audio has no duration until it has all arrived: estimated from the text meanwhile
    a.ontimeupdate = () => {
      if (my !== readSeq) return;
      const frac = Math.min(1, a.currentTime / (Number.isFinite(a.duration) && a.duration > 0 ? a.duration : est));
      const sentence = list[sentenceAt(list, frac)];
      useVoice.setState({ reading: { id, sentence, progress: frac, ...(sessionId ? { sessionId } : {}) } });
    };
    a.onended = () => {
      if (my !== readSeq) return;
      endLine();
      for (const cb of endListeners) cb(id, sessionId);
      drain();
    };
    a.onerror = () => {
      if (my !== readSeq) return;
      endLine();
      notice("Couldn't play the reply: check your ElevenLabs key and voice in Settings → Voice");
      drain();
    };
    a.onplaying = () => {
      if (my !== readSeq) return;
      // playing: now it only has to end in reasonable time
      clearTimeout(watchdog);
      watchdog = setTimeout(giveUp, (est * 1.6 + 15) * 1000);
    };
    const src = j.url as string;
    if (TOUCH_DEVICE)
      for (const ev of ['loadedmetadata', 'canplay', 'stalled', 'waiting', 'suspend', 'error'] as const)
        a.addEventListener(ev, () => my === readSeq && screenSays(`voice-el-${ev}`, { ready: a.readyState, net: a.networkState, err: a.error?.code ?? 0 }), { once: true });
    a.src = src;
    a.volume = speechVolume();
    voiceLevels.speaking = true;
    voiceLevels.speakFor = sessionId ?? null;
    if (!TOUCH_DEVICE) await a.play();
    else {
      // a phone: streamed as it is made, like anywhere. If its player hasn't started on the stream in a few seconds
      // (one that never did, with no error), the page fetches the clip itself and gives the player the whole of it
      const t0 = Date.now();
      const started = a.play();
      started.catch(() => {});
      const how = await Promise.race([started.then(() => 'stream' as const), new Promise<'slow'>((res) => setTimeout(() => res('slow'), 4000))]);
      if (my !== readSeq) return;
      if (how === 'slow') {
        const got = await fetch(src);
        if (!got.ok) throw new Error(`speech failed (${got.status})`);
        const clip = await got.blob();
        screenSays('voice-clip', { bytes: clip.size, ms: Date.now() - t0, stale: my !== readSeq });
        if (my !== readSeq) return;
        if (clipUrl) URL.revokeObjectURL(clipUrl);
        a.src = clipUrl = URL.createObjectURL(clip);
        await a.play();
      }
      screenSays('voice-playing', { how, ms: Date.now() - t0 });
      // a phone may never say a streamed line has ended (its length isn't known): it has when all of it is in and
      // played to its end, or when nothing has moved for a few seconds. Else what waits next waited on the watchdog
      let last = -1;
      let still = 0;
      const watch = setInterval(() => {
        if (my !== readSeq || a.ended) return clearInterval(watch);
        still = a.currentTime === last ? still + 300 : 0;
        last = a.currentTime;
        const n = a.buffered.length;
        const allPlayed = a.networkState === 1 && n > 0 && a.currentTime >= a.buffered.end(n - 1) - 0.1;
        if (!allPlayed && still < 3000) return;
        clearInterval(watch);
        screenSays('voice-ended-quiet', { allPlayed, still });
        a.onended?.(new Event('ended'));
      }, 300);
    }
  } catch (e) {
    screenSays('voice-failed', { name: (e as Error)?.name, m: String((e as Error)?.message).slice(0, 120), stale: my !== readSeq });
    if (my !== readSeq) return;
    endLine();
    // the browser won't play before you've touched the page: the line waits for that
    if (!desktop && (e as Error)?.name === 'NotAllowedError') return waitForTap(line);
    notice((e as Error).message);
    drain();
  }
}

// ---------------------------------------------------------------- listening: the mic streamed to ElevenLabs Scribe
let mic: MediaStream | null = null;
let micCtx: AudioContext | null = null;
let micAn: AnalyserNode | null = null;
let ws: WebSocket | null = null;
let committed = '';
let onCommitted: (() => void) | null = null;
/** click-to-talk: watches for you to stop talking */
let quietTimer: ReturnType<typeof setInterval> | null = null;
/** How long quiet ends click-to-talk when the setting says nothing (ms). */
export const SILENCE_MS = 1200;
/** Give up waiting for you to start talking after this long (ms). */
const NO_SPEECH_MS = 10_000;
let listenSeq = 0;
export const WORKLET = `class P extends AudioWorkletProcessor{process(i){const c=i[0]&&i[0][0];if(c)this.port.postMessage(c.slice(0));return true}}registerProcessor('ab-pcm',P)`;

const b64 = (pcm: Int16Array) => {
  const u = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};

/** Words Scribe should expect in this session: the files it touched and the project name (Scribe keyterms). */
export function keytermsFor(sessionId: string): string[] {
  const out = new Set<string>();
  const s = useBrain.getState().sessions[sessionId];
  if (s?.project) out.add(s.project);
  const evs = sessionEvents(sessionId);
  for (let i = evs.length - 1; i >= 0 && out.size < 50; i--) {
    const f = fileOf(evs[i]);
    if (f && f.name.length >= 3 && f.name.length <= 20) out.add(f.name);
  }
  return [...out].slice(0, 50);
}

function teardownMic() {
  if (quietTimer) clearInterval(quietTimer);
  quietTimer = null;
  mic?.getTracks().forEach((t) => t.stop());
  mic = null;
  void micCtx?.close().catch(() => {});
  micCtx = null;
  micAn = null;
  voiceLevels.listening = false;
  voiceLevels.listenFor = null;
}

/** Start push-to-talk for a session: the mic streams to Scribe and words appear as they're recognised. */
let pttWorklet: string | null = null;

export async function startListening(sessionId: string, opts: { /** click-to-talk: it stops once you've finished speaking (holding a key: when you let go) */ hands?: boolean } = {}): Promise<void> {
  const st = useVoice.getState();
  if (!st.settings.enabled || st.ptt.phase === 'listening' || st.ptt.phase === 'finishing') return;
  hush(); // talking over Claude stops it (what's waiting goes on once you've finished)
  if (!st.key?.set) return void notice('Add an ElevenLabs key in Settings → Voice to talk');
  if (st.key.perms.stt === false) return void notice("Your ElevenLabs key can't transcribe (Speech to Text is off for it). Use /voice in the terminal, or allow it on the key.");
  const my = ++listenSeq;
  committed = '';
  setPtt({ phase: 'listening', text: '', interim: '', error: null, sessionId });
  voiceLevels.listening = true;
  voiceLevels.listenFor = sessionId;
  try {
    const token = fetch('/api/voice/stt-token', { method: 'POST' }).then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? 'no transcription token');
      return j.token as string;
    });
    // (a browser only offers the microphone on a secure address: Cora's https one, not a plain http one)
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser won't offer the microphone here: open Cora by its https address");
    mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } }).catch((e) => {
      throw new Error(e?.name === 'NotAllowedError' ? (desktop ? 'Microphone blocked. Allow it in Windows Settings → Privacy → Microphone.' : "Microphone blocked. Allow it for this site in your browser's settings.") : `No microphone (${e?.message ?? e})`);
    });
    if (my !== listenSeq) return teardownMic();
    // a 16 kHz context: the browser resamples the mic, so frames go to Scribe as pcm_16000 as they are
    micCtx = new AudioContext({ sampleRate: 16000 });
    // (made after the tap that asked for it: a phone's browser starts it suspended)
    if (micCtx.state !== 'running') void micCtx.resume().catch(() => {});
    const src = micCtx.createMediaStreamSource(mic);
    micAn = micCtx.createAnalyser();
    micAn.fftSize = 512;
    src.connect(micAn);
    // the worklet's code as a URL, made once (not one more blob each time you talk)
    pttWorklet ??= URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
    await micCtx.audioWorklet.addModule(pttWorklet);
    const node = new AudioWorkletNode(micCtx, 'ab-pcm');
    const mute = micCtx.createGain();
    mute.gain.value = 0;
    src.connect(node).connect(mute).connect(micCtx.destination);
    const q = new URLSearchParams({ model_id: 'scribe_v2_realtime', token: await token, audio_format: 'pcm_16000', commit_strategy: 'manual' });
    for (const k of keytermsFor(sessionId)) q.append('keyterms', k);
    if (my !== listenSeq) return teardownMic();
    const sock = new WebSocket(`wss://api.elevenlabs.io/v1/speech-to-text/realtime?${q}`);
    ws = sock;
    let buf: number[] = [];
    const flush = (commit = false) => {
      if (sock.readyState !== WebSocket.OPEN || (!buf.length && !commit)) return;
      const pcm = Int16Array.from(buf);
      buf = [];
      sock.send(JSON.stringify({ message_type: 'input_audio_chunk', audio_base_64: b64(pcm), commit, sample_rate: 16000 }));
    };
    // hands-free: you've said something, then it's quiet a moment: stop (and review or send, as for a release)
    const quietMs = st.settings.endOnSilence ?? SILENCE_MS;
    const hear = { heard: false, lastSpeech: 0, started: Date.now(), floor: 0.004, loud: 0 };
    const words = { last: '' };
    if (opts.hands && quietMs > 0) {
      quietTimer = setInterval(() => {
        if (my !== listenSeq) return;
        if (finishedSpeaking({ ...hear, now: Date.now(), quietMs })) void stopListening();
      }, 100);
    }
    node.port.onmessage = (e) => {
      const f = e.data as Float32Array;
      let sum = 0;
      for (let i = 0; i < f.length; i++) {
        buf.push(Math.max(-1, Math.min(1, f[i])) * 0x7fff);
        sum += f[i] * f[i];
      }
      // loud next to the room's own level (which it follows while it's quiet) counts as talking
      const rms = Math.sqrt(sum / Math.max(1, f.length));
      if (rms > Math.max(0.015, hear.floor * 3)) {
        hear.lastSpeech = Date.now();
        // a moment of it (not a click or a knock)
        if (++hear.loud >= 4) hear.heard = true;
      } else {
        hear.floor = hear.floor * 0.97 + rms * 0.03;
        hear.loud = 0;
      }
      if (buf.length >= 1600) flush(); // every ~100 ms
    };
    (sock as WebSocket & { flushFinal?: () => void }).flushFinal = () => flush(true);
    sock.onmessage = (m) => {
      const d = JSON.parse(String(m.data));
      if (d.message_type === 'partial_transcript') {
        // the words growing is talking, whatever the mic level says
        const t = String(d.text ?? '');
        if (t.trim() && t !== words.last) (hear.heard = true), (hear.lastSpeech = Date.now());
        words.last = t;
        setPtt({ interim: t });
      }
      else if (d.message_type === 'committed_transcript') {
        committed = `${committed} ${d.text ?? ''}`.trim();
        setPtt({ text: committed, interim: '' });
        onCommitted?.();
      } else if (d.error && d.message_type !== 'insufficient_audio_activity') setPtt({ error: `${d.message_type}: ${d.error}` });
    };
    sock.onerror = () => setPtt({ error: "Couldn't reach ElevenLabs transcription" });
  } catch (e) {
    teardownMic();
    if (my === listenSeq) setPtt({ phase: 'idle' }), notice((e as Error).message);
  }
}

/** Release push-to-talk: commit what was said, then review it (in the session's composer when it has one) or send it straight away. */
export async function stopListening(): Promise<void> {
  if (useVoice.getState().ptt.phase !== 'listening') return;
  const my = listenSeq;
  setPtt({ phase: 'finishing' });
  teardownMic();
  const sock = ws;
  ws = null;
  if (sock && sock.readyState === WebSocket.OPEN) {
    const done = new Promise<void>((res) => {
      onCommitted = res;
      setTimeout(res, 2000);
    });
    (sock as WebSocket & { flushFinal?: () => void }).flushFinal?.();
    await done;
    onCommitted = null;
  }
  sock?.close();
  if (my !== listenSeq) return;
  const p = useVoice.getState().ptt;
  const text = `${committed} ${p.interim}`.replace(/\s+/g, ' ').trim();
  if (!text) return void setPtt(p.error ? { phase: 'review', text: '' } : IDLE);
  const v = useVoice.getState().settings;
  // talking to Cora is a conversation: what you said goes to it at once (unless you'd rather check it first)
  if (p.sessionId && coraSession(p.sessionId) && (v.coraAfter ?? 'send') === 'send' && coraSend) {
    setPtt(IDLE);
    heardYou();
    // the quick line first (half a second), so Cora's agent hears what was already said and carries on from it
    const at = Date.now();
    const line = await askFront(p.sessionId, text, CORA_FRONT_WAIT_MS);
    if (line) sayFront(p.sessionId, line, at);
    const err = await coraSend(text, line ?? undefined);
    if (err) {
      // Cora couldn't take it: the words go to its console (or the clipboard), never into whichever session's review
      // box is showing, where Enter would send them to that session (audit B7)
      const cora = composerInbox.get(p.sessionId);
      if (cora) cora(text);
      else if (desktop?.writeClipboard) desktop.writeClipboard(text);
      else void navigator.clipboard?.writeText(text).catch(() => {});
      notice(`Cora didn't get that (${err}): your words are ${cora ? "in Cora's console" : 'on the clipboard'}`);
    }
    return;
  }
  if (v.after === 'send' && p.sessionId && !coraSession(p.sessionId)) return void sendPrompt(p.sessionId, text, true);
  // the session's composer is open: review the words there (edit, add files, send as usual)
  const inbox = p.sessionId ? composerInbox.get(p.sessionId) : undefined;
  if (inbox) return void (setPtt(IDLE), inbox(text));
  setPtt({ phase: 'review', text, interim: '' });
}

export function cancelPtt(): void {
  listenSeq++;
  teardownMic();
  ws?.close();
  ws = null;
  setPtt(IDLE);
}

/** Type the words into the session's hosted terminal and press Enter (or copy them when it isn't hosted here). */
export async function sendPrompt(sessionId: string, text: string, spoken = false): Promise<void> {
  const t = useBrain.getState().terminals.find((x) => x.sessionId === sessionId && x.alive);
  setPtt(IDLE);
  if (!t) {
    if (desktop?.writeClipboard) desktop.writeClipboard(text);
    else void navigator.clipboard?.writeText(text).catch(() => {});
    return void notice("This session isn't running in Cora, so your words were copied to the clipboard");
  }
  if (spoken) heardYou();
  const r = await fetch(`/api/terminals/${encodeURIComponent(t.terminalId)}/input`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, submit: true, ...(spoken ? { spoken: true } : {}) }) });
  if (!r.ok) notice(`Couldn't send it: ${(await r.json().catch(() => ({}))).error ?? r.status}`);
  else if (spoken) void frontLine(sessionId, text);
}

// ---------------------------------------------------------------- after a spoken prompt: no silence
let cueCtx: AudioContext | null = null;
/** A soft two-note "heard you", the moment what you said goes out. */
export function heardYou(): void {
  try {
    cueCtx ??= new AudioContext();
    const c = cueCtx;
    void c.resume();
    const t0 = c.currentTime + 0.01;
    for (const [i, f] of [660, 880].entries()) {
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      const t = t0 + i * 0.09;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.05 * speechVolume() || 0.0001, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      o.connect(g).connect(c.destination);
      o.start(t);
      o.stop(t + 0.18);
    }
  } catch {
    /* no sound: the words still went */
  }
}

let frontSeq = 0;
/** Is this one of the voice front's lines? (The real answer waits for it rather than cutting it off.) */
export const isFrontLine = (id?: string | null) => !!id && /(^|:)front:/.test(id);

/** Talking to Cora, its agent waits at most this long for the quick line (then goes without it). */
const CORA_FRONT_WAIT_MS = 1500;

/**
 * A spoken prompt went out: Cora's quick line for it ("Checking the webapi pipeline now."), from a warm Haiku on the
 * server, said as soon as it comes, unless the real answer got there first or you're talking again. Small talk gets
 * no line (the answer is quick, and the line would only repeat it).
 */
export async function frontLine(sid: string, text: string): Promise<void> {
  const at = Date.now();
  const line = await askFront(sid, text);
  if (line) sayFront(sid, line, at);
}

/** The quick line for what you said, or null (off, small talk, too slow, or a newer one asked for). */
async function askFront(sid: string, text: string, waitMs = 3000): Promise<string | null> {
  const v = useVoice.getState().settings;
  if (!v.enabled || v.front === false) return null;
  const seq = ++frontSeq;
  const toCora = coraSession(sid);
  const b = useBrain.getState();
  const s = toCora ? (b.focus ? b.sessions[b.focus] : null) : b.sessions[sid];
  const looking = s ? sessionName(s) : toCora ? 'the Overview' : undefined;
  const ask = fetch('/api/voice/front', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, toCora, ...(looking ? { looking } : {}) }) })
    .then((x) => (x.ok ? x.json() : null))
    .catch(() => null);
  const r = await Promise.race([ask, new Promise<null>((res) => setTimeout(() => res(null), waitMs))]);
  const line = typeof r?.line === 'string' ? r.line : '';
  return line && seq === frontSeq ? line : null;
}

/** Say the quick line, unless the real answer (asked for at `at`) got there first or you're talking again. */
function sayFront(sid: string, line: string, at: number): void {
  const answered = sessionEvents(sid).some((e) => e.agentId === 'main' && e.ts >= at - 1000 && (e.kind === 'turn_end' || (e.kind === 'say' && !!e.said)));
  const now = useVoice.getState();
  if (answered || now.ptt.phase !== 'idle' || now.reading) return;
  // Cora's voice muted (its card's speaker): its quick line too
  if (now.settings.coraMuted && coraSession(sid)) return;
  void speak(`front:${frontSeq}`, line, 300, true, sid);
}

// ---------------------------------------------------------------- levels for the scene
const rms = (an: AnalyserNode) => {
  const b = new Uint8Array(an.fftSize);
  an.getByteTimeDomainData(b);
  let s = 0;
  for (const v of b) s += ((v - 128) / 128) ** 2;
  return Math.min(1, Math.sqrt(s / b.length) * 4);
};
setInterval(() => {
  // nothing speaking or listening, and both levels have died away: nothing to do
  if (!voiceLevels.listening && !voiceLevels.speaking && voiceLevels.listen < 0.001 && voiceLevels.speak < 0.001) return;
  voiceLevels.listen = micAn && voiceLevels.listening ? voiceLevels.listen * 0.4 + rms(micAn) * 0.6 : voiceLevels.listen * 0.6;
  // (a phone's player isn't measured: its orb moves to a steady pulse while it speaks)
  const out = outAn ? rms(outAn) : audio && !audio.paused && !priming ? 0.25 + 0.3 * Math.abs(Math.sin(performance.now() / 140)) : 0;
  voiceLevels.speak = voiceLevels.speaking ? voiceLevels.speak * 0.45 + out * 0.55 : voiceLevels.speak * 0.6;
}, 33);

/** Cora's own voice on or off (its card's speaker): what Cora says, its answers included. */
export async function setCoraMuted(coraMuted: boolean): Promise<string | null> {
  useVoice.setState({ settings: { ...useVoice.getState().settings, coraMuted } });
  if (coraMuted && (useVoice.getState().reading?.id ?? '').startsWith('cora')) stopSpeaking();
  const r = await fetch('/api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ voice: { coraMuted } }) }).catch(() => null);
  return r?.ok ? null : "Couldn't save it";
}

/** Is this session's voice off: every session muted, or this one? */
export const sessionMuted = (sid: string | null | undefined, v = useVoice.getState().settings) => !!v.muted || (!!sid && !!v.mutedSessions?.includes(sid));

/** One session's voice on or off (the speaker in its transcript). */
export async function setSessionMuted(sid: string, on: boolean): Promise<string | null> {
  const cur = useVoice.getState().settings.mutedSessions ?? [];
  const mutedSessions = on ? [...cur.filter((x) => x !== sid), sid] : cur.filter((x) => x !== sid);
  useVoice.setState({ settings: { ...useVoice.getState().settings, mutedSessions } });
  if (on && useVoice.getState().reading?.sessionId === sid) stopSpeaking();
  const r = await fetch('/api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ voice: { mutedSessions } }) }).catch(() => null);
  return r?.ok ? null : "Couldn't save it";
}

/** Every session's voice on or off (the speaker by the nav's Sessions heading); Cora's is its own. */
export async function setMuted(muted: boolean): Promise<string | null> {
  useVoice.setState({ settings: { ...useVoice.getState().settings, muted } });
  if (muted) stopSpeaking();
  const r = await fetch('/api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ voice: { muted } }) }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  if (!r?.ok) return j.error ?? "Couldn't change it";
  if (j.voice) useVoice.setState({ settings: { ...DEFAULT_VOICE, ...j.voice } });
  return null;
}

