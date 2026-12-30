/**
 * The user's clusters as Cora sees them (server/src/environments.ts): each one's kubeconfig, whether this PC reaches
 * it, whether its sign-in still works, and sessions' requests for a new kubeconfig. A kubeconfig is a credential: it
 * is pasted into Cora (Settings › Environments, or a request's card), never into a session.
 */

export type EnvLabel = 'dev' | 'staging' | 'prod' | 'local' | 'other';

/** Whether the kubeconfig's token is still taken: asked of the cluster itself. unknown: no token in it, or no answer. */
export type EnvAuth = 'ok' | 'expired' | 'unknown';

export type EnvView = {
  /** the cluster's host (stable id) */
  id: string;
  name: string;
  label: EnvLabel;
  url: string;
  kubeconfig?: string;
  context?: string;
  on: boolean;
  reachable: boolean | null;
  checkedAt?: number;
  ms?: number;
  auth?: EnvAuth;
  authAt?: number;
  /** when its kubeconfig file last changed */
  fileAt?: number;
};

/** A session asks for a new kubeconfig (its own stopped working): the user pastes one, or says not now. */
export type KubeAsk = {
  id: string;
  sessionId: string;
  /** the session's name when it asked */
  session: string;
  /** the cluster as the session named it */
  cluster: string;
  /** the environment that matches (null: the user says which, or it is a new one) */
  envId: string | null;
  why: string;
  at: number;
};

export type EnvsMsg = { t: 'envs'; environments: EnvView[]; asks: KubeAsk[] };

/** A session asks the user for a new kubeconfig (it never sees the file's text). */
export const KUBECONFIG_REQUEST_TOOL = 'mcp__cora__kubeconfig_request';
