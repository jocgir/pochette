// Reading a shop's page (server/page.ts), and which addresses may be read at all (server/fetch.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPublic } from '../server/fetch.ts';
import { imageType } from '../server/photos.ts';
import { priceText, readHtml, titleFromUrl } from '../server/page.ts';

const URL_ = 'https://shop.example/toys/wooden-train';
const ld = (x: unknown) => `<script type="application/ld+json">${JSON.stringify(x)}</script>`;
const flat = (s: string | null) => s?.replace(/\s/g, ' ');

test("a product's name, price and photo come from JSON-LD first", () => {
  const og = '<meta property="og:title" content="The shop"><meta property="og:image" content="/logo-page.jpg">';
  const p = { '@type': 'Product', name: 'Train en bois &amp; gare', image: ['/a.jpg'], offers: { price: '49.99', priceCurrency: 'CAD' } };
  for (const x of [
    p,
    [p],
    { '@graph': [{ '@type': 'WebPage' }, p] },
    { '@type': 'WebPage', mainEntity: p },
    { ...p, '@type': ['Thing', 'Product'] },
  ]) {
    const r = readHtml(og + ld(x), URL_, 'fr');
    assert.equal(r.title, 'Train en bois & gare');
    assert.equal(flat(r.price), '49,99 $');
    assert.equal(r.image, 'https://shop.example/a.jpg');
  }
});

test('the several ways an offer is written', () => {
  const price = (offers: unknown, more = {}) => flat(readHtml(ld({ '@type': 'Product', name: 'X', offers, ...more }), URL_, 'en').price);
  assert.equal(price([{ price: 12 }, { price: 15 }]), '12');
  assert.equal(price({ '@type': 'AggregateOffer', lowPrice: '1,234.50', priceCurrency: 'USD' }), '$1,234.50');
  assert.equal(price({ priceSpecification: [{ price: 20, priceCurrency: 'EUR' }] }), '€20');
  assert.equal(price(undefined, { hasVariant: [{ offers: { price: 8, priceCurrency: 'CAD' } }] }), '$8');
  assert.equal(price({ price: 0 }), undefined);
  assert.equal(flat(priceText('1 234,50 $', 'CAD', 'fr')), '1 234,50 $');
  assert.equal(priceText('free', 'CAD', 'fr'), null);
});

test('without a product, Open Graph; a broken JSON-LD is skipped', () => {
  const r = readHtml(
    `<script type="application/ld+json">{ nope</script><title>x</title>
    <meta content='Boots | Shop' property='og:title'><meta property="og:site_name" content="Shop">
    <meta property="og:image" content="https://cdn.example/logo.png"><meta name="twitter:image" content="https://cdn.example/boots.jpg">
    <meta property="product:price:amount" content="80"><meta property="product:price:currency" content="CAD">`,
    URL_,
    'en',
  );
  assert.deepEqual(r, { title: 'Boots', price: '$80', image: 'https://cdn.example/boots.jpg' });
  assert.deepEqual(readHtml('', URL_, 'fr'), { title: null, price: null, image: null });
});

test('a title from the address', () => {
  assert.equal(titleFromUrl('https://shop.example/jouets/train-en-bois.html?x=1'), 'Train en bois');
  assert.equal(titleFromUrl('https://shop.example/p/B0C1234'), '');
});

test('only public addresses are read', () => {
  for (const yes of ['https://shop.example/x', 'http://www.exemple.ca:8080/']) assert.ok(isPublic(yes), yes);
  for (const no of [
    'http://localhost/',
    'http://127.0.0.1/',
    'http://2130706433/',
    'http://0x7f.1/',
    'http://10.0.0.1/',
    'http://169.254.169.254/latest',
    'http://[::1]/',
    'http://[fd00::1]/',
    'http://router/',
    'http://nas.local/',
    'http://a.internal/',
    'http://x.localhost./',
    'ftp://shop.example/',
    'file:///etc/passwd',
    'https://user:pass@shop.example/',
    'nope',
  ])
    assert.ok(!isPublic(no), no);
  assert.ok(!isPublic('http://127.0.0.1/', { DEV: '1' }), 'only the tests read this machine');
});

test('an image is known by its bytes', () => {
  assert.equal(imageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg');
  assert.equal(imageType(new TextEncoder().encode('<svg xmlns="x"/>')), null);
});
