import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KubeAsk, VpnProfile, VpnRequest, VpnState } from '@cora/shared';
import { answerVpn, switchVpn, useNetMenu, useVpn } from '../state/vpn';
import { declineKubeAsk, openKubePaste, useEnvs } from '../state/envs';
import { useBrain } from '../state/store';
import { sessionColor, sessionName } from '../lib/format';
import { openSettings } from './SettingsModal';
import { Icon } from './Icon';
import './popovers.css';
import './vpn.css';
import './kube.css';

const time = (t: number) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** Other sessions working right now: a switch cuts off what they're doing on the VPN that's up. */
function useWorking(except?: string): string[] {
  const sessions = useBrain((s) => s.sessions);
  return Object.values(sessions)
    .filter((s) => s.id !== except && (s.state === 'working' || s.state === 'thinking'))
    .map((s) => sessionName(s));
}

const NO_VPN: Pick<VpnState, 'requests' | 'profiles'> = { requests: [], profiles: [] };

/**
 * The network control, with the nav's other icons: the VPN that's up (OpenVPN Connect, when Cora's VPN control is on)
 * and your clusters. A dot says its state: connected, switching, or a session asking for something. Click: the
 * network menu. Only you switch the VPN or give Cora a kubeconfig: sessions ask.
 */
export function NetControl({ className, size = 15, name = false }: { className: string; size?: number; /** the connected VPN's name beside the icon */ name?: boolean }) {
  const s = useVpn((v) => v.s);
  const open = useNetMenu((m) => m.open);
  const clusters = useEnvs((e) => e.environments).filter((e) => e.label !== 'local');
  const kube = useEnvs((e) => e.asks.length);
  const vpn = s.available && s.on;
  if (!vpn && !clusters.length && !kube) return null;
  const connected = vpn ? s.profiles.find((p) => p.id === s.connected) : undefined;
  const to = s.switching ? s.profiles.find((p) => p.id === s.switching!.to) : undefined;
  const asks = (vpn ? s.requests.length : 0) + kube;
  const expired = clusters.filter((e) => e.on && e.reachable && e.auth === 'expired');
  const label = !vpn ? '' : s.switching ? (s.switching.to ? `→ ${to?.name ?? '…'}` : 'Disconnecting…') : s.phase === 'waiting' ? 'Waiting for you' : connected ? connected.name : s.phase === 'connecting' ? 'Connecting…' : 'No VPN';
  const pip = asks ? 'ask' : vpn && (s.switching || s.phase === 'connecting') ? 'run' : (vpn && (s.phase === 'waiting' || s.phase === 'failed' || s.error)) || expired.length ? 'warn' : connected ? 'ok' : '';
  const title = asks
    ? `${asks} session${asks === 1 ? ' asks' : 's ask'} you for something on the network`
    : [vpn ? `VPN: ${label}` : '', expired.length ? `${expired.map((e) => e.name).join(', ')}: sign-in expired` : '', 'Network'].filter(Boolean).join(' · ');
  return (
    <button data-net-btn className={`${className} rf-net${open ? ' on' : ''}`} title={title} aria-label={`Network${label ? `: ${label}` : ''}`} aria-expanded={open} onClick={() => useNetMenu.setState({ open: !open })}>
      <Icon name={connected ? 'ShieldCheck' : vpn ? 'Shield' : 'Network'} size={size} />
      {name && connected && !s.switching ? <span className="rf-net-n">{connected.name}</span> : null}
      {pip ? <span className={`rf-pip ${pip}`} /> : null}
    </button>
  );
}

/** The network menu: one for the app (the control's, and a request's card opens it too). Anchored to the control when it is on screen. */
export function NetMenu() {
  const open = useNetMenu((m) => m.open);
  return open ? <NetMenuBox onClose={() => useNetMenu.setState({ open: false })} /> : null;
}

function NetMenuBox({ onClose }: { onClose(): void }) {
  const full = useVpn((v) => v.s);
  const vpn = full.available && full.on;
  const s = vpn ? full : { ...full, ...NO_VPN };
  const clusters = useEnvs((e) => e.environments).filter((e) => e.label !== 'local');
  const kubeAsks = useEnvs((e) => e.asks);
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; bottom: number }>({ left: 8, bottom: 52 });
  const [err, setErr] = useState<string | null>(null);
  const anchor = () => [...document.querySelectorAll<HTMLElement>('[data-net-btn]')].find((b) => b.getClientRects().length) ?? null;
  useLayoutEffect(() => {
    const r = anchor()?.getBoundingClientRect();
    const w = Math.min(336, window.innerWidth - 16);
    if (r) setAt({ left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)), bottom: Math.max(8, window.innerHeight - r.top + 6) });
    else setAt({ left: Math.max(8, (window.innerWidth - w) / 2), bottom: 72 });
  }, []);
  useEffect(() => {
    const down = (e: MouseEvent) => !box.current?.contains(e.target as Node) && !(e.target as Element).closest?.('[data-net-btn], .toasts') && onClose();
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('mousedown', down);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('mousedown', down);
      window.removeEventListener('keydown', key);
    };
  }, [onClose]);
  const working = useWorking();
  const connected = s.profiles.find((p) => p.id === s.connected);
  const go = async (to: string | null) => setErr(await switchVpn(to));
  const busy = !!s.switching;
  const up = clusters.filter((e) => e.on && e.reachable).length;
  const paste = (p: Parameters<typeof openKubePaste>[0]) => (onClose(), openKubePaste(p));
  return (
    <div className="session-menu vpn-menu" ref={box} role="dialog" aria-label="Network" style={{ position: 'fixed', left: at.left, bottom: at.bottom }}>
      <div className="sm-h">
        <span className="vpn-tile">
          <Icon name={connected ? 'ShieldCheck' : vpn ? 'Shield' : 'Network'} size={15} />
        </span>
        <span className="sm-t">
          <b>{!vpn ? 'Network' : busy ? 'Switching…' : connected ? connected.name : s.phase === 'connecting' ? 'Connecting…' : 'Not connected'}</b>
          <span>
            {!vpn
              ? `${up} of ${clusters.length} cluster${clusters.length === 1 ? '' : 's'} reachable`
              : busy
                ? 'OpenVPN Connect'
                : connected
                  ? `OpenVPN Connect · since ${s.connectedAt ? time(s.connectedAt) : '?'}`
                  : s.phase === 'waiting'
                    ? 'OpenVPN Connect is waiting for you'
                    : 'OpenVPN Connect'}
          </span>
        </span>
      </div>
      {(vpn && s.error) || err ? (
        <div className="vpn-err">
          <Icon name="TriangleAlert" size={12} />
          <span>{err ?? s.error}</span>
        </div>
      ) : null}
      {s.requests.length || kubeAsks.length ? (
        <>
          <div className="sm-gl">Asked for</div>
          {s.requests.map((r) => (
            <VpnAsk key={r.id} r={r} s={s} onErr={setErr} />
          ))}
          {kubeAsks.map((a) => (
            <KubeAskCard key={a.id} a={a} onPaste={() => paste({ askId: a.id })} onErr={setErr} />
          ))}
        </>
      ) : null}
      {vpn ? (
        <>
          <div className="sm-gl">VPN</div>
          {s.profiles.map((p) => (
            <ProfileRow key={p.id} p={p} s={s} disabled={busy} onPick={() => void go(p.id)} />
          ))}
          {connected || s.phase === 'connecting' ? (
            <button className="sm-row" disabled={busy} onClick={() => void go(null)}>
              <Icon name="Unplug" size={14} /> Disconnect
            </button>
          ) : null}
          {working.length ? (
            <div className="vpn-note" title={working.join(', ')}>
              <Icon name="Info" size={12} />
              <span>
                {working.length === 1 ? `${working[0]} is working` : `${working.length} sessions are working`}: a switch cuts off whatever it{working.length === 1 ? ' is' : "'s"} doing on this VPN.
              </span>
            </div>
          ) : null}
        </>
      ) : null}
      <div className="sm-gl">Clusters</div>
      {clusters.map((e) => {
        const st = !e.on ? 'Not checked' : e.reachable === false ? 'Not reachable' : e.reachable == null ? 'Checking…' : e.auth === 'expired' ? 'Sign-in expired' : e.auth === 'ok' ? 'Signed in' : 'Reachable';
        return (
          <button key={e.id} className="sm-row vpn-p net-c" title={`${e.id}${e.kubeconfig ? ` · ${e.kubeconfig}` : ''}. Click to give Cora a new kubeconfig for it.`} onClick={() => paste({ envId: e.id })}>
            <span className={`dl-glyph ${!e.on || e.reachable === false ? 'idle' : e.reachable == null ? 'run' : e.auth === 'expired' ? 'bad' : 'ok'}`} />
            <span className="vpn-pn">{e.name}</span>
            {e.label !== 'other' ? <span className="vpn-env">{e.label}</span> : null}
            <span className={`net-st${e.on && e.reachable && e.auth === 'expired' ? ' bad' : ''}`}>{st}</span>
          </button>
        );
      })}
      <button className="sm-row" onClick={() => paste({ fresh: true })}>
        <Icon name="Plus" size={14} /> Add a cluster's kubeconfig
      </button>
      <div className="sm-sep" />
      <button className="sm-row" onClick={() => (onClose(), openSettings('environments'))}>
        <Icon name="Settings2" size={14} /> Environments and VPN settings
      </button>
    </div>
  );
}

/** A session's request for a kubeconfig: what for and why, your Paste or Not now. */
function KubeAskCard({ a, onPaste, onErr }: { a: KubeAsk; onPaste(): void; onErr(e: string | null): void }) {
  const session = useBrain((st) => st.sessions[a.sessionId]);
  return (
    <div className="vpn-ask">
      <div className="vpn-ask-h">
        <span className="dl-tile" style={{ ['--sc' as any]: session ? sessionColor(session) : '#475569' }}>
          {(a.session.match(/[A-Za-z0-9]/)?.[0] ?? '·').toUpperCase()}
        </span>
        <span>
          <b>{a.session}</b> asks for a kubeconfig for <b>{a.cluster}</b>
        </span>
        <span className="vpn-when">{time(a.at)}</span>
      </div>
      <div className="vpn-why">{a.why}</div>
      <div className="vpn-btns">
        <button className="btn ghost" onClick={async () => onErr(await declineKubeAsk(a.id))}>
          Not now
        </button>
        <button className="btn allow" onClick={onPaste}>
          <Icon name="ClipboardPaste" size={12} /> Paste it
        </button>
      </div>
    </div>
  );
}

function ProfileRow({ p, s, disabled, onPick }: { p: VpnProfile; s: VpnState; disabled: boolean; onPick(): void }) {
  const on = p.id === s.connected;
  const going = s.switching?.to === p.id;
  const envs = [...new Set(p.reaches.map((r) => (r.label === 'other' ? r.name : r.label)))];
  return (
    <button className={`sm-row vpn-p${on ? ' cur' : ''}`} disabled={disabled || on} title={on ? 'Connected' : `Connect ${p.name}${s.connected ? ' (disconnects the one that is up)' : ''}${p.password ? '. OpenVPN Connect may ask for its password.' : ''}`} onClick={onPick}>
      <span className={`dl-glyph ${going ? 'run' : on ? (s.phase === 'connected' ? 'ok' : 'run') : 'idle'}`} />
      <span className="vpn-pn">{p.name}</span>
      {envs.map((e) => (
        <span key={e} className="vpn-env">
          {e}
        </span>
      ))}
      {p.password ? <Icon name="KeyRound" size={11} className="vpn-key" /> : null}
      <span className="vpn-act">{on ? 'Connected' : going ? 'Connecting…' : 'Connect'}</span>
    </button>
  );
}

/** A session's request: what it wants and why, who'd be cut off, your Switch or Not now. */
function VpnAsk({ r, s, onErr }: { r: VpnRequest; s: VpnState; onErr(e: string | null): void }) {
  const session = useBrain((st) => st.sessions[r.sessionId]);
  const [pick, setPick] = useState<string>(r.profileId ?? '');
  const working = useWorking(r.sessionId);
  const target = s.profiles.find((p) => p.id === (r.profileId ?? pick));
  const busy = !!s.switching;
  return (
    <div className="vpn-ask">
      <div className="vpn-ask-h">
        <span className="dl-tile" style={{ ['--sc' as any]: session ? sessionColor(session) : '#475569' }}>
          {(r.session.match(/[A-Za-z0-9]/)?.[0] ?? '·').toUpperCase()}
        </span>
        <span>
          <b>{r.session}</b> asks for{' '}
          {r.profileId ? (
            <b>{target?.name ?? r.asked}</b>
          ) : (
            <select value={pick} onChange={(e) => setPick(e.target.value)} title={`It asked for "${r.asked}"`}>
              <option value="">“{r.asked}”: which one?</option>
              {s.profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
        </span>
        <span className="vpn-when">{time(r.at)}</span>
      </div>
      <div className="vpn-why">{r.why}</div>
      {working.length ? <div className="vpn-cut">Cuts off {working.length === 1 ? working[0] : `${working.length} working sessions (${working.join(', ')})`}</div> : null}
      <div className="vpn-btns">
        <button className="btn ghost" onClick={async () => onErr(await answerVpn(r.id, false))}>
          Not now
        </button>
        <button className="btn allow" disabled={busy || !target} onClick={async () => onErr(await answerVpn(r.id, true, r.profileId ? undefined : pick))}>
          <Icon name="ArrowRightLeft" size={12} /> Switch
        </button>
      </div>
    </div>
  );
}
