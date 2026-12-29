// The personal links: how someone without an account sees a list, reserves and cancels. The link is the person.
// Its token is the link's id and a signature of its id and version, under the apps' secret. So it can be shown again
// without being kept, and raising the version replaces it.
import { fail } from './util.ts';
import type { Env, LinkRow, ListRow } from './types.ts';

async function sign(env: Env, link: Pick<LinkRow, 'id' | 'version'>): Promise<string> {
  const secret = env.ACCOUNTS_SECRET || fail(503, 'link.unavailable'),
    text = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', text.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  // « pochette-link: » keeps these signatures apart from what else the secret signs.
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, text.encode(`pochette-link:${link.id}:${link.version}`)));
  return btoa(String.fromCharCode(...mac.slice(0, 18)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}
export const tokenOf = async (env: Env, link: Pick<LinkRow, 'id' | 'version'>): Promise<string> => `${link.id}.${await sign(env, link)}`;

/** The link of a token and its list, or 404: unknown, forged, replaced or taken back, the answer is the same. */
export async function linkOf(env: Env, token: string): Promise<{ link: LinkRow; list: ListRow }> {
  const [id, mac = ''] = token.split('.');
  const link = await env.DB.prepare('SELECT * FROM gift_links WHERE id=? AND revoked IS NULL').bind(id).first<LinkRow>();
  if (!link) return fail(404, 'link.gone');
  const right = await sign(env, link);
  let differ = right.length ^ mac.length;
  for (let i = 0; i < right.length; i++) differ |= right.charCodeAt(i) ^ mac.charCodeAt(i);
  if (differ) fail(404, 'link.gone');
  const list = await env.DB.prepare('SELECT * FROM gift_lists WHERE id=?').bind(link.list_id).first<ListRow>();
  return { link, list: list || fail(404, 'link.gone') };
}
