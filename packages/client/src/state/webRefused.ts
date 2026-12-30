import { create } from 'zustand';
import { withRefused, type Refused } from '../lib/webRefused';

/** What each browser tab's page was refused (lib/webRefused), for the note by its address. Not kept. */
export const useRefused = create<{ of: Record<string, Refused> }>(() => ({ of: {} }));

const hostOf = (url: string): string | null => {
  try {
    return new URL(url).host || null;
  } catch {
    return null;
  }
};

export function noteRefused(tabId: string, url: string, perm: string): void {
  const host = hostOf(url);
  if (host) useRefused.setState((s) => ({ of: { ...s.of, [tabId]: withRefused(s.of[tabId], host, perm) } }));
}
