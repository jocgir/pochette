// An idea drawn: its picture (bare, with a ribbon, or wrapped), what it says, and what one may do with it.
// A ribbon: I know who takes care of it (me, or for a child's parents, someone). Wrapped: someone else took it.
import { handle } from 'descaps-common/ui/drag';
import type { Given, Holding, Idea, ListView, Notice, Role, Taken } from '../../shared/api.ts';
import { giftBox, RIBBON } from './art.ts';
import { $$, ask, busy, esc, oops, toast } from './dom.ts';
import { api } from './api.ts';
import { h, lang, tx } from './lang.ts';
import { redraw } from './nav.ts';
import { dayOf, longDate, siteOf } from './words.ts';

/** Between a button's words and the idea's title, for screen readers. */
const OF = ' : ';

export function picture(i: { id: string; photo: string | null; taken?: Taken }, role: Role): string {
  const wrap = !i.taken ? '' : role === 'manage' || i.taken === 'me' ? 'rib' : 'paper';
  const image = i.photo ? `<img src="${esc(i.photo)}" alt="" loading="lazy">` : giftBox(i.id);
  return `<div class="pic">${wrap === 'paper' ? '<div class="paper"></div>' : image}${wrap ? RIBBON : ''}</div>`;
}
export const buy = (i: Idea): string =>
  i.price || i.links.length
    ? `<div class="buy">${i.price ? `<span class="price">${esc(i.price)}</span>` : ''}${i.links.map(l => `<a href="${esc(l)}" target="_blank" rel="noopener noreferrer">${esc(siteOf(l))}</a>`).join('')}</div>`
    : '';
const act = (kind: string, id: string, label: string, name: string, cls = 'ghost'): string =>
  `<button type="button" class="btn sm ${cls}" data-${kind}="${esc(id)}" aria-label="${esc(`${label}${OF}${name}`)}">${esc(label)}</button>`;

/** What a parent reads of who took an idea. */
export const takenBy = (i: Idea): string =>
  !i.by ? '' : i.by.kind === 'exchange' ? tx('idea.byExchange') : tx('idea.byName', { name: i.by.name });

/** Where asking for a taken idea stands, in words: nothing when nobody asks. */
export const askingText = ({ asking: a }: Idea): string =>
  a?.state === 'waiting'
    ? tx('ask.waiting', { when: dayOf(a.on!), next: dayOf(a.next!) })
    : a?.state === 'overdue'
      ? tx('ask.overdue', { when: dayOf(a.on!) })
      : a?.state === 'refused'
        ? tx('ask.refused', { next: dayOf(a.next!) })
        : '';
/** What can be done about it now: ask, or free the idea after too long without an answer. */
export const askingAct = (i: Idea): string =>
  i.asking?.state === 'can'
    ? act('ask', i.id, tx('ask.do'), i.title)
    : i.asking?.state === 'overdue'
      ? act('force', i.id, tx('ask.force'), i.title)
      : '';

export function ideaCard(l: ListView, i: Idea, sorting = false): string {
  let state = '',
    acts: string;
  // While the ideas are put in order, each has only its handle.
  if (sorting) acts = '';
  else if (l.edit) {
    if (i.taken) state = `<div class="st held">${i.taken === 'me' ? h('idea.mine') : esc(takenBy(i))}</div>`;
    acts =
      (i.taken === 'me' ? act('back', i.id, tx('common.cancel'), i.title) : '') +
      askingAct(i) +
      act('got', i.id, tx('idea.received'), i.title) +
      `<a class="btn sm ghost" href="#l=${encodeURIComponent(l.id)}&edit=${encodeURIComponent(i.id)}" aria-label="${esc(tx('idea.edit') + OF + i.title)}">${h('idea.edit')}</a>`;
  } else if (i.taken === 'me') {
    state = `<div class="st held">${h('idea.mine')}</div>`;
    acts = act('back', i.id, tx('common.cancel'), i.title);
  } else if (i.taken) acts = `<div class="st soft">${h('idea.taken')}</div>${askingAct(i)}`;
  else acts = i.taken === null ? act('take', i.id, tx('idea.take'), i.title, '') : '';
  if (askingText(i)) state += `<p class="soft">${esc(askingText(i))}</p>`;
  return `<li class="idea" id="i-${esc(i.id)}" data-key="${esc(i.id)}">${sorting ? handle(lang(), i.title) : ''}${picture(i, l.role)}<div class="tx"><h3>${esc(i.title)}</h3>${i.note ? `<p>${esc(i.note)}</p>` : ''}${buy(i)}${state}</div>${acts ? `<div class="act row">${acts}</div>` : ''}</li>`;
}
export const ideas = (l: ListView, sorting = false): string =>
  `<ul class="ideas"${sorting ? ` data-sort="ideas:${esc(l.id)}"` : ''}>${l.ideas.map(i => ideaCard(l, i, sorting)).join('')}</ul>`;

/** The gifts I gave, with their thanks. */
export const givenList = (given: Given[]): string =>
  given.length
    ? `<section><h2>${h('home.given')}</h2><ul class="gifts">${given
        .map(
          g =>
            `<li>${picture({ id: g.id, photo: g.photo }, 'read')}<div><h3>${esc(g.title)}</h3><p class="soft">${h('home.givenOn', { list: g.list, when: longDate(g.on) })}</p>${g.thanks ? `<blockquote>${esc(g.thanks)}</blockquote>` : ''}</div></li>`,
        )
        .join('')}</ul></section>`
    : '';

/** What someone who had taken an idea must know. */
export const notices = (list: Notice[]): string =>
  list
    .map(n => {
      const say = { title: n.title, list: n.list };
      const text =
        n.what === 'removed'
          ? h(n.own ? 'notice.removedOwn' : 'notice.removed', say)
          : h(n.what === 'exchange' ? 'notice.exchange' : 'notice.released', say);
      return `<div class="gold-note" role="status"><span>${text}</span><span class="row">${n.again ? `<button type="button" class="txt" data-keep="${esc(n.id)}">${h('notice.keep')}</button>` : ''}<button type="button" class="txt" data-drop="${esc(n.id)}">${h('notice.ok')}</button></span></div>`;
    })
    .join('');

/** What I took and someone asks me to free: my answer. */
export const requests = (held: (Idea & Pick<Holding, 'list' | 'own'>)[]): string =>
  held
    .filter(i => i.answerBy)
    .map(
      i =>
        `<div class="gold-note" role="status"><span>${h(i.own ? 'asked.textOwn' : 'asked.text', { title: i.title, list: i.list, next: dayOf(i.answerBy!) })}</span><span class="row">${(
          [
            ['yes', 'asked.yes'],
            ['no', 'asked.no'],
          ] as const
        )
          .map(
            ([k, say]) =>
              `<button type="button" class="txt" data-say${k}="${esc(i.id)}" aria-label="${esc(tx(say) + OF + i.title)}">${h(say)}</button>`,
          )
          .join('')}</span></div>`,
    )
    .join('');
/** The same, from a list's page. */
export const requestsIn = (l: ListView): string => requests(l.ideas.map(i => ({ ...i, list: l.name, own: !l.child })));

/** The buttons that ask for an idea or free it, each after a word of warning. */
export function bindAsking(): void {
  for (const [kind, title, hint, done] of [
    ['ask', 'ask.do', 'ask.doHint', 'ask.done'],
    ['force', 'ask.force', 'ask.forceHint', 'idea.freeNow'],
  ] as const)
    for (const b of $$<HTMLButtonElement>(`[data-${kind}]`))
      b.onclick = () =>
        ask(tx(title), tx(hint), tx(title), async () => {
          // Refused or not, the page shows what is true now.
          await api('POST', `/ideas/${encodeURIComponent(b.dataset[kind]!)}/${kind}`).then(() => toast(tx(done)), oops);
          await redraw();
        });
}

/** The buttons of the ideas and notices on the page. `base`: '' signed in, « /guest/<token> » behind a personal link. */
export function bindTaking(base = ''): void {
  const on = (kind: string, run: (id: string) => Promise<string | null>): void => {
    for (const b of $$<HTMLButtonElement>(`[data-${kind}]`))
      b.onclick = () =>
        busy(b, async () => {
          const id = b.dataset[kind]!;
          try {
            const said = await run(id);
            if (said) toast(said);
          } finally {
            // Refused or not, the page shows what is true now.
            await redraw();
            document.querySelector<HTMLElement>(`#i-${CSS.escape(id)} .act button`)?.focus({ preventScroll: true });
          }
        });
  };
  on('take', async id => {
    await api('PUT', `${base}/ideas/${encodeURIComponent(id)}/reserve`);
    return tx('idea.takenNow');
  });
  on('back', async id => {
    await api('DELETE', `${base}/ideas/${encodeURIComponent(id)}/reserve`);
    return tx('idea.freeNow');
  });
  for (const [kind, free] of [
    ['sayyes', true],
    ['sayno', false],
  ] as const)
    on(kind, async id => {
      await api('POST', `${base}/ideas/${encodeURIComponent(id)}/answer`, { free });
      return tx(free ? 'idea.freeNow' : 'asked.kept');
    });
  on('keep', async id => {
    await api('POST', `${base}/notices/${encodeURIComponent(id)}/keep`);
    return tx('idea.takenNow');
  });
  on('drop', async id => {
    await api('DELETE', `${base}/notices/${encodeURIComponent(id)}`);
    return null;
  });
}
