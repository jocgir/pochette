// The reservation itself (server/reservations.ts), as Pochette uses it and as Pigeon will: with an exchange.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cancelExchange, free, release, reserve, takeAgain, tell, type Holder } from '../server/reservations.ts';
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
  return { ...m, idea, notices };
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
