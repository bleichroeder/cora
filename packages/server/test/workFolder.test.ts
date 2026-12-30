import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { BrainEvent } from '@cora/shared';
import { gitStanding, uncommittedOf } from '../src/changes';
import { WorkFolders, folderOfActs } from '../src/workFolder';

let n = 0;
const act = (name: string, input: unknown, agentId = 'main') => ({ id: `e${++n}`, sessionId: 's', agentId, ts: n, kind: 'tool', phase: 'start', tool: { name, input } }) as unknown as BrainEvent;
const T = ['C:/code/app', 'C:/code/app/.claude/worktrees/fix', 'C:/code/app-two'];

describe('the folder the acts are about', () => {
  const at = (...c: string[]) => folderOfActs(c.map((command, i) => ({ id: `${i}`, ts: i, command })), T);
  it('a worktree inside the main checkout, however its path is written', () => {
    expect(at('cd /c/code/app/.claude/worktrees/fix && npm test')).toBe(T[1]);
    expect(at('git -C "C:\\code\\app\\.claude\\worktrees\\fix" status')).toBe(T[1]);
    expect(folderOfActs([{ id: '1', ts: 1, edit: 'C:\\code\\app\\.claude\\worktrees\\fix\\a.ts' }], T)).toBe(T[1]);
  });
  it('a folder whose name only starts the same is another one; none named: none', () => {
    expect(at('cd /c/code/app-two')).toBe(T[2]);
    expect(at('ls /c/code/app-three', 'npm test')).toBeNull();
  });
  it('the one most of them name; the latest on a tie', () => {
    expect(at('cd /c/code/app/.claude/worktrees/fix', 'cd /c/code/app/.claude/worktrees/fix', 'cd /c/code/app && git merge')).toBe(T[1]);
    expect(at('cd /c/code/app-two', 'cd /c/code/app/.claude/worktrees/fix')).toBe(T[1]);
  });
});

describe('sessions in one repository', () => {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'cora-wf-')));
  const main = join(root, 'app');
  const tree = join(root, 'fix');
  const git = (cwd: string, ...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd, stdio: 'pipe' });
  mkdirSync(main);
  git(main, 'init', '-b', 'main');
  writeFileSync(join(main, 'a.txt'), 'a');
  git(main, 'add', '.');
  git(main, 'commit', '-m', 'one');
  git(main, 'worktree', 'add', '-b', 'fix', tree);
  for (let i = 0; i < 5; i++) writeFileSync(join(main, `left lying ${i}.txt`), 'x');
  writeFileSync(join(tree, 'mine.txt'), 'x');

  const standing = async (events: BrainEvent[], s = {}) => {
    const w = new WorkFolders(() => events);
    const session = { id: 's', cwd: main, lastTs: 1e6, ...s };
    const g = await gitStanding(await w.folder(session));
    return { branch: g.branch, uncommitted: g.uncommitted, ...w.share(session, g, uncommittedOf(g)) };
  };
  it('one that only looked is not answerable for what lies in the main checkout', async () => {
    expect(await standing([act('Bash', { command: 'ls' })])).toEqual({ branch: 'main', uncommitted: 5, mine: { uncommitted: 0, commits: false } });
  });
  it('one that edited a file there answers for that file, a space in its name and all; a subagent is not the session', async () => {
    expect((await standing([act('Write', { file_path: join(main, 'left lying 2.txt') })])).mine).toEqual({ uncommitted: 1, commits: true });
    expect((await standing([act('Write', { file_path: join(main, 'left lying 2.txt') }, 'sub1')])).mine).toEqual({ uncommitted: 0, commits: false });
  });
  it('one started there that works in a worktree by path is read there, in full', async () => {
    expect(await standing([act('Bash', { command: `cd "${tree}" && npm test` })])).toEqual({ branch: 'fix', uncommitted: 1 });
  });
  it('one whose own folder is a worktree stays there, whatever it names', async () => {
    expect((await standing([act('Bash', { command: `cd "${main}" && git merge fix` })], { cwd: tree })).branch).toBe('fix');
  });
  it('reads only what is new after the first time', async () => {
    const asked: number[] = [];
    const w = new WorkFolders((_id, since) => (asked.push(since), []));
    w.work({ id: 's', lastTs: 100_000 });
    w.work({ id: 's', lastTs: 100_000 });
    w.work({ id: 's', lastTs: 200_000 });
    expect(asked).toEqual([0, 40_000]);
  });
});
