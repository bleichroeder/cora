import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Environments, clustersIn, detect, envLine, fileName, guessLabel, readKubeconfig, signature, tokenIn } from '../src/environments';

const kc = (server: string, ctx = 'local') => `apiVersion: v1\nclusters:\n- cluster:\n    server: "${server}"\n  name: c\ncontexts:\n- context:\n    cluster: c\n  name: ${ctx}\ncurrent-context: "${ctx}"\n`;

function kubeDir() {
  const d = join(mkdtempSync(join(tmpdir(), 'cora-env-')), '.kube');
  mkdirSync(d);
  writeFileSync(join(d, 'config'), kc('https://rancher.acme-dev.aws.example.com/k8s/clusters/local'));
  writeFileSync(join(d, 'acme-dev.yaml'), kc('https://rancher.acme-dev.aws.example.com/k8s/clusters/local'));
  writeFileSync(join(d, 'acme-live.yaml'), kc('https://rancher.acme-live.aws.example.com/k8s/clusters/local'));
  writeFileSync(join(d, 'acme-staging.yaml'), kc('https://rancher.acme-staging.aws.example.com/k8s/clusters/local'));
  writeFileSync(join(d, 'acme-staging.yaml.bak-2026'), kc('https://old.example.com'));
  writeFileSync(join(d, 'rancher-desktop.yaml'), kc('https://127.0.0.1:6443'));
  return d;
}

describe('environments', () => {
  it('finds one environment per cluster from the kubeconfigs (no backups, no local clusters), labelled sensibly', () => {
    const envs = detect(kubeDir());
    expect(envs.map((e) => [e.name, e.label]).sort()).toEqual([['acme-dev', 'dev'], ['acme-live', 'prod'], ['acme-staging', 'staging']]);
    expect(envs.find((e) => e.label === 'dev')?.url).toBe('https://rancher.acme-dev.aws.example.com/ping');
    expect(envs.find((e) => e.label === 'staging')?.kubeconfig).toMatch(/acme-staging\.yaml$/);
  });

  it('labels from names', () => {
    expect(guessLabel('acme-staging')).toBe('staging');
    expect(guessLabel('orion-dev')).toBe('dev');
    expect(guessLabel('prod-config')).toBe('prod');
    expect(guessLabel('mystery')).toBe('other');
    // prod before dev, and dev only as a word: a wrong "dev" is what lets a bump through (audit S14)
    expect(guessLabel('prod-devices')).toBe('prod');
    expect(guessLabel('devices-live')).toBe('prod');
    expect(guessLabel('devtools')).toBe('other');
  });

  it("gives each cluster in a kubeconfig its own context, not the file's current one", () => {
    const two = [
      'apiVersion: v1',
      'clusters:',
      '- cluster:',
      '    certificate-authority-data: abc',
      '    server: https://dev.example.com:6443',
      '  name: dev-cluster',
      '- name: prod-cluster',
      '  cluster:',
      '    server: "https://prod.example.com:6443"',
      'contexts:',
      '- context:',
      '    cluster: prod-cluster',
      '    user: me',
      '  name: prod',
      '- context:',
      '    cluster: dev-cluster',
      '    user: me',
      '  name: dev',
      'current-context: prod',
      'users:',
      '- name: me',
    ].join('\n');
    expect(clustersIn(two)).toEqual([
      { server: 'https://dev.example.com:6443', context: 'dev' },
      { server: 'https://prod.example.com:6443', context: 'prod' },
    ]);
    // the simple shape still works
    expect(clustersIn(kc('https://one.example.com'))).toEqual([{ server: 'https://one.example.com', context: 'local' }]);
  });

  it("an older Cora's labels are kept as the user's own, never over theirs", () => {
    const dir = kubeDir();
    writeFileSync(join(dir, 'orion.yaml'), kc('https://rancher.orion.example.com/k8s/clusters/local'));
    const file = join(dir, '..', 'environments.json');
    const env = new Environments({ kubeDir: dir, file, probe: async () => true });
    expect(env.list().find((e) => e.name === 'orion')?.label).toBe('other');
    env.update('rancher.acme-live.aws.example.com', { label: 'staging' });
    env.keepLabels((e) => (e.name === 'orion' ? 'dev' : 'prod'));
    const again = new Environments({ kubeDir: dir, file, probe: async () => true });
    expect(again.list().find((e) => e.name === 'orion')?.label).toBe('dev');
    expect(again.list().find((e) => e.name === 'acme-live')?.label).toBe('staging');
  });

  it('checks what is reachable, says it in a line, and tells when it changes', async () => {
    let up = new Set(['rancher.acme-dev.aws.example.com']);
    const changes: string[] = [];
    const env = new Environments({ kubeDir: kubeDir(), probe: async (u) => up.has(new URL(u).hostname), onChange: (s) => changes.push(signature(s)) });
    await env.check();
    expect(envLine(env.list())).toBe('Reachable now: dev (acme-dev). Not reachable: staging (acme-staging), prod (acme-live).');
    up = new Set(['rancher.acme-staging.aws.example.com']);
    await env.check();
    await env.check();
    expect(changes).toEqual(['rancher.acme-dev.aws.example.com', 'rancher.acme-staging.aws.example.com']);
    up = new Set();
    await env.check();
    expect(envLine(env.list())).toMatch(/^No environment is reachable right now/);
  });

  it('has news only for a session that heard before, once per change', async () => {
    let up = new Set(['rancher.acme-dev.aws.example.com']);
    const env = new Environments({ kubeDir: kubeDir(), probe: async (u) => up.has(new URL(u).hostname) });
    await env.check();
    expect(env.news('s1')).toBeNull();
    env.heard('s1');
    expect(env.news('s1')).toBeNull();
    up = new Set(['rancher.acme-staging.aws.example.com']);
    await env.check();
    expect(envLine(env.news('s1')!)).toMatch(/^Reachable now: staging/);
    expect(env.news('s1')).toBeNull();
    expect(env.news('s2')).toBeNull();
  });

  it("keeps the user's label and name changes, and leaves out ones they turn off", async () => {
    const dir = kubeDir();
    const file = join(dir, '..', 'environments.json');
    const env = new Environments({ kubeDir: dir, file, probe: async () => true });
    const id = 'rancher.acme-live.aws.example.com';
    expect(env.update(id, { name: 'Acme live' })).toBe(true);
    expect(env.update(id, { label: 'nonsense' as any })).toBe(false);
    expect(env.update('nope', { on: false })).toBe(false);
    env.update('rancher.acme-staging.aws.example.com', { on: false });
    const again = new Environments({ kubeDir: dir, file, probe: async () => true });
    await again.check();
    expect(again.list().find((e) => e.id === id)?.name).toBe('Acme live');
    expect(envLine(again.list())).toBe('Reachable now: dev (acme-dev), prod (Acme live).');
  });
});

describe('sessions hear about the network', () => {
  it('only once they asked (the environment tool), and then only when it changes; the dashboard can see and relabel them', { timeout: 30_000 }, async () => {
    const { startServer } = await import('../src/server');
    const { loadConfig } = await import('../src/config');
    let up = new Set(['rancher.acme-dev.aws.example.com']);
    const dataDir = mkdtempSync(join(tmpdir(), 'cora-envsrv-'));
    const srv = await startServer(loadConfig({ dataDir, dbPath: ':memory:', hookToken: 'hooktok', uiToken: 'uitok', clientDir: join(tmpdir(), 'nope-client') }), { tail: false, listen: false, kubeDir: kubeDir(), envProbe: async (u) => up.has(new URL(u).hostname) });
    try {
      const UI = { cookie: 'ab_session=uitok', origin: 'http://127.0.0.1:4317' };
      const prompt = (sid: string, n: number) => srv.app.inject({ method: 'POST', url: '/hook/UserPromptSubmit', headers: { 'x-cora-token': 'hooktok' }, payload: { session_id: sid, cwd: 'C:/work/x', prompt: 'hi', prompt_id: `${sid}-p${n}` } });
      await srv.app.inject({ method: 'POST', url: '/api/environments/check', headers: UI });
      const said = async (sid: string, n: number) => { const r = await prompt(sid, n); return r.statusCode === 204 ? '' : (r.json().hookSpecificOutput.additionalContext as string); };
      // a session that never asked hears nothing of the network, first prompt or not
      expect(await said('sess-env-1', 1)).not.toMatch(/network|Reachable/);
      expect(await said('sess-quiet-1', 1)).not.toMatch(/network|Reachable/);
      // it asks: the tool answers (no VPN here, so no VPN line)
      const H = { 'x-cora-token': 'hooktok', accept: 'application/json, text/event-stream', 'content-type': 'application/json', 'x-cora-session': 'sess-env-1' };
      const rpc = (method: string, params: object, id: number) => ({ jsonrpc: '2.0', id, method, params });
      await srv.app.inject({ method: 'POST', url: '/mcp', headers: H, payload: rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } }, 1) });
      const asked = JSON.parse((await srv.app.inject({ method: 'POST', url: '/mcp', headers: H, payload: rpc('tools/call', { name: 'environment', arguments: {} }, 2) })).body).result.content[0].text as string;
      expect(asked).toMatch(/^Reachable now: dev \(acme-dev\)\..*KUBECONFIG=.*acme-dev\.yaml/s);
      expect(asked).not.toMatch(/^VPN:/);
      expect(await said('sess-env-1', 2)).not.toMatch(/network|Reachable/);
      // the team builder's own session (its folder is Cora's) hears nothing of it: it has no use for it
      const builder = await srv.app.inject({ method: 'POST', url: '/hook/UserPromptSubmit', headers: { 'x-cora-token': 'hooktok' }, payload: { session_id: 'sess-builder-1', cwd: join(dataDir, 'builder', 'p1'), prompt: 'hi', prompt_id: 'sess-builder-1-p1' } });
      expect(builder.statusCode).toBe(204);
      up = new Set(['rancher.acme-staging.aws.example.com']);
      await srv.app.inject({ method: 'POST', url: '/api/environments/check', headers: UI });
      expect(await said('sess-env-1', 3)).toMatch(/From Cora: the network changed since you last checked: Reachable now: staging.*KUBECONFIG=.*acme-staging\.yaml/);
      // once
      expect(await said('sess-env-1', 4)).not.toMatch(/network|Reachable/);
      // the one that never asked still hears nothing
      expect(await said('sess-quiet-1', 2)).not.toMatch(/network|Reachable/);
      const list = (await srv.app.inject({ method: 'GET', url: '/api/environments', headers: UI })).json().environments;
      expect(list.find((e: any) => e.label === 'staging').reachable).toBe(true);
      const r = await srv.app.inject({ method: 'POST', url: '/api/environments/rancher.acme-live.aws.example.com', headers: UI, payload: { name: 'Acme live' } });
      expect(r.json().environments.find((e: any) => e.id === 'rancher.acme-live.aws.example.com').name).toBe('Acme live');
    } finally {
      await srv.close();
    }
  });
  const withToken = (server: string, token: string) => `${kc(server)}users:\n- name: u\n  user:\n    token: "${token}"\n`;
  const DEV = 'https://rancher.acme-dev.aws.example.com/k8s/clusters/local';

  it('reads a pasted kubeconfig: its clusters by host, its token; text that is not one is refused', () => {
    expect(readKubeconfig(withToken(DEV, 't1'))).toEqual([{ host: 'rancher.acme-dev.aws.example.com', server: DEV, context: 'local' }]);
    expect(tokenIn(withToken(DEV, 'kubeconfig-u-abc:secret'))).toBe('kubeconfig-u-abc:secret');
    expect(readKubeconfig('hello')).toBeNull();
    expect(readKubeconfig('clusters:\n- cluster:\n    server: not a url\n  name: c\n')).toBeNull();
    expect(fileName('  Acme Dev / 2 ')).toBe('acme-dev-2');
    expect(fileName('config')).toBe('');
    expect(fileName('NUL')).toBe('');
  });

  it("a pasted kubeconfig replaces the cluster's own file; another cluster's text is refused for it", async () => {
    const dir = kubeDir();
    const env = new Environments({ kubeDir: dir, probe: async () => true });
    const next = withToken(DEV, 'new-token');
    expect(env.setKubeconfig(next, { id: 'rancher.acme-live.aws.example.com' })).toMatchObject({ ok: false, error: expect.stringContaining('not acme-live') });
    expect(env.setKubeconfig('nope')).toMatchObject({ ok: false });
    expect(env.setKubeconfig(next, { id: 'rancher.acme-dev.aws.example.com' })).toEqual({ ok: true, id: 'rancher.acme-dev.aws.example.com' });
    expect(readFileSync(join(dir, 'acme-dev.yaml'), 'utf8')).toBe(next);
    // found by its host when no cluster is named; the shared config file is not touched
    expect(env.setKubeconfig(withToken(DEV, 'newer'))).toMatchObject({ ok: true });
    expect(tokenIn(readFileSync(join(dir, 'acme-dev.yaml'), 'utf8'))).toBe('newer');
    expect(tokenIn(readFileSync(join(dir, 'config'), 'utf8'))).toBeUndefined();
  });

  it('a cluster Cora does not know is a new file under the name given, and keeps that name', () => {
    const dir = kubeDir();
    const env = new Environments({ kubeDir: dir, probe: async () => true });
    const text = withToken('https://rancher.acme-mgmt.aws.example.com/k8s/clusters/local', 't');
    expect(env.setKubeconfig(text, { name: 'Mgmt East' })).toEqual({ ok: true, id: 'rancher.acme-mgmt.aws.example.com' });
    expect(existsSync(join(dir, 'mgmt-east.yaml'))).toBe(true);
    expect(env.list().find((e) => e.id === 'rancher.acme-mgmt.aws.example.com')).toMatchObject({ name: 'Mgmt East', kubeconfig: join(dir, 'mgmt-east.yaml') });
    // a name another cluster's file has is refused
    expect(env.setKubeconfig(withToken('https://rancher.other.example.com', 't'), { name: 'acme-live' })).toMatchObject({ ok: false, error: expect.stringContaining("another cluster's") });
    // with no name: from its host
    expect(env.setKubeconfig(withToken('https://rancher.zeta.example.com', 't'))).toMatchObject({ ok: true });
    expect(existsSync(join(dir, 'zeta.yaml'))).toBe(true);
  });

  it('asks a reachable cluster whether its token is still taken, again for a new file; what dashboards get has no server address', async () => {
    const dir = kubeDir();
    writeFileSync(join(dir, 'acme-dev.yaml'), withToken(DEV, 'old'));
    const asked: string[] = [];
    const shown: number[] = [];
    const env = new Environments({ kubeDir: dir, probe: async (u) => new URL(u).hostname === 'rancher.acme-dev.aws.example.com', auth: async (server, token) => (asked.push(`${server} ${token}`), token === 'old' ? 'expired' : 'ok'), onState: (m) => shown.push(m.environments.length) });
    await env.check();
    await env.check();
    expect(asked).toEqual([`${DEV} old`]);
    expect(env.list().find((e) => e.label === 'dev')?.auth).toBe('expired');
    expect(env.list().find((e) => e.label === 'prod')?.auth).toBeUndefined();
    env.setKubeconfig(withToken(DEV, 'fresh'), { id: 'rancher.acme-dev.aws.example.com' });
    await env.check();
    expect(asked.at(-1)).toBe(`${DEV} fresh`);
    expect(env.list().find((e) => e.label === 'dev')?.auth).toBe('ok');
    expect(shown.length).toBeGreaterThan(1);
    expect(JSON.stringify(env.snapshot())).not.toContain('k8s/clusters');
  });

  it("a session's request waits for the paste, is told where the file is (never its text), and hears a not now", async () => {
    const dir = kubeDir();
    const told: string[] = [];
    const env = new Environments({ kubeDir: dir, probe: async () => true, tell: (sid, t) => told.push(`${sid}: ${t}`), sessionName: () => 'Fix the indexer', askWaitMs: 30 });
    const first = env.requestKubeconfig({ sessionId: 's1', cluster: 'dev', why: 'kubectl said Unauthorized' });
    expect(env.snapshot().asks).toMatchObject([{ sessionId: 's1', session: 'Fix the indexer', cluster: 'dev', envId: 'rancher.acme-dev.aws.example.com', why: 'kubectl said Unauthorized' }]);
    env.setKubeconfig(withToken(DEV, 'secret-token'));
    const o = await first;
    expect(o.kind).toBe('updated');
    expect(o.text).toContain(`KUBECONFIG=${join(dir, 'acme-dev.yaml')}`);
    expect(o.text).not.toContain('secret-token');
    expect(env.snapshot().asks).toEqual([]);
    // not now
    const second = env.requestKubeconfig({ sessionId: 's1', cluster: 'prod', why: 'w' });
    const id = env.snapshot().asks[0].id;
    expect(env.declineAsk(id)).toBe(true);
    expect((await second).kind).toBe('declined');
    expect(env.declineAsk(id)).toBe(false);
    // answered after its call stopped waiting: it is told in the session; a cluster nobody knows is matched to none
    const third = env.requestKubeconfig({ sessionId: 's2', cluster: 'the new mgmt cluster', why: 'w' });
    expect(env.snapshot().asks[0].envId).toBeNull();
    expect((await third).kind).toBe('waiting');
    env.setKubeconfig(withToken('https://rancher.acme-mgmt.aws.example.com', 't'), { name: 'mgmt', askId: env.snapshot().asks[0].id });
    expect(told).toHaveLength(1);
    expect(told[0]).toMatch(/^s2: \(Cora, about your kubeconfig request:\) The user gave Cora a new kubeconfig for mgmt: KUBECONFIG=/);
  });
});
