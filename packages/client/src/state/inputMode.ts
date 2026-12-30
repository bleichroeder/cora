import { create } from 'zustand';
import { useBrain } from './store';

/**
 * Where you write a session's prompts: the composer or Claude's terminal. Settings holds the usual one; a session can
 * be switched on its own from its terminal bar (the composer misbehaving there: type into the terminal directly),
 * which leaves every other session as it was. The switches are kept on this device.
 */
export type InputMode = 'composer' | 'terminal';
const KEY = 'cora.inputMode';
const KEPT = 80;
const read = (): Record<string, InputMode> => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return v && typeof v === 'object' ? Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, m]) => m === 'composer' || m === 'terminal')) as Record<string, InputMode> : {};
  } catch {
    return {};
  }
};

export const useInputOverride = create<{ of: Record<string, InputMode> }>(() => ({ of: read() }));

/** The session's own choice over the usual one: what applies to it. */
export const resolveInput = (usual: InputMode, own: InputMode | undefined): InputMode => own ?? usual;

export function useInputMode(sessionId: string): InputMode {
  const own = useInputOverride((s) => s.of[sessionId]);
  const usual = useBrain((s) => s.prefs.inputMode);
  return resolveInput(usual, own);
}
export const inputModeOf = (sessionId: string): InputMode => resolveInput(useBrain.getState().prefs.inputMode, useInputOverride.getState().of[sessionId]);

/** Switch this session only (back to the usual one: its own choice is let go). */
export function setInputMode(sessionId: string, mode: InputMode): void {
  const { [sessionId]: _was, ...rest } = useInputOverride.getState().of;
  const of = mode === useBrain.getState().prefs.inputMode ? rest : { ...rest, [sessionId]: mode };
  const kept = Object.fromEntries(Object.entries(of).slice(-KEPT));
  useInputOverride.setState({ of: kept });
  try {
    localStorage.setItem(KEY, JSON.stringify(kept));
  } catch {
    /* ignore */
  }
}
