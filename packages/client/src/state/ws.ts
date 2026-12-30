import { applyJira } from './jiraWatch';
import { useGone } from './gone';
import type { GoneFolder } from '@cora/shared';
import { noticeNudge } from '../lib/contextNudge';
import { applyRBrowse } from '../components/RemoteBrowser';
import { addToProject, useProjects } from './projects';
import { notice } from './oops';
import { useVideos } from './videos';
import { useDebrief } from './debrief';
import { useWorktrees } from './worktrees';
import { calendarDue, useCalendar } from './calendar';
import { useSecrets } from './secrets';
import { useSeat } from '../components/SeatCover';
import { stopSpeaking } from '../lib/voice';
import { useMailOutbox } from '../components/MailOutbox';
import { onWebChanges } from './webChanges';
import { memePosted } from '../components/board/memeNews';
import { applyInbox } from './inbox';
import { create } from 'zustand';
import { MAX_REPLAY, type LaunchOptions, type BrainEvent, type HistoryItem, type PendingDecision, type PermissionRulesResponse, type ServerMsg, type TerminalInfo, type ClaudeMode } from '@cora/shared';
import { mergeFetched, sessionEvents, useBrain } from './store';
import { useCi } from './ci';
import { useVpn } from './vpn';
import { useEnvs } from './envs';
import { onBoardDraw, useBoards } from './boards';
import { onSurface } from './surface';
import { useNotes } from './notes';
import { applySlack } from './slack';
import { applySecurity } from './security';
import { applyOrch, runUi } from './orchestrator';
import { applyExplainData } from './liveExplains';
import { toLockScreen } from './lock';
import { applyLive, guestAct, isGuest, liveNote, liveSender, useLive } from './live';
import { pullSynced, restartWithSynced, syncedFromServer, syncedSettled, wipeSynced } from '../lib/synced';

let ws: WebSocket | null = null;
let delay = 500;

export async function connect(): Promise<void> {
  const me = await fetch('/api/me').catch(() => null);
  // Cora is locked: the lock screen
  if (me?.status === 423) return toLockScreen();
  if (!me || me.status === 401) {
    useBrain.getState().setConn('unauthorized');
    return;
  }
  open();
}

function open() {
  const st = useBrain.getState();
  st.setConn('connecting');
  const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
  ws = new WebSocket(url);
  ws.onopen = () => {
    delay = 500;
    useBrain.getState().setConn('open');
    ws!.send(JSON.stringify({ t: 'hello', lastSeq: useBrain.getState().lastSeq }));
    const me = ws;
    liveSender((m) => me?.readyState === 1 && me.send(JSON.stringify(m)));
  };
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data) as ServerMsg;
    const s = useBrain.getState();
    switch (msg.t) {
      case 'snapshot': {
        // fed again: Cora is in use here (moved here from another device: your Cora's look as you left it there)
        if (useSeat.getState().elsewhere) {
          useSeat.setState({ elsewhere: null });
          void pullSynced(false).then((changed) => (changed ? restartWithSynced() : syncedSettled()));
        }
        // away longer than the server replays: what's loaded has a hole, so sessions fetch again when shown
        const gap = s.lastSeq > 0 && msg.lastSeq - s.lastSeq > MAX_REPLAY;
        s.applySnapshot(msg);
        if (gap) {
          useBrain.setState({ loaded: {} });
          const f = useBrain.getState().focus;
          if (f) void loadSession(f);
        }
        break;
      }
      case 'events':
        s.applyEvents(msg.events);
        onWebChanges(msg.events);
        break;
      case 'session':
        s.upsertSession(msg.session);
        // its context just passed the nudge: said once
        noticeNudge(msg.session);
        break;
      case 'agent':
        s.upsertAgent(msg.agent);
        break;
      case 'workflow':
        s.upsertWorkflow(msg.run);
        break;
      case 'pending':
        s.setPending(msg.pending);
        break;
      case 'terminals':
        s.setTerminals(msg.terminals);
        break;
      case 'ci':
        useCi.getState().apply(msg);
        break;
      case 'vpn':
        useVpn.getState().apply(msg);
        break;
      case 'envs':
        useEnvs.getState().apply(msg);
        break;
      case 'boards':
        useBoards.getState().apply(msg);
        break;
      case 'board-draw':
        void onBoardDraw(msg);
        break;
      case 'surface':
        void onSurface(msg);
        break;
      case 'mailOutbox':
        useMailOutbox.getState().apply(msg);
        break;
      case 'notes':
        useNotes.getState().apply(msg);
        break;
      case 'slack':
        applySlack(msg);
        break;
      case 'jira':
        applyJira(msg);
        break;
      case 'inbox':
        applyInbox(msg);
        break;
      case 'security':
        applySecurity(msg);
        break;
      case 'orchestrator':
        applyOrch(msg);
        break;
      case 'ui':
        runUi(msg.cmd);
        break;
      case 'explain-data':
        applyExplainData(msg);
        break;
      case 'secrets':
        useSecrets.getState().apply(msg);
        break;
      case 'worktrees':
        useWorktrees.getState().apply(msg);
        break;
      case 'calendar':
        useCalendar.getState().apply(msg);
        break;
      case 'calendarDue':
        calendarDue(msg);
        break;
      case 'debriefs':
        useDebrief.getState().apply(msg);
        break;
      case 'meme':
        memePosted(msg.sessionId);
        break;
      case 'elsewhere':
        // Cora is in use on another device: this screen is covered (and says nothing aloud)
        useSeat.setState({ elsewhere: msg.name });
        stopSpeaking();
        break;
      case 'lock':
        toLockScreen();
        break;
      case 'rbrowse':
        applyRBrowse(msg);
        break;
      case 'projects':
        useProjects.getState().apply(msg);
        break;
      case 'videos':
        useVideos.getState().apply(msg);
        break;
      case 'synced':
        if (syncedFromServer(msg.key, msg.value) && msg.key === 'ab:ui') useBrain.getState().reloadPrefs();
        break;
      case 'live':
      case 'live-view':
      case 'live-asks':
      case 'cursor':
      case 'ping':
        applyLive(msg);
        break;
    }
  };
  ws.onclose = () => {
    liveSender(null);
    useBrain.getState().setConn('closed');
    // a guest whose share is over (ended, removed, or Cora restarted): the page says so, no retries
    if (isGuest()) {
      void fetch('/api/me')
        .then((r) => (r.status === 401 ? (wipeSynced(), location.replace('/live/ended')) : setTimeout(open, delay)))
        .catch(() => setTimeout(open, delay));
      delay = Math.min(delay * 2, 8000);
      return;
    }
    // locked while away (the stream is refused): the lock screen, not retries
    void fetch('/api/me')
      .then((r) => r.status === 423 && toLockScreen())
      .catch(() => {});
    setTimeout(open, delay);
    delay = Math.min(delay * 2, 8000);
  };
}

/** How many of a session's events a fetch brings: the newest, then as many again each time you ask for earlier. */
const PAGE = 8000;
/** Sessions with events older than what's loaded (a long one: the transcript's Load earlier). */
export const useOlder = create<Record<string, boolean>>(() => ({}));

export async function loadSession(sid: string): Promise<void> {
  if (useBrain.getState().loaded[sid]) return;
  const r = await fetch(`/api/sessions/${encodeURIComponent(sid)}/events?limit=${PAGE}`);
  if (!r.ok) return;
  const { events } = (await r.json()) as { events: BrainEvent[] };
  mergeFetched(sid, events);
  useOlder.setState({ [sid]: events.length >= PAGE });
}

/** The next page back, before the oldest loaded (same-moment events come again; they're merged by id). */
export async function loadOlder(sid: string): Promise<void> {
  const oldest = sessionEvents(sid)[0];
  if (!oldest) return;
  const r = await fetch(`/api/sessions/${encodeURIComponent(sid)}/events?before=${oldest.ts + 1}&limit=${PAGE}`);
  if (!r.ok) return;
  const { events } = (await r.json()) as { events: BrainEvent[] };
  mergeFetched(sid, events);
  useOlder.setState({ [sid]: events.length >= PAGE });
}

export async function fetchToolDetail(sid: string, toolUseId: string): Promise<{ input: unknown; result: string; isError?: boolean } | null> {
  const r = await fetch(`/api/sessions/${encodeURIComponent(sid)}/tool/${encodeURIComponent(toolUseId)}`);
  return r.ok ? r.json() : null;
}

/** Close a needs-you card without deciding: the terminal's own prompt (already showing there) decides. */
export async function releasePending(id: string): Promise<void> {
  if (isGuest()) return;
  await fetch(`/api/pending/${encodeURIComponent(id)}/release`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
}

export async function decide(id: string, d: PendingDecision): Promise<{ ok: boolean; error?: string }> {
  // a guest: their answer (in an interactive share, it waits for the host's)
  if (isGuest()) {
    const r = await guestAct({ kind: 'answer', pendingId: id, decision: d.decision, ...(d.answers ? { answers: d.answers } : {}) });
    if (r.asked) liveNote(`Asked ${useLive.getState().live?.host ?? 'them'}: it goes ahead once they say yes.`);
    else if (!r.ok && r.error) liveNote(r.error);
    return { ok: r.ok, ...(r.error ? { error: r.error } : {}) };
  }
  const r = await fetch(`/api/pending/${encodeURIComponent(id)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(d) });
  return r.json();
}

/**
 * The rules in Claude Code's settings files: the user's, and with a session its repo's two. Null when they can't be
 * had (a guest, who never sees them; the server away).
 */
export async function fetchPermissionRules(sessionId?: string): Promise<PermissionRulesResponse | null> {
  if (isGuest()) return null;
  const r = await fetch(`/api/permission-rules${sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : ''}`).catch(() => null);
  return r?.ok ? r.json() : null;
}

export async function jump(sid: string): Promise<{ ok: boolean; fallback?: string; reason?: string }> {
  const r = await fetch(`/api/sessions/${encodeURIComponent(sid)}/jump`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  return r.json();
}

const post = (url: string, body: unknown) =>
  fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

/** Start / resume / fork a Claude session hosted by Cora, then focus it. `prompt`: a new session's first prompt ("/jira ACME-5206"). */
export async function launchTerminal(body: { mode: ClaudeMode; cwd?: string; sessionId?: string; options?: LaunchOptions; prompt?: string; brief?: string }): Promise<{ ok: true; terminal: TerminalInfo } | { ok: false; error: string }> {
  const r = await post('/api/terminals', body);
  const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  // its folder is gone (a removed worktree): asked about once, in its own dialog (GoneFolder.tsx), whoever started it
  if (!r.ok && j.gone && body.sessionId && (body.mode === 'resume' || body.mode === 'fork')) useGone.setState({ ask: { sessionId: body.sessionId, mode: body.mode, gone: j.gone as GoneFolder } });
  if (!r.ok) return { ok: false, error: j.error ?? `HTTP ${r.status}` };
  const t = j as TerminalInfo;
  // one of an archived project's sessions: its project came back too, with the rest of its sessions
  if (t.broughtBack) notice(`"${t.broughtBack.project}" is back from the archive`, t.broughtBack.resumed ? `Its other ${t.broughtBack.resumed} session${t.broughtBack.resumed === 1 ? ' is' : 's are'} resuming in it too.` : 'This session is back in it.');
  const st = useBrain.getState();
  st.setTerminals([...st.terminals.filter((x) => x.terminalId !== t.terminalId), t, ...st.shells]);
  const now = Date.now();
  const had = st.sessions[t.sessionId];
  if (!had) {
    const project = t.cwd.split(/[\\/]/).filter(Boolean).pop() ?? '';
    st.upsertSession({ id: t.sessionId, cwd: t.cwd, project, title: '', state: 'thinking', startedAt: now, lastTs: now, cliVersion: '', transcriptPath: '', needsYou: 0 });
  } else {
    // resumed: live from now, before the server's copy says so (a dismissed session would otherwise stay hidden
    // for a moment, and focus would be moved off it)
    st.upsertSession({ ...had, state: had.state === 'ended' ? 'idle' : had.state, lastTs: Math.max(had.lastTs, now), exitReason: null });
  }
  st.setFocus(t.sessionId);
  // started from a project's header: it's in that project
  const joining = useProjects.getState().joining;
  if (joining) void addToProject(joining, t.sessionId);
  // a fork of one of a project's sessions is that project's too (the copy goes its own way, on the same work)
  else if (body.mode === 'fork' && body.sessionId && t.sessionId !== body.sessionId) {
    const home = useProjects.getState().projects.find((p) => !p.archivedAt && p.sessions.includes(body.sessionId!));
    if (home) void addToProject(home.id, t.sessionId);
  }
  st.setModal(null);
  return { ok: true, terminal: t };
}

/** Is the session running here or in another terminal? `checked`: false when that couldn't be looked at (never "not running"). */
export async function checkRunning(sid: string): Promise<{ hosted: boolean; checked: boolean; elsewhere: boolean; pids?: number[] }> {
  try {
    const r = await fetch(`/api/sessions/${encodeURIComponent(sid)}/running`);
    if (!r.ok) return { hosted: false, checked: false, elsewhere: false };
    const j = (await r.json()) as { hosted?: boolean; checked?: boolean; elsewhere?: boolean; pids?: number[] };
    return { ...j, hosted: !!j.hosted, checked: j.checked === true, elsewhere: !!j.elsewhere };
  } catch {
    return { hosted: false, checked: false, elsewhere: false };
  }
}

export async function fetchHistory(): Promise<HistoryItem[]> {
  const r = await fetch('/api/history?limit=500');
  return r.ok ? (await r.json()).sessions : [];
}

export async function fetchDirs(path: string): Promise<{ path: string; parent: string | null; dirs: string[]; error?: string }> {
  const r = await fetch(`/api/fs/dirs?path=${encodeURIComponent(path)}`);
  return r.json();
}
