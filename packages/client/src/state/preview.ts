import { useEffect } from 'react';
import { create } from 'zustand';
import type { BgTask } from '../lib/background';
import { previewUrl } from '../lib/sessionViews';

/**
 * Each session's preview: the address of the dev server it started, read from that background command's output (the
 * Preview panel and the Spotlight show it). Found once per command and kept while it runs; gone when it ends.
 */
export type Preview = { url: string; /** the background command serving it */ task: string; label: string; foundAt: number };
export const usePreviews = create<{ of: Record<string, Preview | undefined> }>(() => ({ of: {} }));

const sid = encodeURIComponent;
/** How often a running command's output is read until it names an address. */
const LOOK_MS = 4000;
/** A command that hasn't named one after this long is not a server to preview. */
const GIVE_UP_MS = 3 * 60_000;

/** Watch a session's running background commands for the address one serves at. */
export function useWatchPreview(sessionId: string, tasks: BgTask[]): void {
  const running = tasks.filter((t) => t.status === 'running' && t.taskId);
  const key = running.map((t) => t.taskId).join(',');
  useEffect(() => {
    const cur = usePreviews.getState().of[sessionId];
    // the command that served it has ended: no preview
    if (cur && !running.some((t) => t.taskId === cur.task)) usePreviews.setState((s) => ({ of: { ...s.of, [sessionId]: undefined } }));
    if (!running.length || (cur && running.some((t) => t.taskId === cur.task))) return;
    let dead = false;
    const look = async () => {
      // the newest first: the server just started is the one to show
      for (const t of [...running].sort((a, b) => b.startedAt - a.startedAt).slice(0, 4)) {
        if (Date.now() - t.startedAt > GIVE_UP_MS && tried.has(t.taskId!)) continue;
        tried.add(t.taskId!);
        const r = await fetch(`/api/sessions/${sid(sessionId)}/tasks/${sid(t.taskId!)}/tail`).catch(() => null);
        const lines = r?.ok ? ((await r.json()) as { lines?: string[] }).lines : null;
        const url = lines ? previewUrl(lines) : null;
        if (dead) return;
        if (url) {
          usePreviews.setState((s) => ({ of: { ...s.of, [sessionId]: { url, task: t.taskId!, label: t.label || t.command, foundAt: Date.now() } } }));
          clearInterval(timer);
          return;
        }
      }
    };
    const tried = new Set<string>();
    const timer = setInterval(() => void look(), LOOK_MS);
    void look();
    return () => {
      dead = true;
      clearInterval(timer);
    };
  }, [sessionId, key]); // eslint-disable-line react-hooks/exhaustive-deps
}
