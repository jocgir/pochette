// The installable app's name by language, decided by the server (server/pwa-lang.ts): the manifest and the iOS
// home-screen title must already be the language's own, since browsers read them as served.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { langManifest, langPageInfo, manifestPath, byLanguage } from '../server/pwa-lang.ts';

const manifests: Record<string, string> = {
  '/manifest.webmanifest': 'Pochette (en)',
  '/manifest.fr.webmanifest': 'Pochette',
  '/manifest.en.webmanifest': 'Pochette (en)',
};
const env = {
  ASSETS: {
    fetch: async (u: Request | string) => {
      const path = new URL(typeof u === 'string' ? u : u.url).pathname;
      return path in manifests ? Response.json({ name: manifests[path] }) : new Response('nope', { status: 404 });
    },
  },
};
const req = (headers: Record<string, string>) => new Request('https://pochette.descaps.ca/manifest.webmanifest', { headers });
const nameOf = async (r: Request) => ((await (await langManifest(env, r)).res.json()) as { name: string }).name;

test('French from the lang cookie, or from the browser, gets the French manifest', async () => {
  assert.equal(await nameOf(req({ Cookie: 'lang=fr-FR' })), 'Pochette');
  assert.equal(await nameOf(req({ 'Accept-Language': 'fr-CA,fr;q=0.9,en;q=0.8' })), 'Pochette');
});

test('the cookie wins over the browser; English and no hint get the English one', async () => {
  assert.equal(await nameOf(req({ Cookie: 'lang=en', 'Accept-Language': 'fr' })), 'Pochette (en)');
  assert.equal(await nameOf(req({})), 'Pochette (en)');
});

test('a language without its own manifest falls back to the default one', async () => {
  assert.equal(await nameOf(req({ Cookie: 'lang=de' })), 'Pochette (en)');
  assert.equal(manifestPath('fr'), '/manifest.fr.webmanifest');
});

test('the manifest is private, revalidated and varies by language; the page is revalidated and kept by the worker', () => {
  const m = byLanguage(new Response('{}'), 'application/manifest+json');
  assert.equal(m.headers.get('Cache-Control'), 'private, no-cache');
  assert.equal(m.headers.get('Vary'), 'Cookie, Accept-Language');
  assert.equal(m.headers.get('Content-Type'), 'application/manifest+json');
  const page = byLanguage(new Response('<p>'), undefined, true);
  assert.equal(page.headers.get('Cache-Control'), 'no-cache');
  assert.equal(page.headers.get('Vary'), null);
  // The service worker's rule for a shell file (descaps-common's sw.js): a private answer would make every new
  // version fail to install, and the installed app would never update.
  const cc = page.headers.get('Cache-Control') || '';
  assert.ok(!/\b(no-store|private)\b/.test(cc) && !/cookie/i.test(page.headers.get('Vary') || '') && !page.headers.has('Set-Cookie'));
});

test('the page gets the French manifest and its name', async () => {
  assert.deepEqual(await langPageInfo(env, req({ Cookie: 'lang=fr' })), {
    lang: 'fr',
    manifest: '/manifest.fr.webmanifest',
    name: 'Pochette',
  });
  assert.deepEqual(await langPageInfo(env, req({})), { lang: 'en', manifest: '/manifest.en.webmanifest', name: 'Pochette (en)' });
});
