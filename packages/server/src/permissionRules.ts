import { existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { RULE_LISTS, type PermissionRulesResponse, type RulesFile, type SettingsDestination } from '@cora/shared';

/**
 * The permission rules Claude Code has, read from its settings files so the user can see what "Always allow" has
 * accumulated: their own settings.json, and for a session's folder its repo's .claude/settings.json and
 * .claude/settings.local.json. Read only: Claude Code writes these files (and /permissions edits them), never Cora.
 * Managed (enterprise) settings and rules given on the command line are not files of the user's: they are not shown.
 */

/** A settings file is small; one that is not is something else, and is left unread. */
const MAX_BYTES = 2 * 1024 * 1024;
/** Per list. A file with more says how many were left out (`more`). */
const MAX_RULES = 500;
const MAX_RULE_TEXT = 2000;

type Where = { /** the user's home folder */ home?: string; env?: NodeJS.ProcessEnv; /** is there a file or folder by this name (tests) */ exists?: (path: string) => boolean };

/** Claude Code's own folder: ~/.claude, unless CLAUDE_CONFIG_DIR moves it. */
export const claudeConfigDir = (o: Where = {}): string => resolve((o.env ?? process.env).CLAUDE_CONFIG_DIR || join(o.home ?? homedir(), '.claude'));

// Windows and macOS name one file in more than one case
const same = (a: string, b: string) => (process.platform === 'linux' ? resolve(a) === resolve(b) : resolve(a).toLowerCase() === resolve(b).toLowerCase());

/**
 * The repo a folder is in: the nearest folder, itself or above, that holds `.git` (a worktree's is a file) or
 * `.claude`. The user's own Claude Code folder does not make their home folder a repo. With neither anywhere above,
 * the folder itself: that is where Claude Code would start a `.claude` for it.
 */
export function repoRootOf(cwd: string, o: Where = {}): string {
  const config = claudeConfigDir(o);
  const exists = o.exists ?? existsSync;
  const start = resolve(cwd);
  for (let dir = start; ; ) {
    if (exists(join(dir, '.git'))) return dir;
    const own = join(dir, '.claude');
    if (!same(own, config) && exists(own)) return dir;
    const up = dirname(dir);
    if (up === dir) return start;
    dir = up;
  }
}

/** A list as the file has it: its strings, once each, in order. Anything else in it is ignored. */
function ruleList(raw: unknown): { rules: string[]; more: number } {
  if (!Array.isArray(raw)) return { rules: [], more: 0 };
  const all = [...new Set(raw.filter((x): x is string => typeof x === 'string' && x.trim().length > 0 && x.length <= MAX_RULE_TEXT))];
  return { rules: all.slice(0, MAX_RULES), more: Math.max(0, all.length - MAX_RULES) };
}

/** One settings file's rules. A missing file, one that is not JSON, or one of another shape gives no rules: never a throw. */
export function readRulesFile(destination: SettingsDestination, path: string): RulesFile {
  const none: RulesFile = { destination, path, exists: false, allow: [], ask: [], deny: [] };
  let text: string;
  try {
    const st = statSync(path);
    if (!st.isFile()) return none;
    if (st.size > MAX_BYTES) return { ...none, exists: true, problem: 'unreadable' };
    text = readFileSync(path, 'utf8');
  } catch (e) {
    // not there is the usual case; there but not ours to read is worth saying
    return (e as NodeJS.ErrnoException)?.code === 'ENOENT' || (e as NodeJS.ErrnoException)?.code === 'ENOTDIR' ? none : { ...none, exists: true, problem: 'unreadable' };
  }
  let json: unknown;
  try {
    // some editors save a byte order mark, which JSON.parse refuses
    json = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return { ...none, exists: true, problem: 'invalid' };
  }
  if (!json || typeof json !== 'object' || Array.isArray(json)) return { ...none, exists: true, problem: 'invalid' };
  const p = (json as { permissions?: unknown }).permissions;
  const lists = p && typeof p === 'object' && !Array.isArray(p) ? (p as Record<string, unknown>) : {};
  const out: RulesFile = { ...none, exists: true };
  let more = 0;
  for (const k of RULE_LISTS) {
    const l = ruleList(lists[k]);
    out[k] = l.rules;
    more += l.more;
  }
  return more ? { ...out, more } : out;
}

/**
 * The settings files that apply: the user's, and with a folder (a session's cwd) its repo's shared and local ones.
 * A repo file that is the user's own settings file (a session started in the Claude Code folder's parent, with a
 * `.git` there) is listed once, as the user's.
 */
export function permissionRules(cwd?: string, o: Where = {}): PermissionRulesResponse {
  const user = join(claudeConfigDir(o), 'settings.json');
  const files = [readRulesFile('userSettings', user)];
  if (!cwd || !isAbsolute(cwd)) return { files };
  const repoRoot = repoRootOf(cwd, o);
  for (const [destination, name] of [['projectSettings', 'settings.json'], ['localSettings', 'settings.local.json']] as const) {
    const path = join(repoRoot, '.claude', name);
    if (!same(path, user)) files.push(readRulesFile(destination, path));
  }
  return { files, repoRoot };
}
