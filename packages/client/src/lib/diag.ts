import { desktop } from './desktop';

/**
 * A screen away from the desktop app says what happened to it, to the server's log (states and sizes, never what is
 * on it or what was said): for faults that only show on the device (a folding phone's window, sound that won't play).
 */
export const screenSays = (ev: string, d: Record<string, unknown> = {}): void => {
  if (desktop || typeof fetch === 'undefined' || typeof window === 'undefined') return;
  void fetch('/api/diag', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ev, d }) }).catch(() => {});
};
