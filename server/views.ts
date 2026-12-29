// What each person is told of a list and its ideas. Everything the API says of a reservation goes through ideaOut().
import type { Asking, Given, Holding, Idea, ListCard, ListView, Notice, Received, Role, Taken } from '../shared/api.ts';
import { memberName } from './account.ts';
import { photoAddress } from './photos.ts';
import type { Holder } from './reservations.ts';
import { ANSWER_DAYS, ASK_AGAIN_DAYS, takenFor } from './rules.ts';
import type { Env, IdeaRow, ListRow } from './types.ts';
import { inJson, parseList } from './util.ts';

/** Who is looking: their role in the list, who they are as a holder, and the base of the photos' addresses. */
export interface Viewer {
  role: Role;
  who: Holder;
  base?: string;
  /** Accounts' names, for a child's parents. */
  names?: Map<string, string>;
}
/** Whether this person may know that ideas of this list are taken: never whoever receives, nor parents who chose not to. */
export const maySee = (l: Pick<ListRow, 'hide'>, role: Role): boolean => role !== 'own' && !(role === 'manage' && l.hide);

/** Who may ask for an idea of this list that someone else took (server/rules.ts, rule 4). */
export const mayAsk = (l: Pick<ListRow, 'child'>, role: Role): boolean => role === (l.child ? 'manage' : 'read');
const later = (iso: string, days: number): string => new Date(Date.parse(iso) + days * 864e5).toISOString();
function askingOf(i: IdeaRow): Asking {
  const now = new Date().toISOString(),
    again = i.refused_at && later(i.refused_at, ASK_AGAIN_DAYS);
  if (again && again > now) return { state: 'refused', next: again };
  if (!i.asked_at || again) return { state: 'can' };
  const next = later(i.asked_at, ANSWER_DAYS);
  return next > now ? { state: 'waiting', on: i.asked_at, next } : { state: 'overdue', on: i.asked_at };
}

export function ideaOut(l: ListRow, i: IdeaRow, v: Viewer): Idea {
  const o: Idea = {
    id: i.id,
    title: i.title,
    links: parseList<string>(i.links),
    price: i.price,
    note: i.note,
    photo: photoAddress(i, 'idea', v.base),
  };
  if (!maySee(l, v.role)) return o;
  o.taken = takenFor(i, v.who);
  if (v.role === 'manage' && o.taken)
    // Reserved in an exchange of Pigeon: neither a name nor a group, they would say who drew the child.
    o.by =
      i.exchange || i.holder_kind === 'person'
        ? { kind: 'exchange' }
        : { kind: 'name', name: v.names?.get(`${i.holder_kind}:${i.holder_id}`) ?? '?' };
  if (o.taken === 'other' && mayAsk(l, v.role)) o.asking = askingOf(i);
  if (o.taken === 'me' && i.asked_at && !i.refused_at) o.answerBy = later(i.asked_at, ANSWER_DAYS);
  return o;
}
export function cardOut(l: ListRow, ideas: IdeaRow[], v: Viewer): ListCard {
  const out = ideas.map(i => ideaOut(l, i, v)),
    see = maySee(l, v.role);
  const photo = (i: Idea): { id: string; title: string; photo: string | null; taken?: Taken } => ({
    id: i.id,
    title: i.title,
    photo: i.photo,
    ...(see ? { taken: i.taken } : {}),
  });
  return {
    id: l.id,
    name: l.name,
    child: !!l.child,
    role: v.role,
    count: out.length,
    ...(see ? { taken: out.filter(i => i.taken).length } : {}),
    photos: out.slice(0, 4).map(photo),
  };
}
export const listOut = (l: ListRow, ideas: IdeaRow[], v: Viewer, edit = false): ListView => ({
  id: l.id,
  name: l.name,
  child: !!l.child,
  word: l.word,
  role: v.role,
  edit,
  ideas: ideas.filter(i => !i.received_on).map(i => ideaOut(l, i, v)),
});
export const receivedOut = (i: IdeaRow): Received => ({
  id: i.id,
  title: i.title,
  photo: photoAddress(i, 'idea'),
  memory: photoAddress(i, 'memory'),
  on: i.received_on!,
  givenBy: i.given_by,
  thanks: i.thanks,
});

/** The names of whoever took these ideas, for a child's parents: a person's name in the groups, a link's own name. */
export async function holderNames(env: Env, ideas: IdeaRow[], groups: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>(),
    ids = (kind: string) => [...new Set(ideas.filter(i => i.holder_kind === kind && !i.exchange).map(i => i.holder_id!))];
  for (const id of ids('account')) {
    const name = await memberName(env, id, groups);
    if (name) out.set('account:' + id, name);
  }
  const links = ids('link');
  if (links.length)
    for (const l of (
      await env.DB.prepare(`SELECT id, name FROM gift_links WHERE id ${inJson}`)
        .bind(JSON.stringify(links))
        .all<{ id: string; name: string }>()
    ).results)
      out.set('link:' + l.id, l.name);
  return out;
}

type Held = IdeaRow & { list_name: string; list_child: number };
/** What someone took care of: still to give, and given (with the thanks). `not`: the lists of which they learn nothing. */
export async function heldBy(env: Env, who: Holder, not: string[], base?: string): Promise<{ holding: Holding[]; given: Given[] }> {
  const rows = (
    await env.DB.prepare(`SELECT i.*, l.name list_name, l.child list_child FROM gift_ideas i JOIN gift_lists l ON l.id=i.list_id
      WHERE i.holder_kind=? AND i.holder_id=? ORDER BY i.received_on DESC, i.reserved_at DESC`)
      .bind(who.kind, who.id)
      .all<Held>()
  ).results.filter(i => !not.includes(i.list_id));
  const v: Viewer = { role: 'read', who, base },
    list = (i: Held) => ({ id: i.list_id, name: i.list_name, child: i.list_child, hide: 0 }) as ListRow;
  return {
    holding: rows.filter(i => !i.received_on).map(i => ({ ...ideaOut(list(i), i, v), list: i.list_name, own: !i.list_child })),
    given: rows
      .filter(i => i.received_on)
      .map(i => ({
        id: i.id,
        title: i.title,
        list: i.list_name,
        photo: photoAddress(i, i.memory ? 'memory' : 'idea', base),
        on: i.received_on!,
        thanks: i.thanks,
      })),
  };
}
export async function noticesFor(env: Env, who: Holder): Promise<Notice[]> {
  return (
    await env.DB.prepare(`SELECT n.id, n.what, n.title, n.list_name list, n.own, i.id idea FROM gift_notices n
      LEFT JOIN gift_ideas i ON i.id=n.idea_id AND i.received_on IS NULL WHERE n.holder_kind=? AND n.holder_id=? ORDER BY n.created DESC`)
      .bind(who.kind, who.id)
      .all<{ id: string; what: Notice['what']; title: string; list: string; own: number; idea: string | null }>()
  ).results.map(({ idea, own, ...n }) => ({ ...n, own: !!own, again: !!idea }));
}
