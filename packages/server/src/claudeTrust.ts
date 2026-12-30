import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { writeFileAtomic } from './fsx';

/** A folder as Claude Code keys it in ~/.claude.json's `projects`: forward slashes, no trailing one. */
const keyOf = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '');
const same = (a: string, b: string) => keyOf(a).toLowerCase() === keyOf(b).toLowerCase();

/** Is `folder` (or a folder above it) trusted in this ~/.claude.json, however its path is written (Windows: any case)? */
export function trustedIn(json: { projects?: Record<string, { hasTrustDialogAccepted?: boolean }> }, folder: string): boolean {
  const trusted = Object.entries(json.projects ?? {}).filter(([, v]) => v?.hasTrustDialogAccepted === true).map(([k]) => k);
  for (let f = folder; ; f = dirname(f)) {
    if (trusted.some((k) => same(k, f))) return true;
    if (dirname(f) === f) return false;
  }
}

/**
 * Cora's own data folder, trusted in Claude Code (~/.claude.json), so the sessions it starts never stop at "trust this
 * folder?": Cora's agent runs in a folder there, and every session Cora hosts adds its attachments and explains folders
 * (--add-dir). A new PC (or a migrated ~/.claude.json, whose paths were the old PC's) has none of them trusted. Only
 * that one folder is added, once; the rest of the file is kept as it is. Never throws: a missing or broken file is
 * left alone (Claude Code then asks, and Cora answers or shows the question).
 */
export function trustDataDir(dataDir: string, file = join(homedir(), '.claude.json')): 'trusted' | 'already' | 'skipped' {
  try {
    if (!existsSync(file)) return 'skipped';
    const json = JSON.parse(readFileSync(file, 'utf8'));
    if (!json || typeof json !== 'object') return 'skipped';
    if (trustedIn(json, dataDir)) return 'already';
    // read again right before writing: Claude Code rewrites this file often, and a running session's change is kept
    const now = JSON.parse(readFileSync(file, 'utf8'));
    const key = keyOf(dataDir);
    now.projects = { ...(now.projects ?? {}), [key]: { ...(now.projects?.[key] ?? {}), hasTrustDialogAccepted: true } };
    writeFileAtomic(file, JSON.stringify(now, null, 2));
    return 'trusted';
  } catch {
    return 'skipped';
  }
}
