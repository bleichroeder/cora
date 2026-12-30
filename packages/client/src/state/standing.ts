import { useEffect } from 'react';
import { create } from 'zustand';
import { ownGit, standingFacts, standingLine, type GitStanding } from '../lib/standing';

/**
 * Where each session's work stands in git, for the nav's rows: read for all of them at once (GET /api/standing) every
 * half minute while the nav is up and the window is on show. A session's own Standing view reads its own, fuller.
 */
export const useStandings = create<{ of: Record<string, GitStanding> }>(() => ({ of: {} }));

const EVERY_MS = 30_000;

export function useWatchStandings(on: boolean): void {
  useEffect(() => {
    if (!on) return;
    let dead = false;
    const load = async () => {
      if (document.visibilityState === 'hidden') return;
      const r = await fetch('/api/standing').catch(() => null);
      if (!r?.ok || dead) return;
      const j = (await r.json()) as { of?: Record<string, GitStanding> };
      if (j.of) useStandings.setState({ of: j.of });
    };
    void load();
    const t = setInterval(() => void load(), EVERY_MS);
    const back = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', back);
    return () => ((dead = true), clearInterval(t), document.removeEventListener('visibilitychange', back));
  }, [on]);
}

/** A row's line: what of its work is not finished ("2 files uncommitted"), else how far it got ("pushed"); and whether it is the first kind. */
export function rowStanding(g: GitStanding | undefined): { text: string; open: boolean } | null {
  if (!g?.repo) return null;
  const facts = standingFacts({ git: ownGit(g), tasks: { done: 0, total: 0, open: [] }, planWaiting: false, state: 'idle' });
  const text = standingLine(facts);
  return text ? { text, open: facts.some((f) => f.tone === 'warn') } : null;
}
