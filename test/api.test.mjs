// API tests: start the app with wrangler on throwaway local databases (Pochette's migrations/, and the shared database's
// real schema from descaps-common for the accounts and groups), then use it the way the browser does. Run: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';

const PORT = 9391 + Math.floor(Math.random() * 100);
const BASE = `http://127.0.0.1:${PORT}`;
const DIR = mkdtempSync(join(tmpdir(), 'pochette-test-'));
let server;
const wrangler = (...args) => execFileSync('npx', ['wrangler', ...args, '--local', '--persist-to', DIR], { stdio: 'pipe' });
const hash = t => createHash('sha256').update(t).digest('hex');
const C = `'${new Date().toISOString()}'`;
/** Changes, or reads, the app's own database while it runs. */
const db = sql => JSON.parse(wrangler('d1', 'execute', 'DB', '--json', '--command', sql).toString())[0].results;

// Made-up people, all in the Tremblay group but Sam: Paul and Ana are Théo's responsible parents, and Théo has an
// account; Lise and Marc are relatives (Lise in the Roy sub-group). Paul is also at the office, with Bob.
const PEOPLE = ['paul', 'ana', 'theo', 'lise', 'marc', 'sam'];
const [PAUL, ANA, THEO, LISE, MARC, SAM] = PEOPLE.map(p => 't-' + p);

before(async () => {
  wrangler('d1', 'migrations', 'apply', 'DB');
  wrangler('d1', 'execute', 'PL', '--file', 'node_modules/descaps-common/schema.sql');
  const member = (id, group, name, email, active = 1) =>
    `('${id}','${group}','${name}',${email ? `'${email}@exemple.test'` : 'NULL'},NULL,0,${active},0,${C})`;
  wrangler(
    'd1',
    'execute',
    'PL',
    '--command',
    `INSERT INTO groups (id,name,created,created_by) VALUES ('G','Famille Tremblay',${C},'acc-paul'), ('B','Bureau',${C},NULL);
    INSERT INTO accounts (id,email,created) VALUES ${PEOPLE.map(p => `('acc-${p}','${p}@exemple.test',${C})`).join(', ')};
    INSERT INTO account_emails (email,account_id,confirmed) VALUES ${PEOPLE.map(p => `('${p}@exemple.test','acc-${p}',${C})`).join(', ')};
    INSERT INTO sessions (hash,account_id,created,seen,agent) VALUES ${PEOPLE.map(p => `('${hash('t-' + p)}','acc-${p}',${C},${C},NULL)`).join(', ')};
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ${member('m-paul', 'G', 'Paul', 'paul')}, ${member('m-ana', 'G', 'Ana', 'ana')}, ${member('m-theo', 'G', 'Théo', 'theo')},
      ${member('m-lise', 'G', 'Mamie Lise', 'lise')}, ${member('m-marc', 'G', 'Marc', 'marc')}, ${member('m-sam', 'G', 'Sam', 'sam', 0)},
      ${member('m-paul2', 'B', 'Paul T.', 'paul')}, ${member('m-bob', 'B', 'Bob', null)};
    INSERT INTO guardians (child_id,parent_id) VALUES ('m-theo','m-paul'), ('m-theo','m-ana');
    INSERT INTO families (id,group_id,name,pos) VALUES ('f-roy','G','Les Roy',1);
    INSERT INTO member_families (member_id,family_id) VALUES ('m-lise','f-roy');`,
  );
  const bindings = ['DEV=1', 'OFFLINE=1', 'ACCOUNTS_SECRET=test-secret'].flatMap(b => ['--binding', b]);
  server = spawn(
    'npx',
    [
      'wrangler',
      'pages',
      'dev',
      'public',
      '--ip',
      '127.0.0.1',
      '--port',
      String(PORT),
      '--persist-to',
      DIR,
      ...bindings,
      '--show-interactive-dev-session=false',
    ],
    { stdio: 'ignore', detached: true },
  );
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(BASE + '/')).ok) return;
    } catch {}
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('Test server did not start');
});
after(() => {
  try {
    process.kill(-server.pid);
  } catch {}
  rmSync(DIR, { recursive: true, force: true });
});

async function api(method, path, body, who) {
  const headers = { 'content-type': 'application/json', 'accept-language': 'fr' };
  if (who) headers.cookie = `pl_session=${who}`;
  const r = await fetch(BASE + '/api' + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null), headers: r.headers };
}
const ok = async (...args) => {
  const r = await api(...args);
  assert.equal(r.status, 200, `${args[0]} ${args[1]}: ${JSON.stringify(r.body)}`);
  return r.body;
};
const no = async (status, code, ...args) => {
  const r = await api(...args);
  assert.deepEqual([r.status, r.body.code], [status, code], `${args[0]} ${args[1]}`);
};
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), c =>
  c.charCodeAt(0),
);
const putPhoto = (path, who, bytes = PNG) =>
  fetch(BASE + '/api' + path, { method: 'PUT', headers: { cookie: `pl_session=${who}`, 'content-type': 'image/png' }, body: bytes });
const getPhoto = async (url, who) => (await fetch(BASE + url, { headers: who ? { cookie: `pl_session=${who}` } : {} })).status;

const group = { kind: 'group', id: 'G' };
/** A list with ideas, shared with the whole family. */
async function makeList(who, body, titles, shares = [group]) {
  const { id } = await ok('POST', '/lists', body, who),
    ideas = [];
  for (const title of titles) ideas.push((await ok('POST', `/lists/${id}/ideas`, { title }, who)).id);
  await ok('PUT', `/lists/${id}/shares`, { shares }, who);
  return { id, ideas };
}
const takenOf = async (list, who) => (await ok('GET', '/lists/' + list, null, who)).ideas.map(i => i.taken);
const today = new Date().toISOString().slice(0, 10);
const K = {};

test('nothing without an account', async () => {
  for (const [m, p] of [
    ['GET', '/lists'],
    ['POST', '/lists'],
    ['GET', '/lists/x'],
    ['PATCH', '/lists/x'],
    ['DELETE', '/lists/x'],
    ['PUT', '/lists/x/shares'],
    ['PUT', '/lists/x/order'],
    ['POST', '/lists/x/links'],
    ['POST', '/lists/x/links/y/renew'],
    ['DELETE', '/lists/x/links/y'],
    ['POST', '/lists/x/ideas'],
    ['GET', '/share-options'],
    ['POST', '/ideas/read-link'],
    ['PATCH', '/ideas/x'],
    ['DELETE', '/ideas/x'],
    ['PUT', '/ideas/x/reserve'],
    ['DELETE', '/ideas/x/reserve'],
    ['POST', '/ideas/x/release'],
    ['PUT', '/ideas/x/received'],
    ['DELETE', '/ideas/x/received'],
    ['GET', '/ideas/x/photo/idea'],
    ['PUT', '/ideas/x/photo/idea'],
    ['DELETE', '/ideas/x/photo/idea'],
    ['POST', '/notices/x/keep'],
    ['DELETE', '/notices/x'],
  ])
    await no(401, 'account.loginRequired', m, p, m === 'GET' || m === 'DELETE' ? null : {});
});

test("a child's list: both parents keep it, relatives read it, a stranger finds nothing", async () => {
  const o = await ok('GET', '/share-options', null, PAUL);
  assert.deepEqual(
    o.children.map(c => c.id),
    ['m-theo'],
  );
  assert.ok(!o.groups.some(g => g.members.some(m => m.id === 'm-sam' || m.id === 'm-paul')));
  await no(403, 'list.notMyChild', 'POST', '/lists', { name: 'X', child: true, people: ['m-lise'] }, PAUL);
  await no(400, 'list.nameRequired', 'POST', '/lists', { name: ' ' }, PAUL);
  const { id } = await ok('POST', '/lists', { name: 'Théo', child: true, people: ['m-theo'] }, PAUL);
  await no(404, 'list.notFound', 'GET', '/lists/' + id, null, LISE);
  await ok('DELETE', '/lists/' + id, null, PAUL);
  Object.assign(K, await makeList(PAUL, { name: 'Théo', child: true, people: ['m-theo'] }, ['Train', 'Livre', 'Balle', 'Vélo']));
  const as = async who => {
    const l = await ok('GET', '/lists/' + K.id, null, who);
    return [l.role, l.edit, !!l.own];
  };
  assert.deepEqual(await as(PAUL), ['manage', true, true]);
  assert.deepEqual(await as(ANA), ['manage', true, true]);
  assert.deepEqual(await as(LISE), ['read', false, false]);
  assert.deepEqual(await as(THEO), ['own', false, false], 'the child reads it, and is told nothing');
  await no(404, 'list.notFound', 'GET', '/lists/' + K.id, null, SAM);
  await no(404, 'idea.notFound', 'PUT', `/ideas/${K.ideas[0]}/reserve`, null, SAM);
  for (const [m, p, b] of [
    ['PATCH', '/lists/' + K.id, { name: 'x' }],
    ['POST', `/lists/${K.id}/ideas`, { title: 'x' }],
    ['PUT', `/lists/${K.id}/order`, { ids: [] }],
    ['PUT', `/lists/${K.id}/shares`, { shares: [] }],
    ['POST', `/lists/${K.id}/links`, { name: 'x' }],
    ['DELETE', '/ideas/' + K.ideas[0]],
    ['PATCH', '/ideas/' + K.ideas[0], { title: 'x' }],
    ['PUT', `/ideas/${K.ideas[0]}/received`, { on: today }],
    ['POST', `/ideas/${K.ideas[0]}/release`, {}],
  ]) {
    await no(403, 'list.readOnly', m, p, b, LISE);
    await no(403, 'list.readOnly', m, p, b, THEO);
    await no(404, p.startsWith('/ideas') ? 'idea.notFound' : 'list.notFound', m, p, b, SAM);
  }
  await no(403, 'list.ownerOnly', 'DELETE', '/lists/' + K.id, null, ANA);
});

test('sharing only with my own groups, sub-groups and people', async () => {
  const put = (shares, who) => ['PUT', `/lists/${K.id}/shares`, { shares }, who];
  await no(403, 'share.notMine', ...put([{ kind: 'group', id: 'B' }], ANA));
  await no(403, 'share.notMine', ...put([{ kind: 'member', id: 'm-bob' }], ANA));
  await no(400, 'share.bad', ...put([{ kind: 'world', id: 'x' }], ANA));
  await ok(...put([{ kind: 'family', id: 'f-roy' }], ANA));
  await ok('GET', '/lists/' + K.id, null, LISE);
  await no(404, 'list.notFound', 'GET', '/lists/' + K.id, null, MARC);
  // Paul adds his office; Ana, who is not there, keeps it when she saves.
  await ok(...put([group, { kind: 'group', id: 'B' }], PAUL));
  await ok(...put([group, { kind: 'group', id: 'B' }], ANA));
  await ok(...put([group], PAUL));
});

test('two people at the same instant: one success, one 409', async () => {
  for (let i = 0; i < 5; i++) {
    const both = await Promise.all([LISE, MARC].map(w => api('PUT', `/ideas/${K.ideas[0]}/reserve`, null, w)));
    assert.deepEqual(both.map(r => r.status).sort(), [200, 409]);
    assert.equal(both.find(r => r.status === 409).body.code, 'idea.taken');
    const winner = both[0].status === 200 ? LISE : MARC;
    await no(409, 'idea.notYours', 'DELETE', `/ideas/${K.ideas[0]}/reserve`, null, winner === LISE ? MARC : LISE);
    await ok('DELETE', `/ideas/${K.ideas[0]}/reserve`, null, winner);
  }
});

test('a relative never learns who took an idea; the parents do, unless they keep the surprise', async () => {
  await ok('PUT', `/ideas/${K.ideas[0]}/reserve`, null, LISE);
  assert.deepEqual(await takenOf(K.id, LISE), ['me', null, null, null]);
  const marc = JSON.stringify([await ok('GET', '/lists/' + K.id, null, MARC), await ok('GET', '/lists', null, MARC)]);
  assert.match(marc, /"taken":"other"/);
  assert.doesNotMatch(marc, /Lise|acc-|"by"|exemple\.test/);
  const parent = await ok('GET', '/lists/' + K.id, null, ANA);
  assert.deepEqual(parent.ideas[0].by, { kind: 'name', name: 'Mamie Lise' });
  assert.doesNotMatch(JSON.stringify(parent), /acc-|exemple\.test/);
  await ok('PATCH', '/lists/' + K.id, { hide: true }, ANA);
  for (const who of [ANA, PAUL])
    assert.ok((await ok('GET', '/lists/' + K.id, null, who)).ideas.every(i => !('taken' in i) && !('by' in i)));
  await no(403, 'idea.hidden', 'POST', `/ideas/${K.ideas[0]}/release`, {}, ANA);
  await ok('PATCH', '/lists/' + K.id, { hide: false }, ANA);
  await no(403, 'idea.ownList', 'PUT', `/ideas/${K.ideas[1]}/reserve`, null, ANA);
});

test('reserved in an exchange of Pigeon: taken for everyone, and the parents read neither a name nor a group', async () => {
  db(
    `UPDATE gift_ideas SET holder_kind='person', holder_id='pigeon-person', exchange='pigeon-exchange', reserved_at=${C} WHERE id='${K.ideas[1]}'`,
  );
  await no(409, 'idea.taken', 'PUT', `/ideas/${K.ideas[1]}/reserve`, null, MARC);
  assert.equal((await takenOf(K.id, MARC))[1], 'other');
  const l = await ok('GET', '/lists/' + K.id, null, PAUL);
  assert.deepEqual(l.ideas[1].by, { kind: 'exchange' });
  assert.doesNotMatch(JSON.stringify(l), /pigeon-/);
  // Even when whoever drew the child is known here by an account.
  db(`UPDATE gift_ideas SET holder_kind='account', holder_id='acc-marc' WHERE id='${K.ideas[1]}'`);
  assert.deepEqual((await ok('GET', '/lists/' + K.id, null, PAUL)).ideas[1].by, { kind: 'exchange' });
});

test('a parent frees an idea: its holder is told, and may take it again', async () => {
  await ok('POST', `/ideas/${K.ideas[0]}/release`, {}, ANA);
  let h = await ok('GET', '/lists', null, LISE);
  assert.equal(h.holding.length, 0);
  assert.deepEqual(
    h.notices.map(n => [n.what, n.title, n.list, n.own, n.again]),
    [['released', 'Train', 'Théo', false, true]],
  );
  await no(409, 'idea.taken', 'POST', `/notices/${h.notices[0].id}/keep`, {}, MARC);
  await ok('POST', `/notices/${h.notices[0].id}/keep`, {}, LISE);
  h = await ok('GET', '/lists', null, LISE);
  assert.deepEqual([h.notices.length, h.holding[0].title], [0, 'Train']);
  // Removed: told as well, with nothing left to take.
  await ok('DELETE', '/ideas/' + K.ideas[0], null, PAUL);
  h = await ok('GET', '/lists', null, LISE);
  assert.deepEqual(
    h.notices.map(n => [n.what, n.again]),
    [['removed', false]],
  );
  await ok('DELETE', '/notices/' + h.notices[0].id, null, LISE);
  assert.equal((await ok('GET', '/lists', null, LISE)).notices.length, 0);
});

test('a personal link reserves, and cancels only what it reserved', async () => {
  const add = name => ok('POST', `/lists/${K.id}/links`, { name }, PAUL);
  const one = await add('Voisine Rita'),
    two = await add('Parrain Luc'),
    [, , ball, bike] = K.ideas;
  const g = t => `/guest/${t}`;
  await ok('PUT', `${g(one.token)}/ideas/${ball}/reserve`);
  await no(409, 'idea.taken', 'PUT', `${g(two.token)}/ideas/${ball}/reserve`);
  await no(409, 'idea.notYours', 'DELETE', `${g(two.token)}/ideas/${ball}/reserve`);
  await no(409, 'idea.taken', 'PUT', `/ideas/${ball}/reserve`, null, LISE);
  const v = await ok('GET', g(two.token));
  assert.deepEqual([v.list.role, v.list.edit, 'own' in v.list, v.preview, v.name], ['guest', false, false, false, 'Parrain Luc']);
  assert.equal(v.list.ideas.find(i => i.id === ball).taken, 'other');
  assert.doesNotMatch(JSON.stringify(v), /Rita|"by"/);
  assert.deepEqual((await ok('GET', '/lists/' + K.id, null, PAUL)).ideas.find(i => i.id === ball).by, {
    kind: 'name',
    name: 'Voisine Rita',
  });
  // Another list's idea is out of reach; so is a forged, a replaced or a removed link.
  const other = await makeList(MARC, { name: 'Marc' }, ['Tuque'], []);
  await no(404, 'idea.notFound', 'PUT', `${g(one.token)}/ideas/${other.ideas[0]}/reserve`);
  for (const bad of ['x', one.id, `${one.id}.`, `${one.id}.${two.token.split('.')[1]}`, one.token + 'A', one.token.slice(0, -1)])
    await no(404, 'link.gone', 'GET', g(bad));
  const fresh = await ok('POST', `/lists/${K.id}/links/${one.id}/renew`, {}, PAUL);
  await no(404, 'link.gone', 'GET', g(one.token));
  assert.equal((await ok('GET', g(fresh.token))).list.ideas.find(i => i.id === ball).taken, 'me', 'the new link is the same person');
  await ok('DELETE', `${g(fresh.token)}/ideas/${ball}/reserve`);
  await ok('PUT', `${g(fresh.token)}/ideas/${bike}/reserve`);
  await ok('DELETE', `/lists/${K.id}/links/${one.id}`, null, PAUL);
  await no(404, 'link.gone', 'GET', g(fresh.token));
  await no(409, 'idea.taken', 'PUT', `/ideas/${bike}/reserve`, null, LISE);
  assert.ok(!db('SELECT * FROM gift_links').some(l => Object.values(l).includes(two.token)), 'the token is not kept');
  K.guest = two.token;
});

test('received: the archive, the thanks for whoever gave it, and back in the list', async () => {
  const [, , ball] = K.ideas;
  await ok('PUT', `/ideas/${ball}/reserve`, null, LISE);
  await no(400, 'idea.badDate', 'PUT', `/ideas/${ball}/received`, { on: '2026-02-30' }, PAUL);
  await no(400, 'idea.badDate', 'PUT', `/ideas/${ball}/received`, { on: '2099-01-01' }, PAUL);
  await ok('PUT', `/ideas/${ball}/received`, { on: today, givenBy: 'Mamie Lise', thanks: 'Merci!' }, PAUL);
  assert.equal((await putPhoto(`/ideas/${ball}/photo/memory`, PAUL)).status, 200);
  assert.ok(!(await ok('GET', '/lists/' + K.id, null, MARC)).ideas.some(i => i.id === ball));
  const lise = await ok('GET', '/lists', null, LISE);
  assert.deepEqual(
    lise.given.map(g => [g.title, g.thanks]),
    [['Balle', 'Merci!']],
  );
  assert.deepEqual(
    [await getPhoto(lise.given[0].photo, LISE), await getPhoto(lise.given[0].photo, MARC), await getPhoto(lise.given[0].photo, SAM)],
    [200, 404, 404],
  );
  assert.equal((await ok('GET', '/lists', null, MARC)).given.length, 0);
  assert.equal((await ok('GET', '/lists/' + K.id, null, PAUL)).own.received[0].givenBy, 'Mamie Lise');
  await ok('POST', `/lists/${K.id}/ideas`, { title: 'Surprise', received: { on: today, givenBy: 'Bob' } }, PAUL);
  assert.equal((await ok('GET', '/lists/' + K.id, null, PAUL)).own.received.length, 2);
  await ok('DELETE', `/ideas/${ball}/received`, null, PAUL);
  const back = (await ok('GET', '/lists/' + K.id, null, PAUL)).ideas.find(i => i.id === ball);
  assert.equal(back.taken, null);
  assert.equal((await ok('GET', '/lists', null, LISE)).notices[0].what, 'released');
});

test('photos: seen by whoever sees the idea, checked by their bytes', async () => {
  const at = `/ideas/${K.ideas[2]}/photo/idea`;
  assert.equal((await putPhoto(at, LISE)).status, 403);
  assert.equal((await putPhoto(at, SAM)).status, 404);
  assert.equal((await putPhoto(at, PAUL, new TextEncoder().encode('<svg/>'))).status, 415);
  assert.equal((await putPhoto(at, PAUL, new Uint8Array(1_000_001))).status, 413);
  assert.equal((await putPhoto(at, PAUL)).status, 200);
  assert.deepEqual(
    [await getPhoto('/api' + at, LISE), await getPhoto('/api' + at, SAM), await getPhoto('/api' + at, null)],
    [200, 404, 401],
  );
  const seen = (await ok('GET', '/guest/' + K.guest)).list.ideas.find(i => i.photo).photo;
  assert.equal(await getPhoto(seen, null), 200);
  assert.equal(await getPhoto(seen.replace(K.guest, K.guest + 'x'), null), 404);
});

test("a shop's page is read, and its photo kept; a site that refuses still gives a title", async () => {
  const shop = createServer((q, r) => {
    if (q.url === '/photo.png') return r.writeHead(200, { 'content-type': 'image/png' }).end(PNG);
    if (q.url === '/old') return r.writeHead(301, { location: '/jouets/train' }).end();
    if (q.url === '/loop') return r.writeHead(302, { location: '/loop' }).end();
    if (q.url === '/inside') return r.writeHead(302, { location: 'http://10.0.0.1/' }).end();
    if (q.url !== '/jouets/train') return r.writeHead(403).end();
    const p = { '@type': 'Product', name: 'Train en bois', image: '/photo.png', offers: { price: '49.99', priceCurrency: 'CAD' } };
    r.writeHead(200, { 'content-type': 'text/html' }).end(`<script type="application/ld+json">${JSON.stringify(p)}</script>`);
  });
  await new Promise(r => shop.listen(0, '127.0.0.1', r));
  const at = `http://127.0.0.1:${shop.address().port}`;
  try {
    const p = await ok('POST', '/ideas/read-link', { url: at + '/old' }, PAUL);
    assert.deepEqual([p.title, p.price.replace(/\s/g, ' '), p.url, p.blocked], ['Train en bois', '49,99 $', at + '/jouets/train', false]);
    const { id } = await ok('POST', `/lists/${K.id}/ideas`, { title: p.title, links: [p.url], price: p.price, photoUrl: p.image }, PAUL);
    const i = (await ok('GET', '/lists/' + K.id, null, LISE)).ideas.find(x => x.id === id);
    assert.equal(await getPhoto(i.photo, LISE), 200);
    for (const path of ['/jouets/avion-rouge', '/loop', '/inside'])
      assert.equal((await ok('POST', '/ideas/read-link', { url: at + path }, PAUL)).blocked, true, path);
    assert.equal((await ok('POST', '/ideas/read-link', { url: at + '/jouets/avion-rouge' }, PAUL)).title, 'Avion rouge');
    await no(400, 'link.badUrl', 'POST', '/ideas/read-link', { url: 'javascript:alert(1)' }, PAUL);
  } finally {
    shop.close();
  }
});

// ---------- the surprise ----------

/**
 * Two lists made the same way; in the first, Lise and a personal link have taken ideas. Everything whoever must not know
 * can call is called on both, and the answers compared: status, headers and body, once the ids are given common names.
 */
async function twins(owner, body, share = [group]) {
  const make = async () => {
    const l = await makeList(owner, body, ['Un', 'Deux', 'Trois', 'Quatre', 'Cinq'], share),
      link = await ok('POST', `/lists/${l.id}/links`, { name: 'Voisine' }, owner);
    return { ...l, link };
  };
  const a = await make(),
    b = await make();
  for (const i of [0, 1, 2]) await ok('PUT', `/ideas/${a.ideas[i]}/reserve`, null, LISE);
  await ok('PUT', `/guest/${a.link.token}/ideas/${a.ideas[3]}/reserve`);
  return [a, b];
}
function plain(r, l) {
  let s = JSON.stringify(r.body);
  for (const [i, id] of [l.link.token, l.link.id, l.id, ...l.ideas, ...(l.made ?? [])].entries()) s = s.replaceAll(id, `#${i}`);
  s = s.replace(/"token":"#1\.[^"]+"/g, '"token":"#"').replace(/\?v=\d+/g, '?v=0');
  const headers = [...r.headers].filter(([k]) => !['date', 'content-length', 'cf-ray'].includes(k));
  return { status: r.status, headers, body: s };
}
async function same([a, b], who, name, call) {
  const [x, y] = [await call(a), await call(b)];
  const [p, q] = [plain(x, a), plain(y, b)];
  assert.deepEqual(p, q, name);
  assert.doesNotMatch(p.body, /"taken"|"by"|Lise/, name);
  return [x, y];
}
/** Everything one may read. */
async function reads(pair, who) {
  await same(pair, who, 'the list', l => api('GET', '/lists/' + l.id, null, who));
  await same(pair, who, 'the link opened signed in', l => api('GET', '/guest/' + l.link.token, null, who));
  await same(pair, who, 'home', async l => {
    const r = await api('GET', '/lists', null, who);
    return { ...r, body: { ...r.body, lists: r.body.lists.filter(x => x.id === l.id) } };
  });
}
/** Reserving and giving back, by every way in: refused the same, taken or not. */
async function attempts(pair, who, status, code) {
  for (const i of [0, 3, 4])
    for (const [m, path] of [
      ['PUT', l => `/ideas/${l.ideas[i]}/reserve`],
      ['DELETE', l => `/ideas/${l.ideas[i]}/reserve`],
      ['POST', l => `/ideas/${l.ideas[i]}/release`],
      ['PUT', l => `/guest/${l.link.token}/ideas/${l.ideas[i]}/reserve`],
      ['DELETE', l => `/guest/${l.link.token}/ideas/${l.ideas[i]}/reserve`],
    ]) {
      const [r] = await same(pair, who, `${m} ${path(pair[0])}`, l => api(m, path(l), m === 'POST' ? {} : null, who));
      assert.equal(r.status, 403);
      if (m === 'POST') assert.deepEqual([r.status, r.body.code], [status, code]);
    }
}
/** Everything one may change, on an idea that is taken in the first list and free in the second. */
async function changes(pair, who) {
  const step = async (name, call) => {
    const [r] = await same(pair, who, name, call);
    assert.equal(r.status, 200, name);
    await reads(pair, who);
  };
  await step('add', async l => {
    const r = await api('POST', `/lists/${l.id}/ideas`, { title: 'Six' }, who);
    l.made = [...(l.made ?? []), r.body.id];
    return r;
  });
  await step('edit', l =>
    api('PATCH', '/ideas/' + l.ideas[0], { title: 'Un!', price: '20 $', note: 'Bleu', links: ['exemple.ca/x'] }, who),
  );
  await step('reorder', l => api('PUT', `/lists/${l.id}/order`, { ids: [l.ideas[4], l.ideas[0], l.ideas[1]] }, who));
  await step('photo', async l => {
    const r = await putPhoto(`/ideas/${l.ideas[0]}/photo/idea`, who);
    return { status: r.status, headers: r.headers, body: await r.json() };
  });
  await step('photo removed', l => api('DELETE', `/ideas/${l.ideas[0]}/photo/idea`, null, who));
  await step('received', l => api('PUT', `/ideas/${l.ideas[0]}/received`, { on: today, thanks: 'Merci' }, who));
  await step('received, changed', l => api('PUT', `/ideas/${l.ideas[0]}/received`, { on: today, givenBy: 'Marc' }, who));
  await step('a gift off the list', async l => {
    const r = await api('POST', `/lists/${l.id}/ideas`, { title: 'Autre', received: { on: today } }, who);
    l.made.push(r.body.id);
    return r;
  });
  await step('back in the list', l => api('DELETE', `/ideas/${l.ideas[0]}/received`, null, who));
  await step('delete', l => api('DELETE', '/ideas/' + l.ideas[1], null, who));
  await step('deleted once received', async l => {
    await api('PUT', `/ideas/${l.ideas[2]}/received`, { on: today }, who);
    return api('DELETE', '/ideas/' + l.ideas[2], null, who);
  });
  await step('the word', l => api('PATCH', '/lists/' + l.id, { word: 'Taille 6' }, who));
  await step('share', l => api('PUT', `/lists/${l.id}/shares`, { shares: [group, { kind: 'member', id: 'm-marc' }] }, who));
  await step('the link replaced', async l => {
    const r = await api('POST', `/lists/${l.id}/links/${l.link.id}/renew`, {}, who);
    l.link.token = r.body.token;
    return r;
  });
  await same(pair, who, 'the link removed', l => api('DELETE', `/lists/${l.id}/links/${l.link.id}`, null, who));
  await same(pair, who, 'the list', l => api('GET', '/lists/' + l.id, null, who));
  await same(pair, who, 'the link, gone', l => api('GET', '/guest/' + l.link.token, null, who));
}

test('my own list: no answer tells whether an idea is taken', async () => {
  const pair = await twins(PAUL, { name: 'Paul' });
  await reads(pair, PAUL);
  await attempts(pair, PAUL, 403, 'idea.ownList');
  await no(409, 'idea.taken', 'PUT', `/ideas/${pair[0].ideas[0]}/reserve`, null, MARC);
  await changes(pair, PAUL);
  const h = await ok('GET', '/lists', null, PAUL);
  assert.deepEqual([h.notices, h.holding, h.given], [[], [], []]);
  // The people who had taken something know, and are asked to keep the surprise.
  const told = (await ok('GET', '/lists', null, LISE)).notices.filter(n => n.list === 'Paul');
  assert.deepEqual(told.map(n => [n.title, n.what, n.own]).sort(), [
    ['Deux', 'removed', true],
    ['Un!', 'released', true],
  ]);
  await same(pair, PAUL, 'the list deleted', l => api('DELETE', '/lists/' + l.id, null, PAUL));
});

test('a child who has an account, and parents who keep the surprise, are told nothing either', async () => {
  const pair = await twins(PAUL, { name: 'Théo', child: true, people: ['m-theo'] });
  await reads(pair, THEO);
  await attempts(pair, THEO, 403, 'list.readOnly');
  for (const l of pair) await ok('PATCH', '/lists/' + l.id, { hide: true }, ANA);
  await reads(pair, PAUL);
  await attempts(pair, ANA, 403, 'idea.hidden');
  await changes(pair, PAUL);
});

test('a stranger gets 404 everywhere, with the same answer as for what does not exist', async () => {
  const l = await makeList(PAUL, { name: 'Paul' }, ['Un'], [{ kind: 'member', id: 'm-lise' }]);
  await ok('PUT', `/ideas/${l.ideas[0]}/reserve`, null, LISE);
  for (const who of [SAM, MARC])
    for (const [m, real, none] of [
      ['GET', '/lists/' + l.id, '/lists/none'],
      ['DELETE', '/lists/' + l.id, '/lists/none'],
      ['PUT', `/ideas/${l.ideas[0]}/reserve`, '/ideas/none/reserve'],
      ['DELETE', `/ideas/${l.ideas[0]}/reserve`, '/ideas/none/reserve'],
      ['DELETE', '/ideas/' + l.ideas[0], '/ideas/none'],
      ['GET', `/ideas/${l.ideas[0]}/photo/idea`, '/ideas/none/photo/idea'],
    ]) {
      const [x, y] = [await api(m, real, null, who), await api(m, none, null, who)];
      assert.equal(x.status, 404, `${m} ${real}`);
      assert.deepEqual(x.body, y.body);
    }
  // Lise loses her access: she may still give back what she had taken.
  await ok('PUT', `/lists/${l.id}/shares`, { shares: [] }, PAUL);
  await no(404, 'list.notFound', 'GET', '/lists/' + l.id, null, LISE);
  assert.ok((await ok('GET', '/lists', null, LISE)).holding.some(i => i.id === l.ideas[0]));
  await ok('DELETE', `/ideas/${l.ideas[0]}/reserve`, null, LISE);
  await no(404, 'idea.notFound', 'PUT', `/ideas/${l.ideas[0]}/reserve`, null, LISE);
});
