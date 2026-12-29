// The lists: seeing them, making and changing one, sharing it, and the personal links of people without an account.
import type { Created, Home, ListView, Ok } from '../shared/api.ts';
import { LIMITS } from '../shared/gift.ts';
import type { Lang } from 'descaps-common';
import { allSeen, chosenPeople, chosenShares, needEdit, needList, reach, shareOptions, shareViews } from './access.ts';
import { needAccount } from './account.ts';
import { tokenOf } from './links.ts';
import { free, tell, type Holder } from './reservations.ts';
import { REVOKED_LINK_KEEPS } from './rules.ts';
import type { Body, Env, IdeaRow, LinkRow } from './types.ts';
import { clip, fail, inJson, json, now, rid } from './util.ts';
import { cardOut, heldBy, holderNames, listOut, noticesFor, receivedOut } from './views.ts';

const done = (): Response => json({ ok: true } satisfies Ok);
export const accountHolder = (id: string): Holder => ({ kind: 'account', id });
export const ORDER = 'ORDER BY pos, created, id';

/** GET /api/lists: every list I see, what I take care of, what I gave, and what I must know. */
export async function home(env: Env, req: Request): Promise<Response> {
  const me = await needAccount(env, req),
    who = accountHolder(me.id),
    seen = await allSeen(env, me);
  const ideas = (
    await env.DB.prepare(`SELECT * FROM gift_ideas WHERE received_on IS NULL AND list_id ${inJson} ${ORDER}`)
      .bind(JSON.stringify(seen.map(s => s.list.id)))
      .all<IdeaRow>()
  ).results;
  const own = seen.filter(s => s.role === 'own').map(s => s.list.id);
  return json({
    lists: seen.map(s =>
      cardOut(
        s.list,
        ideas.filter(i => i.list_id === s.list.id),
        { role: s.role, who },
      ),
    ),
    ...(await heldBy(env, who, own)),
    notices: await noticesFor(env, who),
  } satisfies Home);
}

/** GET /api/lists/:id */
export async function getList(env: Env, req: Request, id: string, lang: Lang): Promise<Response> {
  const me = await needAccount(env, req),
    s = await needList(env, me, id),
    l = s.list;
  const ideas = (await env.DB.prepare(`SELECT * FROM gift_ideas WHERE list_id=? ${ORDER}`).bind(id).all<IdeaRow>()).results;
  const names = s.role === 'manage' && !l.hide ? await holderNames(env, ideas, (await reach(env, me.id)).groups) : undefined;
  const out: ListView = listOut(l, ideas, { role: s.role, who: accountHolder(me.id), names }, s.edit);
  if (s.edit) {
    const links = (
      await env.DB.prepare('SELECT * FROM gift_links WHERE list_id=? AND revoked IS NULL ORDER BY created').bind(id).all<LinkRow>()
    ).results;
    out.own = {
      mine: l.owner === me.id,
      hide: !!l.hide,
      people: (
        await env.DB.prepare('SELECT member_id id FROM gift_list_people WHERE list_id=? ORDER BY member_id').bind(id).all<{ id: string }>()
      ).results.map(p => p.id),
      shares: await shareViews(env, id, lang),
      links: await Promise.all(links.map(async k => ({ id: k.id, name: k.name, token: await tokenOf(env, k) }))),
      received: ideas
        .filter(i => i.received_on)
        .sort((a, b) => b.received_on!.localeCompare(a.received_on!))
        .map(receivedOut),
    };
  }
  return json(out);
}

const peopleStmts = (env: Env, id: string, people: string[]): D1PreparedStatement[] => [
  env.DB.prepare('DELETE FROM gift_list_people WHERE list_id=?').bind(id),
  ...people.map(p => env.DB.prepare('INSERT INTO gift_list_people (list_id, member_id) VALUES (?,?)').bind(id, p)),
];

/** POST /api/lists { name, child, people? }: people, the child's member rows (only my children's). */
export async function createList(env: Env, req: Request, b: Body): Promise<Response> {
  const me = await needAccount(env, req),
    name = clip(b.name, LIMITS.name) || fail(400, 'list.nameRequired'),
    child = b.child === true;
  const n = await env.DB.prepare('SELECT COUNT(*) n FROM gift_lists WHERE owner=?').bind(me.id).first<{ n: number }>();
  if ((n?.n ?? 0) >= LIMITS.lists) fail(400, 'list.tooMany', { max: LIMITS.lists });
  const people = child ? await chosenPeople(env, me, b.people) : [],
    id = rid(9);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO gift_lists (id, owner, name, child, created) VALUES (?,?,?,?,?)').bind(
      id,
      me.id,
      name,
      child ? 1 : 0,
      now(),
    ),
    ...peopleStmts(env, id, people),
  ]);
  return json({ id } satisfies Created);
}

/** PATCH /api/lists/:id { name?, word?, hide?, people? } */
export async function updateList(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  const me = await needAccount(env, req),
    { list: l } = await needEdit(env, me, id);
  const name = 'name' in b ? clip(b.name, LIMITS.name) || fail(400, 'list.nameRequired') : l.name;
  // Another parent's child, already on the list, stays: only what I add must be mine.
  let people: string[] | null = null;
  if (l.child && 'people' in b) {
    const had = (
      await env.DB.prepare('SELECT member_id id FROM gift_list_people WHERE list_id=?').bind(id).all<{ id: string }>()
    ).results.map(p => p.id);
    const asked = Array.isArray(b.people) ? b.people.map(String) : fail(400, 'list.bad');
    if (asked.length > LIMITS.people) fail(400, 'list.bad');
    await chosenPeople(
      env,
      me,
      asked.filter(p => !had.includes(p)),
    );
    people = [...new Set(asked)];
  }
  await env.DB.batch([
    env.DB.prepare('UPDATE gift_lists SET name=?, word=?, hide=? WHERE id=?').bind(
      name,
      'word' in b ? clip(b.word, LIMITS.word) : l.word,
      l.child && 'hide' in b ? Number(b.hide === true) : l.hide,
      id,
    ),
    ...(people ? peopleStmts(env, id, people) : []),
  ]);
  return done();
}

/** DELETE /api/lists/:id: its owner alone. Whoever had taken an idea is told. */
export async function deleteList(env: Env, req: Request, id: string): Promise<Response> {
  const me = await needAccount(env, req),
    { list: l } = await needEdit(env, me, id);
  if (l.owner !== me.id) fail(403, 'list.ownerOnly');
  await env.DB.batch([tell(env.DB, 'removed', 'i.list_id=?', id), env.DB.prepare('DELETE FROM gift_lists WHERE id=?').bind(id)]);
  return done();
}

/** PUT /api/lists/:id/shares { shares } */
export async function saveShares(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  const me = await needAccount(env, req);
  await needEdit(env, me, id);
  const rows = await chosenShares(env, me, id, b.shares);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM gift_shares WHERE list_id=?').bind(id),
    ...rows.map(s =>
      env.DB.prepare('INSERT OR IGNORE INTO gift_shares (list_id, kind, target, group_id) VALUES (?,?,?,?)').bind(
        id,
        s.kind,
        s.target,
        s.group_id,
      ),
    ),
  ]);
  return done();
}
export async function options(env: Env, req: Request, lang: Lang): Promise<Response> {
  return json(await shareOptions(env, await needAccount(env, req), lang));
}

/** PUT /api/lists/:id/order { ids } */
export async function saveOrder(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  await needEdit(env, await needAccount(env, req), id);
  const ids = JSON.stringify((Array.isArray(b.ids) ? b.ids : fail(400, 'list.bad')).slice(0, LIMITS.ideas).map(String));
  await env.DB.prepare(
    `UPDATE gift_ideas SET pos=(SELECT key FROM json_each(?) WHERE value=gift_ideas.id) WHERE list_id=? AND id ${inJson}`,
  )
    .bind(ids, id, ids)
    .run();
  return done();
}

// ---------- personal links ----------

/** POST /api/lists/:id/links { name } */
export async function addLink(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  await needEdit(env, await needAccount(env, req), id);
  const name = clip(b.name, LIMITS.name) || fail(400, 'link.nameRequired');
  const n = await env.DB.prepare('SELECT COUNT(*) n FROM gift_links WHERE list_id=? AND revoked IS NULL').bind(id).first<{ n: number }>();
  if ((n?.n ?? 0) >= LIMITS.guests) fail(400, 'link.tooMany', { max: LIMITS.guests });
  const link = { id: rid(12), version: 1 };
  await env.DB.prepare('INSERT INTO gift_links (id, list_id, name, created) VALUES (?,?,?,?)').bind(link.id, id, name, now()).run();
  return json({ id: link.id, name, token: await tokenOf(env, link) });
}
const needLink = async (env: Env, list: string, id: string): Promise<LinkRow> =>
  (await env.DB.prepare('SELECT * FROM gift_links WHERE id=? AND list_id=? AND revoked IS NULL').bind(id, list).first<LinkRow>()) ||
  fail(404, 'link.gone');

/** POST /api/lists/:id/links/:link/renew: another address for the same person, who keeps what they reserved. */
export async function renewLink(env: Env, req: Request, list: string, id: string): Promise<Response> {
  await needEdit(env, await needAccount(env, req), list);
  const link = await needLink(env, list, id);
  link.version++;
  await env.DB.prepare('UPDATE gift_links SET version=? WHERE id=?').bind(link.version, id).run();
  return json({ id, name: link.name, token: await tokenOf(env, link) });
}
/** DELETE /api/lists/:id/links/:link: the link no longer opens (server/rules.ts, rule 3, for what it had reserved). */
export async function revokeLink(env: Env, req: Request, list: string, id: string): Promise<Response> {
  await needEdit(env, await needAccount(env, req), list);
  await needLink(env, list, id);
  await env.DB.prepare('UPDATE gift_links SET revoked=? WHERE id=?').bind(now(), id).run();
  if (!REVOKED_LINK_KEEPS)
    for (const i of (
      await env.DB.prepare("SELECT id FROM gift_ideas WHERE holder_kind='link' AND holder_id=? AND received_on IS NULL")
        .bind(id)
        .all<{ id: string }>()
    ).results)
      await env.DB.batch(free(env.DB, i.id));
  return done();
}
