// The reservation itself (server/reservations.ts), as Pochette uses it and as Pigeon will: with an exchange.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answer, ask, cancelExchange, force, free, release, reserve, takeAgain, tell, type Holder } from '../server/reservations.ts';
import { ANSWER_DAYS, ASK_AGAIN_DAYS } from '../server/rules.ts';
import { memoryDb } from './d1.ts';

const account = (id: string): Holder => ({ kind: 'account', id }),
  link = (id: string): Holder => ({ kind: 'link', id }),
  person = (id: string): Holder => ({ kind: 'person', id });
function setup() {
  const m = memoryDb();
  m.raw.exec(`INSERT INTO gift_lists (id, owner, name, child, created) VALUES ('L','parent','Mia',1,'x');
    INSERT INTO gift_ideas (id, list_id, title, created) VALUES ('a','L','Train','x'), ('b','L','Livre','x'), ('c','L','Balle','x')`);
  const idea = (id: string) => ({
    ...m.raw.prepare('SELECT holder_kind kind, holder_id id, exchange, reserved_at at FROM gift_ideas WHERE id=?').get(id),
  });
  const notices = () =>
    m.raw.prepare('SELECT holder_id who, what, title, id FROM gift_notices ORDER BY title').all() as {
      who: string;
      what: string;
      title: string;
      id: string;
    }[];
  const request = (id: string) => ({
    ...m.raw.prepare('SELECT holder_id holder, asked_at asked, refused_at refused FROM gift_ideas WHERE id=?').get(id),
  });
  /** As if it was written `days` ago (a minute more, or less when negative). */
  const age = (id: string, column: 'asked_at' | 'refused_at', days: number, minutes: number) =>
    m.raw
      .prepare(`UPDATE gift_ideas SET ${column}=? WHERE id=?`)
      .run(new Date(Date.now() - days * 864e5 - minutes * 6e4).toISOString(), id);
  return { ...m, idea, notices, request, age };
}

test('of several people at once, exactly one gets the idea', async () => {
  const { db, idea } = setup();
  const who = [account('lise'), link('voisine'), person('p1'), account('marc')];
  const got = await Promise.all(who.map(w => reserve(db, 'a', w)));
  assert.equal(got.filter(Boolean).length, 1);
  assert.equal(idea('a').id, who[got.indexOf(true)].id);
});

test('the same idea in two exchanges is reserved once, in the first', async () => {
  const { db, idea } = setup();
  const got = await Promise.all([reserve(db, 'a', person('p1'), 'exchange-1'), reserve(db, 'a', person('p2'), 'exchange-2')]);
  assert.deepEqual(got, [true, false]);
  assert.equal(idea('a').exchange, 'exchange-1');
  assert.equal(await reserve(db, 'a', account('lise')), false, 'nor in Pochette after that');
  // The same person, in both exchanges: still the one reservation, where it was made.
  assert.equal(await reserve(db, 'a', person('p1'), 'exchange-2'), true);
  assert.equal(idea('a').exchange, 'exchange-1');
});

test('only whoever took an idea gives it back, and it is then free for all', async () => {
  const { db, idea } = setup();
  await reserve(db, 'a', account('lise'));
  assert.equal(await release(db, 'a', account('marc')), false);
  assert.equal(await release(db, 'a', link('lise')), false, 'the same id, another kind of holder');
  assert.equal(await release(db, 'a', account('lise')), true);
  assert.deepEqual(idea('a'), { kind: null, id: null, exchange: null, at: null });
  assert.equal(await reserve(db, 'a', person('p2'), 'exchange-2'), true);
});

test('a cancelled exchange frees its own ideas only, and tells who held them', async () => {
  const { db, idea, notices } = setup();
  await reserve(db, 'a', person('p1'), 'exchange-1');
  await reserve(db, 'b', person('p2'), 'exchange-2');
  await reserve(db, 'c', account('lise'));
  await cancelExchange(db, 'exchange-1');
  assert.equal(idea('a').id, null);
  assert.equal(idea('b').id, 'p2');
  assert.equal(idea('c').id, 'lise');
  assert.deepEqual(
    notices().map(n => [n.who, n.what, n.title]),
    [['p1', 'exchange', 'Train']],
  );
});

test('« I am giving it anyway » takes the idea again, unless someone was faster', async () => {
  const { db, idea, notices } = setup();
  await reserve(db, 'a', person('p1'), 'exchange-1');
  await cancelExchange(db, 'exchange-1');
  const n = notices()[0].id;
  assert.equal(await takeAgain(db, n, account('marc')), false, "someone else's notice");
  assert.equal(await takeAgain(db, n, person('p1')), true);
  assert.equal(idea('a').id, 'p1');
  assert.equal(notices().length, 0);
  await db.batch(free(db, 'a'));
  await reserve(db, 'a', account('lise'));
  assert.equal(await takeAgain(db, notices()[0].id, person('p1')), false);
  assert.equal(idea('a').id, 'lise');
});

test('a received idea is neither reserved nor given back, and nobody is told of it', async () => {
  const { db, raw, idea, notices } = setup();
  await reserve(db, 'a', account('lise'));
  raw.exec("UPDATE gift_ideas SET received_on='2026-12-25' WHERE id='a'");
  assert.equal(await reserve(db, 'a', account('marc')), false);
  assert.equal(await release(db, 'a', account('lise')), false);
  await db.batch([...free(db, 'a'), tell(db, 'removed', 'i.id=?', 'a')]);
  assert.equal(idea('a').id, 'lise');
  assert.equal(notices().length, 0);
});

// ---------- asking for a taken idea (rule 4) ----------
const NONE = { holder: null, asked: null, refused: null };

test('only a taken idea is asked for, not by its holder, nor once received; asking twice keeps the first date', async () => {
  const { db, raw, request, age } = setup();
  assert.equal(await ask(db, 'a', account('parent')), null, 'free');
  await reserve(db, 'a', account('lise'));
  assert.equal(await ask(db, 'a', account('lise')), null, 'its holder');
  assert.deepEqual({ ...((await ask(db, 'a', account('parent'))) as Holder) }, account('lise'));
  age('a', 'asked_at', 3, 0);
  const was = request('a');
  assert.equal(await ask(db, 'a', account('ana')), 'waiting');
  assert.deepEqual(request('a'), was);
  await reserve(db, 'a', account('lise'));
  assert.deepEqual(request('a'), was, 'taking it again changes nothing');
  await reserve(db, 'b', account('lise'));
  raw.exec("UPDATE gift_ideas SET received_on='2026-12-25' WHERE id='b'");
  assert.equal(await ask(db, 'b', account('parent')), null, 'received');
});

test('each kind of holder answers, and nobody else: yes frees it, no keeps it', async () => {
  for (const who of [account('x'), link('x'), person('x')]) {
    const { db, idea, request, notices } = setup();
    await reserve(db, 'a', who, who.kind === 'person' ? 'exchange-1' : null);
    assert.equal(await answer(db, 'a', who, true), false, 'nobody asked');
    assert.equal(await answer(db, 'a', who, false), false, 'nobody asked');
    await ask(db, 'a', account('parent'));
    for (const other of [account('x'), link('x'), person('x'), account('parent')])
      if (other.kind !== who.kind || other.id !== who.id)
        for (const yes of [true, false]) assert.equal(await answer(db, 'a', other, yes), false);
    assert.equal(await answer(db, 'a', who, false), true);
    assert.equal(idea('a').id, 'x');
    assert.ok(request('a').refused);
    assert.equal(await answer(db, 'a', who, true), false, 'answered already');
    await reserve(db, 'b', who);
    await ask(db, 'b', account('parent'));
    assert.equal(await answer(db, 'b', who, true), true);
    assert.deepEqual(request('b'), NONE);
    assert.deepEqual(notices(), [], 'they know');
  }
});

test('freed without an answer from the seventh day, not before, and only then is the holder told', async () => {
  const { db, request, age, idea, notices } = setup();
  await reserve(db, 'a', person('p1'), 'exchange-1');
  assert.equal(await force(db, 'a', account('parent')), false, 'nobody asked');
  await ask(db, 'a', account('parent'));
  for (const [days, minutes] of [
    [0, 0],
    [6, 0],
    [ANSWER_DAYS, -1],
  ]) {
    age('a', 'asked_at', days, minutes);
    assert.equal(await force(db, 'a', account('parent')), false, `${days} days, ${minutes} min`);
    assert.equal(idea('a').id, 'p1');
    assert.deepEqual(notices(), []);
  }
  age('a', 'asked_at', ANSWER_DAYS, 1);
  assert.equal(await force(db, 'a', person('p1')), false, 'the holder gives it back instead');
  assert.equal(await force(db, 'a', account('ana')), true, 'whoever asked');
  assert.deepEqual(request('a'), NONE);
  assert.deepEqual(
    notices().map(n => [n.who, n.what]),
    [['p1', 'released']],
  );
  assert.equal(await force(db, 'a', account('ana')), false);
  assert.equal(notices().length, 1);
  assert.equal(await takeAgain(db, notices()[0].id, person('p1')), true);
  assert.deepEqual([idea('a').id, idea('a').exchange, request('a').asked], ['p1', 'exchange-1', null]);
});

test('after a no: never freed without the holder, and asked again only thirty days later', async () => {
  const { db, request, age, notices } = setup();
  await reserve(db, 'a', account('lise'));
  await ask(db, 'a', account('parent'));
  await answer(db, 'a', account('lise'), false);
  age('a', 'asked_at', 400, 0);
  assert.equal(await force(db, 'a', account('parent')), false);
  assert.deepEqual(notices(), []);
  age('a', 'refused_at', ASK_AGAIN_DAYS, -1);
  assert.equal(await ask(db, 'a', account('parent')), null);
  age('a', 'refused_at', ASK_AGAIN_DAYS, 1);
  assert.equal(await force(db, 'a', account('parent')), false);
  assert.deepEqual({ ...((await ask(db, 'a', account('parent'))) as Holder) }, account('lise'));
  assert.equal(request('a').refused, null);
  assert.equal(await force(db, 'a', account('parent')), false, 'the seven days start again');
});

test('of a no, a yes, a cancellation and a freeing at the same instant, one wins', async () => {
  const lise = account('lise');
  for (let i = 0; i < 4; i++) {
    const { db, age, idea, request, notices } = setup();
    await reserve(db, 'a', lise);
    await ask(db, 'a', account('parent'));
    age('a', 'asked_at', ANSWER_DAYS, 1);
    const all = [
      () => answer(db, 'a', lise, false),
      () => force(db, 'a', account('parent')),
      () => answer(db, 'a', lise, true),
      () => release(db, 'a', lise),
    ];
    for (let k = 0; k < i; k++) all.push(all.shift()!);
    const won = await Promise.all(all.map(f => f()));
    const [no, forced, , back] = won.slice(4 - i).concat(won.slice(0, 4 - i));
    // Who said no may cancel right after: these two do not exclude each other.
    assert.equal(won.filter(Boolean).length - Number(no && back), 1);
    assert.equal(notices().length, Number(forced));
    assert.equal(idea('a').id, no && !back ? 'lise' : null);
    assert.equal(!!request('a').refused, no && !back);
  }
});

test('whatever frees an idea clears its request: nothing of it is left for the next holder', async () => {
  const lise = account('lise');
  const paths: Record<string, (db: D1Database) => Promise<unknown>> = {
    cancelled: db => release(db, 'a', lise),
    'yes, or no then cancelled': db => answer(db, 'a', lise, false).then(() => release(db, 'a', lise)),
    'put back in the list': db => db.batch(free(db, 'a')),
    'exchange cancelled': db => cancelExchange(db, 'exchange-1'),
  };
  for (const [name, run] of Object.entries(paths)) {
    const { db, request } = setup();
    await reserve(db, 'a', lise, 'exchange-1');
    await ask(db, 'a', account('parent'));
    await run(db);
    assert.deepEqual(request('a'), NONE, name);
    await reserve(db, 'a', link('voisine'));
    assert.equal(request('a').asked, null, name);
  }
});
