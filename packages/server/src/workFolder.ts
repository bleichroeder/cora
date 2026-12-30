import type { BrainEvent, SessionInfo } from '@cora/shared';
import { gitWorktrees, normPath, type GitStanding } from './changes';

/**
 * Which folder a session's work is in. Claude Code says when a session's own folder moves (`wd`), but one started in a
 * repository's main checkout often works in one of its worktrees by path (cd there in a command, edits by full path)
 * and never moves. So: of the repository's worktrees, the one its latest commands and edits are about.
 */

/** How many of its latest commands and edits that name a folder are weighed. */
const WEIGHED = 40;
const EDITS = /^(Edit|Write|MultiEdit|NotebookEdit)$/;
const SHELLS = /^(Bash|PowerShell)$/;
const COMMIT = /\bgit\s+(?:-C\s+\S+\s+)?commit\b/;

export type Act = { id: string; ts: number; edit?: string; command?: string };

/** What a session's own tool calls (not its subagents') say of where it works. */
export function actsOf(events: BrainEvent[]): Act[] {
  const out: Act[] = [];
  for (const e of events) {
    if (e.kind !== 'tool' || e.phase !== 'start' || e.agentId !== 'main' || !e.tool) continue;
    const i = (e.tool.input ?? {}) as { file_path?: unknown; notebook_path?: unknown; command?: unknown };
    const file = i.file_path ?? i.notebook_path;
    if (EDITS.test(e.tool.name) && typeof file === 'string') out.push({ id: e.id, ts: e.ts, edit: file });
    else if (SHELLS.test(e.tool.name) && typeof i.command === 'string') out.push({ id: e.id, ts: e.ts, command: i.command });
  }
  return out;
}

const slashed = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
/** (Git Bash's /c/code is C:/code) */
const commandText = (c: string) => c.replace(/\\+/g, '/').replace(/(^|[\s"'=(;&|])\/([a-z])\//gi, '$1$2:/').toLowerCase();
const names = (text: string, folder: string) => {
  for (let i = text.indexOf(folder); i >= 0; i = text.indexOf(folder, i + 1)) if (!/[\w.-]/.test(text[i + folder.length] ?? '')) return true;
  return false;
};

/** Of a repository's checkouts, the one those acts are mostly about (the latest on a tie); null: they name none. */
export function folderOfActs(acts: Act[], trees: string[]): string | null {
  // (worktrees are often inside the main checkout: the longest path that matches is the one meant)
  const by = [...trees].sort((a, b) => b.length - a.length).map((t) => ({ t, k: slashed(t) }));
  const score = new Map<string, number>();
  let weighed = 0;
  let best: string | null = null;
  for (let i = acts.length - 1; i >= 0 && weighed < WEIGHED; i--) {
    const a = acts[i];
    const hit = a.edit ? by.find((x) => slashed(a.edit!).startsWith(`${x.k}/`)) : by.find((x) => names(commandText(a.command ?? ''), x.k));
    if (!hit) continue;
    weighed++;
    const n = (score.get(hit.t) ?? 0) + (a.edit ? 2 : 1);
    score.set(hit.t, n);
  }
  // (kept in the order met, the latest first: a tie goes to it)
  for (const [t, n] of score) if (best === null || n > score.get(best)!) best = t;
  return best;
}

export type Work = { acts: Act[]; edited: Set<string>; committed: boolean };

/** Reads each session's acts as they come: all it did once, then only what is new. */
export class WorkFolders {
  private seen = new Map<string, Work & { ts: number }>();
  constructor(private read: (sessionId: string, since: number) => BrainEvent[], private trees: (folder: string) => Promise<string[]> = gitWorktrees) {}

  work(s: Pick<SessionInfo, 'id' | 'lastTs'>): Work {
    let w = this.seen.get(s.id);
    if (w && s.lastTs <= w.ts) return w;
    if (!w) this.seen.set(s.id, (w = { ts: 0, acts: [], edited: new Set(), committed: false }));
    // (a little again: an event can be stored after a later one)
    const had = new Set(w.acts.map((a) => a.id));
    for (const a of actsOf(this.read(s.id, Math.max(0, w.ts - 60_000)))) {
      if (had.has(a.id)) continue;
      w.acts.push(a);
      if (a.edit) w.edited.add(normPath(a.edit));
      // (a commit made in a worktree is that worktree's)
      if (a.command && COMMIT.test(a.command) && !/worktrees[\\/]/.test(a.command)) w.committed = true;
    }
    w.acts = w.acts.slice(-400);
    w.ts = s.lastTs;
    return w;
  }

  /** The folder it works in: a worktree of its repository when it is there by path, else its own. */
  async folder(s: Pick<SessionInfo, 'id' | 'lastTs' | 'cwd' | 'wd'>): Promise<string> {
    const own = s.wd || s.cwd;
    if (!own) return own;
    const trees = await this.trees(own);
    // (the first is the main checkout; a session whose own folder is a worktree is taken at its word)
    if (trees.length < 2 || trees.slice(1).some((t) => `${slashed(own)}/`.startsWith(`${slashed(t)}/`))) return own;
    const at = folderOfActs(this.work(s).acts, trees);
    return !at || at === trees[0] ? own : at;
  }

  /**
   * How much of what is uncommitted there is the session's. A worktree is one piece of work: all of it. A main
   * checkout is shared, by other sessions and by you: only the files this session edited, and nothing of its commits
   * when it neither edited nor committed.
   */
  share(s: Pick<SessionInfo, 'id' | 'lastTs'>, g: GitStanding, files: string[]): Pick<GitStanding, 'mine'> {
    if (!g.repo || !g.root || !g.shared || slashed(g.root) !== slashed(g.shared)) return {};
    const w = this.work(s);
    const uncommitted = files.filter((f) => w.edited.has(normPath(`${g.root}/${f}`))).length;
    return { mine: { uncommitted, commits: uncommitted > 0 || w.committed } };
  }

  forget(ids: string[]): void {
    for (const id of ids) this.seen.delete(id);
  }
}
