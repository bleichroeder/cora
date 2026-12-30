import { useEffect, useState } from 'react';
import { DESTINATION_NAMES, RULE_LISTS, RULE_LIST_NAMES, rulesFileFor, rulesThere, type PermissionRulesResponse, type RuleDestination, type RulesFile } from '@cora/shared';
import { fetchPermissionRules } from '../state/ws';
import { Icon } from './Icon';
import { Row } from './settingsUi';
import './permissionRules.css';

/**
 * Claude Code's permission rules, shown and never changed: what "Always allow" has accumulated. Claude Code writes
 * them into its settings files; they are edited there, or with /permissions in a session.
 */

/** The rules as the server reads them now: undefined while it does, null when they can't be had. */
function usePermissionRules(sessionId?: string): PermissionRulesResponse | null | undefined {
  const [rules, setRules] = useState<PermissionRulesResponse | null>();
  useEffect(() => {
    let live = true;
    setRules(undefined);
    void fetchPermissionRules(sessionId).then((r) => live && setRules(r));
    return () => {
      live = false;
    };
  }, [sessionId]);
  return rules;
}

/** Rules as they are written in a settings file, one a line. */
function RuleLines({ rules, more }: { rules: string[]; more?: number }) {
  return (
    <ul className="pr-list">
      {rules.map((r) => (
        <li key={r}>
          <code>{r}</code>
        </li>
      ))}
      {more ? <li className="pr-more">and {more} more in the file</li> : null}
    </ul>
  );
}

const PROBLEM: Record<NonNullable<RulesFile['problem']>, string> = { invalid: 'The file there is not valid JSON', unreadable: 'The file there could not be read' };

/**
 * Under "Always allow"'s destination picker: how many allow rules the chosen place already has, opening to list them.
 * Nothing for this session (its rules are saved nowhere), and nothing until the server has answered.
 */
export function RulesThere({ sessionId, where }: { sessionId: string; where: RuleDestination }) {
  const rules = usePermissionRules(sessionId);
  const [open, setOpen] = useState(false);
  const f = rules ? rulesFileFor(rules.files, where) : undefined;
  if (!f) return null;
  if (f.problem) return <div className="pr-there" title={f.path}>{PROBLEM[f.problem]}</div>;
  const n = f.allow.length;
  if (!n) return <div className="pr-there" title={f.path}>{rulesThere(0)}</div>;
  return (
    <div className="pr-there">
      <button className="pr-there-b" aria-expanded={open} title={f.path} onClick={() => setOpen(!open)}>
        <Icon name="ChevronRight" size={11} className={`pr-chev${open ? ' open' : ''}`} />
        {rulesThere(n)}
      </button>
      {open ? <RuleLines rules={f.allow} more={f.more} /> : null}
    </div>
  );
}

/** Settings: the user's own rules (all their projects), grouped Allow / Ask / Deny, with the file they are in. */
export function PermissionRulesRows() {
  const rules = usePermissionRules();
  const f = rules ? rulesFileFor(rules.files, 'userSettings') : undefined;
  return (
    <Row
      wide
      label={DESTINATION_NAMES.userSettings.name}
      hint={
        <>
          What Claude Code may do without asking, must ask about, and may never do, in every project. “Always allow” on a permission prompt adds to the first. Cora only shows them: change them in the file, or with{' '}
          <code className="pr-cmd">/permissions</code> in a session. A repo’s own rules are in its <code className="pr-cmd">.claude</code> folder.
        </>
      }
    >
      {rules === undefined ? (
        <span className="dim">…</span>
      ) : !f ? (
        <span className="dim">Couldn’t read them.</span>
      ) : (
        <div className="pr-file">
          <code className="pr-path">{f.path}</code>
          {!f.exists ? (
            <span className="dim">No settings file there yet: no rules.</span>
          ) : f.problem ? (
            <span className="dim">{PROBLEM[f.problem]}.</span>
          ) : (
            RULE_LISTS.map((k) => (
              <div key={k} className="pr-grp">
                <div className="pr-grp-h" title={RULE_LIST_NAMES[k].hint}>
                  {RULE_LIST_NAMES[k].name}
                  <span className="pr-n">{f[k].length || 'none'}</span>
                </div>
                {f[k].length ? <RuleLines rules={f[k]} /> : null}
              </div>
            ))
          )}
          {f.more ? <span className="dim">and {f.more} more in the file</span> : null}
        </div>
      )}
    </Row>
  );
}
