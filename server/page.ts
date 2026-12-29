// Reading a shop's page for a new idea: its title, its price and its photo. Nothing is saved.
// Shops describe their product for search engines (schema.org's Product, in JSON-LD), or at least for shared links
// (Open Graph). A site that refuses the app is no failure: the link is kept, with a title made from its address.
import { locale, type Lang } from 'descaps-common';
import type { PageRead } from '../shared/api.ts';
import { LIMITS } from '../shared/gift.ts';
import { read } from './fetch.ts';
import type { Env } from './types.ts';
import { fail, safeUrl } from './util.ts';

const MAX_PAGE = 3_000_000;
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', eacute: 'é', egrave: 'è', agrave: 'à', ecirc: 'ê', ccedil: 'ç', ocirc: 'ô', rsquo: '’', laquo: '«', raquo: '»', ndash: '–', mdash: '—', hellip: '…' }; // biome-ignore format: one table
const char = (n: number): string => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '');
const plain = (x: unknown): string =>
  (typeof x === 'string' || typeof x === 'number' ? String(x) : '')
    .replace(/<[^>]*>/g, '')
    .replace(/&#(\d+);/g, (_, d) => char(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => char(parseInt(h, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/\s+/g, ' ')
    .trim();

/** The contents of the <meta>s that have one of these names (property or name), in the order asked. */
function metas(tags: string[], ...names: string[]): string[] {
  return names.flatMap(name =>
    tags.flatMap(tag => {
      if (tag.match(/\b(?:property|name|itemprop)\s*=\s*["']?([^"'\s>]+)/i)?.[1].toLowerCase() !== name) return [];
      const m = tag.match(/\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      return plain(m?.[1] ?? m?.[2] ?? '') || [];
    }),
  );
}
const meta = (tags: string[], ...names: string[]): string | null => metas(tags, ...names)[0] ?? null;

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : x == null ? [] : [x]);
/** The first Product (or ProductGroup) of a JSON-LD value: at the top, in arrays, in @graph, or as a page's main entity. */
function findProduct(x: unknown, depth = 0): Obj | null {
  if (depth > 6) return null;
  for (const v of list(x)) {
    if (!isObj(v)) continue;
    if (list(v['@type']).some(t => /(^|[/:])Product(Group)?$/i.test(String(t)))) return v;
    for (const k of ['@graph', 'mainEntity', 'mainEntityOfPage']) {
      const found = v[k] ? findProduct(v[k], depth + 1) : null;
      if (found) return found;
    }
  }
  return null;
}
function productOf(html: string): Obj | null {
  for (const [, raw] of html.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi))
    try {
      const found = findProduct(JSON.parse(raw.replace(/^\s*(?:<!--|\/\*<!\[CDATA\[\*\/)|(?:-->|\/\*\]\]>\*\/)\s*$/g, '')));
      if (found) return found;
    } catch {}
  return null;
}
/** The price and currency of a product's offers (the lowest of a range), of its variants when it has none itself. */
function offerOf(product: Obj, depth = 0): { amount: unknown; currency: unknown } | null {
  if (depth > 2) return null;
  for (const o of list(product.offers)) {
    if (!isObj(o)) continue;
    for (const p of [o, ...list(o.priceSpecification).filter(isObj)]) {
      const amount = p.price ?? p.lowPrice;
      if (amount != null && amount !== '') return { amount, currency: p.priceCurrency ?? o.priceCurrency };
    }
    const inner = offerOf(o, depth + 1);
    if (inner) return inner;
  }
  for (const v of list(product.hasVariant)) {
    const inner = isObj(v) ? offerOf(v, depth + 1) : null;
    if (inner) return inner;
  }
  return null;
}
/** A price as the page's language writes it, or null. « 1,234.50 » and « 1 234,50 » are both read. */
export function priceText(amount: unknown, currency: unknown, lang: Lang): string | null {
  let s = plain(amount).replace(/[^\d.,]/g, '');
  const cents = s.match(/[.,](\d{1,2})$/);
  s = cents ? s.slice(0, -cents[0].length).replace(/[.,]/g, '') + '.' + cents[1] : s.replace(/[.,]/g, '');
  const n = Number(s);
  if (!s || !Number.isFinite(n) || n <= 0) return null;
  const code = plain(currency).toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) return n.toLocaleString(locale(lang), { minimumFractionDigits: n % 1 ? 2 : 0 });
  try {
    const digits = n % 1 ? {} : { minimumFractionDigits: 0 };
    return new Intl.NumberFormat(locale(lang), { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol', ...digits }).format(n);
  } catch {
    return `${n} ${code}`;
  }
}

/** Images that stand for the site rather than for what the page shows. */
const NOT_A_PHOTO = /(^|[-_.])(logos?|placeholder|favicon|no[-_]?(image|photo))([-_.\d]|$)|\.svg$/i;
function photoUrl(x: unknown, base: string, depth = 0): string | null {
  if (depth > 3) return null;
  for (const v of list(x)) {
    if (isObj(v)) {
      const inner = photoUrl(v.url ?? v.contentUrl, base, depth + 1);
      if (inner) return inner;
    } else if (typeof v === 'string' && v.trim())
      try {
        const u = new URL(plain(v), base);
        if (/^https?:$/.test(u.protocol) && !NOT_A_PHOTO.test(u.pathname.split('/').pop() || '')) return u.href;
      } catch {}
  }
  return null;
}

/** What a page says of its product. */
export function readHtml(html: string, url: string, lang: Lang): { title: string | null; price: string | null; image: string | null } {
  const tags = html.match(/<meta\b[^>]*>/gi) || [],
    site = meta(tags, 'og:site_name'),
    product = productOf(html);
  let title =
    plain(product?.name) || meta(tags, 'og:title', 'twitter:title') || plain(html.match(/<title\b[^>]*>([^<]*)/i)?.[1] ?? '') || null;
  // « A wooden train | The shop »: the site's name is not part of the idea.
  if (title && site) {
    const end = title.match(/^(.+\S)\s+[|–—·-]\s+([^|–—·]+)$/);
    if (end && end[2].trim().toLowerCase() === site.toLowerCase()) title = end[1];
  }
  const offer = product && offerOf(product);
  const price = offer
    ? priceText(offer.amount, offer.currency, lang)
    : priceText(
        meta(tags, 'product:price:amount', 'og:price:amount', 'price'),
        meta(tags, 'product:price:currency', 'og:price:currency', 'pricecurrency'),
        lang,
      );
  const image =
    photoUrl(product?.image, url) ??
    photoUrl(metas(tags, 'og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src', 'image'), url);
  return { title: title?.slice(0, LIMITS.title) ?? null, price: price?.slice(0, LIMITS.price) ?? null, image };
}
/** A title from an address's last words: « /jouets/train-en-bois » gives « Train en bois ». */
export function titleFromUrl(url: string): string {
  let t = new URL(url).pathname.split('/').filter(Boolean).pop() ?? '';
  try {
    t = decodeURIComponent(t);
  } catch {}
  t = t
    .replace(/\.\w{2,5}$/, '')
    .replace(/[-_+]+/g, ' ')
    .trim();
  // An article number or a code is no title.
  return /\p{L}{3}/u.test(t) && t.includes(' ') ? (t[0].toUpperCase() + t.slice(1)).slice(0, LIMITS.title) : '';
}
/** A page's text in its own encoding: its header's, else the one it declares, else UTF-8. */
function decode(bytes: Uint8Array, type: string | null): string {
  const head = new TextDecoder('latin1').decode(bytes.slice(0, 2048)),
    name = (type?.match(/charset=["']?([\w-]+)/i) ?? head.match(/<meta[^>]+charset=["']?([\w-]+)/i))?.[1];
  try {
    return new TextDecoder(name || 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

export async function readPage(env: Env, req: Request, raw: unknown, lang: Lang): Promise<PageRead> {
  const asked = safeUrl(raw) || fail(400, 'link.badUrl');
  const got = await read(
    env,
    asked,
    { accept: 'text/html,application/xhtml+xml', 'accept-language': req.headers.get('accept-language') || 'fr,en;q=0.8' },
    MAX_PAGE,
  );
  const page = got && /html/i.test(got.type || 'html') ? got : null,
    url = page && page.url.length <= LIMITS.url ? page.url : asked;
  const { title, price, image } = readHtml(page ? decode(page.bytes, page.type) : '', url, lang);
  return { url, title: title ?? titleFromUrl(url), price, image, blocked: !title };
}
