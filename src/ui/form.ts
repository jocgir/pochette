// An idea's form: adding one from a shop's link or without (#l=<list>&new[&url=…]), changing one (#l=<list>&edit=<idea>).
import type { Created, Idea, ListView, PageRead } from '../../shared/api.ts';
import { addressIn } from '../../shared/address.ts';
import { LIMITS } from '../../shared/gift.ts';
import { giftBox } from './art.ts';
import { takenBy } from './cards.ts';
import { $, app, ask, busy, esc, oops, toast, val } from './dom.ts';
import { api, upload } from './api.ts';
import { h, tx } from './lang.ts';
import { listHref, listName, openMine } from './list.ts';
import { backTo, fatal, footer, hero, pageTitle, top } from './layout.ts';
import { go } from './nav.ts';
import { shrink } from './photo.ts';

type Draft = Pick<Idea, 'title' | 'links' | 'price' | 'note' | 'photo'>;
const fields = (d: Draft, save: string, art: string): string => `<form id="ideaForm" class="two">
  <div><div class="pic" id="shown">${d.photo ? `<img src="${esc(d.photo)}" alt="">` : giftBox(art)}</div><label class="f" for="fPhoto">${h(d.photo ? 'photo.change' : 'photo.add')}</label><input type="file" id="fPhoto" accept="image/*"></div>
  <div><label class="f" for="fTitle">${h('form.title')}</label><input type="text" id="fTitle" required maxlength="${LIMITS.title}" value="${esc(d.title)}">
  <label class="f" for="fPrice">${h('form.price')}</label><input type="text" id="fPrice" maxlength="${LIMITS.price}" value="${esc(d.price)}">
  <label class="f" for="fNote">${h('form.note')}</label><textarea id="fNote" rows="3" maxlength="${LIMITS.note}" placeholder="${h('form.noteHint')}">${esc(d.note)}</textarea>
  <label class="f" for="fLinks">${h('form.links')}</label><textarea id="fLinks" rows="2" inputmode="url">${esc(d.links.join('\n'))}</textarea>
  <button class="btn mt">${esc(save)}</button></div></form>`;

/** Makes the form work; `id` names the idea to change, null for a new one. `web`: the photo the shop's page gave. */
function bind(l: ListView, id: string | null, web: string | null): void {
  let photo: Blob | null = null;
  const file = $<HTMLInputElement>('#fPhoto');
  file.onchange = async () => {
    if (!file.files?.[0]) return;
    try {
      photo = await shrink(file.files[0]);
      $('#shown').innerHTML = `<img src="${esc(URL.createObjectURL(photo))}" alt="">`;
    } catch (e) {
      file.value = '';
      oops(e);
    }
  };
  $<HTMLFormElement>('#ideaForm').onsubmit = e => {
    e.preventDefault();
    void busy($<HTMLButtonElement>('#ideaForm .btn'), async () => {
      const body = {
        title: val('#fTitle'),
        price: val('#fPrice'),
        note: val('#fNote'),
        links: val('#fLinks').split(/\s+/).filter(Boolean),
      };
      const at =
        id ??
        (await api<Created>('POST', `/lists/${encodeURIComponent(l.id)}/ideas`, { ...body, ...(web && !photo ? { photoUrl: web } : {}) }))
          .id;
      if (id) await api('PATCH', '/ideas/' + encodeURIComponent(id), body);
      // The idea is saved: a photo that fails is said, and nothing is sent twice.
      let bad = '';
      if (photo) await upload(`/ideas/${encodeURIComponent(at)}/photo/idea`, photo).catch(x => (bad = (x as Error).message));
      go(listHref(l.id).slice(1));
      toast(bad || tx(id ? 'common.saved' : 'form.added'), bad ? 6000 : undefined, !!bad);
    });
  };
}

export async function viewNew(list: string, sent: string | null): Promise<void> {
  const o = await openMine(list);
  if (!o) return;
  const { l, nav } = o;
  pageTitle(tx('add.title'));
  app.innerHTML = `${top(nav, hero(h('add.title'), esc(listName(l)), backTo(listHref(l.id), listName(l))))}<main class="wrap narrow">
  <form id="linkForm"><label class="f" for="fUrl">${h('add.link')}</label><div class="row nowrap"><input type="text" inputmode="url" id="fUrl" placeholder="https://" value="${esc(sent)}" required><button class="btn">${h('add.read')}</button></div><p class="err" id="fErr" role="alert"></p></form>
  <div id="rest"><button type="button" class="txt" id="noLink">${h('add.noLink')}</button></div></main>${footer()}`;
  const show = (p: PageRead | null): void => {
    const d: Draft = { title: p?.title ?? '', links: p ? [p.url] : [], price: p?.price ?? null, note: null, photo: p?.image ?? null };
    $('#rest').innerHTML = (p?.blocked ? `<p class="word mt">${h('add.blocked')}</p>` : '') + fields(d, tx('form.add'), 'new');
    // The shop's photo may refuse to show here: the drawing takes its place.
    const img = document.querySelector<HTMLImageElement>('#shown img');
    if (img) {
      img.referrerPolicy = 'no-referrer';
      img.onerror = () => {
        $('#shown').innerHTML = giftBox('new');
      };
    }
    bind(l, null, p?.image ?? null);
    $('#fTitle').focus({ preventScroll: true });
  };
  $('#noLink').onclick = () => show(null);
  $<HTMLFormElement>('#linkForm').onsubmit = e => {
    e.preventDefault();
    const url = addressIn(val('#fUrl'));
    $('#fErr').textContent = url ? '' : tx('add.badLink');
    if (url)
      void busy($<HTMLButtonElement>('#linkForm .btn'), async () => {
        $('#rest').innerHTML = `<p class="soft mt" aria-busy="true">${h('add.reading')}</p>`;
        try {
          show(await api<PageRead>('POST', '/ideas/read-link', { url }));
        } catch (x) {
          show(null);
          throw x;
        }
      });
  };
  if (sent) $<HTMLFormElement>('#linkForm').requestSubmit();
}

export async function viewEdit(list: string, id: string): Promise<void> {
  const o = await openMine(list);
  if (!o) return;
  const { l, nav } = o,
    i = l.ideas.find(x => x.id === id);
  if (!i) {
    fatal(tx('form.gone'), nav);
    return;
  }
  pageTitle(i.title);
  app.innerHTML = `${top(nav, hero(h('form.edit'), esc(i.title), backTo(listHref(l.id), listName(l))))}<main class="wrap narrow">${fields(i, tx('common.save'), i.id)}
  ${i.by ? `<div class="word row between mt2"><span>${esc(takenBy(i))}</span><button type="button" class="txt" id="free">${h('form.free')}</button></div>` : ''}
  <p class="mt2"><button type="button" class="txt" id="del">${h('form.delete')}</button></p></main>${footer()}`;
  bind(l, i.id, null);
  const back = listHref(l.id).slice(1);
  if (i.by)
    $('#free').onclick = () =>
      ask(tx('form.free'), tx('form.freeHint'), tx('form.free'), async () => {
        await api('POST', `/ideas/${encodeURIComponent(i.id)}/release`);
        go(back);
        toast(tx('idea.freeNow'));
      });
  // The same words whether or not the page knows that someone took it, unless the parents see it.
  $('#del').onclick = () =>
    ask(
      tx('form.deleteAsk', { title: i.title }),
      i.by ? tx('form.deleteTaken', { who: takenBy(i) }) : i.taken === null ? tx('form.deleteFree') : tx('form.deleteHint'),
      tx('common.delete'),
      async () => {
        await api('DELETE', '/ideas/' + encodeURIComponent(i.id));
        go(back);
        toast(tx('form.deleted'));
      },
    );
}
