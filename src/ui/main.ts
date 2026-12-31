// Entry point: reads the address's hash and draws the matching view.
//   (empty) the lists, or the welcome page · #l=<list>, alone or with &new[&url=<page>], &edit=<idea>, &share, &received
//   #g=<token> a list behind a personal link · #import&url=<page> from the system's share menu
//   #signin[&back=…] · #account · #manage=<group>
import { importAddress, sharedHash } from '../../shared/address.ts';
import { setRouter, redraw } from './nav.ts';
import { langOf } from 'descaps-common/i18n';
import { bindAppSwitchers } from 'descaps-common/ui/apps';
import { enableDrag } from 'descaps-common/ui/drag';
import { bindHeaderEnds } from 'descaps-common/ui/header-end';
import { startPwa } from 'descaps-common/ui/pwa';
import { lang, setLang, useLang, onLang, tx } from './lang.ts';
import { api } from './api.ts';
import { known } from './session.ts';
import { viewHome, viewImport } from './home.ts';
import { viewGuest, viewList } from './list.ts';
import { viewEdit, viewNew } from './form.ts';
import { viewShare } from './share.ts';
import { viewReceived } from './received.ts';
import { viewSignIn } from './signin.ts';
import { viewAccount } from './account.ts';
import { viewManage } from './group.ts';

let shown = '';
function show(): Promise<void> {
  const h = new URLSearchParams(location.hash.slice(1)),
    list = h.get('l'),
    guest = h.get('g'),
    edit = h.get('edit'),
    manage = h.get('manage');
  // The same page drawn again (another language, a change made in it) stays where it was scrolled.
  if (shown !== location.hash) {
    scrollTo(0, 0);
    document.querySelector('dialog[data-app]')?.remove();
  }
  shown = location.hash;
  if (guest) return viewGuest(guest);
  if (list) {
    if (h.has('new')) return viewNew(list, h.get('url'));
    if (edit) return viewEdit(list, edit);
    if (h.has('share')) return viewShare(list);
    if (h.has('received')) return viewReceived(list);
    return viewList(list);
  }
  if (h.has('import')) return viewImport(importAddress(location.hash) ?? null);
  if (h.has('signin')) return viewSignIn();
  if (h.has('account')) return viewAccount();
  if (manage) return viewManage(manage);
  return viewHome();
}
// Opened from the system's share menu (the manifest's share_target): what it sent becomes the link to read, before
// anything else, so that signing in comes back to it.
const sent = sharedHash(location.search);
if (sent !== null) history.replaceState(null, '', location.pathname + '#' + sent);
setRouter(show);
addEventListener('hashchange', () => void show());
// Back on a page left open: someone else may have taken an idea. Only where nothing is being written.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !document.querySelector('dialog[open]') && /^#?((l|g)=[^&]*)?$/.test(location.hash)) void show();
});
const describe = (): void => {
  document.querySelector('meta[name="description"]')?.setAttribute('content', tx('layout.description'));
};
bindAppSwitchers();
enableDrag();
// The language menu, in the top bar or on « My account »: the page is drawn again in the chosen language (the API answers
// in it too). Signed in, the choice is kept on the account, so it follows the person to their other devices and apps.
bindHeaderEnds(async l => {
  await setLang(l);
  if (known()?.signedIn) api('PUT', '/lang', { lang: langOf(l) }).catch(() => {});
  describe();
  await redraw();
});
await useLang(lang());
describe();
// Installable: the service worker (dist/sw.js), the « new version » bar, the manifest in the page's language.
const pwa = startPwa({ lang: lang(), name: tx('layout.appName'), classes: { button: 'btn sm', secondary: 'btn ghost sm' } });
onLang(l => pwa.setLang(l, tx('layout.appName')));
void show();
