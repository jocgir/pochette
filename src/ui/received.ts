// The gifts received: the dialog that puts an idea in the archive, and the archive (#l=<list>&received).
import type { Created, Idea, ListView, Received } from '../../shared/api.ts';
import { LIMITS } from '../../shared/gift.ts';
import { picture } from './cards.ts';
import { $, $$, app, ask, busy, dialog, esc, toast, val } from './dom.ts';
import { api, upload } from './api.ts';
import { h, tx } from './lang.ts';
import { listHref, listName, openMine } from './list.ts';
import { backTo, footer, hero, pageTitle, top } from './layout.ts';
import { go } from './nav.ts';
import { shrink } from './photo.ts';
import { longDate, today } from './words.ts';

const isReceived = (i: Idea | Received): i is Received => 'on' in i;

/** Asks when, from whom, and the thanks: of an idea of the list, of a gift already in the archive, or of another gift. */
export function askReceived(l: ListView, i?: Idea | Received): void {
  const r = i && isReceived(i) ? i : null;
  // Who took it is filled in only when the page knows a name: never on one's own list, nor for an exchange of Pigeon.
  const by = r ? r.givenBy : i && !isReceived(i) && i.by?.kind === 'name' ? i.by.name : '',
    known = [
      ...new Set([...(l.own?.shares.filter(s => s.kind === 'member').map(s => s.name) ?? []), ...(l.own?.links.map(x => x.name) ?? [])]),
    ];
  const d =
    dialog(`<form><h2>${i ? esc(i.title) : h('received.other')}</h2>${i ? '' : `<label class="f" for="rTitle">${h('received.gift')}</label><input type="text" id="rTitle" required maxlength="${LIMITS.title}">`}
  <div class="pair"><div><label class="f" for="rOn">${h('received.on')}</label><input type="date" id="rOn" required max="${today()}" value="${r?.on ?? today()}"></div>
  <div><label class="f" for="rBy">${h('received.by')}</label><input type="text" id="rBy" list="rKnown" maxlength="${LIMITS.name}" value="${esc(by)}"><datalist id="rKnown">${known.map(n => `<option value="${esc(n)}">`).join('')}</datalist></div></div>
  <label class="f" for="rThanks">${h('received.thanks')}</label><textarea id="rThanks" rows="3" maxlength="${LIMITS.thanks}">${esc(r?.thanks)}</textarea><p class="hint">${h('received.thanksHint')}</p>
  <label class="f" for="rPhoto">${h(r?.memory ? 'photo.change' : 'photo.add')}</label><input type="file" id="rPhoto" accept="image/*">
  <div class="row mt"><button class="btn">${h(r ? 'common.save' : 'received.store')}</button><button type="button" class="btn ghost" data-close>${h('common.cancel')}</button></div></form>`);
  $<HTMLFormElement>('form', d).onsubmit = e => {
    e.preventDefault();
    void busy($<HTMLButtonElement>('form .btn', d), async () => {
      const file = $<HTMLInputElement>('#rPhoto', d).files?.[0],
        photo = file ? await shrink(file) : null,
        got = { on: val('#rOn'), givenBy: val('#rBy'), thanks: val('#rThanks') };
      let id = i?.id;
      if (id) await api('PUT', `/ideas/${encodeURIComponent(id)}/received`, got);
      else id = (await api<Created>('POST', `/lists/${encodeURIComponent(l.id)}/ideas`, { title: val('#rTitle'), received: got })).id;
      if (photo) await upload(`/ideas/${encodeURIComponent(id)}/photo/memory`, photo);
      d.close();
      go(listHref(l.id, '&received').slice(1));
      toast(tx('received.stored'));
    });
  };
}

export async function viewReceived(id: string): Promise<void> {
  const o = await openMine(id);
  if (!o) return;
  const { l, nav } = o,
    list = l.own!.received;
  pageTitle(tx('received.title'));
  app.innerHTML = `${top(nav, hero(h('received.title'), esc(listName(l)), backTo(listHref(l.id), listName(l)), `<button type="button" class="btn gold" id="other">${h('received.other')}</button>`))}<main class="wrap">${
    list.length
      ? `<ul class="gifts">${list
          .map(
            i =>
              `<li>${picture({ id: i.id, photo: i.memory ?? i.photo }, 'own')}<div><h2>${esc(i.title)}</h2><p class="soft">${i.givenBy ? h('received.from', { name: i.givenBy, when: longDate(i.on) }) : h('received.when', { when: longDate(i.on) })}</p>${i.thanks ? `<blockquote>${esc(i.thanks)}</blockquote>` : `<p class="st">${h('received.toThank')}</p>`}<div class="row mt"><button type="button" class="btn sm ${i.thanks ? 'ghost' : ''}" data-edit="${esc(i.id)}">${h(i.thanks ? 'idea.edit' : 'received.write')}</button><button type="button" class="txt" data-restore="${esc(i.id)}">${h('received.restore')}</button><button type="button" class="txt" data-del="${esc(i.id)}">${h('common.delete')}</button></div></div></li>`,
          )
          .join('')}</ul>`
      : `<p class="empty">${h('received.none')}</p>`
  }</main>${footer()}`;
  $('#other').onclick = () => askReceived(l);
  const of = (id: string | undefined): Received => list.find(i => i.id === id)!;
  for (const b of $$<HTMLButtonElement>('[data-edit]')) b.onclick = () => askReceived(l, of(b.dataset.edit));
  for (const b of $$<HTMLButtonElement>('[data-restore]'))
    b.onclick = () =>
      busy(b, async () => {
        await api('DELETE', `/ideas/${encodeURIComponent(b.dataset.restore!)}/received`);
        go(listHref(l.id).slice(1));
        toast(tx('received.restored'));
      });
  for (const b of $$<HTMLButtonElement>('[data-del]'))
    b.onclick = () =>
      ask(tx('form.deleteAsk', { title: of(b.dataset.del).title }), tx('received.deleteHint'), tx('common.delete'), async () => {
        await api('DELETE', '/ideas/' + encodeURIComponent(b.dataset.del!));
        await viewReceived(id);
      });
}
