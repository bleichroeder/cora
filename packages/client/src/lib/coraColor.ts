import { DEFAULT_CORA_COLOR, DEFAULT_SCHEME, isCoraColor, isScheme } from '@cora/shared';
import { desktop } from './desktop';

/** Cora's colour, everywhere it shows: the --cora token (its eye, cards, console) and the app's icon. */
export function applyCoraColor(c: string | undefined): string {
  const color = isCoraColor(c) ? c.toLowerCase() : DEFAULT_CORA_COLOR;
  document.documentElement.style.setProperty('--cora', color);
  desktop?.setCoraColor?.(color);
  return color;
}

/** The scheme (the surfaces everything sits on): design.css keys on the attribute; the default carries none. */
export function applyScheme(s: string | undefined): string {
  const scheme = isScheme(s) ? s : DEFAULT_SCHEME;
  if (scheme === DEFAULT_SCHEME) delete document.documentElement.dataset.scheme;
  else document.documentElement.dataset.scheme = scheme;
  return scheme;
}
