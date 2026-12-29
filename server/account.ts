// Who is signed in, and their groups. The accounts are descaps.ca's shared accounts (descaps-common), kept in the
// shared database (Potluck's, binding PL); the session cookie is for the whole domain, so one sign-in is valid in every
// app. An account belongs to a group only through a confirmed address that is an active member's email.
// Pochette never changes the shared database's schema: descaps-common's migrations do, applied from Potluck.
import type { MyGroup, SessionView } from '../shared/api.ts';
import {
  accountMembers,
  myGroups as memberGroups,
  appImageIds,
  imageUrl,
  isLang,
  locale,
  needsEmail,
  sessionAccount,
  sessionCookies,
  setAccountLang,
  type Lang,
  type SessionAccount,
} from 'descaps-common';
import { json, fail } from './util.ts';
import { ACCOUNT_APP } from './appid.ts';
import { IMAGE_BASE } from './auth.ts';
import type { Body, Env } from './types.ts';

export interface Account {
  id: string;
  email: string | null;
}

export async function signedIn(env: Env, req: Request): Promise<SessionAccount | null> {
  if (!env.PL) return null;
  try {
    return await sessionAccount(env.PL, req);
  } catch (e) {
    console.log('Accounts:', (e as Error).message);
    return null;
  }
}
/** The signed-in account, or 401. */
export async function needAccount(env: Env, req: Request): Promise<Account> {
  const s = (await signedIn(env, req)) || fail(401, 'account.loginRequired');
  return { id: s.id, email: s.email };
}

/** An account's name in its groups (the most used), else its email's start: for that person alone, never for others. */
export async function displayName(env: Env, a: Account): Promise<string> {
  return (await memberName(env, a.id)) || (a.email ? a.email.split('@')[0] : '') || '?';
}
/** An account's name in its groups: the most used, those of `groups` first. */
export async function memberName(env: Env, account: string, groups: string[] = []): Promise<string | null> {
  const all = env.PL ? await accountMembers(env.PL, account) : [],
    shared = all.filter(m => groups.includes(m.group_id)),
    counts = new Map<string, number>();
  for (const m of shared.length ? shared : all) if (m.name?.trim()) counts.set(m.name.trim(), (counts.get(m.name.trim()) || 0) + 1);
  return [...counts].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null;
}
async function myGroups(db: D1Database, a: Account, lang: Lang): Promise<MyGroup[]> {
  return (await memberGroups(db, a))
    .map(g => ({ id: g.id, name: g.name, admin: g.admin }))
    .sort((x, y) => x.name.localeCompare(y.name, locale(lang)));
}

/** GET /api/session */
export async function sessionView(env: Env, req: Request, lang: Lang): Promise<Response> {
  const out: SessionView = {
    enabled: !!(env.PL && env.ACCOUNTS_SECRET),
    site: env.POCHETTE_URL || null,
    signedIn: false,
    email: null,
    name: null,
    lang: null,
    needsEmail: false,
    image: null,
    groups: [],
  };
  const a = await signedIn(env, req);
  if (!a || !env.PL) return json(out);
  out.signedIn = true;
  out.email = a.email;
  out.name = await displayName(env, a);
  out.lang = a.lang;
  out.needsEmail = await needsEmail(env.PL, a.id);
  out.groups = await myGroups(env.PL, a, lang);
  const image = (await appImageIds(env.PL, [a.id], ACCOUNT_APP))[a.id];
  out.image = image ? imageUrl(IMAGE_BASE, image) : null;
  const r = json(out);
  // The session was just extended (once a day): its cookie is set again for as long.
  if (a.refresh) for (const c of sessionCookies(req, a.token, env.COOKIE_DOMAIN)) r.headers.append('set-cookie', c);
  return r;
}
/** PUT /api/lang: keeps the language chosen on the account, so it follows the person to their other devices and apps. */
export async function saveLang(env: Env, req: Request, b: Body): Promise<Response> {
  const a = await needAccount(env, req);
  if (!isLang(b.lang)) fail(400, 'request.badLang');
  if (env.PL) await setAccountLang(env.PL, a.id, b.lang);
  return json({ ok: true });
}
