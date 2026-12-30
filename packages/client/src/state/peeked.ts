import { create } from 'zustand';

/** The session whose ask is popped off its row in the nav now (AskPeek): its "needs you" toast would say the same twice. */
export const usePeeked = create<{ sessionId: string | null }>(() => ({ sessionId: null }));
