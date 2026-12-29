// Who may do what with a list.
//
// - « own »: whoever will receive the gifts, that is the owner of their own list, or a child who has an account. They
//   must never learn that an idea is taken: no answer to them says it, whatever they do (test/api.test.mjs).
// - « manage »: a child's list, for its owner and the child's responsible parents (Potluck's guardians). They see who
//   took what, unless they keep the surprise.
// - « read »: whoever the list is shared with.
// Anyone else gets a 404, the same as for a list that does not exist.
//
// Only ids are kept here. Who is in a group or a family is read in Potluck's database at each request, so someone who
// leaves loses access, and a newcomer gains it.
import { MINE, locale, type Lang } from 'descaps-common';
import type { Role, ShareGroup, ShareKind, ShareOptions, ShareTarget, ShareView } from '../shared/api.ts';
import { LIMITS } from '../shared/gift.ts';
import type { Account } from './account.ts';
import type { Env, ListRow } from './types.ts';
import { fail, inJson } from './util.ts';

const KINDS: readonly ShareKind[] = ['group', 'family', 'member'];
const uniq = (xs: string[]): string[] => [...new Set(xs)];

export interface ShareRow {
  kind: ShareKind;
  target: string;
  group_id: string;
}
/** Where someone stands in Potluck: their groups, their member rows, the children they are a responsible parent of, and
 *  every id a share may name for them. */
export interface Reach {
  groups: string[];
  members: string[];
  children: string[];
  targets: string[];
}
export async function reach(env: Env, accountId: string): Promise<Reach> {
  if (!env.PL) return { groups: [], members: [], children: [], targets: [] };
  const ms = (
    await env.PL.prepare(`SELECT m.id, m.group_id FROM members m WHERE m.active=1 AND ${MINE}`)
      .bind(accountId)
      .all<{ id: string; group_id: string }>()
  ).results;
  const members = ms.map(m => m.id),
    groups = uniq(ms.map(m => m.group_id));
  if (!members.length) return { groups, members, children: [], targets: [] };
  const mine = JSON.stringify(members);
  const [families, children] = (
    await env.PL.batch<{ id: string }>([
      env.PL.prepare(`SELECT family_id id FROM member_families WHERE member_id ${inJson}`).bind(mine),
      env.PL.prepare(`SELECT g.child_id id FROM guardians g JOIN members m ON m.id=g.child_id
        WHERE m.active=1 AND g.parent_id ${inJson}`).bind(mine),
    ])
  ).map(r => r.results.map(x => x.id));
  return { groups, members, children: uniq(children), targets: uniq([...groups, ...families, ...members]) };
}

export interface Seen {
  list: ListRow;
  role: Exclude<Role, 'guest'>;
  /** May change it. */
  edit: boolean;
}
type Found = ListRow & { people: string; targets: string };
function roleOf(l: Found, me: Account, at: Reach): Seen | null {
  const { people, targets, ...list } = l,
    child: string[] = JSON.parse(people);
  const owner = list.owner === me.id,
    edit = owner || child.some(id => at.children.includes(id));
  // Receiving comes first: a parent is never the child, but whoever receives must not see, whatever else they are.
  if (list.child ? child.some(id => at.members.includes(id)) : owner) return { list, role: 'own', edit };
  if (edit) return { list, role: 'manage', edit };
  return (JSON.parse(targets) as string[]).some(t => at.targets.includes(t)) ? { list, role: 'read', edit } : null;
}
const FOUND = `SELECT l.*, (SELECT json_group_array(member_id) FROM gift_list_people WHERE list_id=l.id) people,
  (SELECT json_group_array(target) FROM gift_shares WHERE list_id=l.id) targets FROM gift_lists l`;

/** A list as someone sees it, or null. */
export async function seenBy(env: Env, me: Account, id: string): Promise<Seen | null> {
  const l = await env.DB.prepare(`${FOUND} WHERE l.id=?`).bind(id).first<Found>();
  return l ? roleOf(l, me, await reach(env, me.id)) : null;
}
export const needList = async (env: Env, me: Account, id: string): Promise<Seen> =>
  (await seenBy(env, me, id)) || fail(404, 'list.notFound');
/** The same, to change it. A reader is told no; a stranger, that it does not exist. */
export async function needEdit(env: Env, me: Account, id: string): Promise<Seen> {
  const s = await needList(env, me, id);
  return s.edit ? s : fail(403, 'list.readOnly');
}
/** Every list someone sees. */
export async function allSeen(env: Env, me: Account): Promise<Seen[]> {
  const at = await reach(env, me.id);
  const rows = await env.DB.prepare(
    `${FOUND} WHERE l.owner=? OR EXISTS (SELECT 1 FROM gift_shares s WHERE s.list_id=l.id AND s.target ${inJson})
      OR EXISTS (SELECT 1 FROM gift_list_people p WHERE p.list_id=l.id AND p.member_id ${inJson}) ORDER BY l.created, l.id`,
  )
    .bind(me.id, JSON.stringify(at.targets), JSON.stringify([...at.children, ...at.members]))
    .all<Found>();
  return rows.results.flatMap(l => roleOf(l, me, at) ?? []);
}

/** The member rows chosen for a child's list: only children I am a responsible parent of. */
export async function chosenPeople(env: Env, me: Account, raw: unknown): Promise<string[]> {
  if (raw == null) return [];
  if (!Array.isArray(raw) || raw.length > LIMITS.people) return fail(400, 'list.bad');
  const ids = uniq(raw.map(String));
  if (!ids.length) return [];
  const mine = (await reach(env, me.id)).children;
  return ids.every(id => mine.includes(id)) ? ids : fail(403, 'list.notMyChild');
}

/**
 * The shares chosen, checked: each one of my groups, or a family or an active person of one. Anything in a group that is
 * not mine is refused, unless the list has it already (another parent chose it); one no longer in Potluck is dropped.
 */
export async function chosenShares(env: Env, me: Account, listId: string, raw: unknown): Promise<ShareRow[]> {
  if (!Array.isArray(raw) || raw.length > LIMITS.shares) return fail(400, 'share.bad');
  const wanted = new Map<string, ShareKind>();
  for (const x of raw as (Partial<ShareTarget> | null)[]) {
    if (!x || typeof x.id !== 'string' || !x.id || !KINDS.includes(x.kind as ShareKind)) return fail(400, 'share.bad');
    wanted.set(x.id, x.kind as ShareKind);
  }
  if (!wanted.size) return [];
  const db = env.PL ?? fail(403, 'share.notMine'),
    mine = (await reach(env, me.id)).groups,
    had = new Set(
      (await env.DB.prepare('SELECT target FROM gift_shares WHERE list_id=?').bind(listId).all<{ target: string }>()).results.map(
        s => s.target,
      ),
    ),
    out: ShareRow[] = [];
  const ids = (k: ShareKind) => [...wanted].filter(([, kind]) => kind === k).map(([id]) => id);
  const add = (kind: ShareKind, target: string, group_id: string): void => {
    if (!mine.includes(group_id) && !had.has(target)) fail(403, 'share.notMine');
    out.push({ kind, target, group_id });
  };
  for (const g of ids('group')) add('group', g, g);
  for (const [kind, sql] of [
    ['family', 'SELECT id, group_id FROM families WHERE id'],
    ['member', 'SELECT id, group_id FROM members WHERE active=1 AND in_memory=0 AND id'],
  ] as const) {
    const list = ids(kind);
    if (!list.length) continue;
    const found = await db.prepare(`${sql} ${inJson}`).bind(JSON.stringify(list)).all<{ id: string; group_id: string }>();
    for (const x of found.results) add(kind, x.id, x.group_id);
  }
  return out;
}

/** A list's shares with their names. One that no longer reaches anyone is left out. */
export async function shareViews(env: Env, listId: string, lang: Lang): Promise<ShareView[]> {
  const rows = (await env.DB.prepare('SELECT kind, target, group_id FROM gift_shares WHERE list_id=?').bind(listId).all<ShareRow>())
    .results;
  if (!rows.length || !env.PL) return [];
  const names = new Map<string, string>(),
    ids = JSON.stringify(uniq(rows.flatMap(r => [r.target, r.group_id])));
  for (const from of ['groups WHERE', 'families WHERE', 'members WHERE active=1 AND'])
    for (const x of (await env.PL.prepare(`SELECT id, name FROM ${from} id ${inJson}`).bind(ids).all<{ id: string; name: string }>())
      .results)
      names.set(x.id, x.name);
  const cmp = new Intl.Collator(locale(lang)).compare;
  return rows
    .flatMap(r => {
      const name = names.get(r.target),
        group = names.get(r.group_id);
      return name && group ? [{ kind: r.kind, id: r.target, name, group }] : [];
    })
    .sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || cmp(a.name, b.name));
}

/** GET /api/share-options: my groups, each with its families and its active people (me apart), and my children. */
export async function shareOptions(env: Env, me: Account, lang: Lang): Promise<ShareOptions> {
  const at = await reach(env, me.id);
  if (!at.groups.length || !env.PL) return { groups: [], children: [] };
  const gs = JSON.stringify(at.groups),
    cmp = new Intl.Collator(locale(lang)).compare;
  type Row = { id: string; group_id: string; name: string };
  const [groups, families, people] = (
    await env.PL.batch<Row>([
      env.PL.prepare(`SELECT id, id group_id, name FROM groups WHERE id ${inJson}`).bind(gs),
      env.PL.prepare(`SELECT id, group_id, name FROM families WHERE group_id ${inJson} ORDER BY pos, name`).bind(gs),
      env.PL.prepare(`SELECT id, group_id, name FROM members WHERE active=1 AND in_memory=0 AND group_id ${inJson}`).bind(gs),
    ])
  ).map(r => r.results);
  const of = (list: Row[], g: string) => list.filter(x => x.group_id === g).map(x => ({ id: x.id, name: x.name }));
  const views: ShareGroup[] = groups
    .map(g => ({
      id: g.id,
      name: g.name,
      families: of(families, g.id),
      members: of(
        people.filter(p => !at.members.includes(p.id)),
        g.id,
      ).sort((a, b) => cmp(a.name, b.name)),
    }))
    .sort((a, b) => cmp(a.name, b.name));
  const children = people
    .filter(p => at.children.includes(p.id))
    .map(p => ({ id: p.id, name: p.name, group: groups.find(g => g.id === p.group_id)?.name ?? '' }))
    .sort((a, b) => cmp(a.name, b.name) || cmp(a.group, b.group));
  return { groups: views, children };
}
