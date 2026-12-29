// DOM helpers, toasts and copying.
import { tx } from './lang.ts';

/** The first element matching a selector. The callers expect it to exist; use `?.` where it may not. */
export const $ = <E extends Element = HTMLElement>(s: string, el: ParentNode = document): E => el.querySelector(s) as E;
export const $$ = <E extends Element = HTMLElement>(s: string, el: ParentNode = document): E[] => [...el.querySelectorAll<E>(s)];
/** The value of an input, by selector. */
export const val = (s: string): string => $<HTMLInputElement>(s).value;
/** Escapes text for HTML (element content and quoted attributes). */
export const esc = (s: unknown): string =>
  String(s ?? '').replace(
    /[&<>"']/g,
    c => (({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }) as Record<string, string>)[c],
  );
/** Where every view is drawn. */
export const app = $('#app');

let tt: ReturnType<typeof setTimeout> | undefined;
/** A short message at the bottom of the page; `error`: a refusal, in red. */
export const toast = (m: string, ms = 3200, error = false): void => {
  const t = $('#toast');
  t.textContent = m;
  t.classList.add('on');
  t.classList.toggle('bad', error);
  clearTimeout(tt);
  tt = setTimeout(() => t.classList.remove('on'), ms);
};
export const oops = (e: unknown): void => toast((e as Error).message, 6000, true);
/** Runs something once per tap: its button is off until it is over; a refusal is shown. */
export async function busy(b: HTMLButtonElement | null | undefined, fn: () => Promise<void>): Promise<void> {
  if (b?.disabled) return;
  if (b) b.disabled = true;
  try {
    await fn();
  } catch (e) {
    oops(e);
  } finally {
    if (b) b.disabled = false;
  }
}
export async function copy(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast(tx('common.linkCopied'));
  } catch {
    prompt?.(tx('common.copyThis'), text);
  }
}
/** A dialog over the page, closed by its [data-close] button or by Escape. */
export function dialog(html: string): HTMLDialogElement {
  document.querySelector('dialog[data-app]')?.remove();
  const d = document.createElement('dialog');
  d.dataset.app = '';
  d.innerHTML = html;
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', e => {
    if ((e.target as Element).closest('[data-close]')) d.close();
  });
  document.body.append(d);
  d.showModal();
  return d;
}
/** Asks before doing something that cannot be taken back. */
export function ask(title: string, text: string, yes: string, act: () => Promise<void>): void {
  const d = dialog(
    `<h2>${esc(title)}</h2><p class="mt">${esc(text)}</p><div class="row mt"><button type="button" class="btn" data-yes>${esc(yes)}</button><button type="button" class="btn ghost" data-close>${esc(tx('common.cancel'))}</button></div>`,
  );
  $<HTMLButtonElement>('[data-yes]', d).onclick = e =>
    busy(e.currentTarget as HTMLButtonElement, async () => {
      await act();
      d.close();
    });
}
