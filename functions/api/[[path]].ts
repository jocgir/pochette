// Pochette: the API (Cloudflare Pages Functions + D1). The code lives in server/ (one module per area) and shared/
// (rules shared with the page); this file only routes requests.
// Errors are { error, code }: `error` in the request's language (locales/server/, or descaps-common's catalogs for a
// Refusal of the accounts code), `code` the message key.
import { pickLang, Refusal, type Lang } from 'descaps-common';
import type { ErrorResponse } from '../../shared/api.ts';
import { saveLang, sessionView } from '../../server/account.ts';
import { accountRoute, authRoute, manageRoute } from '../../server/auth.ts';
import * as guest from '../../server/guest.ts';
import { t } from '../../server/i18n.ts';
import * as ideas from '../../server/ideas.ts';
import * as lists from '../../server/lists.ts';
import type { Body, Env } from '../../server/types.ts';
import { fail, HttpError, json } from '../../server/util.ts';

/** `later`: finishes a work after the answer is sent. */
type Later = (p: Promise<unknown>) => void;
type Handler = (env: Env, req: Request, body: Body, params: Record<string, string>, lang: Lang, later: Later) => Promise<Response>;
const routes: { method: string; re: RegExp; fn: Handler; raw: boolean }[] = [];
/** A route. `raw`: the handler reads the body itself (a photo's bytes). */
const on = (method: string, pattern: string, fn: Handler, raw = false): void => {
  routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn, raw });
};
const after = (req: Request, start: RegExp): string => new URL(req.url).pathname.replace(start, '');

on('GET', '/session', (env, req, b, p, lang) => sessionView(env, req, lang));
on('PUT', '/lang', (env, req, b) => saveLang(env, req, b));
// descaps-common's handlers answer their own routes (404 otherwise).
on('POST', '/auth(?:/.*)?', (env, req, b, p, lang) => authRoute(env, req, after(req, /^\/api\/auth/), b, lang));
for (const m of ['GET', 'POST', 'PUT'])
  on(m, '/account(?:/.*)?', (env, req, b, p, lang) => accountRoute(env, req, after(req, /^\/api\/account/), b, lang));
for (const m of ['GET', 'POST'])
  on(m, '/groups/:gid/manage(?:/.*)?', (env, req, b, { gid }) =>
    manageRoute(env, req, gid, after(req, /^\/api\/groups\/[^/]+\/manage/), b),
  );

on('GET', '/lists', (env, req) => lists.home(env, req));
on('POST', '/lists', (env, req, b) => lists.createList(env, req, b));
on('GET', '/lists/:id', (env, req, b, { id }, lang) => lists.getList(env, req, id, lang));
on('PATCH', '/lists/:id', (env, req, b, { id }) => lists.updateList(env, req, id, b));
on('DELETE', '/lists/:id', (env, req, b, { id }) => lists.deleteList(env, req, id));
on('PUT', '/lists/:id/shares', (env, req, b, { id }) => lists.saveShares(env, req, id, b));
on('PUT', '/lists/:id/order', (env, req, b, { id }) => lists.saveOrder(env, req, id, b));
on('POST', '/lists/:id/links', (env, req, b, { id }) => lists.addLink(env, req, id, b));
on('POST', '/lists/:id/links/:link/renew', (env, req, b, { id, link }) => lists.renewLink(env, req, id, link));
on('DELETE', '/lists/:id/links/:link', (env, req, b, { id, link }) => lists.revokeLink(env, req, id, link));
on('POST', '/lists/:id/ideas', (env, req, b, { id }) => ideas.createIdea(env, req, id, b));
on('GET', '/share-options', (env, req, b, p, lang) => lists.options(env, req, lang));

on('POST', '/ideas/read-link', (env, req, b, p, lang) => ideas.readLink(env, req, b, lang));
on('PATCH', '/ideas/:id', (env, req, b, { id }) => ideas.updateIdea(env, req, id, b));
on('DELETE', '/ideas/:id', (env, req, b, { id }) => ideas.deleteIdea(env, req, id));
on('PUT', '/ideas/:id/reserve', (env, req, b, { id }) => ideas.reserveIdea(env, req, id));
on('DELETE', '/ideas/:id/reserve', (env, req, b, { id }) => ideas.cancelIdea(env, req, id));
on('POST', '/ideas/:id/ask', (env, req, b, { id }, lang, later) => ideas.askIdea(env, req, id, lang, later));
on('POST', '/ideas/:id/answer', (env, req, b, { id }) => ideas.answerAsk(env, req, id, b));
on('POST', '/ideas/:id/force', (env, req, b, { id }) => ideas.forceIdea(env, req, id));
on('PUT', '/ideas/:id/received', (env, req, b, { id }) => ideas.receiveIdea(env, req, id, b));
on('DELETE', '/ideas/:id/received', (env, req, b, { id }) => ideas.restoreIdea(env, req, id));
on('GET', '/ideas/:id/photo/:kind', (env, req, b, { id, kind }) => ideas.getPhoto(env, req, id, kind));
on('PUT', '/ideas/:id/photo/:kind', (env, req, b, { id, kind }) => ideas.putPhoto(env, req, id, kind), true);
on('DELETE', '/ideas/:id/photo/:kind', (env, req, b, { id, kind }) => ideas.deletePhoto(env, req, id, kind));
on('POST', '/notices/:id/keep', (env, req, b, { id }) => ideas.myNotice(env, req, id, ideas.keepAnyway));
on('DELETE', '/notices/:id', (env, req, b, { id }) => ideas.myNotice(env, req, id, ideas.dropNotice));

on('GET', '/guest/:token', (env, req, b, { token }) => guest.guestView(env, req, token));
on('PUT', '/guest/:token/ideas/:id/reserve', (env, req, b, { token, id }) => guest.guestReserve(env, req, token, id));
on('DELETE', '/guest/:token/ideas/:id/reserve', (env, req, b, { token, id }) => guest.guestCancel(env, req, token, id));
on('POST', '/guest/:token/ideas/:id/answer', (env, req, b, { token, id }) => guest.guestAnswer(env, req, token, id, b));
on('GET', '/guest/:token/ideas/:id/photo/:kind', (env, req, b, { token, id, kind }) => guest.guestPhoto(env, req, token, id, kind));
on('POST', '/guest/:token/notices/:id/keep', (env, req, b, { token, id }) => guest.guestKeep(env, req, token, id));
on('DELETE', '/guest/:token/notices/:id', (env, req, b, { token, id }) => guest.guestDrop(env, req, token, id));

const decoded = (v: string): string => {
  try {
    return decodeURIComponent(v);
  } catch {
    return fail(404, 'request.notFound');
  }
};

/** A JSON body: an account image is about 70 KB, an idea far less. */
const MAX_JSON = 200_000;

export async function onRequest(context: EventContext<Env, 'path', unknown>): Promise<Response> {
  const { request, env, params } = context;
  const path = '/' + ([] as string[]).concat(params.path || []).join('/');
  const lang = pickLang(request);
  try {
    for (const r of routes) {
      const m = r.method === request.method && path.match(r.re);
      if (!m) continue;
      // Untrusted JSON: each handler reads the fields it needs and checks them.
      let body: Body = {};
      if (!r.raw && request.method !== 'GET' && request.method !== 'DELETE') {
        const text = await request.text();
        if (text.length > MAX_JSON) fail(413, 'request.tooBig');
        try {
          body = text ? JSON.parse(text) : {};
        } catch {
          fail(400, 'request.badJson');
        }
        if (!body || typeof body !== 'object' || Array.isArray(body)) body = {};
      }
      const groups = Object.fromEntries(Object.entries(m.groups || {}).map(([k, v]) => [k, decoded(v)]));
      return await r.fn(env, request, body, groups, lang, p => context.waitUntil(p));
    }
    fail(404, 'request.notFound');
  } catch (e) {
    if (e instanceof HttpError) return json({ error: t(lang, e.key, e.params), code: e.key } satisfies ErrorResponse, e.status);
    if (e instanceof Refusal) return json({ error: e.text(lang), code: e.key } satisfies ErrorResponse, e.status);
    console.error(e);
    return json({ error: t(lang, 'request.serverError'), code: 'request.serverError' } satisfies ErrorResponse, 500);
  }
}
