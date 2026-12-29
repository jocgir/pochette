// The ideas of a list: adding, changing and removing them, their photos, reserving one, and the gifts received.
// Nothing here answers « it is taken » to whoever receives the gifts: what they may do gives the same answer either way,
// and what they may not do is refused before the reservation is looked at.
import type { Created, Ok } from '../shared/api.ts';
import { LIMITS } from '../shared/gift.ts';
import type { Lang } from 'descaps-common';
import { needEdit, seenBy, type Seen } from './access.ts';
import { needAccount, type Account } from './account.ts';
import { accountHolder } from './lists.ts';
import { mailHolder } from './mail.ts';
import { readPage } from './page.ts';
import { isKind, keepWebPhoto, photoResponse, removePhoto, savePhoto } from './photos.ts';
import { answer, ask, dismiss, force, free, release, reserve, takeAgain, tell, type Holder } from './reservations.ts';
import type { Body, Env, IdeaRow } from './types.ts';
import { clip, fail, json, now, rid, safeUrl } from './util.ts';
import { mayAsk, maySee } from './views.ts';

const done = (): Response => json({ ok: true } satisfies Ok);
export const ideaRow = (env: Env, id: string): Promise<IdeaRow | null> =>
  env.DB.prepare('SELECT * FROM gift_ideas WHERE id=?').bind(id).first<IdeaRow>();
const holds = (i: IdeaRow, who: Holder): boolean => i.holder_kind === who.kind && i.holder_id === who.id;

/** An idea of a list I may change, or a refusal. */
async function editable(env: Env, req: Request, id: string): Promise<{ me: Account; i: IdeaRow; s: Seen }> {
  const me = await needAccount(env, req),
    i = await ideaRow(env, id),
    s = i && (await seenBy(env, me, i.list_id));
  if (!i || !s) return fail(404, 'idea.notFound');
  return s.edit ? { me, i, s } : fail(403, 'list.readOnly');
}

function linksOf(raw: unknown): string[] {
  const asked = (Array.isArray(raw) ? raw : [raw]).filter(x => typeof x === 'string' && x.trim());
  if (asked.length > LIMITS.links) fail(400, 'idea.tooManyLinks', { max: LIMITS.links });
  return [...new Set(asked.map(x => safeUrl(x) || fail(400, 'link.badUrl')))];
}
/** A day (YYYY-MM-DD), not in the future: tomorrow passes, as it may already be tomorrow where the person is. */
function dayOf(raw: unknown): string {
  const s = typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : fail(400, 'idea.badDate'),
    t = Date.parse(s + 'T00:00:00Z');
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== s || t > Date.now() + 864e5) fail(400, 'idea.badDate');
  return s;
}
interface Reception {
  on: string;
  by: string | null;
  thanks: string | null;
}
const receptionOf = (b: Body): Reception => ({ on: dayOf(b.on), by: clip(b.givenBy, LIMITS.name), thanks: clip(b.thanks, LIMITS.thanks) });

/** POST /api/lists/:id/ideas { title, links?, price?, note?, photoUrl?, received? }: received, a gift that was not on the list. */
export async function createIdea(env: Env, req: Request, list: string, b: Body): Promise<Response> {
  await needEdit(env, await needAccount(env, req), list);
  const title = clip(b.title, LIMITS.title) || fail(400, 'idea.titleRequired'),
    links = linksOf(b.links),
    got = b.received && typeof b.received === 'object' ? receptionOf(b.received as Body) : null;
  const max = got ? LIMITS.received : LIMITS.ideas;
  const n = await env.DB.prepare(
    `SELECT COUNT(*) n, MAX(pos) last FROM gift_ideas WHERE list_id=? AND received_on IS ${got ? 'NOT ' : ''}NULL`,
  )
    .bind(list)
    .first<{ n: number; last: number | null }>();
  if ((n?.n ?? 0) >= max) fail(400, 'idea.tooMany', { max });
  const id = rid(12);
  await env.DB.prepare(
    'INSERT INTO gift_ideas (id, list_id, title, links, price, note, pos, received_on, given_by, thanks, created) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
  )
    .bind(
      id,
      list,
      title,
      JSON.stringify(links),
      clip(b.price, LIMITS.price),
      clip(b.note, LIMITS.note),
      (n?.last ?? -1) + 1,
      got?.on ?? null,
      got?.by ?? null,
      got?.thanks ?? null,
      now(),
    )
    .run();
  if (b.photoUrl) await keepWebPhoto(env, { id, list_id: list }, b.photoUrl);
  return json({ id } satisfies Created);
}
/** PATCH /api/ideas/:id { title?, links?, price?, note? } */
export async function updateIdea(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  const { i } = await editable(env, req, id);
  await env.DB.prepare('UPDATE gift_ideas SET title=?, links=?, price=?, note=? WHERE id=?')
    .bind(
      'title' in b ? clip(b.title, LIMITS.title) || fail(400, 'idea.titleRequired') : i.title,
      'links' in b ? JSON.stringify(linksOf(b.links)) : i.links,
      'price' in b ? clip(b.price, LIMITS.price) : i.price,
      'note' in b ? clip(b.note, LIMITS.note) : i.note,
      id,
    )
    .run();
  return done();
}
/** DELETE /api/ideas/:id: whoever had taken it is told; the answer is the same when nobody had. */
export async function deleteIdea(env: Env, req: Request, id: string): Promise<Response> {
  await editable(env, req, id);
  await env.DB.batch([tell(env.DB, 'removed', 'i.id=?', id), env.DB.prepare('DELETE FROM gift_ideas WHERE id=?').bind(id)]);
  return done();
}
export const readLink = async (env: Env, req: Request, b: Body, lang: Lang): Promise<Response> => {
  await needAccount(env, req);
  return json(await readPage(env, req, b.url, lang));
};

// ---------- reserving ----------

/** Takes an idea that this person was checked to see: 409 when someone else was first. */
export async function take(env: Env, id: string, who: Holder): Promise<Response> {
  if (await reserve(env.DB, id, who)) return done();
  const i = await ideaRow(env, id);
  return i && !i.received_on ? fail(409, 'idea.taken') : fail(404, 'idea.notFound');
}
export async function giveBack(env: Env, id: string, who: Holder): Promise<Response> {
  return (await release(env.DB, id, who)) ? done() : fail(409, 'idea.notYours');
}
/** The holder's answer to a request to free the idea: { free: true } for yes. */
export async function reply(env: Env, id: string, who: Holder, b: Body): Promise<Response> {
  const yes = typeof b.free === 'boolean' ? b.free : fail(400, 'idea.noRequest');
  return (await answer(env.DB, id, who, yes)) ? done() : fail(409, 'idea.noRequest');
}
/** An idea, and what the signed-in person is to its list (null: nothing, or not any more). */
async function looking(env: Env, req: Request, id: string): Promise<{ who: Holder; i: IdeaRow; s: Seen | null }> {
  const me = await needAccount(env, req),
    i = (await ideaRow(env, id)) || fail(404, 'idea.notFound');
  return { who: accountHolder(me.id), i, s: await seenBy(env, me, i.list_id) };
}
/** PUT /api/ideas/:id/reserve: « I'll take care of it ». Whoever may change the list is refused, taken or not. */
export async function reserveIdea(env: Env, req: Request, id: string): Promise<Response> {
  const { who, s } = await looking(env, req, id);
  if (!s) fail(404, 'idea.notFound');
  return s.role === 'read' ? take(env, id, who) : fail(403, 'idea.ownList');
}
/** The signed-in person as a holder. Someone the list is no longer shared with may still answer for what they took; so may
 *  a parent (in an exchange of Pigeon, or before they kept the list). Whoever receives is refused, taken or not. */
async function asHolder(env: Env, req: Request, id: string): Promise<Holder> {
  const { who, i, s } = await looking(env, req, id),
    mine = holds(i, who);
  if (s?.role === 'own' || (s?.role === 'manage' && !mine)) fail(403, 'idea.ownList');
  return s || mine ? who : fail(404, 'idea.notFound');
}
/** DELETE /api/ideas/:id/reserve */
export const cancelIdea = async (env: Env, req: Request, id: string): Promise<Response> => giveBack(env, id, await asHolder(env, req, id));
/** POST /api/ideas/:id/answer { free } */
export const answerAsk = async (env: Env, req: Request, id: string, b: Body): Promise<Response> =>
  reply(env, id, await asHolder(env, req, id), b);
/** Someone who may ask for a taken idea (server/rules.ts, rule 4). Whoever receives, a relative on a child's list and the
 *  parents who keep the surprise are refused before looking, so the refusal says nothing. */
async function asAsker(env: Env, req: Request, id: string): Promise<Holder> {
  const { who, s } = await looking(env, req, id);
  if (!s) fail(404, 'idea.notFound');
  if (s.role === 'own') fail(403, 'idea.ownList');
  if (!mayAsk(s.list, s.role)) fail(403, 'list.readOnly');
  return maySee(s.list, s.role) ? who : fail(403, 'idea.hidden');
}
/** POST /api/ideas/:id/ask: asks whoever took it to free it, and emails them, once per request. `later`: the page is
 *  answered without waiting for it, the same whoever holds the idea. */
export async function askIdea(env: Env, req: Request, id: string, lang: Lang, later: (p: Promise<unknown>) => void): Promise<Response> {
  const by = await asAsker(env, req, id),
    asked = (await ask(env.DB, id, by)) || fail(409, 'idea.notNow');
  if (asked !== 'waiting') later(mailHolder(env, req, asked, by.id, lang));
  return done();
}
/** POST /api/ideas/:id/force: frees it, after too long without an answer. */
export async function forceIdea(env: Env, req: Request, id: string): Promise<Response> {
  return (await force(env.DB, id, await asAsker(env, req, id))) ? done() : fail(409, 'idea.notNow');
}

// ---------- notices ----------

export async function keepAnyway(env: Env, notice: string, who: Holder): Promise<Response> {
  return (await takeAgain(env.DB, notice, who)) ? done() : fail(409, 'idea.taken');
}
export async function dropNotice(env: Env, notice: string, who: Holder): Promise<Response> {
  await dismiss(env.DB, notice, who);
  return done();
}
export const myNotice = async (
  env: Env,
  req: Request,
  id: string,
  act: (env: Env, notice: string, who: Holder) => Promise<Response>,
): Promise<Response> => act(env, id, accountHolder((await needAccount(env, req)).id));

// ---------- received ----------

/** PUT /api/ideas/:id/received { on, givenBy?, thanks? }: puts the idea in the archive, or changes what it says there. */
export async function receiveIdea(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  await editable(env, req, id);
  const r = receptionOf(b);
  await env.DB.prepare('UPDATE gift_ideas SET received_on=?, given_by=?, thanks=? WHERE id=?').bind(r.on, r.by, r.thanks, id).run();
  return done();
}
/** DELETE /api/ideas/:id/received: back in the list, free for everyone; whoever had taken it is told. */
export async function restoreIdea(env: Env, req: Request, id: string): Promise<Response> {
  await editable(env, req, id);
  await env.DB.batch([
    env.DB.prepare('UPDATE gift_ideas SET received_on=NULL, given_by=NULL, thanks=NULL WHERE id=?').bind(id),
    ...free(env.DB, id),
  ]);
  await removePhoto(env, id, 'memory');
  return done();
}

// ---------- photos ----------

/** Who may see a photo: whoever sees the idea. Once received, it is for the list's keepers and whoever gave it. */
export async function getPhoto(env: Env, req: Request, id: string, kind: string): Promise<Response> {
  const me = await needAccount(env, req),
    i = await ideaRow(env, id);
  if (!i || !isKind(kind)) return fail(404, 'photo.none');
  const s = await seenBy(env, me, i.list_id);
  if (!(s && (s.edit || !i.received_on)) && !holds(i, accountHolder(me.id))) fail(404, 'photo.none');
  return photoResponse(env, id, kind);
}
export async function putPhoto(env: Env, req: Request, id: string, kind: string): Promise<Response> {
  const { i } = await editable(env, req, id);
  if (!isKind(kind)) return fail(404, 'photo.none');
  if (Number(req.headers.get('content-length') || 0) > LIMITS.photoBytes) fail(413, 'photo.tooBig');
  await savePhoto(env, i, kind, new Uint8Array(await req.arrayBuffer()));
  return done();
}
export async function deletePhoto(env: Env, req: Request, id: string, kind: string): Promise<Response> {
  await editable(env, req, id);
  if (!isKind(kind)) return fail(404, 'photo.none');
  await removePhoto(env, id, kind);
  return done();
}
