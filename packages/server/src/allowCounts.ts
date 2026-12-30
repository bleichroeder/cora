import { existsSync, readFileSync } from 'node:fs';
import { ruleText, type PermissionRule } from '@cora/shared';
import { writeFileAtomic } from './fsx';

/**
 * How often you allowed, by hand, a prompt that came with the same suggested rule in the same repo. It is what lets a
 * prompt card say "you have allowed this 5 times": the case for Always allow, made with your own answers. Only an
 * Allow you clicked in Cora counts (not one given in the terminal, which Cora cannot tell from a deny, nor an edited
 * input). Keeping the rule ends the count: Claude Code stops asking.
 */

/** an allow older than this no longer argues for a rule */
export const ALLOW_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_KEYS = 400;

type Row = { repo: string; rules: string[]; count: number; first: number; last: number };

const keyOf = (repo: string, rules: PermissionRule[]) => `${repo.toLowerCase()}\n${rules.map(ruleText).sort().join('\n')}`;

export class AllowCounts {
  private rows = new Map<string, Row>();

  constructor(private file: string | null, private now: () => number = Date.now) {
    if (!file || !existsSync(file)) return;
    try {
      const j = JSON.parse(readFileSync(file, 'utf8')) as { rows?: unknown };
      for (const r of Array.isArray(j.rows) ? j.rows : []) {
        const x = r as Partial<Row> | null;
        if (!x || typeof x.repo !== 'string' || !Array.isArray(x.rules) || !x.rules.every((s) => typeof s === 'string')) continue;
        if (typeof x.count !== 'number' || typeof x.first !== 'number' || typeof x.last !== 'number' || x.count < 1) continue;
        this.rows.set(`${x.repo.toLowerCase()}\n${[...x.rules].sort().join('\n')}`, { repo: x.repo, rules: x.rules, count: Math.floor(x.count), first: x.first, last: x.last });
      }
    } catch {
      /* a count is a convenience: an unreadable file starts it over */
    }
  }

  /** Times you allowed a prompt with these suggested rules here, and since when; nothing when never, or long ago. */
  seen(repo: string, rules: PermissionRule[]): { count: number; since: number } | undefined {
    const r = repo && rules.length ? this.rows.get(keyOf(repo, rules)) : undefined;
    return r && this.now() - r.last <= ALLOW_WINDOW_MS ? { count: r.count, since: r.first } : undefined;
  }

  /** You allowed one, once. */
  allowed(repo: string, rules: PermissionRule[]): void {
    if (!repo || !rules.length) return;
    const now = this.now();
    const k = keyOf(repo, rules);
    const r = this.rows.get(k);
    // a run of allows that went quiet for the whole window starts over
    if (r && now - r.last <= ALLOW_WINDOW_MS) (r.count += 1), (r.last = now);
    else this.rows.set(k, { repo, rules: rules.map(ruleText), count: 1, first: now, last: now });
    this.save();
  }

  /** You kept the rule (Always allow): there is nothing left to count. */
  kept(repo: string, rules: PermissionRule[]): void {
    if (this.rows.delete(keyOf(repo, rules))) this.save();
  }

  private save(): void {
    const now = this.now();
    for (const [k, r] of this.rows) if (now - r.last > ALLOW_WINDOW_MS) this.rows.delete(k);
    if (this.rows.size > MAX_KEYS) for (const [k] of [...this.rows].sort((a, b) => a[1].last - b[1].last).slice(0, this.rows.size - MAX_KEYS)) this.rows.delete(k);
    if (!this.file) return;
    try {
      writeFileAtomic(this.file, JSON.stringify({ rows: [...this.rows.values()] }, null, 2));
    } catch {
      /* never in the way of answering a prompt */
    }
  }
}
