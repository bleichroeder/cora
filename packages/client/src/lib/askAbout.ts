import type { AskAbout } from './morph';
import { draftOf, useComposer } from '../state/composer';

const one = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/**
 * What you asked about, as the quote that opens your message: what it says, and where it is on which page (so the
 * session can find it, and point back at it). What a page sends is only ever text, cut to size.
 */
export function quoteOf(page: { title: string; version?: [number, number] }, q: Partial<AskAbout> | null | undefined): string | null {
  const text = one(q?.text, 600);
  if (!text) return null;
  const under = one(q?.under, 80);
  const key = one(q?.key, 80);
  const where = [`your page "${one(page.title, 80)}"`, page.version ? `version ${page.version[0]} of ${page.version[1]}` : '', under && under !== text && under !== one(page.title, 80) ? `under "${under}"` : '', key ? `part \`${key}\`` : ''].filter(Boolean).join(', ');
  return `> On ${where}:\n> ${text}`;
}

/** Put it in your message to that session (above nothing, below what you had written), and the cursor after it. Never sent for you. */
export function askAbout(sessionId: string, page: { title: string; version?: [number, number] }, q: Partial<AskAbout> | null | undefined): boolean {
  const quote = quoteOf(page, q);
  if (!quote) return false;
  const had = draftOf(sessionId).text.replace(/\s+$/, '');
  useComposer.getState().setDraft(sessionId, { text: `${had ? `${had}\n\n` : ''}${quote}\n\n` });
  requestAnimationFrame(() => {
    const ta = [...document.querySelectorAll<HTMLTextAreaElement>('.composer textarea')].find((t) => !t.closest('.comp')) ?? null;
    if (!ta) return;
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
    ta.scrollTop = ta.scrollHeight;
  });
  return true;
}
