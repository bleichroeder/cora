/** A prompt as Claude Code received it, against what was typed: the same words, however they're spaced (and a zero-width mark Cora puts before a leading `/`, `!` or `#` gone). */
export function samePrompt(received: string, typed: string): boolean {
  const n = (s: string) => s.replace(/[​‌‍﻿]/g, '').replace(/\s+/g, ' ').trim();
  const a = n(received);
  const b = n(typed);
  if (!a || !b) return false;
  // what's typed can carry more than what's heard (a hook's context added), or be cut: the start of the shorter one
  const k = Math.min(a.length, b.length, 120);
  return a.slice(0, k) === b.slice(0, k);
}
