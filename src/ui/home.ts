// Home (#): the lists I see, what I take care of, what I gave; or the welcome page, signed out.
import type { Created, Home, ListCard, ShareOptions } from '../../shared/api.ts';
import { LIMITS } from '../../shared/gift.ts';
import { bindTaking, buy, givenList, notices, picture, requests } from './cards.ts';
import { $, $$, app, busy, dialog, esc, val } from './dom.ts';
import { api } from './api.ts';
import { h, tx } from './lang.ts';
import { fatal, footer, hero, pageTitle, top } from './layout.ts';
import { go } from './nav.ts';
import { getSession, loginUrl, navLinks } from './session.ts';

const card = (l: ListCard): string => {
  const name = l.role === 'own' ? h('home.mine') : esc(l.name),
    free = l.count - (l.taken ?? 0);
  const state = !l.count
    ? h('home.noIdea')
    : l.role === 'read'
      ? h(free ? 'home.free' : 'home.allTaken', { n: free, total: l.count })
      : h('home.ideas', { n: l.count }) + (l.taken ? ` · ${h('home.taken', { n: l.taken })}` : '');
  return `<a class="kid" href="#l=${encodeURIComponent(l.id)}"><h3>${name}</h3><p class="soft">${state}</p>${l.photos.length ? `<div class="strip">${l.photos.map(p => picture(p, l.role)).join('')}</div>` : ''}</a>`;
};
const cards = (ls: ListCard[]): string => `<div class="lists">${ls.map(card).join('')}</div>`;

export async function viewHome(): Promise<void> {
  const s = await getSession();
  if (s === 'away') return;
  if (s === 'down') {
    fatal(tx('common.serverDown'));
    return;
  }
  document.title = tx('layout.appName');
  if (!s.signedIn) {
    const login = s.enabled ? `<a class="btn gold" href="${esc(loginUrl(s))}">${h('nav.login')}</a>` : '';
    app.innerHTML = `${top('', hero(h('home.headline'), h('home.pitch'), '', login))}<main class="wrap"><p class="soft">${h(s.enabled ? 'home.loginHint' : 'home.noLogin')}</p></main>${footer()}`;
    return;
  }
  let d: Home;
  try {
    d = await api<Home>('GET', '/lists');
  } catch (e) {
    fatal((e as Error).message, navLinks(s));
    return;
  }
  const kept = d.lists.filter(l => l.role !== 'read'),
    shared = d.lists.filter(l => l.role === 'read');
  app.innerHTML = `${top(navLinks(s, 'lists'), hero(h('home.title'), h('home.sub'), '', `<button type="button" class="btn gold" id="newList">${h('home.new')}</button>`))}<main class="wrap">${requests(d.holding)}${notices(d.notices)}
  ${kept.length ? `<section><h2>${h('home.kept')}</h2>${cards(kept)}</section>` : ''}
  ${shared.length ? `<section><h2>${h('home.shared')}</h2>${cards(shared)}</section>` : ''}
  ${d.lists.length ? '' : `<p class="empty">${h('home.empty')}</p>`}
  ${
    d.holding.length
      ? `<section><h2>${h('home.holding')}</h2>${d.holding
          .map(
            i =>
              `<div class="mini">${picture(i, 'read')}<div><h3>${esc(i.title)}</h3><p class="soft">${h('home.for', { list: i.list })}</p>${buy(i)}</div><div class="act"><button type="button" class="btn sm ghost" data-back="${esc(i.id)}">${h('common.cancel')}</button></div></div>`,
          )
          .join('')}</section>`
      : ''
  }${givenList(d.given)}</main>${footer()}`;
  bindTaking();
  $('#newList').onclick = e => busy(e.currentTarget as HTMLButtonElement, () => newList(s.name ?? ''));
}

async function newList(me: string): Promise<void> {
  const { children } = await api<ShareOptions>('GET', '/share-options');
  const d = dialog(`<form><h2>${h('new.title')}</h2>
  <label class="chk"><input type="radio" name="who" value="child" checked><span>${h('new.child')}</span></label>
  <label class="chk"><input type="radio" name="who" value="me"><span>${h('new.me')}</span></label>
  <label class="f" for="nName">${h('new.name')}</label><input type="text" id="nName" required maxlength="${LIMITS.name}" autocomplete="off">
  ${children.length ? `<fieldset class="plain" id="nKids"><legend>${h('new.which')}</legend>${children.map(c => `<label class="chk"><input type="checkbox" value="${esc(c.id)}" data-name="${esc(c.name)}"><span>${esc(c.name)}<small>${esc(c.group)}</small></span></label>`).join('')}<p class="hint">${h('new.whichHint')}</p></fieldset>` : ''}
  <p class="hint">${h('new.hint')}</p><div class="row mt"><button class="btn">${h('new.create')}</button><button type="button" class="btn ghost" data-close>${h('common.cancel')}</button></div></form>`);
  const own = (): boolean => $<HTMLInputElement>('[value=me]', d).checked,
    name = $<HTMLInputElement>('#nName', d);
  for (const r of $$<HTMLInputElement>('[name=who]', d))
    r.onchange = () => {
      const kids = d.querySelector<HTMLElement>('#nKids');
      if (kids) kids.hidden = own();
      if (own() && !name.value) name.value = me;
    };
  for (const c of $$<HTMLInputElement>('#nKids input', d))
    c.onchange = () => {
      if (c.checked && !name.value) name.value = c.dataset.name!;
    };
  $<HTMLFormElement>('form', d).onsubmit = e => {
    e.preventDefault();
    void busy($<HTMLButtonElement>('form .btn', d), async () => {
      const people = own() ? [] : $$<HTMLInputElement>('#nKids input:checked', d).map(c => c.value);
      const { id } = await api<Created>('POST', '/lists', { name: val('#nName'), child: !own(), people });
      d.close();
      go(`l=${encodeURIComponent(id)}&share`);
    });
  };
}

/** #import&url=…: a page sent from the share menu. It goes to a list; which one, when there are several. */
export async function viewImport(address: string | null): Promise<void> {
  const s = await getSession();
  if (typeof s !== 'object') return;
  if (!s.signedIn) {
    go(loginUrl(s).slice(1));
    return;
  }
  const lists = (await api<Home>('GET', '/lists').catch(() => null))?.lists.filter(l => l.role !== 'read') ?? [],
    to = (l: ListCard): string => `l=${encodeURIComponent(l.id)}&new&url=${encodeURIComponent(address ?? '')}`;
  if (lists.length < 2) {
    go(lists.length ? to(lists[0]) : '');
    return;
  }
  pageTitle(tx('add.title'));
  app.innerHTML = `${top(navLinks(s), hero(h('add.title'), h('add.which')))}<main class="wrap narrow">${lists.map(l => `<a class="kid mt" href="#${esc(to(l))}"><h3>${l.role === 'own' ? h('home.mine') : esc(l.name)}</h3></a>`).join('')}</main>${footer()}`;
}
