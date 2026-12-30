import type { SurfaceAnswer, SurfaceMsg } from '@cora/shared';
import { useBrain } from './store';
import { useWeb } from './web';

/**
 * A session's acts on its Flux, asked by Cora's server (the session's point and flux_clear tools): this window
 * does it and answers, so the session is told what came of it.
 */

/** The page on show for a session points at things: its Viewer registers how (the page's frame, or Cora's own markdown). */
const pointers = new Map<string, (at: string, note: string) => Promise<boolean>>();
export function onPoint(sessionId: string, fn: (at: string, note: string) => Promise<boolean>): () => void {
  pointers.set(sessionId, fn);
  return () => void (pointers.get(sessionId) === fn && pointers.delete(sessionId));
}

const answer = (reqId: string, a: SurfaceAnswer) =>
  void fetch(`/api/surface/answer/${encodeURIComponent(reqId)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(a) }).catch(() => {});

export async function onSurface(m: SurfaceMsg): Promise<void> {
  const st = useBrain.getState();
  // you are on that session's Flux: its page is up, and nothing is over it
  const on = st.focus === m.sessionId && !st.overview && !!st.viewer && !st.viewer.pinned && st.viewer.sessionId === m.sessionId && !st.diff && !useWeb.getState().sessions[m.sessionId]?.shown && document.visibilityState === 'visible';
  if (m.do === 'clear') {
    st.clearPage(m.sessionId);
    return answer(m.reqId, { seen: on, ok: true });
  }
  const point = pointers.get(m.sessionId);
  if (!on || !point) {
    // elsewhere: its tab says there is something for you there
    const page = st.pages[m.sessionId];
    if (page) st.setPage(m.sessionId, page, false);
    return answer(m.reqId, { seen: false, ok: false });
  }
  const ok = await point(m.at, m.note ?? '').catch(() => false);
  answer(m.reqId, { seen: true, ok });
}
