import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import { MailWatches } from '../src/mailWatches';
import { projectCard, projectNews } from '../src/projectCard';
import { claimItem, itemFull, itemLine, queryItems } from '../src/projectItems';
import { Projects } from '../src/projects';
import { startServer } from '../src/server';

/**
 * Projects once carried teams (seats, groups, routes, a builder's draft). Teams are gone: a projects.json an older Cora
 * wrote still loads whole, with every project, post and item, and reads as a plain project.
 */

const PID = 'f5b6a1c2d3e4';
const TRI = 'aaaa0000-0000-0000-0000-000000000001';
const MON = 'bbbb0000-0000-0000-0000-000000000002';
const ENG = 'cccc0000-0000-0000-0000-000000000003';
const T0 = 1_790_000_000_000;

const seat = (id: string, name: string, max = 1) => ({ id, name, instructions: `Be ${id}.`, agent: { permissionMode: 'acceptEdits' }, skills: [], folder: { path: 'C:/work/ops' }, count: { min: 1, max }, startup: { prompt: 'Start.' }, limits: { turnsPerHour: 40, quiet: { from: '22:00', to: '06:00' } } });
const TEAM = {
  version: 3,
  lead: 'triage',
  seats: [seat('triage', 'Triage'), seat('monitor', 'Monitor'), seat('eng', 'Engineer', 2)],
  groups: [{ id: 'engineers', name: 'Engineers', members: ['eng'], dispatch: 'claim', grow: { seat: 'eng', max: 2 } }],
  labels: [{ id: 'issue', name: 'Issue', values: ['encoder', 'network'] }],
  routes: [{ id: 'r-mon', from: ['seat:monitor'], to: 'seat:triage', kinds: ['report'], wake: 'auto' }, { id: 'r-eng', from: ['seat:triage'], to: 'group:engineers', kinds: ['handoff'], wake: 'ask' }],
  fallback: 'seat:triage',
  escalation: [{ when: 'unclaimed', after: 10, then: ['reoffer', 'tell-lead'] }],
};

/** A project as a Cora with teams kept it: a team that was up, a refused post, a group offer, seat-assigned members. */
const fixture = () => ({
  projects: [
    {
      id: PID,
      name: 'Ops drill',
      color: '#60a5fa',
      createdAt: T0,
      sessions: [TRI, MON, ENG],
      team: TEAM,
      teamHistory: [{ version: 2, at: T0 + 1, by: 'you', team: { ...TEAM, version: 2 } }],
      teamUp: true,
      teamDown: ['monitor'],
      teamRestart: ['eng'],
      teamTrim: ['eng'],
      teamProposal: { team: { ...TEAM, seats: TEAM.seats.slice(0, 2) }, why: 'One engineer is enough.', by: TRI, at: T0 + 2, base: 3 },
      teamLayout: { pos: { triage: { x: 10, y: 20 } } },
      builderDraft: { team: TEAM, rev: 4, by: 'cora', base: 3, at: T0 + 3, turns: [{ id: 't1', at: T0 + 3, summary: 'Added a seat', before: TEAM, after: TEAM }], session: 'dddd0000-0000-0000-0000-000000000004' },
      builderRev: 4,
      leadNone: true,
      coordination: true,
      brief: 'Keep the drill stations up.',
      briefAt: T0,
      decisions: [{ id: 'p-decision', text: 'Station A goes first.', by: TRI, at: T0 + 10 }],
      thread: [
        { id: 'p-decision', by: TRI, kind: 'decision', text: 'Station A goes first.', at: T0 + 10, seat: 'triage' },
        { id: 'p-pinned', by: 'you', kind: 'note', text: 'The drill ends at 18:00.', at: T0 + 11, pinned: true },
        { id: 'p-report', by: MON, kind: 'report', text: '[labels: issue=encoder]\nStation A: no video', at: T0 + 12, to: [TRI], seat: 'monitor', labels: { issue: 'encoder' }, deliveredTo: [TRI] },
        // a message the routes refused: never sent
        { id: 'p-refused', by: MON, kind: 'note', text: 'Engineer, restart encoder 3.', at: T0 + 13, to: [ENG], seat: 'monitor', labels: { issue: 'encoder' }, blocked: true },
        // work offered to a group: its post, and the incident that carries it
        { id: 'p-offer', by: TRI, kind: 'handoff', text: 'Encoder 3 is down: take it.', at: T0 + 14, to: [ENG], item: 'i-offered', seat: 'triage', labels: { issue: 'encoder' } },
        { id: 'p-question', by: ENG, kind: 'question', text: 'Which rack?', at: T0 + 15, to: ['user'], seat: 'eng' },
      ],
      members: {
        [TRI]: { hears: 'everything', canPost: true, wakes: true, heardTo: T0 + 15, seat: 'triage', role: 'Hub' },
        [MON]: { hears: 'brief', canPost: true, wakes: false, heardTo: T0 + 15, seat: 'monitor' },
        [ENG]: { hears: 'everything', canPost: true, wakes: true, heardTo: T0 + 12, seat: 'eng', instance: 2, handle: 'engineer-2-f5b6' },
      },
      waiting: [{ post: 'p-refused', to: ENG, since: T0 + 13 }, { post: 'p-offer', to: ENG, since: T0 + 14 }],
      autoWake: true,
      items: [
        { id: 'i-offered', kind: 'incident', title: 'Encoder 3 is down', state: 'open', severity: 'high', openedBy: TRI, openedAt: T0 + 14, updatedBy: TRI, updatedAt: T0 + 14, notes: [{ by: TRI, at: T0 + 14, text: 'Encoder 3 is down: take it.' }], offeredTo: 'engineers', route: 'r-eng', labels: { issue: 'encoder' } },
        { id: 'i-owned', kind: 'incident', title: 'Station A: no video', state: 'working', severity: 'critical', owner: TRI, ownedAt: T0 + 12, openedBy: TRI, openedAt: T0 + 12, updatedBy: TRI, updatedAt: T0 + 12, notes: [] },
        // a task offered to a group: its owner is the group's id
        { id: 'i-task', kind: 'task', title: 'Replace the spare encoder', state: 'queued', rank: 1, owner: 'engineers', ownedAt: T0 + 16, openedBy: TRI, openedAt: T0 + 16, updatedBy: TRI, updatedAt: T0 + 16, notes: [], moves: [{ at: T0 + 16, by: TRI, field: 'owner', to: 'engineers' }] },
        { id: 'i-known', kind: 'known', title: 'Station C flaps at noon', state: 'approved', rule: 'drop its alerts', openedBy: MON, openedAt: T0 + 5, updatedBy: 'you', updatedAt: T0 + 6, notes: [] },
        { id: 'i-closed', kind: 'incident', title: 'Station B: audio', state: 'resolved', severity: 'low', owner: MON, cause: 'a loose cable', fix: 'reseated', openedBy: TRI, openedAt: T0 + 1, updatedBy: MON, updatedAt: T0 + 4, closedAt: T0 + 4, notes: [] },
      ],
      lead: TRI,
    },
    { id: 'aaaabbbbcccc', name: 'Plain', color: '#3ddc97', createdAt: T0, archivedAt: T0 + 50, upWhenArchived: true, sessions: [], coordination: false, brief: '', briefAt: T0, decisions: [], thread: [], members: {} },
  ],
});

/** Every key a team left on a project, its members, posts and items. */
const TEAM_KEYS = ['team', 'teamHistory', 'teamUp', 'teamDown', 'teamRestart', 'teamTrim', 'teamStoodDown', 'teamProposal', 'teamLayout', 'builderDraft', 'builderSession', 'builderRev', 'leadNone', 'upWhenArchived', 'seat', 'instance', 'handle', 'labels', 'blocked', 'offeredTo', 'route'];
const keysIn = (x: unknown, out = new Set<string>()): Set<string> => {
  if (Array.isArray(x)) x.forEach((y) => keysIn(y, out));
  else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) (out.add(k), keysIn(v, out));
  return out;
};

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cora-from-teams-'));
  file = join(dir, 'projects.json');
  writeFileSync(file, JSON.stringify(fixture()));
});
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

describe('a projects.json from when projects had teams', () => {
  it('loads whole: every project, post and item, and loading alone neither rewrites the file nor sets it aside', () => {
    const before = readFileSync(file, 'utf8');
    const ps = new Projects(file, () => T0 + 100);
    expect(readdirSync(dir)).toEqual(['projects.json']);
    expect(readFileSync(file, 'utf8')).toBe(before);
    expect(ps.list().map((p) => p.name)).toEqual(['Ops drill', 'Plain']);
    const p = ps.get(PID)!;
    expect(p).toMatchObject({ name: 'Ops drill', coordination: true, brief: 'Keep the drill stations up.', lead: TRI, autoWake: true, sessions: [TRI, MON, ENG] });
    expect(p.thread.map((x) => x.id)).toEqual(['p-decision', 'p-pinned', 'p-report', 'p-refused', 'p-offer', 'p-question']);
    expect(p.thread.map((x) => x.text)).toEqual(fixture().projects[0].thread!.map((x) => x.text));
    expect(p.items!.map((i) => i.id)).toEqual(['i-offered', 'i-owned', 'i-task', 'i-known', 'i-closed']);
    expect(p.decisions).toEqual([{ id: 'p-decision', text: 'Station A goes first.', by: TRI, at: T0 + 10 }]);
    // the archived one is still archived
    expect(ps.get('aaaabbbbcccc')!.archivedAt).toBe(T0 + 50);
  });

  it("what was only a team's is gone from what Cora holds (and so from what the screens are sent); the rest of each member, post and item stays", () => {
    const ps = new Projects(file, () => T0 + 100);
    expect([...keysIn(ps.list())].filter((k) => TEAM_KEYS.includes(k))).toEqual([]);
    const p = ps.get(PID)!;
    // a seat-assigned member is a plain member: what it hears and may do, and the role you named it
    expect(p.members[TRI]).toEqual({ hears: 'everything', canPost: true, wakes: true, heardTo: T0 + 15, role: 'Hub' });
    expect(p.members[MON]).toEqual({ hears: 'brief', canPost: true, wakes: false, heardTo: T0 + 15 });
    expect(p.members[ENG]).toEqual({ hears: 'everything', canPost: true, wakes: true, heardTo: T0 + 12 });
    expect(p.thread.find((x) => x.id === 'p-report')).toEqual({ id: 'p-report', by: MON, kind: 'report', text: '[labels: issue=encoder]\nStation A: no video', at: T0 + 12, to: [TRI], deliveredTo: [TRI] });
    expect(p.thread.find((x) => x.id === 'p-pinned')).toMatchObject({ pinned: true });
  });

  it('a refused message stays on the board as its writer took it back: never delivered, never waited for, never on the card', () => {
    const ps = new Projects(file, () => T0 + 100);
    const p = ps.get(PID)!;
    expect(p.thread.find((x) => x.id === 'p-refused')).toEqual({ id: 'p-refused', by: MON, kind: 'note', text: 'Engineer, restart encoder 3.', at: T0 + 13, to: [ENG], withdrawn: true });
    expect(p.waiting).toEqual([{ post: 'p-offer', to: ENG, since: T0 + 14 }]);
    const who = (x: string) => x;
    // its receiver hears that it was taken back, and the offer that waits for it in full
    const news = projectNews(p, ENG, p.members[ENG].heardTo!, who)!;
    expect(news).toContain(`- [note] [withdrawn] ${MON} (post p-refused)`);
    expect(news).toContain(`- [handoff] ${TRI} (post p-offer, item i-offered): Encoder 3 is down: take it.`);
    expect(projectCard(p, ENG, (x) => ({ name: x, state: 'idle' }), who, true)).not.toContain('restart encoder 3');
  });

  it('a group offer is a plain post and an unowned item: the incident anyone claims, the task the lead assigns', () => {
    const ps = new Projects(file, () => T0 + 100);
    const p = ps.get(PID)!;
    expect(p.thread.find((x) => x.id === 'p-offer')).toEqual({ id: 'p-offer', by: TRI, kind: 'handoff', text: 'Encoder 3 is down: take it.', at: T0 + 14, to: [ENG], item: 'i-offered' });
    const offered = p.items!.find((i) => i.id === 'i-offered')!;
    expect(offered).toMatchObject({ kind: 'incident', state: 'open', severity: 'high', notes: [{ by: TRI, at: T0 + 14, text: 'Encoder 3 is down: take it.' }] });
    expect(offered.owner).toBeUndefined();
    const task = p.items!.find((i) => i.id === 'i-task')!;
    expect(task).toMatchObject({ kind: 'task', state: 'queued', rank: 1, moves: [{ field: 'owner', to: 'engineers' }] });
    expect(task.owner).toBeUndefined();
    expect(task.ownedAt).toBeUndefined();
    // an item a member owned is still that member's
    expect(p.items!.find((i) => i.id === 'i-owned')).toMatchObject({ owner: TRI, ownedAt: T0 + 12 });
    expect(ps.item(PID, (q, now) => claimItem(q, ENG, 'i-offered', now))).toMatchObject({ ok: true, item: { owner: ENG, state: 'working' } });
    expect(ps.item(PID, (q, now) => claimItem(q, ENG, 'i-task', now))).toEqual({ ok: false, error: 'Nobody has it: the lead assigns tasks.' });
  });

  it('it reads as a plain project: the card, the items and the log, with no word of a team', () => {
    const ps = new Projects(file, () => T0 + 100);
    const p = ps.get(PID)!;
    const who = (x: string) => x;
    const card = projectCard(p, MON, (x) => ({ name: x, state: 'idle' }), who, true);
    expect(card).toContain('You\'re in the project "Ops drill" with 2 other sessions.');
    expect(card).toContain('Decisions:\n- Station A goes first.');
    expect(card).toContain('Pinned notes:\n- The drill ends at 18:00. (you)');
    expect(card).toContain('Known issues (approved):\n- Station C flaps at noon · rule: drop its alerts (item i-known)');
    expect(card).toContain(`- "${TRI}" [Hub, lead] (${TRI}): idle`);
    expect(card).toContain(`The lead (${TRI}) opens incidents`);
    expect(card).not.toMatch(/team|seat|route|group/i);
    expect(queryItems(p, {}).map((i) => i.id)).toEqual(['i-owned', 'i-offered', 'i-known', 'i-task']);
    expect(queryItems(p, { open: false }).map((i) => i.id)).toEqual(['i-closed']);
    expect(itemLine(p.items!.find((i) => i.id === 'i-task')!, who, T0 + 100)).toContain('[task · queued · rank 1] Replace the spare encoder (item i-task) · unowned · ');
    expect(itemFull(p.items!.find((i) => i.id === 'i-offered')!, who, T0 + 100)).toContain('Encoder 3 is down: take it.');
  });

  it('the next save writes it without the team, and it loads again the same', () => {
    const ps = new Projects(file, () => T0 + 100);
    const held = JSON.parse(JSON.stringify(ps.list()));
    expect(ps.post(PID, 'you', 'note', 'Still here.')).toBeTruthy();
    const saved = JSON.parse(readFileSync(file, 'utf8')) as { projects: unknown[] };
    expect([...keysIn(saved)].filter((k) => TEAM_KEYS.includes(k))).toEqual([]);
    const again = new Projects(file, () => T0 + 200);
    expect(again.get(PID)!.thread.map((x) => x.id).slice(0, 6)).toEqual(['p-decision', 'p-pinned', 'p-report', 'p-refused', 'p-offer', 'p-question']);
    expect(again.get(PID)!.thread.at(-1)).toMatchObject({ by: 'you', kind: 'note', text: 'Still here.' });
    expect({ ...again.get(PID)!, thread: again.get(PID)!.thread.slice(0, 6) }).toEqual(held[0]);
    expect(again.get('aaaabbbbcccc')).toEqual(held[1]);
  });

  it('the lead you (or a team) had picked stays the lead, and "no lead" is just no lead', () => {
    const ps = new Projects(file, () => T0 + 100);
    expect(ps.update(PID, { lead: null })!.lead).toBeUndefined();
    expect(ps.update(PID, { lead: MON })!.lead).toBe(MON);
    ps.leave(PID, MON);
    expect(ps.get(PID)!.lead).toBeUndefined();
  });
});

describe("a team seat's standing email watch, kept by an older Cora", () => {
  it('is not loaded (nothing would answer for it); the watches you set are', () => {
    const f = join(dir, 'mail-watches.json');
    const w = { about: 'alerts', from: 'alerts@acme.com', query: 'in:inbox', mode: 'every', then: 'triage it', act: 'do', reply: 'ask', sessionId: TRI, by: 'Triage', createdAt: T0, until: Date.now() + 3_600_000, hits: 2 };
    writeFileSync(f, JSON.stringify([{ ...w, id: `team-${PID}-triage-0` }, { ...w, id: `team-${PID}-analyst-enc-12` }, { ...w, id: '1a2b3c4d', mode: 'once', by: 'orion' }]));
    expect(new MailWatches({ file: f }).list().map((x) => x.id)).toEqual(['1a2b3c4d']);
  });
});

describe('a Cora started on a data folder from when projects had teams', () => {
  it("serves the project whole, has no team routes or tools, starts its sessions without the team's plugin, and deletes nothing a team wrote", async () => {
    // what a team wrote beside the projects: its plugin, its seats' files, its builder's folder, a wake card for an offer
    const left = [join(dir, 'team-plugins', PID, '.claude-plugin', 'plugin.json'), join(dir, 'team-plugins', PID, 'agents', 'triage.md'), join(dir, 'teams', PID, 'triage.prompt.md'), join(dir, 'teams', PID, 'triage.settings.json'), join(dir, 'builder', PID, 'prompt.md')];
    for (const f of left) (mkdirSync(join(f, '..'), { recursive: true }), writeFileSync(f, f.endsWith('.json') ? '{}' : 'x'));
    writeFileSync(join(dir, 'project-wakes.json'), JSON.stringify({ wakes: [{ id: 'w-offer', project: PID, from: 'cora', to: ENG, text: '(from Triage:) Encoder 3 is down: take it.', at: T0 + 14, offer: true }, { id: 'w-plain', project: PID, from: TRI, to: ENG, text: 'Which rack is it?', at: T0 + 20, post: 'p-offer' }], offers: [['w-offer', `${PID}|i-offered`]] }));
    const spawned: string[][] = [];
    const fakeSpawn = (f: string, args: string[]) => (spawned.push([f, ...args]), { onData() {}, onExit() {}, write() {}, resize() {}, kill() {} });
    const srv = await startServer(loadConfig({ dataDir: dir, dbPath: join(dir, 'db.sqlite'), projectsDir: join(dir, 'p'), hookToken: 'hooktok', uiToken: 'u', clientDir: join(tmpdir(), 'nope') }), { tail: false, listen: false, ci: false, security: false, spawn: fakeSpawn as never, pluginDir: join(dir, 'claude-plugin') });
    try {
      const h = { cookie: 'ab_session=u', origin: 'http://127.0.0.1:4317' };
      const now = Date.now();
      for (const [id, alias] of [[TRI, 'Triage'], [MON, 'Monitor'], [ENG, 'Engineer 2']]) srv.store.upsertSession({ id, alias, cwd: dir, state: 'ended', startedAt: now, lastTs: now } as never);
      const got = (await srv.app.inject({ url: '/api/projects', headers: h })).json();
      const p = got.projects.find((x: { id: string }) => x.id === PID);
      expect(p.thread.map((x: { id: string }) => x.id)).toEqual(['p-decision', 'p-pinned', 'p-report', 'p-refused', 'p-offer', 'p-question']);
      expect(p.items.map((x: { id: string }) => x.id)).toEqual(['i-offered', 'i-owned', 'i-task', 'i-known', 'i-closed']);
      expect([...keysIn(got.projects)].filter((k) => TEAM_KEYS.includes(k))).toEqual([]);
      // the offer's wake card went with the team; a member's own stays
      expect(got.wakes.map((w: { id: string }) => w.id)).toEqual(['w-plain']);
      expect([...keysIn(got.wakes)]).not.toContain('offer');
      // no team, builder or route-check routes
      for (const [method, url] of [['GET', `/api/projects/${PID}/team`], ['POST', `/api/projects/${PID}/team/bring-up`], ['GET', `/api/projects/${PID}/builder`], ['POST', `/api/projects/${PID}/builder/talk`], ['POST', '/api/mod/route']] as const)
        expect((await srv.app.inject({ method, url, headers: { ...h, 'x-cora-token': 'hooktok' }, payload: method === 'POST' ? {} : undefined })).statusCode).toBe(404);
      // a member's tools: the project's, none for a team
      const mcp = (payload: object) => srv.app.inject({ method: 'POST', url: '/mcp', headers: { 'x-cora-token': 'hooktok', 'x-cora-session': TRI, accept: 'application/json, text/event-stream', 'content-type': 'application/json' }, payload });
      const tools = (await mcp({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).json().result.tools.map((t: { name: string }) => t.name) as string[];
      expect(tools).toEqual(expect.arrayContaining(['project_read', 'project_post', 'project_edit', 'project_items', 'project_item', 'project_claim', 'project_annotate', 'project_close']));
      expect(tools.filter((t) => /team/.test(t))).toEqual([]);
      // it reads its thread (the refused message as taken back), and a post to another member goes: no route refuses it
      const read = (await mcp({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'project_read', arguments: {} } })).json().result.content[0].text as string;
      expect(read).toContain('[note, withdrawn] "Monitor" to "Engineer 2" (post p-refused): Engineer, restart encoder 3.');
      expect(read).not.toMatch(/blocked|This project has a team/);
      const posted = (await mcp({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'project_post', arguments: { kind: 'direct', text: 'Engineer, restart encoder 3.', to: [ENG] } } })).json().result;
      expect(posted.isError).toBeFalsy();
      expect(srv.projects.get(PID)!.thread.filter((x) => x.kind === 'direct')).toEqual([expect.objectContaining({ by: TRI, text: 'Engineer, restart encoder 3.', to: [ENG] })]);
      // a member that held a seat comes back as a plain session: Cora's own plugin, never the team's, no agent of a seat
      expect((await srv.app.inject({ method: 'POST', url: '/api/terminals', headers: h, payload: { mode: 'resume', sessionId: TRI, cwd: dir } })).statusCode).toBe(200);
      const args = spawned.at(-1)!;
      expect(args.filter((a, i) => args[i - 1] === '--plugin-dir')).toEqual([join(dir, 'claude-plugin')]);
      expect(args).not.toContain('--agent');
      expect(args.join(' ')).not.toMatch(/team-plugins|cora-team/);
    } finally {
      await srv.close();
    }
    // nothing a team wrote was removed: they are the user's to delete
    for (const f of left) expect(existsSync(f)).toBe(true);
  });
});
