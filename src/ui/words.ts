// Small wordings: the day, dates, a link's site.
import { locale } from 'descaps-common/i18n';
import { lang } from './lang.ts';

/** Today here, YYYY-MM-DD. */
export const today = (): string => {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
};
export const longDate = (day: string): string => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(locale(lang()), { day: 'numeric', month: 'long', year: 'numeric' });
};
/** The day of an instant, here. */
export const dayOf = (iso: string): string =>
  new Date(iso).toLocaleDateString(locale(lang()), { day: 'numeric', month: 'long', year: 'numeric' });
export const siteOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};
/** Names, as the language lists them: « Mia, Théo et Lise ». */
export const names = (list: string[]): string => new Intl.ListFormat(locale(lang())).format(list);
