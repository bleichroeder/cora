import { useEffect, useRef } from 'react';

/**
 * A small menu's way out: a press anywhere outside it (its button included in "it": give the ref to what holds both)
 * and Esc close it. Without this a menu closed only when the pointer left it, which a touch screen has none of and a
 * pointer does by overshooting.
 */
export function useMenuAway<T extends HTMLElement>(open: boolean, close: () => void) {
  const box = useRef<T>(null);
  const shut = useRef(close);
  shut.current = close;
  useEffect(() => {
    if (!open) return;
    const down = (e: Event) => {
      if (box.current && !box.current.contains(e.target as Node)) shut.current();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      shut.current();
    };
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('keydown', key, true);
    };
  }, [open]);
  return box;
}
