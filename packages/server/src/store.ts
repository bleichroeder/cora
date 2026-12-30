import { createRequire } from 'node:module';
import { basename } from 'node:path';

// Loaded via require (not a static import) so the CLI's warning filter is installed before node:sqlite
// emits its ExperimentalWarning.
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');
type DatabaseSync = import('node:sqlite').DatabaseSync;
import { PRESENT_TOOLS, recapText, type AgentInfo, type BrainEvent, type NewEvent, type Recap, type SessionFlag, type SessionInfo, type WorkflowRun } from '@cora/shared';

const MAX_FIELD = 8 * 1024;
/** Tools whose input is the payload itself and is kept whole: an explain's document (the tool caps it at 2 MB). */
const KEEP_INPUT = new Set<string>(PRESENT_TOOLS);

function truncateValue(v: unknown): unknown {
  if (v == null) return v;
  if (typeof v === 'string') return v.length > MAX_FIELD ? v.slice(0, MAX_FIELD) + '…[truncated]' : v;
  const j = JSON.stringify(v);
  if (j.length <= MAX_FIELD) return v;
  return { _truncated: true, preview: j.slice(0, MAX_FIELD) + '…[truncated]' };
}

function isObj(v: unknown): v is Record<string, unknown> {
  return v != null && typeof v === 'object' && !Array.isArray(v);
}

/** Incoming defined values win; nested objects merge. */
function deepMerge<T>(a: T, b: Partial<T>): T {
  const out: any = { ...a };
  for (const [k, v] of Object.entries(b as object)) {
    if (v === undefined) continue;
    out[k] = isObj(v) && isObj(out[k]) ? deepMerge(out[k], v) : v;
  }
  return out;
}

export class Store {
  private db: DatabaseSync;
  private seq: number;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA busy_timeout = 2000;
      CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY, seq INTEGER NOT NULL, session_id TEXT NOT NULL, agent_id TEXT NOT NULL,
        ts INTEGER NOT NULL, kind TEXT NOT NULL, tool_use_id TEXT, json TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS ev_session ON events(session_id, agent_id, ts);
      CREATE INDEX IF NOT EXISTS ev_seq ON events(seq);
      CREATE INDEX IF NOT EXISTS ev_ts ON events(ts);
      -- a session's events newest first (eventsForSession): walked in order, no sort of every row
      CREATE INDEX IF NOT EXISTS ev_session_ts ON events(session_id, ts, seq);
      CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, last_ts INTEGER NOT NULL, json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS agents (session_id TEXT NOT NULL, agent_id TEXT NOT NULL, json TEXT NOT NULL,
        PRIMARY KEY (session_id, agent_id));
      -- workflow runs (runTree.ts), as last seen: what a restart starts from before it reads the disk again
      CREATE TABLE IF NOT EXISTS workflows (session_id TEXT NOT NULL, run_id TEXT NOT NULL, json TEXT NOT NULL,
        PRIMARY KEY (session_id, run_id));
      CREATE TABLE IF NOT EXISTS recaps (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, ts INTEGER NOT NULL, text TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS transcript_reads (file TEXT PRIMARY KEY, offset INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS explain_pages (key TEXT PRIMARY KEY, hash TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS recap_ts ON recaps(ts);
      CREATE INDEX IF NOT EXISTS recap_session ON recaps(session_id, ts);
    `);
    this.seq = (this.db.prepare('SELECT MAX(seq) AS m FROM events').get() as { m: number | null }).m ?? 0;
  }

  lastSeq(): number {
    return this.seq;
  }

  /** Insert or merge an event. Returns the stored event, or null if nothing changed. */
  upsertEvent(e: NewEvent): BrainEvent | null {
    const incoming: NewEvent = e.tool
      ? { ...e, tool: { ...e.tool, input: KEEP_INPUT.has(e.tool.name) ? e.tool.input : truncateValue(e.tool.input), ...(e.tool.preview ? { preview: truncateValue(e.tool.preview) as string } : {}) } }
      : e;
    const row = this.db.prepare('SELECT json FROM events WHERE id = ?').get(e.id) as { json: string } | undefined;
    let next: NewEvent;
    if (row) {
      const prev = JSON.parse(row.json) as BrainEvent;
      // A message you send while Claude works comes through the hook with the turn's prompt id: it isn't the turn's
      // prompt, and mustn't replace it (the transcript shows it where Claude got it: parse.ts, queue operations)
      if (prev.kind === 'prompt' && incoming.kind === 'prompt' && incoming.source === 'hook' && (prev.text ?? '').trim() !== (incoming.text ?? '').trim()) return null;
      const { seq: _s, ...prevNoSeq } = prev;
      next = deepMerge(prevNoSeq as NewEvent, incoming);
      next.ts = Math.min(prev.ts, incoming.ts);
      if (prev.source === 'hook' || incoming.source === 'hook') next.source = 'hook';
      // precise hook durations beat timestamp-derived transcript durations
      if (prev.source === 'hook' && prev.durationMs != null) next.durationMs = prev.durationMs;
      if (JSON.stringify(next) === JSON.stringify(prevNoSeq)) return null;
    } else {
      next = incoming;
    }
    const stored: BrainEvent = { ...next, seq: ++this.seq };
    this.db
      .prepare(`INSERT INTO events (id, seq, session_id, agent_id, ts, kind, tool_use_id, json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET seq = excluded.seq, agent_id = excluded.agent_id, ts = excluded.ts, json = excluded.json`)
      .run(stored.id, stored.seq, stored.sessionId, stored.agentId, stored.ts, stored.kind, stored.toolUseId ?? null, JSON.stringify(stored));
    return stored;
  }

  eventsSince(seq: number, limit = 5000): BrainEvent[] {
    return (this.db.prepare('SELECT json FROM events WHERE seq > ? ORDER BY seq LIMIT ?').all(seq, limit) as { json: string }[]).map((r) => JSON.parse(r.json));
  }

  /** Events for one session ordered by ts; `before` pages backwards (latest `limit` before that ts). */
  eventsForSession(sessionId: string, opts: { before?: number; since?: number; limit?: number } = {}): BrainEvent[] {
    if (opts.since) return (this.db.prepare('SELECT json FROM events WHERE session_id = ? AND ts >= ? ORDER BY ts, seq').all(sessionId, opts.since) as { json: string }[]).map((r) => JSON.parse(r.json));
    const limit = opts.limit ?? 5000;
    const rows = (opts.before != null
      ? this.db.prepare('SELECT json FROM events WHERE session_id = ? AND ts < ? ORDER BY ts DESC, seq DESC LIMIT ?').all(sessionId, opts.before, limit)
      : this.db.prepare('SELECT json FROM events WHERE session_id = ? ORDER BY ts DESC, seq DESC LIMIT ?').all(sessionId, limit)) as { json: string }[];
    return rows.map((r) => JSON.parse(r.json)).reverse();
  }

  /** A session's events whose JSON matches a LIKE pattern, newest first (small lookups by id). */
  findEvents(sessionId: string, like: string, limit = 20): BrainEvent[] {
    return (this.db.prepare('SELECT json FROM events WHERE session_id = ? AND json LIKE ? ORDER BY ts DESC LIMIT ?').all(sessionId, like, limit) as { json: string }[]).map((r) => JSON.parse(r.json));
  }

  /** Documents shown with the `present` tool (their start events), newest first. */
  listExplains(sessionId?: string, limit = 200): BrainEvent[] {
    // the tool's current name, and its name before the rename (explains recorded then)
    const [like, legacy] = PRESENT_TOOLS.map((t) => `%"name":"${t}"%`);
    const rows = (sessionId
      ? this.db.prepare("SELECT json FROM events WHERE session_id = ? AND kind = 'tool' AND id LIKE 'tool:%:start' AND (json LIKE ? OR json LIKE ?) ORDER BY ts DESC LIMIT ?").all(sessionId, like, legacy, limit)
      : this.db.prepare("SELECT json FROM events WHERE kind = 'tool' AND id LIKE 'tool:%:start' AND (json LIKE ? OR json LIKE ?) ORDER BY ts DESC LIMIT ?").all(like, legacy, limit)) as { json: string }[];
    return rows.map((r) => JSON.parse(r.json));
  }

  /**
   * What the Library gathers from the events stored after `from` up to `to` (a range of seqs, so each read is
   * bounded however sparse they are: the seq index walks just those rows), oldest first: explains (live ones too:
   * they're presented the same way) and Cora's briefs and wrap-ups asked of its agent (their reply comes after).
   */
  libraryEvents(from: number, to: number): BrainEvent[] {
    const [like, legacy] = PRESENT_TOOLS.map((t) => `%"name":"${t}"%`);
    return (
      this.db
        .prepare(
          `SELECT json FROM events WHERE seq > ? AND seq <= ? AND ((kind = 'tool' AND id LIKE 'tool:%:start' AND (json LIKE ? OR json LIKE ?)) OR (kind = 'prompt' AND agent_id = 'main' AND (json LIKE '%"text":"[Cora brief]%' OR json LIKE '%"text":"[Cora wrap-up]%'))) ORDER BY seq`,
        )
        .all(from, to, like, legacy) as { json: string }[]
    ).map((r) => JSON.parse(r.json));
  }

  /**
   * The main agent's answer to a prompt at `ts`: its last words before its turn ended (or its next prompt came). Null
   * while that turn is still going (or never had words).
   */
  replyAfter(sessionId: string, ts: number): BrainEvent | null {
    const end = this.db
      .prepare("SELECT MIN(ts) AS t FROM events WHERE session_id = ? AND agent_id = 'main' AND ts > ? AND (kind = 'turn_end' OR (kind = 'prompt' AND json_extract(json, '$.queue') IS NULL))")
      .get(sessionId, ts) as { t: number | null };
    if (end.t == null) return null;
    const r = this.db.prepare("SELECT json FROM events WHERE session_id = ? AND agent_id = 'main' AND kind = 'say' AND ts > ? AND ts <= ? ORDER BY ts DESC, seq DESC LIMIT 1").get(sessionId, ts, end.t) as { json: string } | undefined;
    return r ? JSON.parse(r.json) : null;
  }

  /** Events that matter for usage (model calls with token counts, finished turns) since `ts`. */
  usageEvents(ts: number): BrainEvent[] {
    const rows = this.db.prepare(`SELECT json FROM events WHERE ts >= ? AND (kind = 'turn_end' OR json LIKE '%"tokens":%')`).all(ts) as Array<{ json: string }>;
    return rows.map((r) => JSON.parse(r.json) as BrainEvent);
  }

  /** How many main-agent prompts a session has stored. */
  promptCount(sessionId: string): number {
    const r = this.db.prepare("SELECT COUNT(*) AS n FROM events WHERE session_id = ? AND agent_id = 'main' AND kind = 'prompt' AND json_extract(json, '$.queue') IS NULL").get(sessionId) as { n: number };
    return r.n;
  }

  /** The session's earliest main-agent prompt still stored. */
  firstPrompt(sessionId: string): BrainEvent | undefined {
    const r = this.db.prepare("SELECT json FROM events WHERE session_id = ? AND agent_id = 'main' AND kind = 'prompt' AND json_extract(json, '$.queue') IS NULL ORDER BY ts, seq LIMIT 1").get(sessionId) as { json: string } | undefined;
    return r ? JSON.parse(r.json) : undefined;
  }

  getEvent(id: string): BrainEvent | undefined {
    const r = this.db.prepare('SELECT json FROM events WHERE id = ?').get(id) as { json: string } | undefined;
    return r ? JSON.parse(r.json) : undefined;
  }

  /** A session's finished commands that may commit, push or create a branch (for which branches it works on). */
  gitWork(sessionId: string, limit = 300): BrainEvent[] {
    return (
      this.db
        .prepare(
          "SELECT json FROM events WHERE session_id = ? AND kind = 'tool' AND id LIKE 'tool:%:end' AND (json LIKE '%git%' OR json LIKE '%glab%') AND (json LIKE '%commit%' OR json LIKE '%push%' OR json LIKE '%checkout%' OR json LIKE '%switch%' OR json LIKE '%worktree%' OR json LIKE '%mr create%' OR json LIKE '%ci run%') ORDER BY ts DESC LIMIT ?",
        )
        .all(sessionId, limit) as { json: string }[]
    ).map((r) => JSON.parse(r.json));
  }

  /** When the session last ended (its session_end), if nothing but a turn's end came after it. */
  endedAt(sessionId: string): number | null {
    const end = (this.db.prepare("SELECT MAX(ts) AS t FROM events WHERE session_id = ? AND kind = 'session_end'").get(sessionId) as { t: number | null }).t;
    if (end == null) return null;
    const after = this.db.prepare("SELECT 1 FROM events WHERE session_id = ? AND ts > ? AND kind NOT IN ('turn_end', 'session_end') LIMIT 1").get(sessionId, end);
    return after ? null : end;
  }

  getSession(id: string): SessionInfo | undefined {
    const r = this.db.prepare('SELECT json FROM sessions WHERE id = ?').get(id) as { json: string } | undefined;
    return r ? JSON.parse(r.json) : undefined;
  }

  upsertSession(s: Partial<SessionInfo> & { id: string }): SessionInfo {
    const prev = this.getSession(s.id);
    const now = Date.now();
    const base: SessionInfo = prev ?? {
      id: s.id, cwd: '', project: '', title: '', state: 'idle', startedAt: s.startedAt ?? s.lastTs ?? now,
      lastTs: s.lastTs ?? now, cliVersion: '', transcriptPath: '', needsYou: 0,
    };
    const next = deepMerge(base, s);
    if (prev && s.lastTs != null) next.lastTs = Math.max(prev.lastTs, s.lastTs);
    if (prev && s.startedAt != null) next.startedAt = Math.min(prev.startedAt, s.startedAt);
    if (next.cwd && !next.project) next.project = basename(next.cwd.replace(/\\/g, '/'));
    if (s.cwd) next.project = basename(s.cwd.replace(/\\/g, '/'));
    this.db.prepare('INSERT INTO sessions (id, last_ts, json) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET last_ts = excluded.last_ts, json = excluded.json')
      .run(next.id, next.lastTs, JSON.stringify(next));
    return next;
  }

  /** A session's flag, set whole (a new one doesn't keep the old one's note) or cleared (null). */
  setFlag(id: string, flag: SessionFlag | null): SessionInfo | undefined {
    const s = this.getSession(id);
    if (!s) return undefined;
    const next: SessionInfo = { ...s, flag };
    this.db.prepare('UPDATE sessions SET json = ? WHERE id = ?').run(JSON.stringify(next), id);
    return next;
  }

  /** A session no longer waits on you (you took it off the list): until you write to it, or it asks something else. */
  clearWaiting(id: string, now = Date.now()): SessionInfo | undefined {
    const s = this.getSession(id);
    if (!s) return undefined;
    if (!s.waiting) return s;
    const next: SessionInfo = { ...s, waiting: null, waitingOff: { at: now, ask: s.waiting.ask } };
    this.db.prepare('UPDATE sessions SET json = ? WHERE id = ?').run(JSON.stringify(next), id);
    return next;
  }

  /** Sessions whose flag's reminder is due by `now` and hasn't come yet. */
  dueFlags(now: number): SessionInfo[] {
    return (this.db.prepare("SELECT json FROM sessions WHERE json_extract(json, '$.flag.remindAt') <= ? AND json_extract(json, '$.flag.due') IS NULL").all(now) as { json: string }[]).map((r) => JSON.parse(r.json));
  }

  listSessions(): SessionInfo[] {
    return (this.db.prepare('SELECT json FROM sessions ORDER BY last_ts DESC').all() as { json: string }[]).map((r) => JSON.parse(r.json));
  }

  getAgent(sessionId: string, agentId: string): AgentInfo | undefined {
    const r = this.db.prepare('SELECT json FROM agents WHERE session_id = ? AND agent_id = ?').get(sessionId, agentId) as { json: string } | undefined;
    return r ? JSON.parse(r.json) : undefined;
  }

  upsertAgent(a: Partial<AgentInfo> & { sessionId: string; agentId: string }): AgentInfo {
    const prev = this.getAgent(a.sessionId, a.agentId);
    let base: AgentInfo;
    if (prev) base = prev;
    else {
      const subs = (this.db.prepare("SELECT COUNT(*) AS n FROM agents WHERE session_id = ? AND agent_id <> 'main'").get(a.sessionId) as { n: number }).n;
      base = {
        sessionId: a.sessionId, agentId: a.agentId, parentAgentId: null, parentToolUseId: null,
        label: a.agentId === 'main' ? 'main' : a.agentId.slice(0, 7), agentType: a.agentId === 'main' ? 'main' : 'subagent',
        colorIdx: a.agentId === 'main' ? -1 : subs, startedAt: a.startedAt ?? Date.now(), endedAt: null, state: 'thinking',
      };
    }
    const next = deepMerge(base, a);
    if (prev && a.startedAt != null) next.startedAt = Math.min(prev.startedAt, a.startedAt);
    this.db.prepare('INSERT INTO agents (session_id, agent_id, json) VALUES (?, ?, ?) ON CONFLICT(session_id, agent_id) DO UPDATE SET json = excluded.json')
      .run(next.sessionId, next.agentId, JSON.stringify(next));
    return next;
  }

  listAgents(sessionId?: string): AgentInfo[] {
    const rows = (sessionId
      ? this.db.prepare('SELECT json FROM agents WHERE session_id = ?').all(sessionId)
      : this.db.prepare('SELECT json FROM agents').all()) as { json: string }[];
    return rows.map((r) => JSON.parse(r.json));
  }

  /**
   * Remove agents recorded from hidden helper "stops" before those were ignored (see the pipeline): generic type, no
   * parent call, zero lifetime, and nothing recorded for them but that one report. Returns how many were removed.
   */
  purgePhantomAgents(): number {
    let n = 0;
    const rows = this.db.prepare('SELECT session_id, agent_id, json FROM agents').all() as Array<{ session_id: string; agent_id: string; json: string }>;
    for (const r of rows) {
      const a = JSON.parse(r.json) as AgentInfo;
      if (a.agentId === 'main' || a.agentType !== 'subagent' || a.parentToolUseId || a.endedAt == null || a.endedAt !== a.startedAt) continue;
      const kinds = this.db.prepare('SELECT kind FROM events WHERE session_id = ? AND agent_id = ?').all(r.session_id, r.agent_id) as Array<{ kind: string }>;
      if (kinds.some((k) => k.kind !== 'report')) continue;
      this.db.prepare('DELETE FROM events WHERE session_id = ? AND agent_id = ?').run(r.session_id, r.agent_id);
      this.db.prepare('DELETE FROM agents WHERE session_id = ? AND agent_id = ?').run(r.session_id, r.agent_id);
      n++;
    }
    return n;
  }

  /** Delete events older than `cutoffTs` and sessions idle since before it. Returns deleted event count. */
  /** Keep a recap (each once: a transcript read again doesn't add it twice). True when it's new. */
  /** How far a transcript has been read (its complete lines, in bytes): after a restart, what's before it is known. */
  readOffset(file: string): number | undefined {
    const r = this.db.prepare('SELECT offset FROM transcript_reads WHERE file = ?').get(file) as { offset: number } | undefined;
    return r?.offset;
  }
  setReadOffset(file: string, offset: number): void {
    this.db.prepare('INSERT INTO transcript_reads (file, offset) VALUES (?, ?) ON CONFLICT(file) DO UPDATE SET offset = excluded.offset').run(file, offset);
  }

  /**
   * The content hash of each live explain's page as last seen (`<session>/<slug>`): a page that's only read (its file
   * touched, Cora restarted) is no new version. Kept here so a restart doesn't forget.
   */
  explainPage(key: string): string | undefined {
    const r = this.db.prepare('SELECT hash FROM explain_pages WHERE key = ?').get(key) as { hash: string } | undefined;
    return r?.hash;
  }
  setExplainPage(key: string, hash: string | null): void {
    if (hash == null) this.db.prepare('DELETE FROM explain_pages WHERE key = ?').run(key);
    else this.db.prepare('INSERT INTO explain_pages (key, hash) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET hash = excluded.hash').run(key, hash);
  }

  addRecap(r: Recap): boolean {
    return Number(this.db.prepare('INSERT OR IGNORE INTO recaps (id, session_id, ts, text) VALUES (?, ?, ?, ?)').run(r.id, r.sessionId, r.at, r.text).changes) > 0;
  }

  /** Recaps since a time, oldest first: one session's, or every session's. */
  upsertWorkflow(r: WorkflowRun): void {
    this.db.prepare('INSERT INTO workflows (session_id, run_id, json) VALUES (?, ?, ?) ON CONFLICT(session_id, run_id) DO UPDATE SET json = excluded.json').run(r.sessionId, r.runId, JSON.stringify(r));
  }

  /** A session's workflow runs (or everyone's), oldest first. */
  listWorkflows(sessionId?: string): WorkflowRun[] {
    const rows = (sessionId ? this.db.prepare('SELECT json FROM workflows WHERE session_id = ?').all(sessionId) : this.db.prepare('SELECT json FROM workflows').all()) as { json: string }[];
    return rows.map((r) => JSON.parse(r.json) as WorkflowRun).sort((x, y) => x.startedAt - y.startedAt);
  }

  recaps(q: { since?: number; sessionId?: string; limit?: number } = {}): Recap[] {
    const rows = (
      q.sessionId
        ? this.db.prepare('SELECT id, session_id, ts, text FROM recaps WHERE session_id = ? AND ts >= ? ORDER BY ts DESC LIMIT ?').all(q.sessionId, q.since ?? 0, q.limit ?? 200)
        : this.db.prepare('SELECT id, session_id, ts, text FROM recaps WHERE ts >= ? ORDER BY ts DESC LIMIT ?').all(q.since ?? 0, q.limit ?? 200)
    ) as Array<{ id: string; session_id: string; ts: number; text: string }>;
    return rows.reverse().map((r) => ({ id: r.id, sessionId: r.session_id, at: r.ts, text: recapText(r.text) }));
  }

  /** History older than `cutoffTs` goes, and sessions not heard from since (`onDead`: their ids, for what's in memory). */
  prune(cutoffTs: number, onDead?: (ids: string[]) => void): number {
    this.db.prepare('DELETE FROM recaps WHERE ts < ?').run(cutoffTs);
    const n = Number(this.db.prepare('DELETE FROM events WHERE ts < ?').run(cutoffTs).changes);
    const dead = (this.db.prepare('SELECT id FROM sessions WHERE last_ts < ?').all(cutoffTs) as { id: string }[]).map((r) => r.id);
    for (const id of dead) {
      this.db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
      this.db.prepare('DELETE FROM agents WHERE session_id = ?').run(id);
      this.db.prepare('DELETE FROM workflows WHERE session_id = ?').run(id);
    }
    if (dead.length) onDead?.(dead);
    return n;
  }

  /**
   * Hand back the room old events left (SQLite keeps it otherwise): at start, when a good part of a sizeable file is
   * free. Takes a few seconds on a large one, so only then.
   */
  compact(): boolean {
    const n = (pragma: string) => Number(Object.values(this.db.prepare(`PRAGMA ${pragma}`).get() as object)[0]);
    const pages = n('page_count');
    const free = n('freelist_count');
    const size = pages * n('page_size');
    if (size < 20_000_000 || free < pages * 0.25) return false;
    this.db.exec('VACUUM');
    return true;
  }

  close(): void {
    this.db.close();
  }
}
