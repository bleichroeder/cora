import type { PtyBackend, SpawnOpts } from './ptyhost/backend';
import type { HostTerm, TermMeta } from './ptyhost/protocol';

const MODES = ['default', 'acceptEdits', 'plan', 'auto'] as const;
const MODE_LINE: Record<(typeof MODES)[number], string> = {
  default: '  ? for shortcuts',
  acceptEdits: '  ⏵⏵ accept edits on (shift+tab to cycle)',
  plan: '  ⏸ plan mode on (shift+tab to cycle)',
  auto: '  ⏵⏵ auto mode on (shift+tab to cycle)',
};

type Fake = { id: string; meta: TermMeta; cols: number; rows: number; line: string; mode: number; shell: boolean; said: string[] };

/**
 * A simulation's terminals: nothing runs in them. One opened for a session draws what Claude Code's input area looks
 * like (its box between two rules, the mode under it), takes what is typed into it, and hands a line you send to the
 * simulated session (`onPrompt`), so the composer, the mode chip and Stop have something to work against and can be
 * looked at. A shell tab echoes what you type and says it is a simulation. Shift+Tab steps the mode as Claude Code does.
 */
export class SimBackend implements PtyBackend {
  readonly persistent = false;
  readonly restored: HostTerm[] = [];
  /** terminals here stand for folders that need not exist on this PC */
  readonly pretend = true;
  private terms = new Map<string, Fake>();
  private dataCbs: Array<(id: string, d: string) => void> = [];
  private exitCbs: Array<(id: string, code: number) => void> = [];
  /** a line sent in a session's terminal: its words (the composer's Send ends up here) */
  onPrompt: (sessionId: string, text: string) => void = () => {};
  /** Esc or Ctrl+C in a session's terminal */
  onInterrupt: (sessionId: string) => void = () => {};

  spawn(id: string, _file: string, _args: string[], o: SpawnOpts, meta: TermMeta): void {
    const t: Fake = { id, meta, cols: o.cols ?? 100, rows: o.rows ?? 30, line: '', mode: 0, shell: meta.mode === 'shell', said: [] };
    this.terms.set(id, t);
    // after the caller has wired its listeners
    setTimeout(() => this.draw(t), 0);
  }

  write(id: string, d: string): void {
    const t = this.terms.get(id);
    if (!t) return;
    // a paste arrives between these marks: its text is what counts
    const s = d.replace(/\x1b\[20[01]~/g, '');
    if (s === '\x1b[Z') {
      if (!t.shell) t.mode = (t.mode + 1) % MODES.length;
      return this.draw(t);
    }
    if (s === '\x1b' || s === '\x03') {
      t.line = '';
      if (!t.shell) this.onInterrupt(t.meta.sessionId);
      return this.draw(t);
    }
    for (const ch of s) {
      if (ch === '\r') {
        const text = t.line.trim();
        t.line = '';
        if (text) {
          t.said.push(text);
          if (!t.shell) this.onPrompt(t.meta.sessionId, text);
        }
      } else if (ch === '\x7f' || ch === '\b') t.line = t.line.slice(0, -1);
      else if (ch === '\x15') t.line = '';
      else if (ch === '\n' || ch >= ' ') t.line += ch;
    }
    this.draw(t);
  }

  resize(id: string, cols: number, rows: number): void {
    const t = this.terms.get(id);
    if (!t) return;
    t.cols = cols;
    t.rows = rows;
    this.draw(t);
  }

  kill(id: string): void {
    if (!this.terms.delete(id)) return;
    for (const cb of this.exitCbs) cb(id, 0);
  }

  onData(cb: (id: string, d: string) => void): void {
    this.dataCbs.push(cb);
  }

  onExit(cb: (id: string, code: number) => void): void {
    this.exitCbs.push(cb);
  }

  async close(): Promise<void> {
    this.terms.clear();
  }

  /** The whole screen again: cleared, then what a terminal like it would show. */
  private draw(t: Fake): void {
    const out = t.shell ? shellScreen(t) : claudeScreen(t);
    for (const cb of this.dataCbs) cb(t.id, `\x1b[2J\x1b[H${out.join('\r\n')}`);
  }
}

function claudeScreen(t: Fake): string[] {
  const rule = '─'.repeat(Math.max(20, t.cols - 1));
  const draft = t.line.split('\n');
  return [
    ' Claude Code (simulated)',
    ` ${t.meta.cwd}`,
    '',
    ...t.said.slice(-6).flatMap((x) => [`> ${x}`, '']),
    rule,
    `> ${draft[0]}`,
    ...draft.slice(1).map((l) => `  ${l}`),
    rule,
    MODE_LINE[MODES[t.mode]],
  ];
}

function shellScreen(t: Fake): string[] {
  return ['A simulation: nothing runs here.', '', ...t.said.slice(-12).map((x) => `$ ${x}`), `$ ${t.line}`];
}
