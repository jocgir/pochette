// What makes Pochette installable (« Add to Home Screen »), read by scripts/build.mjs and by the icon script:
//   node node_modules/descaps-common/scripts/pwa-icons.mjs scripts/pwa.mjs public/icons
// The icon is the page's logo (index.html's favicon): a gold gift bag with a pink bow, on Pochette's teal.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { buildPwa, textsFromCatalogs } from 'descaps-common/pwa/build';
import { SHARE_PARAMS } from '../shared/address.ts';

export const icon = {
  background: '#0a6a70',
  glyph:
    '<path d="M15 20l5.7-6 5.6 6 5.7-6 5.7 6 5.6-6 5.7 6 3 32H12Z" fill="#ffc542"/><path d="M32 36c-6-11-17-6-10 0 3 2 7 2 10 0 6-11 17-6 10 0-3 2-7 2-10 0l-5 10m5-10 5 10" fill="none" stroke="#e8527f" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>',
};

export const app = {
  id: 'pochette',
  // The accent (style.css: --deep, also index.html's theme-color) and the page's background (--bg).
  themeColor: '#0a6a70',
  backgroundColor: '#ffffff',
  texts: textsFromCatalogs(new URL('../locales/ui/', import.meta.url), { name: 'layout.appName', description: 'layout.description' }),
};

/**
 * The installed app in the system's share menu (Android; Chrome and Edge on some computers): a shared page opens
 * /?share_url=…&share_text=…, which src/ui/main.ts turns into #import&url=…. A GET to « / », so the service worker answers
 * it with the kept page like any other opening of the app, and nothing is sent to a route of its own.
 */
export const shareTarget = { action: '/', method: 'GET', enctype: 'application/x-www-form-urlencoded', params: SHARE_PARAMS };

/** buildPwa's files in dist/, with share_target in every language's manifest (descaps-common's manifests have none). */
export function buildInstallable(dist) {
  const dir = dist instanceof URL ? fileURLToPath(dist) : dist,
    built = buildPwa(dir, app);
  for (const name of readdirSync(dir).filter(n => n.endsWith('.webmanifest'))) {
    const file = join(dir, name);
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), share_target: shareTarget }, null, 2) + '\n');
  }
  return built;
}
