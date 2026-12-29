// Sharing a list (#l=<list>&share): my groups, each with its sub-groups and its people, in any mix; the personal links of
// people outside them; the child it is for; and deleting the list.
import type { Child, GuestLink, ListView, ShareGroup, ShareKind, ShareOptions, ShareTarget } from '../../shared/api.ts';
import { LIMITS } from '../../shared/gift.ts';
import { $, $$, app, ask, busy, copy, esc, toast, val } from './dom.ts';
import { api } from './api.ts';
import { h, tx, type MessageKey } from './lang.ts';
import { listHref, listName, openMine } from './list.ts';
import { backTo, footer, hero, pageTitle, top } from './layout.ts';
import { go, redraw } from './nav.ts';

const key = (t: ShareTarget): string => t.kind + ':' + t.id;
const box = (kind: ShareKind, id: string, on: boolean): string =>
  `<input type="checkbox" data-share="${kind}" data-id="${esc(id)}" ${on ? 'checked' : ''}>`;

/** Per group: « the whole group », then its families and its people. Ticking the whole group sets the others aside. */
function sharePicker(groups: ShareGroup[], chosen: ShareTarget[]): string {
  const on = new Set(chosen.map(key));
  return groups
    .map(g => {
      const whole = on.has(key({ kind: 'group', id: g.id })),
        any =
          whole ||
          g.families.some(f => on.has(key({ kind: 'family', id: f.id }))) ||
          g.members.some(m => on.has(key({ kind: 'member', id: m.id })));
      const pick = (kind: ShareKind, list: { id: string; name: string }[], label: MessageKey): string =>
        list.length
          ? `<p class="slab">${h(label)}</p><div class="picks">${list.map(x => `<label class="pick">${box(kind, x.id, on.has(key({ kind, id: x.id })))}<span>${esc(x.name)}</span></label>`).join('')}</div>`
          : '';
      return `<details class="sgroup" ${any || groups.length === 1 ? 'open' : ''}><summary>${esc(g.name)}</summary>
      <label class="chk">${box('group', g.id, whole)}<span>${h('share.whole')}<small>${h('share.wholeHint')}</small></span></label>
      <fieldset class="sparts">${pick('family', g.families, 'share.families')}${pick('member', g.members, 'share.people')}</fieldset></details>`;
    })
    .join('');
}
/** Sets aside the families and people of each group ticked whole. */
function wirePicker(root: ParentNode): void {
  for (const c of $$<HTMLInputElement>('[data-share=group]', root))
    $<HTMLFieldSetElement>('.sparts', c.closest('.sgroup')!).disabled = c.checked;
}
const pickerValue = (root: ParentNode): ShareTarget[] =>
  $$<HTMLInputElement>('[data-share]', root)
    .filter(c => c.checked && !c.matches(':disabled'))
    .map(c => ({ kind: c.dataset.share as ShareKind, id: c.dataset.id as string }));

const guestRow = (g: GuestLink): string =>
  `<div class="guest row between"><b>${esc(g.name)}</b><div class="row"><button type="button" class="btn sm ghost" data-copy="${esc(g.token)}">${h('share.copy')}</button><button type="button" class="txt" data-renew="${esc(g.id)}">${h('share.renew')}</button><button type="button" class="txt" data-end="${esc(g.id)}">${h('share.end')}</button></div></div>`;

const kids = (l: ListView, children: Child[]): string =>
  l.child && children.length
    ? `<section class="card"><h2>${h('new.which')}</h2><p class="soft">${h('new.whichHint')}</p><div id="kids">${children.map(c => `<label class="chk"><input type="checkbox" value="${esc(c.id)}" ${l.own!.people.includes(c.id) ? 'checked' : ''}><span>${esc(c.name)}<small>${esc(c.group)}</small></span></label>`).join('')}</div></section>`
    : '';

export async function viewShare(id: string): Promise<void> {
  const o = await openMine(id);
  if (!o) return;
  const here = location.hash,
    { l, nav } = o,
    own = l.own!,
    path = '/lists/' + encodeURIComponent(l.id);
  const { groups, children } = await api<ShareOptions>('GET', '/share-options').catch(() => ({ groups: [], children: [] }));
  if (location.hash !== here) return;
  // What another parent shared with, in a group that is not mine: kept as it is, and named.
  const offered = new Set(
      groups.flatMap(g => [
        key({ kind: 'group', id: g.id }),
        ...g.families.map(f => `family:${f.id}`),
        ...g.members.map(m => `member:${m.id}`),
      ]),
    ),
    others = own.shares.filter(s => !offered.has(key(s)));
  pageTitle(tx('share.title'));
  app.innerHTML = `${top(nav, hero(h('share.title'), esc(listName(l)), backTo(listHref(l.id), listName(l))))}<main class="wrap"><div class="two cols">
  <section class="card"><h2>${h('share.with')}</h2>${groups.length ? `<div id="with">${sharePicker(groups, own.shares)}</div>` : `<p class="soft">${h('share.noGroups')}</p>`}${others.length ? `<p class="hint">${h('share.others', { names: others.map(s => `${s.name} (${s.group})`).join(', ') })}</p>` : ''}</section>
  <div><section class="card"><h2>${h('share.guests')}</h2><p class="soft">${h('share.guestsHint')}</p>${l.child ? '' : `<p class="gold-note">${h('share.guestsOwn')}</p>`}${own.links.map(guestRow).join('')}
  <form id="guest"><label class="f" for="gName">${h('share.guestName')}</label><div class="row nowrap"><input type="text" id="gName" required maxlength="${LIMITS.name}" autocomplete="off"><button class="btn">${h('share.create')}</button></div></form></section>
  ${kids(l, children)}${own.mine ? `<p class="mt2"><button type="button" class="txt" id="delList">${h('share.deleteList')}</button></p>` : ''}</div></div></main>${footer()}`;
  // One save at a time, in order: the last one sent is what is on screen.
  let saving = Promise.resolve();
  const save = (send: () => Promise<unknown>): void => {
    saving = saving.then(() =>
      busy(null, async () => {
        await send();
        toast(tx('common.saved'));
      }),
    );
  };
  const picker = document.querySelector<HTMLElement>('#with');
  if (picker) {
    wirePicker(picker);
    picker.onchange = () => {
      wirePicker(picker);
      const shares = [...pickerValue(picker), ...others.map(({ kind, id }) => ({ kind, id }))];
      save(() => api('PUT', path + '/shares', { shares }));
    };
  }
  const children_ = document.querySelector<HTMLElement>('#kids');
  if (children_)
    children_.onchange = () => {
      const mine = children.map(c => c.id),
        people = [...own.people.filter(p => !mine.includes(p)), ...$$<HTMLInputElement>('input:checked', children_).map(c => c.value)];
      save(() => api('PATCH', path, { people }));
    };
  $<HTMLFormElement>('#guest').onsubmit = e => {
    e.preventDefault();
    void busy($<HTMLButtonElement>('#guest .btn'), async () => {
      const name = val('#gName');
      await api('POST', path + '/links', { name });
      await redraw();
      toast(tx('share.created', { name }));
    });
  };
  for (const b of $$<HTMLButtonElement>('[data-copy]')) b.onclick = () => copy(`${location.origin}/#g=${b.dataset.copy}`);
  const nameOf = (id: string | undefined): string => own.links.find(g => g.id === id)?.name ?? '';
  for (const b of $$<HTMLButtonElement>('[data-renew]'))
    b.onclick = () =>
      ask(tx('share.renew'), tx('share.renewHint', { name: nameOf(b.dataset.renew) }), tx('share.renew'), async () => {
        await api('POST', `${path}/links/${encodeURIComponent(b.dataset.renew!)}/renew`);
        await redraw();
      });
  for (const b of $$<HTMLButtonElement>('[data-end]'))
    b.onclick = () =>
      ask(tx('share.end'), tx('share.endHint', { name: nameOf(b.dataset.end) }), tx('share.end'), async () => {
        await api('DELETE', `${path}/links/${encodeURIComponent(b.dataset.end!)}`);
        await redraw();
      });
  if (own.mine)
    $('#delList').onclick = () =>
      ask(tx('form.deleteAsk', { title: listName(l) }), tx('share.deleteHint'), tx('common.delete'), async () => {
        await api('DELETE', path);
        go('');
      });
}
