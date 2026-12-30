import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { EnvAuth, EnvsMsg, KubeAsk } from '@cora/shared';
import { writeFileAtomic } from './fsx';

/**
 * Which of the user's environments this PC can reach right now (their VPNs: usually one at a time). Found from their
 * kubeconfig files (each cluster's server), checked by a plain request to the cluster's `/ping` every 30 seconds.
 * Read-only: it looks, it never changes the network. Sessions hear about it through Cora's `environment` tool and a
 * line with their next prompt when it changes.
 */

export type EnvLabel = 'dev' | 'staging' | 'prod' | 'local' | 'other';
export const ENV_LABELS: readonly EnvLabel[] = ['dev', 'staging', 'prod', 'local', 'other'];

export type Environment = {
  /** the cluster's host (stable id) */
  id: string;
  name: string;
  label: EnvLabel;
  /** what's checked: the cluster's /ping */
  url: string;
  /** the cluster's API address, as its kubeconfig has it (a Rancher one: the proxy's path to the cluster) */
  server?: string;
  /** a kubeconfig that reaches it (for kubectl: KUBECONFIG=<it>) */
  kubeconfig?: string;
  context?: string;
  /** checked or not */
  on: boolean;
};

export type EnvState = Environment & { reachable: boolean | null; checkedAt?: number; ms?: number; /** its kubeconfig's token is still taken */ auth?: EnvAuth; authAt?: number; /** when its kubeconfig last changed */ fileAt?: number };

/** what the user changed (labels, names, off), kept by id */
type Saved = Record<string, Partial<Pick<Environment, 'label' | 'name' | 'on'>>>;

export const CHECK_MS = 30_000;

/**
 * A sensible label from the cluster's names (the user can change it, and Cora keeps theirs). Prod is guessed before
 * dev, and dev only as a whole word ("prod-devices" is prod): a wrong "dev" misleads whoever acts on it (audit S14).
 */
export function guessLabel(...names: string[]): EnvLabel {
  const t = names.join(' ').toLowerCase();
  const words = t.split(/[^a-z0-9]+/);
  if (/staging|stage|stg/.test(t)) return 'staging';
  if (/prod|live/.test(t)) return 'prod';
  if (words.some((w) => w === 'dev' || w === 'develop' || w === 'development')) return 'dev';
  if (/localhost|127\.0\.0\.1|rancher-desktop|kind-|docker-desktop/.test(t)) return 'local';
  return 'other';
}

const unq = (s: string) => s.trim().replace(/^(["'])(.*)\1$/, '$2');
const indent = (l: string) => l.length - l.trimStart().length;

/** A kubeconfig's top-level list (clusters:, contexts:) as its items' lines (the plain YAML kubectl writes). */
function listItems(lines: string[], key: string): Array<{ lines: string[]; at: number }> {
  const start = lines.findIndex((l) => new RegExp(`^${key}:\\s*$`).test(l));
  if (start < 0) return [];
  const out: Array<{ lines: string[]; at: number }> = [];
  let dash = -1;
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i];
    if (!l.trim() || l.trimStart().startsWith('#')) continue;
    if (/^\S/.test(l) && !l.startsWith('-')) break;
    const isDash = /^\s*-(\s|$)/.test(l);
    if (isDash && (dash < 0 || indent(l) === dash)) {
      dash = indent(l);
      // "- name: x" → "  name: x": the item's first key at the item's own indent
      out.push({ lines: [l.replace(/-(\s|$)/, ' $1')], at: dash + 2 });
    } else if (out.length) out[out.length - 1].lines.push(l);
  }
  return out;
}
const field = (item: { lines: string[]; at: number }, key: string, anyDepth = false) => {
  for (const l of item.lines) {
    const m = new RegExp(`^\\s*${key}:\\s*(\\S.*)$`).exec(l);
    if (m && (anyDepth || indent(l) === item.at)) return unq(m[1]);
  }
  return undefined;
};

/**
 * The clusters in a kubeconfig's text: each server with the context that uses it (the current one when it does, else
 * the first). A file can hold several clusters; each is reached through its own context, never just the file's
 * current one (which could be another cluster: audit S14).
 */
export function clustersIn(yaml: string): Array<{ server: string; context?: string }> {
  const lines = yaml.split(/\r?\n/);
  const current = /^current-context:\s*(.+)$/m.exec(yaml)?.[1];
  const cur = current ? unq(current) : undefined;
  const clusters = listItems(lines, 'clusters').map((c) => ({ name: field(c, 'name'), server: field(c, 'server', true) }));
  const contexts = listItems(lines, 'contexts').map((c) => ({ name: field(c, 'name'), cluster: field(c, 'cluster', true) }));
  const found = clusters.filter((c): c is { name: string | undefined; server: string } => !!c.server);
  if (!found.length) {
    // not the usual shape: every server, with the current context (as before)
    return [...yaml.matchAll(/^\s*server:\s*["']?([^"'\s]+)["']?/gm)].map((m) => ({ server: m[1], ...(cur ? { context: cur } : {}) }));
  }
  return found.map((c) => {
    const uses = contexts.filter((x) => x.cluster && x.cluster === c.name && x.name);
    const context = uses.find((x) => x.name === cur)?.name ?? uses[0]?.name ?? (found.length === 1 ? cur : undefined);
    return { server: c.server, ...(context ? { context } : {}) };
  });
}

/** Environments from the kubeconfig files in a folder (backups and local clusters left out; one per host). */
export function detect(kubeDir: string): Environment[] {
  if (!existsSync(kubeDir)) return [];
  const out = new Map<string, Environment>();
  const files = readdirSync(kubeDir).filter((f) => !/\.bak|~$|\.lock$/i.test(f) && f !== 'cache' && f !== 'http-cache');
  // named kubeconfigs first (orion-dev.yaml says more than config), then the most recently updated (an old file
  // for the same cluster is usually superseded)
  const mtime = (f: string) => {
    try {
      return statSync(join(kubeDir, f)).mtimeMs;
    } catch {
      return 0;
    }
  };
  for (const f of files.sort((a, b) => Number(a === 'config') - Number(b === 'config') || mtime(b) - mtime(a))) {
    let text: string;
    try {
      text = readFileSync(join(kubeDir, f), 'utf8');
    } catch {
      continue;
    }
    if (!/apiVersion|clusters:/.test(text)) continue;
    for (const c of clustersIn(text)) {
      let u: URL;
      try {
        u = new URL(c.server);
      } catch {
        continue;
      }
      if (/^(localhost|127\.|0\.0\.0\.0|host\.docker\.internal)/.test(u.hostname)) continue;
      if (out.has(u.hostname)) continue;
      const name = basename(f).replace(/\.(ya?ml|conf|config)$/i, '');
      out.set(u.hostname, { id: u.hostname, name: name === 'config' ? u.hostname.split('.')[1] ?? u.hostname : name, label: guessLabel(name, u.hostname), url: `${u.protocol}//${u.host}/ping`, server: c.server, kubeconfig: join(kubeDir, f), context: c.context, on: true });
    }
  }
  return [...out.values()];
}

/** One line for a session: what's reachable now. */
export function envLine(states: EnvState[]): string {
  const on = states.filter((s) => s.on).sort((a, b) => ENV_LABELS.indexOf(a.label) - ENV_LABELS.indexOf(b.label) || a.name.localeCompare(b.name));
  if (!on.length) return 'No environments are configured in Cora.';
  const up = on.filter((s) => s.reachable);
  const down = on.filter((s) => s.reachable === false);
  const name = (s: EnvState) => `${s.label}${s.label === s.name ? '' : ` (${s.name})`}`;
  if (!up.length) return `No environment is reachable right now (${down.map(name).join(', ')} all down): the VPN is probably off.`;
  return `Reachable now: ${up.map(name).join(', ')}.${down.length ? ` Not reachable: ${down.map(name).join(', ')}.` : ''}`;
}

/** What changed, for a session that last heard `before` (null: nothing yet). */
export const signature = (states: EnvState[]) =>
  states
    .filter((s) => s.on && s.reachable)
    .map((s) => s.id)
    .sort()
    .join(',');

type Probe = (url: string) => Promise<boolean>;

/** Reachable: any answer (or a TLS error, which still means we got there); not: timeouts, refused, no such host. */
export const httpProbe: Probe = async (url) => {
  try {
    await fetch(url, { signal: AbortSignal.timeout(3000), redirect: 'manual' });
    return true;
  } catch (e) {
    const c = (e as { cause?: { code?: string } }).cause?.code ?? '';
    return /CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ERR_TLS|DEPTH_ZERO/.test(c);
  }
};

type AuthProbe = (server: string, token: string) => Promise<EnvAuth>;

/**
 * Is the kubeconfig's token still taken? Asked of the cluster itself (its /version, which every signed-in user may
 * read): 401 is a token it no longer takes. Anything else we can't tell from (no answer, a certificate this PC
 * doesn't trust) is unknown, never "expired".
 */
export const httpAuth: AuthProbe = async (server, token) => {
  try {
    const r = await fetch(`${server.replace(/\/+$/, '')}/version`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(4000), redirect: 'manual' });
    return r.status === 401 ? 'expired' : r.ok ? 'ok' : 'unknown';
  } catch {
    return 'unknown';
  }
};

/** A kubeconfig's bearer token (the first user's). None: it signs in another way (a certificate, a plugin). */
export const tokenIn = (yaml: string): string | undefined => {
  const m = /^\s*token:\s*(\S.*)$/m.exec(yaml);
  return m ? unq(m[1]) : undefined;
};

export const MAX_KUBECONFIG = 200_000;
export const AUTH_MS = 10 * 60_000;
export const ASK_WAIT_MS = 10 * 60_000;

/** A pasted kubeconfig's clusters, by host. Null: not a kubeconfig. */
export function readKubeconfig(text: string): Array<{ host: string; server: string; context?: string }> | null {
  if (typeof text !== 'string' || text.length > MAX_KUBECONFIG || !/^\s*clusters:\s*$/m.test(text)) return null;
  const out: Array<{ host: string; server: string; context?: string }> = [];
  for (const c of clustersIn(text)) {
    try {
      out.push({ ...c, host: new URL(c.server).hostname });
    } catch {
      /* not an address */
    }
  }
  return out.length ? out : null;
}

/** A name as a file's: letters, digits, dots and dashes. Empty: no usable name. */
export const fileName = (name: string) => {
  const n = name.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 40);
  return /^(con|prn|aux|nul|com\d|lpt\d|config)$/.test(n) ? '' : n;
};

export type KubeOutcome = { kind: 'updated' | 'declined' | 'waiting'; text: string };
type Held = { ask: KubeAsk; waiter: ((o: KubeOutcome) => void) | null };

export class Environments {
  private envs: Environment[] = [];
  private states = new Map<string, EnvState>();
  private timer: NodeJS.Timeout | null = null;
  private saved: Saved = {};
  private checking: Promise<void> | null = null;
  private auths = new Map<string, { auth: EnvAuth; at: number; fileAt: number }>();
  private held = new Map<string, Held>();
  private shown = '';

  constructor(
    private o: {
      kubeDir: string;
      file?: string;
      probe?: Probe;
      /** is a token still taken (left out with a probe of your own: nothing is asked) */
      auth?: AuthProbe;
      onChange?: (states: EnvState[]) => void;
      /** what a dashboard shows changed: the clusters, or the sessions asking for a kubeconfig */
      onState?: (m: EnvsMsg) => void;
      /** a session's request was answered after its call stopped waiting: tell it */
      tell?: (sessionId: string, text: string) => void;
      /** a session's name, for its request's card */
      sessionName?: (sessionId: string) => string | undefined;
      now?: () => number;
      askWaitMs?: number;
    },
  ) {
    try {
      if (o.file && existsSync(o.file)) this.saved = JSON.parse(readFileSync(o.file, 'utf8')) as Saved;
    } catch {
      /* start afresh */
    }
    this.refresh();
  }

  private now = () => this.o.now?.() ?? Date.now();

  /** Find the environments again (kubeconfigs change), with the user's changes on top. */
  refresh(): void {
    this.envs = detect(this.o.kubeDir).map((e) => ({ ...e, ...this.saved[e.id] }));
  }

  list(): EnvState[] {
    return this.envs.map((e) => {
      const a = this.auths.get(e.id);
      const fileAt = this.mtime(e.kubeconfig);
      // a sign-in read from an older file says nothing about the one there now
      return { ...e, reachable: null, ...this.states.get(e.id), ...e, ...(a && a.fileAt === fileAt ? { auth: a.auth, authAt: a.at } : {}), ...(fileAt ? { fileAt } : {}) };
    });
  }

  private mtime(file?: string): number {
    try {
      return file ? Math.round(statSync(file).mtimeMs) : 0;
    } catch {
      return 0;
    }
  }

  /** What the dashboards show: the clusters (no file's text, ever) and who is asking for a kubeconfig. */
  snapshot(): EnvsMsg {
    return { t: 'envs', environments: this.list().map(({ server: _s, ...e }) => e), asks: [...this.held.values()].map((h) => h.ask) };
  }

  /** Tell the dashboards, when what they show changed. */
  private show(): void {
    const m = this.snapshot();
    const sig = JSON.stringify([m.environments.map((e) => [e.id, e.name, e.label, e.on, e.reachable, e.auth, e.fileAt, e.kubeconfig]), m.asks.map((a) => a.id)]);
    if (sig === this.shown) return;
    this.shown = sig;
    this.o.onState?.(m);
  }

  /** Ask each reachable cluster whether its kubeconfig's token is still taken (every 10 minutes, and for a new file). */
  private async checkAuth(): Promise<void> {
    const ask = this.o.auth ?? (this.o.probe ? null : httpAuth);
    if (!ask) return;
    await Promise.all(
      this.envs.map(async (e) => {
        if (!e.on || !e.kubeconfig || !e.server || !this.states.get(e.id)?.reachable) return;
        const fileAt = this.mtime(e.kubeconfig);
        const was = this.auths.get(e.id);
        if (was && was.fileAt === fileAt && this.now() - was.at < AUTH_MS) return;
        let token: string | undefined;
        try {
          token = tokenIn(readFileSync(e.kubeconfig, 'utf8'));
        } catch {
          /* gone */
        }
        const auth = token ? await ask(e.server, token).catch(() => 'unknown' as const) : 'unknown';
        this.auths.set(e.id, { auth, at: this.now(), fileAt });
      }),
    );
  }

  /** Check every environment that's on (at most one check at a time). */
  check(): Promise<void> {
    if (this.checking) return this.checking;
    const before = signature(this.list());
    this.checking = (async () => {
      const probe = this.o.probe ?? httpProbe;
      await Promise.all(
        this.envs
          .filter((e) => e.on)
          .map(async (e) => {
            const t0 = this.now();
            const reachable = await probe(e.url).catch(() => false);
            this.states.set(e.id, { ...e, reachable, checkedAt: this.now(), ms: this.now() - t0 });
          }),
      );
      await this.checkAuth();
    })().finally(() => (this.checking = null));
    return this.checking.then(() => {
      if (signature(this.list()) !== before) this.o.onChange?.(this.list());
      this.show();
    });
  }

  /** What's reachable, checked again when the last check is older than `maxAge`. */
  async current(maxAge = 10_000): Promise<EnvState[]> {
    const oldest = Math.min(...this.list().filter((s) => s.on).map((s) => s.checkedAt ?? 0), this.now());
    if (this.now() - oldest > maxAge) await this.check();
    return this.list();
  }

  start(): void {
    this.stop();
    void this.check();
    this.timer = setInterval(() => {
      this.refresh();
      void this.check();
    }, CHECK_MS);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /**
   * What each session last heard about the network. Only a session that asked (the environment or
   * vpn_request tools) hears of it again, when it changes: the rest never use it, and it would only cost them context.
   */
  private heardBy = new Map<string, string>();
  heard(sessionId: string): void {
    this.heardBy.set(sessionId, signature(this.list()));
  }
  /** For a session that asked before: what's reachable now, once, when that changed since it last heard. */
  news(sessionId: string): EnvState[] | null {
    const was = this.heardBy.get(sessionId);
    if (was == null) return null;
    const states = this.list().filter((s) => s.on);
    if (!states.length || states.every((s) => s.reachable == null)) return null;
    const sig = signature(states);
    if (sig === was) return null;
    this.heardBy.set(sessionId, sig);
    return states;
  }

  /** Labels to keep as the user's own, where they haven't set one (an older Cora's guesses, kept once). */
  keepLabels(label: (e: Environment) => EnvLabel | null): void {
    for (const e of this.envs) {
      const l = this.saved[e.id]?.label ? null : label(e);
      if (l && l !== e.label) this.update(e.id, { label: l });
    }
  }

  /** The user's change to one (its label, name, or whether it's checked). */
  update(id: string, p: Partial<Pick<Environment, 'label' | 'name' | 'on'>>): boolean {
    if (!this.envs.some((e) => e.id === id)) return false;
    if (p.label !== undefined && !ENV_LABELS.includes(p.label)) return false;
    if (p.name !== undefined && (typeof p.name !== 'string' || !p.name.trim() || p.name.length > 40)) return false;
    this.saved[id] = { ...this.saved[id], ...p, ...(p.name ? { name: p.name.trim() } : {}) };
    try {
      if (this.o.file) writeFileAtomic(this.o.file, JSON.stringify(this.saved, null, 2));
    } catch {
      /* kept for this run */
    }
    this.refresh();
    void this.check();
    this.show();
    return true;
  }

  /**
   * The user's kubeconfig for a cluster, pasted into Cora: written to ~/.kube as it is. For a cluster Cora knows, in
   * place of its file (a file that holds other clusters too is left alone, and this one gets a file of its own); a
   * cluster it doesn't know is a new file under the name given. `id`: the cluster it is meant for, refused when the
   * text is another cluster's. Sessions asking for that cluster hear it is there. The text is never kept or shown.
   */
  setKubeconfig(text: string, p: { id?: string; name?: string; askId?: string } = {}): { ok: true; id: string } | { ok: false; error: string } {
    const found = readKubeconfig(text);
    if (!found) return { ok: false, error: "That isn't a kubeconfig: it has no cluster with a server address." };
    this.refresh();
    const hosts = found.map((c) => c.host);
    if (p.id && !hosts.includes(p.id)) return { ok: false, error: `That kubeconfig is for ${hosts.join(', ')}, not ${this.envs.find((e) => e.id === p.id)?.name ?? p.id}. Pick that cluster, or add it as a new one.` };
    const id = p.id ?? hosts.find((h) => this.envs.some((e) => e.id === h)) ?? hosts[0];
    const env = this.envs.find((e) => e.id === id);
    const given = p.name?.trim();
    if (given !== undefined && (!given || given.length > 40)) return { ok: false, error: 'A name of up to 40 characters.' };
    let file: string | null = null;
    if (env?.kubeconfig && found.length === 1) {
      try {
        if ((readKubeconfig(readFileSync(env.kubeconfig, 'utf8'))?.length ?? 0) <= 1) file = env.kubeconfig;
      } catch {
        /* gone: a new file */
      }
    }
    if (!file) {
      const labels = id.split('.');
      const base = fileName(given ?? env?.name ?? (labels[0] === 'rancher' && labels[1] ? labels[1] : labels[0]));
      if (!base) return { ok: false, error: 'Give it a name: letters, digits and dashes.' };
      file = join(this.o.kubeDir, `${base}.yaml`);
      if (existsSync(file)) {
        let theirs: string[] = [];
        try {
          theirs = (readKubeconfig(readFileSync(file, 'utf8')) ?? []).map((c) => c.host);
        } catch {
          /* unreadable: not ours to replace */
        }
        if (theirs.length !== 1 || theirs[0] !== id) return { ok: false, error: `${base}.yaml is another cluster's kubeconfig. Choose another name.` };
      }
    }
    try {
      mkdirSync(this.o.kubeDir, { recursive: true });
      writeFileAtomic(file, text.endsWith('\n') ? text : `${text}\n`);
    } catch (e) {
      return { ok: false, error: `Couldn't write ${basename(file)}: ${(e as Error).message}` };
    }
    this.auths.delete(id);
    this.refresh();
    if (given && given !== this.envs.find((e) => e.id === id)?.name) this.update(id, { name: given });
    const now = this.envs.find((e) => e.id === id);
    for (const [aid, h] of this.held)
      if (aid === p.askId || h.ask.envId === id)
        this.finish(aid, { kind: 'updated', text: `The user gave Cora a new kubeconfig for ${now?.name ?? id}: KUBECONFIG=${now?.kubeconfig ?? file}${now?.context ? ` (context ${now.context})` : ''}. Try again.` });
    void this.check();
    this.show();
    return { ok: true, id };
  }

  /** The cluster a session means: its host, its name, or its label when only one has it. */
  private match(cluster: string): string | null {
    const t = cluster.trim().toLowerCase();
    const by = (f: (e: Environment) => boolean) => {
      const m = this.envs.filter(f);
      return m.length === 1 ? m[0].id : null;
    };
    return by((e) => e.id.toLowerCase() === t) ?? by((e) => e.name.toLowerCase() === t) ?? by((e) => e.label === t) ?? by((e) => e.id.toLowerCase().includes(t) || e.name.toLowerCase().includes(t));
  }

  /**
   * A session's kubeconfig stopped working: it asks the user for a new one. It waits (a while) for them to paste one
   * into Cora, or to say not now. The session never sees the file's text: it is told where the file is.
   */
  requestKubeconfig(r: { sessionId: string; session?: string; cluster: string; why: string }): Promise<KubeOutcome> {
    this.refresh();
    for (const [id, h] of this.held) if (h.ask.sessionId === r.sessionId) this.finish(id, { kind: 'declined', text: 'Replaced by your newer request.' });
    const ask: KubeAsk = { id: randomUUID(), sessionId: r.sessionId, session: r.session ?? this.o.sessionName?.(r.sessionId) ?? 'A session', cluster: r.cluster.slice(0, 80), envId: this.match(r.cluster), why: r.why.slice(0, 400), at: this.now() };
    return new Promise((resolve) => {
      const h: Held = { ask, waiter: resolve };
      this.held.set(ask.id, h);
      setTimeout(() => {
        if (h.waiter !== resolve) return;
        h.waiter = null;
        resolve({ kind: 'waiting', text: `Still waiting for the user to give Cora a kubeconfig for ${r.cluster}. Cora will type a message into this session when they do. Don't ask them to paste it here; carry on with something else, or stop and say what you're waiting for.` });
      }, this.o.askWaitMs ?? ASK_WAIT_MS).unref?.();
      this.show();
    });
  }

  /** The user's "not now" on a request. */
  declineAsk(id: string): boolean {
    if (!this.held.has(id)) return false;
    this.finish(id, { kind: 'declined', text: "The user said not now: no new kubeconfig for this. Carry on without that cluster, or say what you need in your reply. Don't ask them to paste a kubeconfig into the conversation." });
    this.show();
    return true;
  }

  private finish(id: string, o: KubeOutcome): void {
    const h = this.held.get(id);
    if (!h) return;
    this.held.delete(id);
    if (h.waiter) h.waiter(o);
    else this.o.tell?.(h.ask.sessionId, `(Cora, about your kubeconfig request:) ${o.text}`);
  }
}
