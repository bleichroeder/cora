import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { choiceOpen, highlightedOption, trustQuestion } from '@cora/shared';
import { trustDataDir, trustedIn } from '../src/claudeTrust';

const RULE = '─'.repeat(100);
// Claude Code asking about an --add-dir folder it doesn't trust yet (as on a new PC)
const addDir = [
  RULE,
  ' Adding a new directory:',
  '',
  ' C:\\Users\\alex\\.cora\\explains',
  '',
  " This session hasn't worked here before. Is this a directory you",
  ' created or one you trust?',
  '',
  '   No, start without it',
  ' ❯ Yes, add it',
  '',
  ' To add it, press ↓ to Yes, then Enter (your text is kept) · esc to exit',
];

describe("Cora's folder trusted in Claude Code", () => {
  it('trusted: the folder or one above it, however its path is written', () => {
    const json = { projects: { 'C:/Users/Alex/.cora': { hasTrustDialogAccepted: true }, 'C:/Users/alex': { hasTrustDialogAccepted: false } } };
    expect(trustedIn(json, 'C:\\Users\\alex\\.cora')).toBe(true);
    expect(trustedIn(json, 'C:\\Users\\alex\\.cora\\explains')).toBe(true);
    expect(trustedIn(json, 'C:\\Users\\alex')).toBe(false);
    expect(trustedIn({}, 'C:\\x')).toBe(false);
  });

  it('adds only its own folder, once, and keeps the rest of the file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cora-trust-'));
    const file = join(dir, '.claude.json');
    writeFileSync(file, JSON.stringify({ numStartups: 7, projects: { 'C:/Code/cora': { hasTrustDialogAccepted: true, x: 1 } } }));
    expect(trustDataDir('C:\\Users\\alex\\.cora', file)).toBe('trusted');
    const after = JSON.parse(readFileSync(file, 'utf8'));
    expect(after.numStartups).toBe(7);
    expect(after.projects['C:/Code/cora']).toEqual({ hasTrustDialogAccepted: true, x: 1 });
    expect(after.projects['C:/Users/alex/.cora']).toEqual({ hasTrustDialogAccepted: true });
    expect(trustDataDir('C:\\Users\\alex\\.cora\\', file)).toBe('already');
  });

  it('a missing or broken file is left alone', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cora-trust-'));
    expect(trustDataDir('C:\\x', join(dir, 'none.json'))).toBe('skipped');
    writeFileSync(join(dir, 'bad.json'), 'not json');
    expect(trustDataDir('C:\\x', join(dir, 'bad.json'))).toBe('skipped');
    expect(readFileSync(join(dir, 'bad.json'), 'utf8')).toBe('not json');
  });

  it('the "Adding a new directory" question is a trust question too', () => {
    expect(choiceOpen(addDir)).toBe(true);
    expect(trustQuestion(addDir)).toBe(true);
    expect(highlightedOption(addDir)).toBe('Yes, add it');
  });
});
