import { randomBytes } from 'node:crypto';
import type { SurfaceAnswer, SurfaceMsg } from '@cora/shared';

/** How long Cora's window has to say what came of it (a page scrolls to the thing first). */
export const SURFACE_WAIT_MS = 3000;

type Ask = { do: 'point'; at: string; note?: string } | { do: 'clear' };

/**
 * A session's acts on its Flux, asked of Cora's window and answered by it (as the whiteboard's drawings are):
 * `null` means no window answered (Cora is closed, or it took too long).
 */
export class SurfaceAsks {
  private waiting = new Map<string, { resolve(a: SurfaceAnswer | null): void; timer: ReturnType<typeof setTimeout> }>();
  constructor(
    private askApp: (m: SurfaceMsg) => boolean,
    private waitMs = SURFACE_WAIT_MS,
  ) {}

  ask(sessionId: string, a: Ask): Promise<SurfaceAnswer | null> {
    const reqId = randomBytes(9).toString('base64url');
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.waiting.delete(reqId);
        resolve(null);
      }, this.waitMs);
      this.waiting.set(reqId, { resolve, timer });
      if (!this.askApp({ t: 'surface', reqId, sessionId, ...a })) {
        clearTimeout(timer);
        this.waiting.delete(reqId);
        resolve(null);
      }
    });
  }

  /** The window's answer. False: nothing was waiting for it (answered already, or too late). */
  answer(reqId: string, a: { seen?: unknown; ok?: unknown }): boolean {
    const w = this.waiting.get(reqId);
    if (!w) return false;
    this.waiting.delete(reqId);
    clearTimeout(w.timer);
    w.resolve({ seen: a.seen === true, ok: a.ok === true });
    return true;
  }
}
