import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { MAX_BRIEF, MAX_DECISION, MAX_POST, MAX_POSTS, MEMBER_DEFAULTS, MEMBER_ON, POST_KINDS, PROJECT_COLORS, type Decision, type MemberSettings, type Post, type PostKind, type Project, type ProjectHears, type Waiting } from '@cora/shared';

const id = () => randomBytes(6).toString('hex');
/** How long a post waits for a member Cora can't reach before its sender is told it couldn't be delivered. */
export const UNDELIVERED_MS = 10 * 60_000;

/**
 * Waiting posts whose member Cora can't reach (`reachable`: hosted here, or its mod asking for messages): those it has
 * waited UNDELIVERED_MS for, not yet marked (`lost`), and marked ones whose member is reachable again (`back`).
 */
export function undeliveredWaits(p: Project, now: number, reachable: (sid: string) => boolean): { lost: Waiting[]; back: Waiting[] } {
  const lost: Waiting[] = [];
  const back: Waiting[] = [];
  for (const w of p.waiting ?? []) {
    if (!p.thread.some((x) => x.id === w.post)) continue;
    const ok = reachable(w.to);
    if (w.undelivered && ok) back.push(w);
    else if (!w.undelivered && !ok && now - w.since >= UNDELIVERED_MS) lost.push(w);
  }
  return { lost, back };
}
const HEARS: ProjectHears[] = ['nothing', 'brief', 'everything'];

/**
 * Projects: kept on the server (~/.cora/projects.json), so they
 * follow you to every device. A session is in at most one project: added to one, it leaves any other.
 */
export class Projects {
  private all: Project[] = [];
  /** something changed (the app publishes them) */
  onChange?: () => void;
  /** a member left the project */
  onMember?: (pid: string, sid: string) => void;
  constructor(private file: string | null, private now: () => number = Date.now) {
    if (file && existsSync(file)) {
      try {
        const j = JSON.parse(readFileSync(file, 'utf8')) as { projects?: Project[] };
        this.all = (j.projects ?? []).filter((p) => p && typeof p.id === 'string' && Array.isArray(p.sessions));
        // a file an older Cora wrote, when projects had teams: its projects, posts and items stay; what was a team's goes
        for (const p of this.all) withoutTeam(p);
        // a decision whose post was taken back (by an older Cora, which left it on the card): it's no longer one
        for (const p of this.all) {
          const gone = new Set((p.thread ?? []).filter((x) => x.kind === 'decision' && x.withdrawn).map((x) => x.id));
          if (gone.size && p.decisions?.some((d) => gone.has(d.id))) p.decisions = p.decisions.filter((d) => !gone.has(d.id));
        }
      } catch {
        /* a broken file: none (better than not starting) */
      }
    }
  }

  list(): Project[] {
    return this.all.map((p) => ({ ...p }));
  }
  get(pid: string): Project | undefined {
    return this.all.find((p) => p.id === pid);
  }
  /** The project a session is in (an archived one counts: it's still where it belongs). */
  projectOf(sid: string): Project | undefined {
    return this.all.find((p) => p.sessions.includes(sid));
  }

  create(name: string, color?: string): Project {
    const t = this.now();
    const p: Project = { id: id(), name: name.trim().slice(0, 60) || 'Project', color: validColor(color) ?? PROJECT_COLORS[this.all.length % PROJECT_COLORS.length], createdAt: t, sessions: [], coordination: true, brief: '', briefAt: t, decisions: [], thread: [], members: {} };
    this.all.push(p);
    this.changed();
    return p;
  }

  update(pid: string, patch: { name?: unknown; color?: unknown; brief?: unknown; coordination?: unknown; shade?: unknown; autoWake?: unknown; wakeLimit?: unknown; lead?: unknown; coraRoutes?: unknown }): Project | null {
    const p = this.get(pid);
    if (!p) return null;
    if (typeof patch.name === 'string' && patch.name.trim()) p.name = patch.name.trim().slice(0, 60);
    const c = validColor(patch.color);
    if (c) p.color = c;
    if (typeof patch.brief === 'string' && patch.brief !== p.brief) {
      p.brief = patch.brief.slice(0, MAX_BRIEF);
      p.briefAt = this.now();
    }
    if (typeof patch.coordination === 'boolean') {
      // turned on: members still on the organisation-only defaults hear it, post, and may ask to wake (as a new project's)
      if (patch.coordination && !p.coordination)
        for (const [sid, m] of Object.entries(p.members)) if (m.hears === 'nothing' && !m.canPost && !m.wakes) p.members[sid] = { ...m, ...MEMBER_ON };
      p.coordination = patch.coordination;
    }
    // the lead: a member, or none
    const lead = p.lead;
    if (patch.lead === null || patch.lead === '') delete p.lead;
    else if (typeof patch.lead === 'string' && p.sessions.includes(patch.lead)) p.lead = patch.lead;
    if (p.lead !== lead) p.briefAt = this.now();
    if (patch.coraRoutes === true) p.coraRoutes = true;
    else if (patch.coraRoutes === false) delete p.coraRoutes;
    if (patch.autoWake === true) p.autoWake = true;
    else if (patch.autoWake === false) delete p.autoWake;
    // its wake limit: 'none', a whole number 1-60, or back to the default (null)
    if (patch.wakeLimit === 'none') p.wakeLimit = 'none';
    else if (typeof patch.wakeLimit === 'number' && Number.isInteger(patch.wakeLimit) && patch.wakeLimit >= 1 && patch.wakeLimit <= 60) p.wakeLimit = patch.wakeLimit;
    else if (patch.wakeLimit === null) delete p.wakeLimit;
    if (patch.shade === true) p.shade = true;
    else if (patch.shade === false) delete p.shade;
    this.changed();
    return p;
  }

  /** Archived, or back. */
  archive(pid: string, on: boolean): { ok: boolean } {
    const p = this.get(pid);
    if (!p) return { ok: false };
    if (on) p.archivedAt = this.now();
    else delete p.archivedAt;
    this.changed();
    return { ok: true };
  }

  /** Your order for them (ids in the order you want; any left out keep their place after). */
  reorder(ids: string[]): void {
    const at = new Map(ids.map((x, i) => [x, i]));
    const n = this.all.length;
    this.all = [...this.all].sort((a, b) => (at.get(a.id) ?? n + this.all.indexOf(a)) - (at.get(b.id) ?? n + this.all.indexOf(b)));
    this.changed();
  }

  /** Your order for its sessions (ids in the order you want; any left out keep their place after). */
  orderMembers(pid: string, ids: string[]): boolean {
    const p = this.get(pid);
    if (!p) return false;
    const at = new Map(ids.map((x, i) => [x, i]));
    const n = p.sessions.length;
    p.sessions = [...p.sessions].sort((a, b) => (at.get(a) ?? n + p.sessions.indexOf(a)) - (at.get(b) ?? n + p.sessions.indexOf(b)));
    this.changed();
    return true;
  }

  /** Delete for good (only from the archive). */
  remove(pid: string): boolean {
    const n = this.all.length;
    this.all = this.all.filter((p) => p.id !== pid);
    if (this.all.length !== n) this.changed();
    return this.all.length !== n;
  }

  /** A session into a project (out of any other): in a coordinating project it hears, posts and may ask to wake; else nothing. */
  add(pid: string, sid: string): boolean {
    const p = this.get(pid);
    if (!p || !sid) return false;
    for (const o of this.all)
      if (o !== p && o.sessions.includes(sid)) {
        o.sessions = o.sessions.filter((s) => s !== sid);
        delete o.members[sid];
        this.onMember?.(o.id, sid);
      }
    if (!p.sessions.includes(sid)) p.sessions.push(sid);
    p.members[sid] ??= { ...(p.coordination ? MEMBER_ON : MEMBER_DEFAULTS), heardTo: this.now() };
    this.left.delete(sid);
    this.changed();
    return true;
  }
  /** Sessions that left a project, to be told once (on their next prompt): session → the project's name. */
  private left = new Map<string, string>();
  takeLeft(sid: string): string | undefined {
    const n = this.left.get(sid);
    this.left.delete(sid);
    return n;
  }

  leave(pid: string, sid: string): boolean {
    const p = this.get(pid);
    if (!p?.sessions.includes(sid)) return false;
    p.sessions = p.sessions.filter((s) => s !== sid);
    delete p.members[sid];
    if (p.coordination) this.left.set(sid, p.name);
    if (p.lead === sid) delete p.lead;
    if (p.waiting) p.waiting = p.waiting.filter((w) => w.to !== sid);
    this.onMember?.(pid, sid);
    this.changed();
    return true;
  }

  /** A change to its items (projectItems.ts), kept when it took. */
  item<T extends { ok: boolean }>(pid: string, change: (p: Project, now: number) => T): T | { ok: false; error: string } {
    const p = this.get(pid);
    if (!p) return { ok: false, error: 'No such project.' };
    const r = change(p, this.now());
    if (r.ok) this.changed();
    return r;
  }

  /** Its writer changes a post (new words), or takes it back (null: it stays, struck through). Nobody else's. */
  editPost(pid: string, actor: string, postId: string, text: string | null): { ok: true; post: Post } | { ok: false; error: string } {
    const x = this.get(pid)?.thread.find((y) => y.id === postId);
    if (!x) return { ok: false, error: `No post ${postId}.` };
    if (x.by !== actor) return { ok: false, error: "Only its writer changes a post: the thread is the record of who said what. Annotate or answer it instead." };
    // (taken back until now: given words again, it's restored)
    const was = !!x.withdrawn;
    if (text === null) x.withdrawn = true;
    else {
      const t = text.trim().slice(0, MAX_POST);
      if (!t) return { ok: false, error: 'Nothing to change it to (withdraw it instead).' };
      x.text = t;
      delete x.withdrawn;
    }
    x.editedAt = this.now();
    const p = this.get(pid)!;
    // a pinned note's new words reach every member's card
    if (x.pinned) p.briefAt = x.editedAt;
    // a decision's copy on the card follows its post: new words, gone with it when it's taken back, back in its place
    // when it's restored. One you took off the card yourself (editDecision) stays off: new words don't bring it back
    if (x.kind === 'decision') {
      const d = p.decisions.find((y) => y.id === x.id);
      if (x.withdrawn) p.decisions = p.decisions.filter((y) => y.id !== x.id);
      else if (d) d.text = x.text.slice(0, MAX_DECISION);
      else if (was) {
        const back: Decision = { id: x.id, text: x.text.slice(0, MAX_DECISION), by: x.by, at: x.at };
        const at = p.decisions.findIndex((y) => y.at > back.at);
        p.decisions.splice(at < 0 ? p.decisions.length : at, 0, back);
      }
      p.briefAt = x.editedAt;
    }
    this.changed();
    return { ok: true, post: x };
  }

  setMember(pid: string, sid: string, patch: { hears?: unknown; canPost?: unknown; wakes?: unknown; role?: unknown }): MemberSettings | null {
    const p = this.get(pid);
    if (!p?.sessions.includes(sid)) return null;
    const m = (p.members[sid] ??= { ...MEMBER_DEFAULTS });
    if (HEARS.includes(patch.hears as ProjectHears)) m.hears = patch.hears as ProjectHears;
    if (typeof patch.canPost === 'boolean') m.canPost = patch.canPost;
    if (typeof patch.wakes === 'boolean') m.wakes = patch.wakes;
    if (typeof patch.role === 'string') {
      const r = patch.role.trim().slice(0, 40);
      if (r) m.role = r;
      else delete m.role;
      p.briefAt = this.now();
    }
    this.changed();
    return m;
  }

  /** What a member has now heard (no change event: it's bookkeeping, not news). */
  heard(pid: string, sid: string, to: number, briefAt: number, card?: string): void {
    const p = this.get(pid);
    const m = p?.members[sid];
    if (!p || !m) return;
    m.heardTo = to;
    m.heardBriefAt = briefAt;
    if (card) m.heardCard = card;
    // what was waiting for it, it has now (a post that names it: one that doesn't, its news never showed)
    const had = (w: { post: string; to: string }) => {
      if (w.to !== sid) return false;
      const post = p.thread.find((x) => x.id === w.post);
      return !post || !!post.to?.includes(sid);
    };
    if (p.waiting?.some(had)) {
      p.waiting = p.waiting.filter((w) => !had(w));
      return this.changed();
    }
    this.save();
  }

  /** A handoff or question that hasn't reached its member yet (busy, or idle and not woken). */
  wait(pid: string, post: string, to: string): void {
    const p = this.get(pid);
    if (!p || p.waiting?.some((w) => w.post === post && w.to === to)) return;
    p.waiting = [...(p.waiting ?? []), { post, to, since: this.now() }];
    this.changed();
  }
  /** A waiting post Cora can't reach its member with (marked, and its sender told), or can again (unmarked). */
  undelivered(pid: string, post: string, to: string, on: boolean): boolean {
    const w = this.get(pid)?.waiting?.find((x) => x.post === post && x.to === to);
    if (!w || !!w.undelivered === on) return false;
    if (on) w.undelivered = this.now();
    else delete w.undelivered;
    this.changed();
    return true;
  }
  unwait(pid: string, post: string, to: string): void {
    const p = this.get(pid);
    if (!p?.waiting) return;
    p.waiting = p.waiting.filter((w) => !(w.post === post && w.to === to));
    this.changed();
  }

  /** What its members' cards show changed (a member now takes native messages): they get the card again. */
  touch(pid: string): void {
    const p = this.get(pid);
    if (!p) return;
    p.briefAt = this.now();
    this.changed();
  }

  /** A wake carried it to this member (only this one: the post's other members still hear it at their next prompt). */
  deliveredTo(pid: string, postId: string, sid: string): void {
    const x = this.get(pid)?.thread.find((y) => y.id === postId);
    if (!x || x.deliveredTo?.includes(sid)) return;
    x.deliveredTo = [...(x.deliveredTo ?? []), sid];
    this.changed();
  }

  /** A native message reached its member. */
  delivered(pid: string, postId: string, at: number): void {
    const x = this.get(pid)?.thread.find((y) => y.id === postId);
    if (!x || x.deliveredAt) return;
    x.deliveredAt = at;
    this.changed();
  }

  /** Pin a note (it joins every member's card), or not. */
  pin(pid: string, postId: string, on: boolean): boolean {
    const x = this.get(pid)?.thread.find((y) => y.id === postId);
    if (!x) return false;
    if (on) x.pinned = true;
    else delete x.pinned;
    this.changed();
    return true;
  }
  /** Close a question (nobody needs to answer it). */
  close(pid: string, postId: string): boolean {
    const x = this.get(pid)?.thread.find((y) => y.id === postId);
    if (!x || x.kind !== 'question') return false;
    x.closed = true;
    this.changed();
    return true;
  }

  /** A post in the thread (`by`: a session, 'you' or 'cora'); a decision also goes into the decisions. */
  post(pid: string, by: string, kind: PostKind, text: string, to?: string[], re?: string, extra: { item?: string; ping?: Post['ping']; native?: boolean; deliveredAt?: number } = {}): Post | null {
    const p = this.get(pid);
    const body = text.trim().slice(0, MAX_POST);
    if (!p || !body || !POST_KINDS.includes(kind)) return null;
    const who = (to ?? []).filter((s) => s === 'user' || (p.sessions.includes(s) && s !== by));
    const answers = re && p.thread.some((y) => y.id === re) ? re : undefined;
    const post: Post = { id: id(), by, kind, text: body, at: this.now(), ...(who.length ? { to: who } : {}), ...(answers ? { re: answers } : {}), ...(extra.item ? { item: extra.item } : {}), ...(extra.ping ? { ping: extra.ping } : {}), ...(extra.native ? { native: true } : {}), ...(extra.deliveredAt ? { deliveredAt: extra.deliveredAt } : {}) };
    p.thread.push(post);
    if (p.thread.length > MAX_POSTS) p.thread = p.thread.slice(-MAX_POSTS);
    if (kind === 'decision') {
      p.decisions.push({ id: post.id, text: body.slice(0, MAX_DECISION), by, at: post.at });
      p.briefAt = post.at;
    }
    this.changed();
    return post;
  }

  /** A decision changed or taken back (null). */
  editDecision(pid: string, did: string, text: string | null): boolean {
    const p = this.get(pid);
    const d = p?.decisions.find((x) => x.id === did);
    if (!p || !d) return false;
    if (text == null || !text.trim()) p.decisions = p.decisions.filter((x) => x.id !== did);
    else d.text = text.trim().slice(0, MAX_DECISION);
    p.briefAt = this.now();
    this.changed();
    return true;
  }

  decide(pid: string, by: string, text: string): Decision | null {
    const post = this.post(pid, by, 'decision', text);
    return post ? (this.get(pid)!.decisions.find((d) => d.id === post.id) ?? null) : null;
  }

  private changed(): void {
    this.save();
    this.onChange?.();
  }
  private save(): void {
    if (!this.file) return;
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify({ projects: this.all }));
    renameSync(tmp, this.file);
  }
}

function validColor(c: unknown): string | null {
  return typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : null;
}

type Loose = Record<string, unknown>;
/**
 * A project as an older Cora kept it, when a project could carry a team (seats, groups, routes, its builder's draft):
 * teams are gone, so what was only a team's is dropped (the next save writes the file without it), and everything else
 * stays as it was. Its posts and items are never dropped:
 * - a message the team's routes refused (`blocked`: never sent) stays on the board, taken back (struck through), so it
 *   reads as not sent and is nobody's news;
 * - work offered to a group (an item owned by the group's id, never a member's) is unowned, for the lead or its opener
 *   to assign;
 * - a wait for a refused message goes (there's nothing to deliver).
 */
function withoutTeam(p: Project): void {
  const o = p as unknown as Loose;
  const team = o.team as { groups?: unknown } | undefined;
  const groups = new Set((Array.isArray(team?.groups) ? team.groups : []).map((g) => (g as { id?: unknown } | null)?.id).filter((x): x is string => typeof x === 'string'));
  for (const k of ['team', 'teamHistory', 'teamUp', 'teamDown', 'teamRestart', 'teamTrim', 'teamStoodDown', 'teamProposal', 'teamLayout', 'builderDraft', 'builderSession', 'builderRev', 'leadNone', 'upWhenArchived']) delete o[k];
  for (const m of Object.values(p.members ?? {}) as unknown as Loose[]) if (m && typeof m === 'object') for (const k of ['seat', 'instance', 'handle']) delete m[k];
  const refused = new Set<string>();
  for (const x of (Array.isArray(p.thread) ? p.thread : []) as unknown as Loose[]) {
    if (!x || typeof x !== 'object') continue;
    if (x.blocked) {
      x.withdrawn = true;
      delete x.pinned;
      if (typeof x.id === 'string') refused.add(x.id);
    }
    for (const k of ['labels', 'seat', 'blocked']) delete x[k];
  }
  if (refused.size && p.waiting) p.waiting = p.waiting.filter((w) => !refused.has(w.post));
  for (const i of (Array.isArray(p.items) ? p.items : []) as unknown as Loose[]) {
    if (!i || typeof i !== 'object') continue;
    if (typeof i.owner === 'string' && groups.has(i.owner) && !p.sessions.includes(i.owner)) {
      delete i.owner;
      delete i.ownedAt;
    }
    for (const k of ['labels', 'offeredTo', 'route']) delete i[k];
  }
}
