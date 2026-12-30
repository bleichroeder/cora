import { create } from 'zustand';
import type { GoneFolder } from '@cora/shared';

/** A session you tried to resume whose folder is gone: what is known of it, for the dialog that offers the ways on. */
export const useGone = create<{ ask: { sessionId: string; mode: 'resume' | 'fork'; gone: GoneFolder } | null }>(() => ({ ask: null }));
