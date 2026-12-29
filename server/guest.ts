// /api/guest/:token…: a list behind a personal link, for someone without an account. The link stands for the person: it
// reserves, and cancels only what it reserved, on any device.
// The person who will receive the gifts can open the links of their own list: signed in, they are told nothing here either.
import type { GuestView } from '../shared/api.ts';
import { seenBy } from './access.ts';
import { signedIn } from './account.ts';
import { dropNotice, giveBack, ideaRow, keepAnyway, reply, take } from './ideas.ts';
import { linkOf } from './links.ts';
import { ORDER } from './lists.ts';
import { isKind, photoResponse } from './photos.ts';
import type { Holder } from './reservations.ts';
import type { Body, Env, IdeaRow, LinkRow, ListRow } from './types.ts';
import { fail, json } from './util.ts';
import { heldBy, listOut, maySee, noticesFor } from './views.ts';

interface Guest {
  link: LinkRow;
  list: ListRow;
  who: Holder;
  preview: boolean;
}
async function guestOf(env: Env, req: Request, token: string): Promise<Guest> {
  const { link, list } = await linkOf(env, token),
    a = await signedIn(env, req),
    s = a && (await seenBy(env, a, list.id));
  return { link, list, who: { kind: 'link', id: link.id }, preview: !!s && !maySee(list, s.role) };
}
/** The same, to act: refused to whoever may not know, before anything is looked at. */
async function acting(env: Env, req: Request, token: string, idea?: string): Promise<Guest> {
  const g = await guestOf(env, req, token);
  if (idea && (await ideaRow(env, idea))?.list_id !== g.list.id) fail(404, 'idea.notFound');
  return g.preview ? fail(403, 'idea.ownList') : g;
}

export async function guestView(env: Env, req: Request, token: string): Promise<Response> {
  const g = await guestOf(env, req, token),
    base = `/api/guest/${encodeURIComponent(token)}`;
  const ideas = (
    await env.DB.prepare(`SELECT * FROM gift_ideas WHERE list_id=? AND received_on IS NULL ${ORDER}`).bind(g.list.id).all<IdeaRow>()
  ).results;
  return json({
    name: g.link.name,
    preview: g.preview,
    list: { ...listOut(g.list, ideas, { role: g.preview ? 'own' : 'guest', who: g.who, base }), role: 'guest' },
    given: g.preview ? [] : (await heldBy(env, g.who, [], base)).given,
    notices: g.preview ? [] : await noticesFor(env, g.who),
  } satisfies GuestView);
}
export const guestReserve = async (env: Env, req: Request, token: string, id: string): Promise<Response> =>
  take(env, id, (await acting(env, req, token, id)).who);
export const guestCancel = async (env: Env, req: Request, token: string, id: string): Promise<Response> =>
  giveBack(env, id, (await acting(env, req, token, id)).who);
export const guestAnswer = async (env: Env, req: Request, token: string, id: string, b: Body): Promise<Response> =>
  reply(env, id, (await acting(env, req, token, id)).who, b);
export const guestKeep = async (env: Env, req: Request, token: string, notice: string): Promise<Response> =>
  keepAnyway(env, notice, (await acting(env, req, token)).who);
export const guestDrop = async (env: Env, req: Request, token: string, notice: string): Promise<Response> =>
  dropNotice(env, notice, (await acting(env, req, token)).who);
export async function guestPhoto(env: Env, req: Request, token: string, id: string, kind: string): Promise<Response> {
  const g = await guestOf(env, req, token),
    i = await ideaRow(env, id);
  const gave = i?.holder_kind === 'link' && i.holder_id === g.who.id && !g.preview;
  if (!i || i.list_id !== g.list.id || !isKind(kind) || (i.received_on && !gave)) return fail(404, 'photo.none');
  return photoResponse(env, id, kind);
}
