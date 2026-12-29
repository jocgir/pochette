// The photos: at most one of an idea (the shop's) and one of the gift once received. They are kept in the database, in a
// table of their own; only this module reads or writes them, so they could move elsewhere (R2) without touching the rest.
// The page shrinks a photo before sending it; one from a shop is kept as is, and skipped when too big. The type is read
// from the bytes, never from what the sender says. A new photo has a new address, so each is cached long.
import { LIMITS, type PhotoKind } from '../shared/gift.ts';
import { read } from './fetch.ts';
import type { Env, IdeaRow } from './types.ts';
import { fail, safeUrl } from './util.ts';

export const isKind = (x: string): x is PhotoKind => x === 'idea' || x === 'memory';
const COLUMN: Record<PhotoKind, 'photo' | 'memory'> = { idea: 'photo', memory: 'memory' };

/** The address of a photo under `base` (the API's, or a personal link's), or null. */
export function photoAddress(i: Pick<IdeaRow, 'id' | 'photo' | 'memory'>, kind: PhotoKind, base = '/api'): string | null {
  const v = i[COLUMN[kind]];
  return v ? `${base}/ideas/${encodeURIComponent(i.id)}/photo/${kind}?v=${v}` : null;
}
/** The image type of some bytes: JPEG, PNG, WebP or GIF, else null. */
export function imageType(b: Uint8Array): string | null {
  const s = (i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (s(0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png';
  if (s(0, 4) === 'RIFF' && s(8, 4) === 'WEBP') return 'image/webp';
  if (s(0, 4) === 'GIF8') return 'image/gif';
  return null;
}
/** Keeps a photo in place of the one it had. */
export async function savePhoto(env: Env, i: Pick<IdeaRow, 'id' | 'list_id'>, kind: PhotoKind, bytes: Uint8Array): Promise<void> {
  if (!bytes.length) fail(400, 'photo.badType');
  if (bytes.length > LIMITS.photoBytes) fail(413, 'photo.tooBig');
  const type = imageType(bytes) || fail(415, 'photo.badType');
  const used = await env.DB.prepare(`SELECT COALESCE(SUM(LENGTH(p.data)), 0) n FROM gift_photos p JOIN gift_ideas i ON i.id=p.idea_id
    WHERE i.list_id=? AND NOT (p.idea_id=? AND p.kind=?)`)
    .bind(i.list_id, i.id, kind)
    .first<{ n: number }>();
  if ((used?.n ?? 0) + bytes.length > LIMITS.listBytes) fail(413, 'photo.full');
  const col = COLUMN[kind];
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO gift_photos (idea_id, kind, type, data) VALUES (?,?,?,?)
      ON CONFLICT (idea_id, kind) DO UPDATE SET type=excluded.type, data=excluded.data`).bind(i.id, kind, type, bytes),
    env.DB.prepare(`UPDATE gift_ideas SET ${col}=MAX(${col}+1, ?) WHERE id=?`).bind(Date.now(), i.id),
  ]);
}
export async function removePhoto(env: Env, id: string, kind: PhotoKind): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM gift_photos WHERE idea_id=? AND kind=?').bind(id, kind),
    env.DB.prepare(`UPDATE gift_ideas SET ${COLUMN[kind]}=0 WHERE id=?`).bind(id),
  ]);
}
/** A photo's bytes, for whoever was checked to see its idea. */
export async function photoResponse(env: Env, id: string, kind: PhotoKind): Promise<Response> {
  const p =
    (await env.DB.prepare('SELECT type, data FROM gift_photos WHERE idea_id=? AND kind=?')
      .bind(id, kind)
      .first<{ type: string; data: ArrayBuffer | number[] }>()) || fail(404, 'photo.none');
  return new Response(p.data instanceof ArrayBuffer ? p.data : new Uint8Array(p.data), {
    headers: { 'content-type': p.type, 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' },
  });
}
/** Keeps a shop's photo, if it can be read: a site that refuses is no failure, the idea is kept without it. */
export async function keepWebPhoto(env: Env, i: Pick<IdeaRow, 'id' | 'list_id'>, raw: unknown): Promise<void> {
  const url = safeUrl(raw),
    got = url && (await read(env, url, { accept: 'image/*' }, LIMITS.photoBytes, true));
  if (got && imageType(got.bytes)) await savePhoto(env, i, 'idea', got.bytes);
}
