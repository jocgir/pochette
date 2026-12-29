// Sign-up and sign-in, and « My account », with descaps-common's shared accounts: the same accounts, sessions and codes
// as every app of descaps.ca, through descaps-common's handlers (signInApi, accountApi), in Pochette's own emails.
//
// - An address entered: an account with a password signs in with it; any other address (known or new) gets a 6-digit
//   code by email, and entering it signs in, or creates the account (which may choose a password at that step).
// - A forgotten password: a reset code and a new password. It never signs in: the person then signs in with it.
// - « My account » is descaps-common's page and handler, the same in every app: addresses, password, language,
//   images and « Sign out of all my devices ». Pochette only mounts it under /api/account and emails its codes.
// Locally (DEV=1) without a saved mail key, nothing is emailed: the code comes back as `devCode`, shown on the page.
import {
  accountApi,
  manageApi,
  accountMail,
  sendAccountMail,
  signInApi,
  type AccountsConfig,
  type CodePurpose,
  type Lang,
} from 'descaps-common';
import { t } from './i18n.ts';
import { ACCOUNT_APP } from './appid.ts';
import { config, framed } from './mail.ts';
import { fail } from './util.ts';
import type { Body, Env } from './types.ts';

const ip = (req: Request): string | null => req.headers.get('cf-connecting-ip');

/** Emails a code in Pochette's frame (its name in the person's language, its colours). Locally, without a mail key,
 *  nothing is sent and the code is returned ({ devCode }) to show on the page. */
async function mailCode(
  cfg: AccountsConfig,
  req: Request,
  lang: Lang,
  purpose: CodePurpose,
  to: string,
  code: string,
): Promise<{ devCode?: string }> {
  const app = t(lang, 'mail.appName'),
    host = new URL(req.url).host;
  const mail = accountMail(purpose, { code, app, host }, lang);
  const sent = await sendAccountMail(cfg, to, { ...mail, html: framed(app, mail.html, host) }, app);
  return sent.simulated ? { devCode: code } : {};
}

/** /api/auth/…: signing up, in and out, descaps-common's handler (POST /start, /code, /password, /reset, /reset/finish,
 *  /signout). `path` is what follows /api/auth; codes are emailed in Pochette's frame, in the request's language. Its
 *  session opening is descaps-common's default: the cookie for COOKIE_DOMAIN (descaps.ca), so every app shares it. */
export async function authRoute(env: Env, req: Request, path: string, body: Body, lang: Lang): Promise<Response> {
  const cfg = config(env);
  const r = await signInApi(cfg, req, {
    path,
    body,
    domain: env.COOKIE_DOMAIN ?? null,
    ip: ip(req),
    sendCode: (purpose, to, code) => mailCode(cfg, req, lang, purpose, to, code),
  });
  return r ?? fail(404, 'request.notFound');
}

/** Where « My account »'s images are served (accountApi's GET /images/:id). */
export const IMAGE_BASE = '/api/account/images';

/** /api/account…: « My account », descaps-common's handler (addresses, password, language, images, signing out of
 *  every device). `path` is what follows /api/account; codes are emailed in Pochette's frame, in the request's language. */
export async function accountRoute(env: Env, req: Request, path: string, body: Body, lang: Lang): Promise<Response> {
  const cfg = config(env);
  const r = await accountApi(cfg, req, {
    app: ACCOUNT_APP,
    path,
    body,
    domain: env.COOKIE_DOMAIN ?? null,
    imageBase: IMAGE_BASE,
    ip: ip(req),
    sendCode: (purpose, to, code) => mailCode(cfg, req, lang, purpose, to, code),
  });
  return r ?? fail(404, 'request.notFound');
}

/** /api/groups/:gid/manage…: « Manage the group », descaps-common's handler, the same screen in every app (the group's
 *  name, members, couples, responsible parents, sub-groups). Any active member reads it; only managers change it.
 *  The members' images are the ones they chose for Pochette. Pochette adds nothing of its own. */
export async function manageRoute(env: Env, req: Request, groupId: string, path: string, body: Body): Promise<Response> {
  if (!env.PL) fail(404, 'request.notFound');
  const r = await manageApi(env.PL, req, { app: ACCOUNT_APP, groupId, path, body, imageBase: IMAGE_BASE });
  return r ?? fail(404, 'request.notFound');
}
