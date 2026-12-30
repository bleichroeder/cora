/**
 * Claude Code's permission rules, as a permission prompt carries them. A prompt may come with the rule Claude Code
 * itself would add for "don't ask again" (its hook's `permission_suggestions`). "Always allow" hands that rule back
 * with where to keep it, and Claude Code writes it: Cora never edits a settings file for this.
 */

/** Where Claude Code keeps a rule: this session only, this repo for you, this repo for everyone, all your projects. */
export type RuleDestination = 'session' | 'localSettings' | 'projectSettings' | 'userSettings';
export const RULE_DESTINATIONS: RuleDestination[] = ['session', 'localSettings', 'projectSettings', 'userSettings'];
export const isRuleDestination = (x: unknown): x is RuleDestination => RULE_DESTINATIONS.includes(x as RuleDestination);

export const DESTINATION_NAMES: Record<RuleDestination, { name: string; hint: string }> = {
  session: { name: 'This session', hint: 'Until the session ends. Nothing is saved.' },
  localSettings: { name: 'This repo, for me', hint: '.claude/settings.local.json in the repo' },
  projectSettings: { name: 'This repo, for everyone', hint: '.claude/settings.json in the repo, shared with whoever works in it' },
  userSettings: { name: 'All my projects', hint: 'settings.json in your Claude Code folder' },
};

export type PermissionRule = { toolName: string; ruleContent?: string };
/** The rules "Always allow" would add for a prompt, and where Claude Code would keep them by default. */
export type RuleSuggestion = {
  rules: PermissionRule[];
  destination: RuleDestination;
  /** times you allowed, by hand, a prompt that came with these rules in this repo, and since when (allowCounts.ts) */
  allowed?: { count: number; since: number };
};
/** From this many hand-given allows on, the card says so: the case for keeping the rule. */
export const ALLOWED_OFTEN = 3;

/** A rule as it is written in a settings file: `Bash(npm run test:*)`, or the tool alone. */
export const ruleText = (r: PermissionRule): string => (r.ruleContent ? `${r.toolName}(${r.ruleContent})` : r.toolName);

const MAX_RULES = 8;
const MAX_TEXT = 600;
const text = (x: unknown): x is string => typeof x === 'string' && x.length > 0 && x.length <= MAX_TEXT;

/**
 * What a hook's `permission_suggestions` offers as an allow rule: its "add these rules as allowed" entries, together.
 * Anything else it may suggest (a change of mode, more folders, a deny) is left out: this button only ever allows what
 * the prompt was about. Null when there is nothing to offer.
 */
export function ruleSuggestion(raw: unknown): RuleSuggestion | null {
  if (!Array.isArray(raw)) return null;
  const rules: PermissionRule[] = [];
  let destination: RuleDestination | undefined;
  for (const e of raw) {
    if (!e || typeof e !== 'object') continue;
    const s = e as { type?: unknown; behavior?: unknown; destination?: unknown; rules?: unknown };
    if (s.type !== 'addRules' || s.behavior !== 'allow' || !Array.isArray(s.rules)) continue;
    for (const r of s.rules) {
      const one = r as { toolName?: unknown; ruleContent?: unknown } | null;
      if (!one || !text(one.toolName)) continue;
      if (one.ruleContent !== undefined && !text(one.ruleContent)) continue;
      const rule: PermissionRule = { toolName: one.toolName, ...(one.ruleContent ? { ruleContent: one.ruleContent as string } : {}) };
      if (!rules.some((x) => ruleText(x) === ruleText(rule))) rules.push(rule);
    }
    if (!destination && isRuleDestination(s.destination)) destination = s.destination;
  }
  return rules.length ? { rules: rules.slice(0, MAX_RULES), destination: destination ?? 'localSettings' } : null;
}

/** The hook's `updatedPermissions` for "Always allow": the suggested rules, allowed, kept where you chose. */
export const allowRules = (s: RuleSuggestion, destination: RuleDestination) => [{ type: 'addRules' as const, rules: s.rules, behavior: 'allow' as const, destination }];

/** A settings file Claude Code keeps rules in (every destination but the session, which is saved nowhere). */
export type SettingsDestination = Exclude<RuleDestination, 'session'>;

/** The rule lists a settings file has, in the order Claude Code's /permissions shows them. */
export const RULE_LISTS = ['allow', 'ask', 'deny'] as const;
export type RuleList = (typeof RULE_LISTS)[number];
export const RULE_LIST_NAMES: Record<RuleList, { name: string; hint: string }> = {
  allow: { name: 'Allow', hint: 'Runs without asking' },
  ask: { name: 'Ask', hint: 'Always asks first' },
  deny: { name: 'Deny', hint: 'Never runs' },
};

/**
 * One settings file's rules as they are written in it (`Bash(npm run test:*)`), read and never changed by Cora.
 * `problem`: the file is there but gave no rules (it could not be read, or it is not a JSON object). `more`: rules
 * left out of a list because the file has more than Cora shows.
 */
export type RulesFile = { destination: SettingsDestination; path: string; exists: boolean; allow: string[]; ask: string[]; deny: string[]; problem?: 'unreadable' | 'invalid'; more?: number };

/** GET /api/permission-rules: the user's settings, and with a session its repo's two files (`repoRoot`: that repo). */
export type PermissionRulesResponse = { files: RulesFile[]; repoRoot?: string };

/** The file a destination's rules are kept in, of the ones the server found (none for the session, or with no repo). */
export const rulesFileFor = (files: RulesFile[], destination: RuleDestination): RulesFile | undefined => files.find((f) => f.destination === destination);

/** How many rules a place already has, as the "Always allow" step says it. */
export const rulesThere = (n: number): string => (n <= 0 ? 'No rules there yet' : `${n} ${n === 1 ? 'rule' : 'rules'} there already`);
