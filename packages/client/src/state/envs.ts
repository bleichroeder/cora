import { create } from 'zustand';
import type { EnvView, EnvsMsg, KubeAsk } from '@cora/shared';
import { desktop } from '../lib/desktop';

/**
 * Your clusters (server/src/environments.ts): which this PC reaches, whose sign-in still works, and the sessions
 * asking for a new kubeconfig. A kubeconfig is pasted here, into Cora, and written to ~/.kube: never into a session.
 */
export type KubePaste = { /** the request it answers */ askId?: string; /** the cluster it is for (none: a new one, or found from the text) */ envId?: string; /** a new cluster */ fresh?: boolean };

export const useEnvs = create<{ environments: EnvView[]; asks: KubeAsk[]; loaded: boolean; /** the paste box, open */ paste: KubePaste | null; apply(m: Pick<EnvsMsg, 'environments' | 'asks'>): void }>((set, get) => ({
  environments: [],
  asks: [],
  loaded: false,
  paste: null,
  apply: ({ environments, asks }) => {
    const before = new Set(get().asks.map((a) => a.id));
    const fresh = asks.filter((a) => !before.has(a.id));
    // its request is gone (answered elsewhere, or not now): its box closes
    const paste = get().paste;
    set({ environments, asks, loaded: true, ...(paste?.askId && !asks.some((a) => a.id === paste.askId) ? { paste: null } : {}) });
    for (const a of fresh) desktop?.notify(`${a.session} asks for a kubeconfig`, `${a.cluster}: ${a.why}`, a.sessionId);
  },
}));

export const openKubePaste = (p: KubePaste = {}) => useEnvs.setState({ paste: p });
export const closeKubePaste = () => useEnvs.setState({ paste: null });

const post = async (url: string, body: unknown): Promise<string | null> => {
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = (await r.json().catch(() => ({}))) as { error?: string; environments?: EnvView[]; asks?: KubeAsk[] };
    if (r.ok && j.environments && j.asks) useEnvs.getState().apply({ environments: j.environments, asks: j.asks });
    return r.ok ? null : (j.error ?? `HTTP ${r.status}`);
  } catch {
    return "Couldn't reach Cora's server";
  }
};

/** Save a pasted kubeconfig (to ~/.kube on the PC). Null: saved; else why not. */
export const saveKubeconfig = (p: { text: string; id?: string; name?: string; askId?: string }) => post('/api/environments/kubeconfig', p);
/** Your "not now" to a session asking for one. */
export const declineKubeAsk = (id: string) => post(`/api/environments/asks/${encodeURIComponent(id)}/decline`, {});
/** The name Cora (and every session) knows a cluster by. */
export const renameCluster = async (id: string, name: string): Promise<string | null> => {
  try {
    const r = await fetch(`/api/environments/${encodeURIComponent(id)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });
    return r.ok ? null : (((await r.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${r.status}`);
  } catch {
    return "Couldn't reach Cora's server";
  }
};
