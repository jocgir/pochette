// A list: for whoever keeps it (#l=<list>), for a relative, and behind a personal link (#g=<token>).
import type { GuestView, ListView } from '../../shared/api.ts';
import { LIMITS } from '../../shared/gift.ts';
import { bindAsking, bindTaking, givenList, ideas, notices, requestsIn } from './cards.ts';
import { $, $$, app, busy, dialog, esc, oops, toast, val } from './dom.ts';
import { api } from './api.ts';
import { h, tx } from './lang.ts';
import { backTo, fatal, footer, hero, pageTitle, top } from './layout.ts';
import { redraw } from './nav.ts';
import { askReceived } from './received.ts';
import { navLinks, needSession } from './session.ts';
import { names } from './words.ts';

export const listHref = (id: string, more = ''): string => `#l=${encodeURIComponent(id)}${more}`;
export const listName = (l: ListView): string => (l.role === 'own' ? tx('home.mine') : l.name);

/** Reads a list for a page that shows it; undefined once the person was sent elsewhere or told why not. */
export async function openList(id: string): Promise<{ l: ListView; nav: string } | undefined> {
  const s = await needSession();
  if (!s) return;
  const here = location.hash;
  try {
    const l = await api<ListView>('GET', '/lists/' + encodeURIComponent(id));
    return location.hash === here ? { l, nav: navLinks(s) } : undefined;
  } catch (e) {
    fatal((e as Error).message, navLinks(s));
  }
}
/** The same, for a page that changes it. */
export async function openMine(id: string): Promise<{ l: ListView; nav: string } | undefined> {
  const o = await openList(id);
  if (o && !o.l.edit) {
    fatal(tx('list.readOnly'), o.nav);
    return;
  }
  return o;
}

/** The list whose ideas are being put in order, if any. */
let sorting = '';

export async function viewList(id: string): Promise<void> {
  const o = await openList(id);
  if (!o) return;
  const { l, nav } = o,
    name = listName(l),
    back = backTo('#', tx('nav.lists'));
  pageTitle(name);
  if (!l.edit) {
    const sub =
      l.role === 'own' ? h('list.blind') : h('list.howTo') + ' ' + (l.child ? h('list.parentsSee') : h('list.ownBlind', { name }));
    app.innerHTML = `${top(nav, hero(l.role === 'own' ? esc(name) : h('list.for', { name }), sub, back))}<main class="wrap">${requestsIn(l)}${l.word ? `<p class="word">${esc(l.word)}</p>` : ''}${l.ideas.length ? ideas(l) : `<p class="empty">${h('list.none')}</p>`}</main>${footer()}`;
    bindTaking();
    bindAsking();
    return;
  }
  const own = l.own!,
    who = [...own.shares.map(x => x.name), ...own.links.map(x => x.name)],
    sort = sorting === l.id && l.ideas.length > 1;
  const actions = `<a class="btn gold" href="${listHref(l.id, '&new')}">${h('add.title')}</a><a class="btn line" href="${listHref(l.id, '&share')}">${h('share.open')}</a><a class="btn line" href="${listHref(l.id, '&received')}">${h('received.open', { n: own.received.length })}</a>`;
  app.innerHTML = `${top(nav, hero(esc(name), who.length ? h('list.sharedWith', { names: names(who) }) : h('list.notShared'), back, actions))}<main class="wrap">${requestsIn(l)}
  <div class="row between"><div class="word">${l.word ? esc(l.word) : `<span class="soft">${h('list.wordHint')}</span>`} <button type="button" class="txt" id="word">${h('idea.edit')}</button></div>
  ${l.role === 'own' ? `<p class="soft">${h('list.blind')}</p>` : `<label class="chk"><input type="checkbox" id="hide" ${own.hide ? 'checked' : ''}><span>${h('list.hide')}<small>${h('list.hideHint')}</small></span></label>`}</div>
  ${l.ideas.length > 1 ? `<button type="button" class="txt" id="sort" aria-pressed="${sort}">${h(sort ? 'list.sortDone' : 'list.sort')}</button>` : ''}
  ${l.ideas.length ? ideas(l, sort) : `<p class="empty">${h('list.noneYet')}</p>`}</main>${footer()}`;
  bindTaking();
  bindAsking();
  $('#word').onclick = () => editWord(l);
  const hide = document.querySelector<HTMLInputElement>('#hide');
  if (hide)
    hide.onchange = async () => {
      await api('PATCH', '/lists/' + encodeURIComponent(l.id), { hide: hide.checked }).catch(oops);
      await redraw();
      document.querySelector<HTMLElement>('#hide')?.focus();
    };
  const s = document.querySelector<HTMLButtonElement>('#sort');
  if (s)
    s.onclick = async () => {
      sorting = sort ? '' : l.id;
      await redraw();
      document.querySelector<HTMLElement>('#sort')?.focus();
    };
  for (const [kind, step] of [
    ['up', -1],
    ['down', 1],
  ] as const)
    for (const b of $$<HTMLButtonElement>(`[data-${kind}]`))
      b.onclick = () =>
        busy(b, async () => {
          const ids = l.ideas.map(i => i.id),
            at = ids.indexOf(b.dataset[kind]!),
            to = at + step;
          if (to < 0 || to >= ids.length) return;
          [ids[at], ids[to]] = [ids[to], ids[at]];
          await api('PUT', `/lists/${encodeURIComponent(l.id)}/order`, { ids });
          await redraw();
          document.querySelector<HTMLElement>(`#i-${CSS.escape(ids[to])} [data-${kind}]`)?.focus();
        });
  for (const b of $$<HTMLButtonElement>('[data-got]'))
    b.onclick = () =>
      askReceived(
        l,
        l.ideas.find(i => i.id === b.dataset.got),
      );
}

function editWord(l: ListView): void {
  const d = dialog(
    `<form><h2>${h('list.word')}</h2><label class="f" for="wName">${h('new.name')}</label><input type="text" id="wName" required maxlength="${LIMITS.name}" value="${esc(l.name)}"><label class="f" for="wWord">${h('list.wordHint')}</label><textarea id="wWord" rows="4" maxlength="${LIMITS.word}">${esc(l.word)}</textarea><div class="row mt"><button class="btn">${h('common.save')}</button><button type="button" class="btn ghost" data-close>${h('common.cancel')}</button></div></form>`,
  );
  $<HTMLFormElement>('form', d).onsubmit = e => {
    e.preventDefault();
    void busy($<HTMLButtonElement>('form .btn', d), async () => {
      await api('PATCH', '/lists/' + encodeURIComponent(l.id), { name: val('#wName'), word: val('#wWord') });
      d.close();
      await redraw();
      toast(tx('common.saved'));
    });
  };
}

export async function viewGuest(token: string): Promise<void> {
  const here = location.hash,
    base = '/guest/' + encodeURIComponent(token);
  let g: GuestView;
  try {
    g = await api<GuestView>('GET', base);
  } catch (e) {
    fatal((e as Error).message);
    return;
  }
  if (location.hash !== here) return;
  const l = g.list;
  pageTitle(l.name);
  const sub = g.preview
    ? h('guest.preview')
    : h('list.howTo') + ' ' + (l.child ? h('list.parentsSee') : h('list.ownBlind', { name: l.name }));
  app.innerHTML = `${top('', hero(h('list.for', { name: l.name }), sub), here)}<main class="wrap">${requestsIn(l)}${notices(g.notices)}${l.word ? `<p class="word">${esc(l.word)}</p>` : ''}${l.ideas.length ? ideas(l) : `<p class="empty">${h('list.none')}</p>`}${givenList(g.given)}<p class="soft mt2">${h('guest.yours', { name: g.name })}</p></main>${footer()}`;
  bindTaking(base);
}
