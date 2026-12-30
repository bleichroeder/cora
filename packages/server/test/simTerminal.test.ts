import { describe, expect, it } from 'vitest';
import { inputBoxText } from '@cora/shared';
import { claudeMode } from '../src/screen';
import { SimBackend } from '../src/simTerminal';

const meta = (mode: 'resume' | 'shell' = 'resume') => ({ sessionId: 'sim-api-0001', cwd: 'C:\\code\\orion-api', mode, startedAt: 0 });
const opts = { cwd: 'C:\\code\\orion-api', cols: 80, rows: 24, env: {} };
/** the screen as its last redraw left it */
const screenOf = (b: SimBackend) => {
  let last = '';
  b.onData((_id, d) => (last = d));
  return () => last.replace(/\x1b\[2J\x1b\[H/, '').split('\r\n');
};

describe("a simulation's stand-in terminal", () => {
  it('shows an input box Cora reads as Claude Code’s, with what is typed in it', () => {
    const b = new SimBackend();
    const screen = screenOf(b);
    b.spawn('t1', 'claude', [], opts, meta());
    b.write('t1', 'fix the test');
    expect(inputBoxText(screen())).toBe('fix the test');
    expect(claudeMode(screen())).toBe('default');
  });

  it('hands a sent line to the session, and empties the box', () => {
    const b = new SimBackend();
    const screen = screenOf(b);
    const got: string[] = [];
    b.onPrompt = (sid, text) => got.push(`${sid}:${text}`);
    b.spawn('t1', 'claude', [], opts, meta());
    b.write('t1', '\x1b[200~run the tests\x1b[201~');
    b.write('t1', '\r');
    expect(got).toEqual(['sim-api-0001:run the tests']);
    expect(inputBoxText(screen())).toBe('');
    // nothing typed: nothing sent
    b.write('t1', '\r');
    expect(got).toHaveLength(1);
  });

  it('steps the permission mode on Shift+Tab, as Claude Code does', () => {
    const b = new SimBackend();
    const screen = screenOf(b);
    b.spawn('t1', 'claude', [], opts, meta());
    b.write('t1', '\x1b[Z');
    expect(claudeMode(screen())).toBe('acceptEdits');
    b.write('t1', '\x1b[Z');
    expect(claudeMode(screen())).toBe('plan');
  });

  it('Esc clears the draft and tells the session; a shell tab sends nothing to it', () => {
    const b = new SimBackend();
    const screen = screenOf(b);
    let stops = 0;
    const got: string[] = [];
    b.onInterrupt = () => stops++;
    b.onPrompt = (_s, t) => got.push(t);
    b.spawn('t1', 'claude', [], opts, meta());
    b.write('t1', 'half a thought');
    b.write('t1', '\x1b');
    expect(stops).toBe(1);
    expect(inputBoxText(screen())).toBe('');
    b.spawn('t2', 'bash', [], opts, meta('shell'));
    b.write('t2', 'ls\r');
    expect(got).toEqual([]);
    expect(screen().join('\n')).toContain('$ ls');
  });

  it('ends when killed', () => {
    const b = new SimBackend();
    const ended: string[] = [];
    b.onExit((id) => ended.push(id));
    b.spawn('t1', 'claude', [], opts, meta());
    b.kill('t1');
    b.kill('t1');
    expect(ended).toEqual(['t1']);
  });
});
