import { MemeRows } from './MemeSettings';
import { VideoRows } from './VideoSettings';
import { EnvironmentsSection, GitlabSection, fetchGitlabStatus, type GitlabStatus } from './EnvironmentsSettings';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SlackSection, ToolsSection } from './SlackSettings';
import { SecuritySection } from './SecuritySettings';
import { LockSection } from './LockSettings';
import { SecretsSection } from './SecretsSettings';
import { DevicesSection } from './DevicesSettings';
import { OrchestratorSection } from './OrchestratorSettings';
import type { InboxSource, Settings } from '@cora/shared';
import { CONTEXT_NUDGES, nudgeAt } from '@cora/shared';
import { BrandIcon } from './BrandIcon';
import { SetupList } from './Setup';
import { useSetup } from '../state/setup';
import { useBrain, type UiPrefs } from '../state/store';
import { useCardSize } from '../lib/cardSize';
import { CoraColourPicker, SchemePicker } from './ThemePicker';
import { desktop } from '../lib/desktop';
import { clearEnded } from './SessionMenu';
import { Icon } from './Icon';
import { loadShellKinds, useShells } from '../state/shells';
import { VoiceSection } from './VoiceSettings';
import { Boundary } from './Boundary';
import { Choice, Group, Row, Section, SettingsPage, Toggle } from './settingsUi';
import { useVoice } from '../lib/voice';
import { useJira } from '../state/jira';
import { useSlack } from '../state/slack';
import './settings.css';
import { JiraSection } from './JiraSettings';
import { GmailSection } from './GmailSettings';
import { CalendarSection } from './CalendarSettings';
import { useCalendar } from '../state/calendar';
import { OnePasswordSection } from './OnePasswordSettings';
import { loadGmail, useGmail } from '../state/gmail';

/** The pages, in the nav's groups (Notifications and Jira only in the desktop app). */
export const SETTINGS_SECTIONS: Array<{ id: string; label: string; icon: string; group: string; desktop?: boolean; /** a service's own logo */ brand?: InboxSource }> = [
  { id: 'setup', label: 'Setup', icon: 'ListChecks', group: 'Cora' },
  { id: 'orchestrator', label: 'Cora Orchestrator', icon: 'Eye', group: 'Cora' },
  { id: 'voice', label: 'Voice', icon: 'Mic', group: 'Cora' },
  { id: 'sessions', label: 'Sessions', icon: 'Tag', group: 'Sessions' },
  { id: 'explains', label: 'Explains', icon: 'FileText', group: 'Sessions' },
  { id: 'terminal', label: 'Terminal', icon: 'SquareTerminal', group: 'Sessions' },
  { id: 'secrets', label: 'Secrets', icon: 'KeyRound', group: 'Sessions' },
  { id: 'notifications', label: 'Notifications', icon: 'Bell', group: 'Sessions', desktop: true },
  { id: 'jira', label: 'Jira', icon: 'Ticket', group: 'Connected', desktop: true, brand: 'jira' },
  { id: 'gitlab', label: 'GitLab', icon: 'GitBranch', group: 'Connected', brand: 'gitlab' },
  { id: 'slack', label: 'Slack', icon: 'MessageSquare', group: 'Connected', brand: 'slack' },
  { id: 'gmail', label: 'Gmail', icon: 'Mail', group: 'Connected', brand: 'mail' },
  { id: 'calendar', label: 'Calendar', icon: 'CalendarClock', group: 'Connected' },
  { id: 'onepassword', label: '1Password', icon: 'KeyRound', group: 'Connected', desktop: true },
  { id: 'tools', label: 'Tools', icon: 'Wrench', group: 'Connected' },
  { id: 'devices', label: 'Devices', icon: 'Tablet', group: 'This machine' },
  { id: 'environments', label: 'Environments', icon: 'Network', group: 'This machine' },
  { id: 'scene', label: 'Appearance', icon: 'Palette', group: 'This machine' },
  { id: 'lock', label: 'Lockdown', icon: 'Lock', group: 'This machine' },
  { id: 'security', label: 'Updates & security', icon: 'ShieldCheck', group: 'This machine' },
  { id: 'data', label: 'Data', icon: 'Database', group: 'This machine' },
];
const NAV = SETTINGS_SECTIONS;

/** The page the next opening shows (the command palette and Cora's console open Settings at one). */
let openAt: string | null = null;
export function openSettings(section?: string) {
  // already open (a page's "Set it up"): it turns to that page
  if (useBrain.getState().modal === 'settings') {
    if (section) window.dispatchEvent(new CustomEvent('cora:settings-page', { detail: section }));
    return;
  }
  openAt = section ?? null;
  useBrain.getState().setModal('settings');
}

/** Find a setting: hides the rows that don't match (and the panels, groups and pages left empty), lights the words. */
function useFind(pane: React.RefObject<HTMLDivElement | null>, query: string, deps: unknown[]): number | null {
  const [hits, setHits] = useState<number | null>(null);
  useLayoutEffect(() => {
    const p = pane.current;
    if (!p) return;
    const reg = (window as { CSS?: { highlights?: Map<string, unknown> } }).CSS?.highlights;
    const apply = () => {
      const q = query.trim().toLowerCase();
      const ranges: Range[] = [];
      let n = 0;
      for (const row of p.querySelectorAll<HTMLElement>('.set-row')) {
        const hit = !q || (row.textContent ?? '').toLowerCase().includes(q);
        row.toggleAttribute('data-miss', !hit);
        if (!q || !hit) continue;
        n++;
        // the words, lit where they're read (the name and description)
        const label = row.querySelector('.set-l');
        if (!label) continue;
        const walk = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
        for (let t = walk.nextNode(); t; t = walk.nextNode()) {
          const text = (t.textContent ?? '').toLowerCase();
          for (let i = text.indexOf(q); i >= 0; i = text.indexOf(q, i + q.length)) {
            const r = new Range();
            r.setStart(t, i);
            r.setEnd(t, i + q.length);
            ranges.push(r);
          }
        }
      }
      // a page built without rows (Secrets: its own list) is found by its own words, title and all
      const bare = new Set<HTMLElement>();
      for (const sec of p.querySelectorAll<HTMLElement>('.set-sec')) {
        if (sec.querySelector('.set-row')) continue;
        const hit = !!q && `${sec.dataset.title ?? ''} ${sec.textContent ?? ''}`.toLowerCase().includes(q);
        sec.toggleAttribute('data-miss', !!q && !hit);
        if (hit) (bare.add(sec), n++);
      }
      for (const el of p.querySelectorAll<HTMLElement>('.set-panel, .set-grp, .set-sec')) {
        if (el.classList.contains('set-sec') && !el.querySelector('.set-row')) continue;
        el.toggleAttribute('data-miss', !!q && !el.querySelector('.set-row:not([data-miss])') && ![...bare].some((b) => el.contains(b)));
      }
      setHits(q ? n : null);
      const H = (window as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
      if (reg && H) {
        if (ranges.length) reg.set('set-find', new H(...ranges));
        else reg.delete('set-find');
      }
    };
    apply();
    if (!query.trim()) return;
    // rows that come and go while searching (a switch that shows more) are matched too
    let raf = 0;
    const mo = new MutationObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(apply);
    });
    mo.observe(p, { childList: true, subtree: true, characterData: true });
    return () => (mo.disconnect(), cancelAnimationFrame(raf));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, ...deps]);
  useEffect(() => () => void (window as { CSS?: { highlights?: Map<string, unknown> } }).CSS?.highlights?.delete('set-find'), []);
  return hits;
}

/** A phone, or a window as narrow as one: Settings shows its list of pages, then one page (settings.css). */
const NARROW = '(max-width: 700px)';

export function SettingsModal() {
  const close = () => useBrain.getState().setModal(null);
  const prefs = useBrain((s) => s.prefs);
  const cards = useCardSize();
  const setPrefs = useBrain((s) => s.setPrefs);
  const voiceOn = useVoice((v) => v.settings.enabled);
  const jiraAuth = useJira((j) => j.auth);
  const slackOn = useSlack((s) => s.status.connected);
  const gmail = useGmail((g) => g.status);
  const calendar = useCalendar((c) => c.status);
  useEffect(() => void loadGmail(), []);
  const [server, setServer] = useState<Settings | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [cleared, setCleared] = useState(false);
  const nav = NAV.filter((n) => !n.desktop || desktop);
  // a phone: one thing at a time. The list of pages first (unless Settings was opened at one), then the page, with a way back
  const [narrow, setNarrow] = useState(() => matchMedia(NARROW).matches);
  useEffect(() => {
    const m = matchMedia(NARROW);
    const on = () => setNarrow(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  const [listing, setListing] = useState(() => !(openAt && nav.some((n) => n.id === openAt)));
  const [current, setCurrent] = useState(() => {
    const at = openAt;
    openAt = null;
    return at && nav.some((n) => n.id === at) ? at : 'orchestrator';
  });
  const [query, setQuery] = useState('');
  useEffect(() => {
    const go = (e: Event) => {
      const at = (e as CustomEvent<string>).detail;
      if (!nav.some((n) => n.id === at)) return;
      setQuery('');
      setCurrent(at);
      setListing(false);
    };
    window.addEventListener('cora:settings-page', go);
    return () => window.removeEventListener('cora:settings-page', go);
  });
  const pane = useRef<HTMLDivElement>(null);
  const find = useRef<HTMLInputElement>(null);
  const hits = useFind(pane, query, [server, current]);
  const searching = !!query.trim();

  useEffect(() => {
    void fetch('/api/settings').then((r) => r.json()).then(setServer);
  }, []);
  // Esc clears the search first, then closes; Ctrl+F finds a setting
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (find.current?.value) (setQuery(''), find.current.blur());
        else close();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        find.current?.focus();
        find.current?.select();
      }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);
  const go = (id: string) => {
    setQuery('');
    setCurrent(id);
    setListing(false);
    pane.current?.scrollTo({ top: 0 });
  };
  // GitLab: glab signed in there (asked once as Settings opens)
  const [gitlabSt, setGitlabSt] = useState<GitlabStatus | null>(null);
  useEffect(() => void fetchGitlabStatus().then(setGitlabSt), []);
  // a quiet word on the pages where on or off matters
  const setupLeft = useSetup((s) => (s.state ? s.state.items.filter((i) => i.status === 'needs' || i.status === 'partial').length : null));
  const stateOf = (id: string): [string, boolean] | null => {
    if (id === 'setup' && setupLeft != null) return setupLeft ? [`${setupLeft} to do`, false] : ['all set', true];
    if (id === 'orchestrator' && server) return server.orchestrator.enabled ? ['on', true] : ['off', false];
    if (id === 'voice') return voiceOn ? ['on', true] : ['off', false];
    // the Connected pages say the same words
    if (id === 'jira') return jiraAuth === 'ok' ? ['connected', true] : jiraAuth === 'signed-out' ? ['not connected', false] : null;
    if (id === 'slack') return slackOn ? ['connected', true] : ['not connected', false];
    if (id === 'gitlab') return gitlabSt ? (gitlabSt.state === 'connected' ? ['connected', true] : ['not connected', false]) : null;
    if (id === 'calendar') return calendar ? (calendar.state === 'connected' && !calendar.error ? ['connected', true] : ['not connected', false]) : null;
    if (id === 'gmail') return gmail ? (gmail.connected && !gmail.error ? ['connected', true] : ['not connected', false]) : null;
    return null;
  };

  // what went wrong, for a row that says so itself
  const trySave = async (patch: object): Promise<string | null> => {
    setErr(null);
    const r = await fetch('/api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(patch) });
    const j = await r.json().catch(() => ({}));
    if (r.ok) setServer(j);
    else setErr(j.error ?? 'failed');
    return r.ok ? null : ((j.error as string | undefined) ?? 'failed');
  };
  const save = async (patch: object) => {
    await trySave(patch);
  };
  const ui = (p: Partial<UiPrefs>) => setPrefs(p);

  return (
    <div className="modal-bg" onMouseDown={close}>
      <div className={`modal settings${narrow ? ` narrow${listing && !searching ? ' listing' : ''}` : ''}`} role="dialog" aria-modal="true" aria-label="Settings" onMouseDown={(e) => e.stopPropagation()}>
        <div className="set-top">
          {narrow && !listing && !searching ? (
            <button className="set-title set-back" onClick={() => setListing(true)} aria-label="All settings">
              <Icon name="ChevronLeft" size={18} /> {nav.find((n) => n.id === current)?.label ?? 'Settings'}
            </button>
          ) : (
            <span className="set-title">
              <Icon name="Settings" size={15} /> Settings
            </span>
          )}
          <label className={`set-find${searching ? ' on' : ''}`}>
            <Icon name="Search" size={14} />
            <input ref={find} value={query} placeholder="Find a setting" spellCheck={false} onChange={(e) => setQuery(e.target.value)} />
            {narrow ? (
              searching ? (
                <button type="button" className="set-clear" onClick={() => setQuery('')} aria-label="Clear the search">
                  <Icon name="X" size={14} />
                </button>
              ) : null
            ) : (
              <kbd>{searching ? 'Esc' : 'Ctrl F'}</kbd>
            )}
          </label>
          <button className="icon-btn set-x" onClick={close} title="Close (Esc)" aria-label="Close">
            <Icon name="X" size={15} />
          </button>
        </div>

        <div className="set-body">
          <nav className="set-nav">
            {[...new Set(nav.map((n) => n.group))].map((g) => (
              <div key={g} className="set-ng">
                <div className="set-gl">{g}</div>
                {nav
                  .filter((n) => n.group === g)
                  .map((n) => {
                    const st = stateOf(n.id);
                    return (
                      <button key={n.id} className={!searching && current === n.id ? 'on' : ''} onClick={() => go(n.id)}>
                        {n.brand ? <BrandIcon source={n.brand} size={15} /> : <Icon name={n.icon} size={15} />} {n.label}
                        {st ? (
                          <span className={`set-ns${st[1] ? '' : ' off'}`}>
                            <i />
                            {st[0]}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
              </div>
            ))}
          </nav>

          <div className={`set-pane${searching ? ' searching' : ''}`} ref={pane}>
            {searching ? (
              <div className="set-sec-h set-found">
                <h2>{hits === 1 ? '1 setting' : `${hits ?? 0} settings`}</h2>
                <p className="set-intro">{hits ? <>Matching &ldquo;{query.trim()}&rdquo; on every page.</> : <>Nothing matches &ldquo;{query.trim()}&rdquo;.</>}</p>
              </div>
            ) : null}
            <SettingsPage.Provider value={{ current, searching }}>
              <Section id="setup" bare title="Setup" intro="What each of Cora's features needs, and what's left to do. The same list as the first run.">
                <SetupList />
              </Section>

              <Boundary name="Cora Orchestrator settings">
                <OrchestratorSection server={server} save={(p) => save(p)} />
              </Boundary>

              <Boundary name="voice settings">
                <VoiceSection />
              </Boundary>

              <Section id="sessions" title="Sessions" intro="How sessions are named, and what stays on the list.">
                <ClaudeCodeRow />
                {server ? (
                  <Toggle
                    label="Name new sessions"
                    hint={<>A quick Haiku call names each from its first prompt (a small cost). A name you give always wins; right-click a session for &ldquo;Suggest a name&rdquo;.</>}
                    checked={server.autoName}
                    onChange={(autoName) => void save({ autoName })}
                  />
                ) : null}
                {server ? (
                  <Toggle
                    label="Journal"
                    hint={
                      <>
                        Each session keeps a journal: a markdown file of its milestones, its wrap-up when the work is done, and Claude Code&rsquo;s recaps, in Documents\Cora\Journal.{' '}
                        {desktop?.openJournal ? (
                          <button className="btn ghost" style={{ height: 22, padding: '0 6px' }} onClick={() => desktop?.openJournal?.()}>
                            Open the folder
                          </button>
                        ) : null}{' '}
                        For sessions started from now on.
                      </>
                    }
                    checked={server.journal?.on !== false}
                    onChange={(on) => void save({ journal: { on } })}
                  />
                ) : null}
                {server && server.journal?.on !== false ? (
                  <Toggle
                    label="Journal recall"
                    hint="A new session is told, on its first prompt, the latest wrap-ups, decisions, blockers and findings that earlier sessions recorded in the same repo over the last two weeks."
                    checked={server.journal?.recall !== false}
                    onChange={(recall) => void save({ journal: { recall } })}
                  />
                ) : null}
                {server ? (
                  <Row
                    label="Big context"
                    hint={
                      nudgeAt(server) > 0
                        ? `A session whose context passes ${Math.round(nudgeAt(server) / 1000)}k rereads all of it on every turn. Once it does, its context in the header turns amber, and you're told once (a handover or /compact would help). Cora never does anything about it herself.`
                        : 'Sessions are never nudged about the size of their context.'
                    }
                  >
                    <Choice value={nudgeAt(server)} onChange={(v) => void save({ context: { nudgeAt: v } })} options={CONTEXT_NUDGES.map((n): [number, string] => [n, n ? `${n / 1000}k` : 'Off'])} />
                  </Row>
                ) : null}
                {server ? (
                  <>
                    <Row
                      label="Debrief"
                      hint={
                        (server.debrief?.offer ?? 'never') === 'never'
                          ? 'Sessions walk you through their work only when you ask (the Debrief button on the card, or in Changes).'
                          : `When a session finishes ${(server.debrief?.offer ?? 'never') === 'always' ? 'a piece of work' : 'a bigger change (across files, or anything a reviewer would ask about)'}, it offers to walk you through it in the IDE panel: each step's lines lit, a bubble beside them saying what changed and why. For sessions started from now on.`
                      }
                    >
                      <Choice value={server.debrief?.offer ?? 'never'} onChange={(offer) => void save({ debrief: { offer } })} options={[['bigger', 'After bigger changes'], ['always', 'Always'], ['never', 'Only when asked']]} />
                    </Row>
                    <Row label="Debrief depth" hint="Quick: the delta, the why, the risks. Teach me: also the concepts and patterns it relies on, how it fits, links to read more, and a short quiz. You can pick either each time.">
                      <Choice value={server.debrief?.depth ?? 'quick'} onChange={(depth) => void save({ debrief: { depth } })} options={[['quick', 'Quick'], ['teach', 'Teach me']]} />
                    </Row>
                    <Row
                      label="Worktrees"
                      hint={
                        (server.worktrees?.move ?? 'collide') === 'ask'
                          ? 'Sessions stay where they are; Cora (or you, from its board) moves one into a worktree when asked.'
                          : (server.worktrees?.move ?? 'collide') === 'always'
                            ? "Before a session started from Cora changes a file in a repo's main checkout, Cora makes it a worktree of its own (fresh from main, a branch named for the work) and it carries on there. Reading never moves it."
                            : "When a session started from Cora is about to change a checkout another session is already changing, Cora makes it a worktree of its own (fresh from main, a branch named for the work) and it carries on there. Reading never moves it."
                      }
                    >
                      <Choice value={server.worktrees?.move ?? 'collide'} onChange={(move) => void save({ worktrees: { move } })} options={[['collide', 'When they would collide'], ['always', 'Always'], ['ask', 'Only when asked']]} />
                    </Row>
                    <Toggle label="Read debriefs aloud" hint="As you step through one, each step is read in the session's voice (playing one through always reads it, with voice on)." checked={!!server.debrief?.speak} onChange={(speak) => void save({ debrief: { speak } })} />
                    <VideoRows server={server} save={trySave} />
                  </>
                ) : null}
                {server ? <MemeRows server={server} save={trySave} /> : null}
                <Row label="Ended sessions" hint="Take them off the list. Their transcripts stay.">
                  <button className="btn" onClick={async () => { await clearEnded(); setCleared(true); }}>
                    <Icon name="EyeOff" size={12} /> {cleared ? 'Cleared' : 'Clear ended'}
                  </button>
                </Row>
              </Section>

              <Section id="explains" title="Explains" intro="Documents Claude writes into its reply and Cora shows in the viewer, instead of terminal text. For sessions started or resumed from Cora afterwards.">
                {server ? (
                  <>
                    <Row label="Explains" hint="Markdown costs about 1.5× the tokens of a terminal answer; HTML 4× or more.">
                      <Choice value={server.explains.mode} onChange={(mode) => void save({ explains: { mode } })} options={[['off', 'Off'], ['markdown', 'Markdown'], ['markdown+html', 'Markdown + HTML']]} />
                    </Row>
                    <Row label="How often" hint="How readily Claude reaches for one.">
                      <Choice value={server.explains.frequency} onChange={(frequency) => void save({ explains: { frequency } })} options={[['sparingly', 'Sparingly'], ['normal', 'Normal'], ['liberally', 'Liberally']]} />
                    </Row>
                    <Row label="In the terminal" hint="What Claude's reply says where the explain went.">
                      <Choice value={server.explains.reply} onChange={(reply) => void save({ explains: { reply } })} options={[['pointer', 'One-line pointer'], ['summary', 'Short summary']]} />
                    </Row>
                  </>
                ) : (
                  <div className="set-loading">loading…</div>
                )}
              </Section>

              <Section id="terminal" title="Terminal" intro="How you write to sessions hosted here, and how their replies show.">
                <Row label="Write prompts" hint="The composer takes several lines, files and screenshots, / commands and ↑ for earlier prompts. Claude's terminal shows itself when Claude Code asks you something. This is the usual one: Type in terminal, in a session's terminal bar, switches that session alone.">
                  <Choice value={prefs.inputMode} onChange={(v) => ui({ inputMode: v })} options={[['composer', 'In the composer'], ['terminal', 'In the terminal']]} />
                </Row>
                {prefs.inputMode === 'composer' ? (
                  <Row label="Sending" hint="In the composer.">
                    <Choice value={prefs.composerEnter} onChange={(v) => ui({ composerEnter: v })} options={[['enter', 'Enter sends'], ['ctrl-enter', 'Ctrl+Enter sends']]} />
                  </Row>
                ) : (
                  <Toggle label="Only Claude's input area" hint="It grows for menus, permission prompts and questions." checked={prefs.compactTerminal} onChange={(v) => ui({ compactTerminal: v })} />
                )}
                <Toggle label="Collapse main's replies" hint="In the transcript, for sessions hosted here." checked={prefs.collapseHosted} onChange={(v) => ui({ collapseHosted: v })} />
                <DefaultShellRow value={prefs.defaultShell} onChange={(defaultShell) => ui({ defaultShell })} />
              </Section>

              {desktop ? (
                <Section id="notifications" title="Notifications" intro="Windows notifications while Cora isn't in front.">
                  <Toggle label="A session needs a permission decision" checked={prefs.notifyNeedsYou} onChange={(v) => ui({ notifyNeedsYou: v })} />
                  <Toggle label="A hosted session finishes its turn" checked={prefs.notifyFinished} onChange={(v) => ui({ notifyFinished: v })} />
                  <Toggle label="Claude creates an explain" checked={prefs.notifyExplains} onChange={(v) => ui({ notifyExplains: v })} />
                  <Toggle label="A GitLab pipeline finishes" hint="One a session follows." checked={prefs.notifyPipelines} onChange={(v) => ui({ notifyPipelines: v })} />
                </Section>
              ) : null}

              {desktop?.jira ? (
                <Boundary name="Jira settings">
                  <JiraSection server={server} save={(p) => save(p)} />
                </Boundary>
              ) : null}

              <Boundary name="GitLab settings">
                <GitlabSection server={server} save={trySave} />
              </Boundary>

              <Boundary name="Slack settings">
                <SlackSection server={server} save={(p) => save(p)} />
              </Boundary>
              <Boundary name="Gmail settings">
                <GmailSection />
              </Boundary>
              <Boundary name="Calendar settings">
                <CalendarSection server={server} save={(p) => save(p)} />
              </Boundary>
              {desktop?.opFill ? (
                <Boundary name="1Password settings">
                  <OnePasswordSection server={server} save={(p) => save(p)} />
                </Boundary>
              ) : null}
              <ToolsSection server={server} save={(p) => save(p)} />

              <Section id="scene" title="Appearance" intro="How Cora looks on this account.">
                <Row label="Scheme" hint="The surfaces everything sits on. Your colour, and the colours that mean something (green working, red needs you), stay as they are.">
                  <span />
                </Row>
                <SchemePicker />
                <Row label="Cora's colour" hint="The accent: Cora's eye, what is chosen or switched on, the main button, and the app's icon. The last swatch is any colour you like.">
                  <CoraColourPicker />
                </Row>
                <Row label="Cora's card" hint="In the nav, on this device. Compact: a small eye beside its words, with Talk and Brief always in reach, so your sessions keep the room. Full: the large orb, with your sessions riding its crown. The card's own corner button switches too.">
                  <Choice value={cards.cora ?? prefs.coraCard ?? 'compact'} onChange={(to) => cards.set('cora', to)} options={[['compact', 'Compact'], ['full', 'Full']]} />
                </Row>
                <Row label="A session's card" hint="Above its transcript, on this device. Compact: its orb, name and state in one strip and every fact in a line under it, so the transcript keeps the room. Full: the large orb with its facts around it. The card's own corner button switches too.">
                  <Choice value={cards.session ?? prefs.sessionCard ?? 'compact'} onChange={(to) => cards.set('session', to)} options={[['compact', 'Compact'], ['full', 'Full']]} />
                </Row>
                <Toggle
                  label="Cora's eye as an orb"
                  hint="Cora's card shows an orb in Cora's colour (it thinks, waits, listens and speaks) instead of the lens. It is a small graphics canvas of its own."
                  checked={prefs.coraEye !== 'lens'}
                  onChange={(v) => ui({ coraEye: v ? 'orb' : 'lens' })}
                />
              </Section>

              <Boundary name="Environments settings">
                <EnvironmentsSection server={server} save={trySave} />
              </Boundary>

              <Boundary name="Secrets settings">
                <SecretsSection />
              </Boundary>

              <Boundary name="Devices settings">
                <DevicesSection />
              </Boundary>

              <Boundary name="Lockdown settings">
                <LockSection />
              </Boundary>

              <Boundary name="Security settings">
                <SecuritySection />
              </Boundary>

              <Section id="data" title="Data" intro="What Cora keeps on this machine.">
                {server ? (
                  <Row label="Keep history for" hint="Older events and sessions are forgotten. Claude Code's own transcripts aren't touched.">
                    <Choice value={String(server.retentionDays) as '3' | '7' | '14' | '30'} onChange={(d) => void save({ retentionDays: Number(d) })} options={[['3', '3 days'], ['7', '7 days'], ['14', '14 days'], ['30', '30 days']]} />
                  </Row>
                ) : null}
              </Section>
            </SettingsPage.Provider>
            {err ? <div className="ny-err">{err}</div> : null}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Settings › Terminal: the shell + opens beside a session's Claude (the others are a click away, in its ⌄ menu). */
function DefaultShellRow({ value, onChange }: { value?: string; onChange(id: string): void }) {
  const kinds = useShells((s) => s.kinds);
  useEffect(() => void loadShellKinds(), []);
  if (!kinds?.length) return null;
  const cur = kinds.find((k) => k.id === value) ?? kinds[0];
  return (
    <Row label="New shell tabs" hint="What + opens next to a session's Claude. The others are in the menu beside it.">
      <select className="set-input" value={cur.id} onChange={(e) => onChange(e.target.value)}>
        {kinds.map((k) => (
          <option key={k.id} value={k.id}>
            {k.name}
          </option>
        ))}
      </select>
      <button className="btn ghost" title="Look again (after installing Git or a WSL distro)" aria-label="Look again" onClick={() => void loadShellKinds(true)}>
        <Icon name="RefreshCw" size={12} />
      </button>
    </Row>
  );
}

const CLAUDE_HOW: Record<string, string> = {
  npm: 'the npm install',
  native: "Claude's own installer",
  path: 'on your PATH',
  custom: 'a stand-in (development)',
  unix: 'on your PATH',
};

/** Settings › Sessions: which Claude Code Cora runs (sessions, names, drafts, Cora's agent all use it). */
function ClaudeCodeRow() {
  const [c, setC] = useState<{ how: string; path: string | null } | null>(null);
  useEffect(() => {
    void fetch('/api/claude')
      .then((r) => (r.ok ? r.json() : null))
      .then(setC)
      .catch(() => {});
  }, []);
  if (!c) return null;
  const bad = c.how === 'missing' || c.how === 'shim';
  const hint =
    c.how === 'missing'
      ? "Cora can't find claude.exe: install Claude Code (claude.ai/install), then restart Cora."
      : c.how === 'shim'
        ? "Found only the npm shim (claude.cmd), started through cmd.exe: some characters in a first prompt can't get through. Reinstalling Claude Code fixes it."
        : `Found ${CLAUDE_HOW[c.how] ?? c.how}. Sessions, names, drafts and Cora's agent all run it.`;
  return (
    <Row label="Claude Code" hint={hint}>
      {c.path ? <code className="dim">{c.path}</code> : <span className={bad ? 'ny-err' : 'dim'}>{c.how === 'missing' ? 'Not found' : 'claude.cmd'}</span>}
    </Row>
  );
}
