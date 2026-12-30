/**
 * A session acts on its Flux (the page it drew, in Cora's window) and is told what came of it: Cora's server asks
 * the window, the window does it and answers. Pointing at something on the page, or clearing the page.
 */
export type SurfaceMsg = { t: 'surface'; reqId: string; sessionId: string } & ({ do: 'point'; at: string; note?: string } | { do: 'clear' });
/** The window's answer: was the user on that session's Flux, and (pointing) was the thing found on the page. */
export type SurfaceAnswer = { seen: boolean; ok: boolean };
export const SURFACE_CLEAR_TOOL = 'mcp__cora__flux_clear';
