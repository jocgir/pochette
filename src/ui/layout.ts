// The page frame: the top bar (with its links and the account or language menu), the footer, and the error page.
import { app, esc } from './dom.ts';
import { appSwitcher } from 'descaps-common/ui/apps';
import { headerEnd } from 'descaps-common/ui/header-end';
import { SACK } from './art.ts';
import { h, tx, lang } from './lang.ts';
import { accountOptions } from './session.ts';

/** The gift bag of the logo, on a 64×64 square (scripts/pwa.mjs draws the icons with the same shapes). */
const LOGO =
  '<svg viewBox="8 8 48 48" aria-hidden="true"><path d="M15 20l5.7-6 5.6 6 5.7-6 5.7 6 5.6-6 5.7 6 3 32H12Z" fill="#ffc542"/><path d="M32 36c-6-11-17-6-10 0 3 2 7 2 10 0 6-11 17-6 10 0-3 2-7 2-10 0l-5 10m5-10 5 10" fill="none" stroke="#e8527f" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 7l2.3-3 2.4 3L12 4l2.3 3 2.4-3L19 7l1 14H4zM12 14c-2-4-6-2-4 0s4 0 4 0c2-4 6-2 4 0s-4 0-4 0l-2 4m2-4 2 4"/></svg>';
/** The end of the bar (descaps-common/ui/header-end): signed in, the account menu, « My account » holding the language;
 *  signed out, the language menu (main.ts handles the choice). */
const end = (): string =>
  headerEnd({ lang: lang(), account: accountOptions(), picker: { label: tx('layout.language'), className: 'lang' } });
/** The logo, which opens the other apps of descaps.ca (descaps-common/ui/apps): Pochette's home first, then the others.
 *  TODO: 'pochette' in place of the name and icon, once descaps-common lists it (see server/appid.ts). */
const brand = (home: string): string =>
  appSwitcher({ name: tx('layout.appName'), icon: ICON }, { lang: lang(), logo: LOGO + h('layout.appName'), home, className: 'brand' });
/** The top bar, with links on the right and the page's heading below it. */
export const top = (inner = '', hero = '', home = '#'): string =>
  `<header class="top"><nav class="nav">${brand(home)}${inner}${end()}</nav>${hero}</header>`;
/** A page's heading, on the bar's colour: its title, a sentence, a way back and its main actions (HTML, already escaped). */
export const hero = (title: string, sub = '', back = '', actions = ''): string =>
  `<div class="hero"><div>${back}<h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div><div class="art">${SACK}</div>${actions ? `<div class="row">${actions}</div>` : ''}</div>`;
export const backTo = (href: string, text: string): string => `<a class="back" href="${esc(href)}">‹ ${esc(text)}</a>`;
export const footer = (): string => `<footer>${h('layout.footer')}</footer>`;
export const pageTitle = (t: string): void => {
  document.title = `${t} · ${tx('layout.appName')}`;
};
export function fatal(msg: string, inner = ''): void {
  app.innerHTML =
    top(inner) +
    `<main class="wrap narrow"><div class="card center"><h1>${h('layout.oops')}</h1><p>${esc(msg)}</p><a class="btn mt" href="#">${h('layout.backHome')}</a></div></main>`;
}
