import { describe, expect, it } from 'vitest';
import { branchWords, memberRows, repoRows, tally, type OvSession } from '../src/lib/projectOverview';
import type { GitStanding } from '../src/lib/standing';

const git = (p: Partial<GitStanding> = {}): GitStanding => ({ repo: true, root: 'C:\\code\\app', shared: 'C:\\code\\app', branch: 'main', uncommitted: 0, last: { hash: 'a1', subject: 's', at: 10 }, remote: true, upstream: { name: 'origin/main', ahead: 0, behind: 0 }, heldBy: [], ...p });
const S = (id: string, state: string, p: Partial<OvSession> = {}): OvSession => ({ id, state, ...p });

describe('a project\'s sessions, the ones that need you first', () => {
  it('needing an answer, asked (longest wait first), working, resting with unfinished work, the rest, ended', () => {
    const sessions = [S('rest', 'idle'), S('ended', 'ended'), S('open', 'idle'), S('work', 'working', { turnAt: 5 }), S('asked2', 'idle', { waiting: { since: 200, ask: 'Push it?' } }), S('needs', 'needs-you'), S('asked1', 'idle', { waiting: { since: 100, ask: 'Merge it?', said: 'Done.' } })];
    const rows = memberRows(sessions, { open: git({ uncommitted: 3 }), rest: git() });
    expect(rows.map((r) => r.id)).toEqual(['needs', 'asked1', 'asked2', 'work', 'open', 'rest', 'ended']);
    expect(rows.map((r) => r.kind)).toEqual(['needs', 'asked', 'asked', 'working', 'open', 'rest', 'ended']);
    expect(rows[1]).toMatchObject({ ask: 'Merge it?', said: 'Done.', since: 100 });
    expect(rows[4].facts.map((f) => f.text)).toEqual(['3 files uncommitted', 'Pushed']);
    expect(tally(rows)).toEqual({ needs: 1, asked: 2, working: 1, open: 1, rest: 1, ended: 1 });
  });
  it('a working session with a question from its last turn is working; an ended one says nothing of git', () => {
    const rows = memberRows([S('a', 'working', { waiting: { since: 1, ask: 'Old?' } }), S('b', 'ended')], { b: git({ uncommitted: 2 }) });
    expect(rows[0]).toMatchObject({ kind: 'working' });
    expect(rows[0].ask).toBeUndefined();
    expect(rows[1].facts).toEqual([]);
  });
});

describe('a project\'s repositories and the branches its sessions are on', () => {
  it('worktrees of one repository are one repository; a shared folder counts its files once', () => {
    const wt = { root: 'C:\\code\\app\\.wt\\feat', shared: 'C:\\code\\app', branch: 'feat/x', base: { name: 'main', ahead: 2 }, upstream: undefined };
    const repos = repoRows(['a', 'b', 'c', 'd', 'none'], { a: git({ ...wt, uncommitted: 4 }), b: git({ ...wt, uncommitted: 4 }), c: git(), d: git({ root: 'C:\\code\\other', shared: 'C:\\code\\other', remote: false, upstream: undefined }), none: { repo: false, uncommitted: 0, remote: false, heldBy: [] } });
    expect(repos.map((r) => r.name)).toEqual(['app', 'other']);
    const app = repos[0];
    expect(app.base).toBe('main');
    expect(app.branches.map((b) => [b.branch, b.sessions, b.uncommitted, b.unpushed, b.ahead, b.settled])).toEqual([
      ['feat/x', ['a', 'b'], 4, null, 2, false],
      ['main', ['c'], 0, 0, undefined, true],
    ]);
    expect(repos[1].branches[0].unpushed).toBeUndefined();
    expect(repos[1].branches[0].settled).toBe(true);
  });
  it('a branch is settled once it is committed, pushed and in the main branch (or another checked-out branch holds it)', () => {
    const one = (p: Partial<GitStanding>) => repoRows(['a'], { a: git({ branch: 'w', upstream: { name: 'origin/w', ahead: 0, behind: 0 }, ...p }) })[0].branches[0];
    expect(one({ base: { name: 'main', ahead: 1 } }).settled).toBe(false);
    expect(one({ base: { name: 'main', ahead: 0 }, heldBy: ['main'] }).settled).toBe(true);
    expect(one({ base: { name: 'main', ahead: 3 }, heldBy: ['live'] }).settled).toBe(true);
    expect(one({ base: { name: 'main', ahead: 0 }, upstream: { name: 'origin/w', ahead: 2, behind: 0 } }).settled).toBe(false);
  });
  it('a branch in a few words, what is not finished first', () => {
    const b = repoRows(['a'], { a: git({ branch: 'w', uncommitted: 1, upstream: { name: 'o/w', ahead: 2, behind: 0 }, base: { name: 'main', ahead: 2 } }) })[0];
    expect(branchWords(b.branches[0], b.base).map((w) => w.text)).toEqual(['1 file uncommitted', '2 commits not pushed', '2 commits not in main']);
    const done = repoRows(['a'], { a: git({ branch: 'w', base: { name: 'main', ahead: 0 }, heldBy: ['main'] }) })[0];
    expect(branchWords(done.branches[0], done.base).map((w) => w.text)).toEqual(['pushed', 'in main']);
    const local = repoRows(['a'], { a: git({ remote: false, upstream: undefined }) })[0];
    expect(branchWords(local.branches[0]).map((w) => w.text)).toEqual(['clean']);
  });
});
