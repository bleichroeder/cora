import { useEffect, useState } from 'react';
import type { EnvView, Settings, VpnState } from '@cora/shared';
import { ago } from '../lib/format';
import { Choice, Group, Row, Section, Switch, Toggle } from './settingsUi';
import { Icon } from './Icon';
import { setVpnOn, useVpn } from '../state/vpn';
import { openKubePaste, useEnvs } from '../state/envs';
import './kube.css';

type Env = EnvView;
type Label = Env['label'];

const LABELS: Array<[Label, string]> = [
  ['dev', 'Dev'],
  ['staging', 'Staging'],
  ['prod', 'Prod'],
  ['other', 'Other'],
];

async function call(url: string, body?: object): Promise<Env[] | null> {
  try {
    const r = await fetch(url, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined);
    return r.ok ? ((await r.json()) as { environments: Env[] }).environments : null;
  } catch {
    return null;
  }
}

/**
 * Settings › Environments: which of your environments (VPNs) this PC can reach, found from your kubeconfigs and
 * checked every 30 seconds. Every session can ask (Cora's environment tool) and hears when it changes. Read-only:
 * nothing here, or in any session, can change the VPN.
 */
export function EnvironmentsSection({ server, save }: { server?: Settings | null; save?(p: object): Promise<string | null | void> }) {
  const [mine, setEnvs] = useState<Env[] | null>(null);
  // the live list once it has come (a paste or a check redraws it at once); what this page fetched until then
  const live = useEnvs((e) => (e.loaded ? e.environments : null));
  const envs = live ?? mine;
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    let live = true;
    const load = () => void call('/api/environments').then((e) => live && e && setEnvs(e));
    load();
    const t = setInterval(() => (load(), setNow(Date.now())), 10_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, []);
  const update = async (id: string, p: Partial<Pick<Env, 'label' | 'on'>>) => {
    const e = await call(`/api/environments/${encodeURIComponent(id)}`, p);
    if (e) setEnvs(e);
  };
  const checkNow = async () => {
    setBusy(true);
    const e = await call('/api/environments/check', {});
    if (e) setEnvs(e);
    setNow(Date.now());
    setBusy(false);
  };
  const vpn = useVpn((v) => v.s);
  const [vpnErr, setVpnErr] = useState<string | null>(null);
  const shown = (envs ?? []).filter((e) => e.label !== 'local');
  return (
    <Section
      id="environments"
      title="Environments"
      intro="Which of your environments this PC can reach right now, found from your kubeconfigs and checked every 30 seconds. Every Claude session can ask (Cora's environment tool) and is told with its next prompt when it changes. Only you change the VPN: sessions can ask you to."
    >
      <Group label="Clusters">
        {envs == null ? (
          <Row label="Looking for clusters">
            <span className="dim">Checking…</span>
          </Row>
        ) : !shown.length ? (
          <Row label="None found" hint="Cora looks for clusters in the kubeconfig files in ~/.kube.">
            <span className="dim">—</span>
          </Row>
        ) : (
          shown.map((e) => (
            <Row
              key={e.id}
              label={
                <span className="env-name" title={e.id}>
                  <span className={`dl-glyph ${!e.on ? 'idle' : e.reachable ? 'ok' : e.reachable === false ? 'idle' : 'run'}`} />
                  {e.name}
                </span>
              }
              hint={
                <>
                  {e.on ? (e.reachable ? 'Reachable' : e.reachable === false ? 'Not reachable' : 'Checking…') : 'Not checked'}
                  {e.on && e.reachable && e.auth === 'expired' ? <span className="env-exp"> · sign-in expired: it needs a new kubeconfig</span> : e.on && e.reachable && e.auth === 'ok' ? ' · signed in' : ''}
                  {e.fileAt ? ` · kubeconfig from ${ago(e.fileAt, now)} ago` : ''}
                </>
              }
            >
              <button className="btn env-kube" title={e.kubeconfig ? `Paste a new kubeconfig: replaces ${e.kubeconfig}` : 'Paste a kubeconfig for it'} onClick={() => openKubePaste({ envId: e.id })}>
                <Icon name="KeyRound" size={12} /> Update
              </button>
              <Choice value={e.label} onChange={(label) => void update(e.id, { label })} options={LABELS} />
              <span title={e.on ? 'Checked: click to stop checking it' : 'Not checked: click to check it'}>
                <Switch checked={e.on} onChange={(on) => void update(e.id, { on })} />
              </span>
            </Row>
          ))
        )}
        <Row label="Add a cluster" hint="Paste its kubeconfig and name it. Cora writes it to ~/.kube on this PC; sessions are told where the file is, never what is in it.">
          <button className="btn" onClick={() => openKubePaste({ fresh: true })}>
            <Icon name="Plus" size={12} /> Add a kubeconfig
          </button>
        </Row>
        <Row label="Check now" hint="Cora checks every 30 seconds on its own; this also looks for new kubeconfigs.">
          <button className="btn" disabled={busy} onClick={() => void checkNow()}>
            <Icon name="RefreshCw" size={12} /> {busy ? 'Checking…' : 'Check now'}
          </button>
        </Row>
      </Group>
      {/* called, not <VpnGroup />: Section finds its groups by type, so it must get the Group itself */}
      {vpnGroup(vpn, vpnErr, setVpnErr)}
    </Section>
  );
}

/**
 * Your VPN, when OpenVPN Connect is on this PC: Cora's VPN control (the rail's) on or off. Only you switch it; a
 * session can ask (a card on the control), and its commands can't drive OpenVPN.
 */
function vpnGroup(s: VpnState, err: string | null, setErr: (e: string | null) => void) {
  if (!s.available) return null;
  return (
    <Group label="VPN">
      <Toggle
        label="Switch OpenVPN Connect from Cora"
        hint={
          <>
            Your profiles in the network menu (the shield with the nav's icons), one click to connect. Sessions can ask you for one; they never switch it themselves.
            {err ? <span className="env-err">{err}</span> : null}
          </>
        }
        checked={s.on}
        onChange={async (on) => setErr(await setVpnOn(on))}
      />
      {s.on && !s.profiles.length ? (
        <Row label="No profiles" hint="Import one in OpenVPN Connect and it shows here.">
          <span className="env-none">—</span>
        </Row>
      ) : null}
      {s.on
        ? s.profiles.map((p) => {
            const on = p.id === s.connected;
            const envs = [...new Set(p.reaches.map((r) => (r.label === 'other' ? r.name : r.label)))];
            return (
              <Row
                key={p.id}
                label={
                  <span className="env-name" title={p.host}>
                    <span className={`dl-glyph ${on ? (s.phase === 'connected' ? 'ok' : 'run') : 'idle'}`} />
                    {p.name}
                  </span>
                }
                hint={`${on ? `Connected${s.connectedAt ? ` · since ${new Date(s.connectedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}` : p.host}${p.password ? ' · asks for a password' : ''}`}
              >
                {envs.length ? (
                  envs.map((e) => (
                    <span key={e} className="env-chip">
                      {e}
                    </span>
                  ))
                ) : (
                  <span className="env-none" title="Cora learns which environments a profile reaches while it is connected.">
                    Reaches: not learned yet
                  </span>
                )}
              </Row>
            );
          })
        : null}
    </Group>
  );
}

/**
 * Settings › GitLab: which GitLab (pipelines and merge requests are read from it), your to-dos into the Inbox,
 * and what happens when an issue is assigned to you. All through the glab CLI; Cora never changes anything there.
 */
export function GitlabSection({ server, save }: { server?: Settings | null; save(p: object): Promise<string | null | void> }) {
  return (
    <Section id="gitlab" title="GitLab" intro="Pipelines, merge requests, your to-dos and issues, read with the glab CLI (it must be signed in: glab auth login). Cora never changes anything in GitLab.">
      {server ? <GitlabRows server={server} save={save} /> : null}
    </Section>
  );
}

/** GitLab as Cora reaches it (glab signed in, as whom; or why not). */
export type GitlabStatus = { state: 'connected' | 'signed-out' | 'no-glab' | 'offline' | 'error'; host: string; user?: string; name?: string; error?: string };
export const fetchGitlabStatus = (force = false): Promise<GitlabStatus | null> =>
  fetch(`/api/gitlab/status${force ? '?force=1' : ''}`)
    .then((r) => (r.ok ? (r.json() as Promise<GitlabStatus>) : null))
    .catch(() => null);

/** GitLab's rows: its site, your to-dos, an issue assigned to you. */
function GitlabRows({ server, save }: { server: Settings; save(p: object): Promise<string | null | void> }) {
  const [host, setHost] = useState(server.gitlab?.host ?? 'gitlab.com');
  const [err, setErr] = useState<string | null>(null);
  // who glab is signed in as there (asked again after the site changes, or on Check again)
  const [st, setSt] = useState<GitlabStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const check = async (force = false) => {
    setChecking(true);
    const s = await fetchGitlabStatus(force);
    setSt(s);
    setChecking(false);
  };
  useEffect(() => void check(), []);
  const saveHost = async () => {
    const h = host.trim().toLowerCase();
    if (!h || h === server.gitlab?.host) return;
    setErr(null);
    const e = await save({ gitlab: { host: h } }).catch((x: Error) => x.message);
    if (e) setErr(`Couldn't save it: ${e}`);
    else void check(true);
  };
  return (
    <>
      <Row
        label={
          <span className="env-name">
            <span className={`dl-glyph ${st?.state === 'connected' ? 'ok' : st ? 'idle' : 'run'}`} />
            Connection
          </span>
        }
        hint={
          !st
            ? 'Checking…'
            : st.state === 'connected'
              ? `Signed in to ${st.host}${st.user ? ` as @${st.user}` : ''} (glab).`
              : st.state === 'signed-out'
                ? `glab isn't signed in to ${st.host}: run glab auth login${st.host === 'gitlab.com' ? '' : ` --hostname ${st.host}`} in a terminal, then Check again.`
                : st.state === 'no-glab'
                  ? "GitLab is read with the glab CLI, and it isn't installed (or isn't on the PATH)."
                  : st.state === 'offline'
                    ? `${st.host} is out of reach (the VPN?).`
                    : (st.error ?? 'glab failed')
        }
      >
        <span className="dim">{st?.state === 'connected' ? 'connected' : st ? 'not connected' : '…'}</span>
        <button className="btn" disabled={checking} onClick={() => void check(true)}>
          <Icon name="RefreshCw" size={12} /> {checking ? 'Checking…' : 'Check again'}
        </button>
      </Row>
      <Row label="Site" hint="Where pipelines, merge requests and issues are read from. glab must be signed in to it (glab auth login).">
        <input className="set-input code" style={{ width: 220 }} value={host} spellCheck={false} placeholder="gitlab.com" onChange={(e) => setHost(e.target.value)} onBlur={() => void saveHost()} onKeyDown={(e) => e.key === 'Enter' && void saveHost()} />
      </Row>
      <Toggle
        label="Your GitLab to-dos"
        hint="MRs and issues assigned to you, review requests, mentions, approvals needed: into the Inbox and to Cora, and to your phone while you're away (Cora's bot, Tickets assigned to me). Read from your GitLab To-Do list every minute; Cora never marks one done."
        checked={server.gitlab?.todos !== false}
        onChange={(on) => void save({ gitlab: { todos: on } })}
      />
      <Row
        label="When an issue is assigned to you"
        hint={
          (server.gitlab?.start ?? 'offer') === 'tell'
            ? 'It comes into the Inbox (with your to-dos on); start it from there.'
            : (server.gitlab?.start ?? 'offer') === 'offer'
              ? 'A card offers to start it in your checkout of its project (pick another folder if you like). Needs Cora on.'
              : 'It starts by itself in your checkout of its project, in plan mode: it sums the issue up and diagnoses it, then waits for you. At most 2 at a time; beyond that, or with no checkout, it offers instead. Needs Cora on.'
        }
      >
        <Choice value={server.gitlab?.start ?? 'offer'} onChange={(v) => void save({ gitlab: { start: v } })} options={[['tell', 'Just tell me'], ['offer', 'Offer to start it'], ['auto', 'Start it on its own']]} />
      </Row>
      {err ? <div className="ny-err">{err}</div> : null}
    </>
  );
}
