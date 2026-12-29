// The email that tells someone they are asked to free an idea: who gets it, in which language, what it says, its limits.
// No mail key anywhere: on a local run an email is only shown in the console, which these tests read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LANGS } from 'descaps-common/i18n';
import { ASK_MAILS, askMail, mailHolder } from '../server/mail.ts';
import type { Env } from '../server/types.ts';
import { memoryDb } from './d1.ts';

const SCHEMA = readFileSync(new URL('../node_modules/descaps-common/schema.sql', import.meta.url), 'utf8');
const SITE = 'https://pochette.exemple.test';
const ask = new Request('https://attacker.test/api/ideas/x/ask', { method: 'POST' });
function setup(more: Partial<Env> = {}) {
  const { db, raw } = memoryDb(SCHEMA);
  raw.exec(`INSERT INTO accounts (id,email,created,lang) VALUES
      ('lise','lise@exemple.test','2026-01-01','es'), ('marc','marc@exemple.test','2026-01-01',NULL),
      ('zoe',NULL,'2026-01-01','fr'), ('bob','bob@exemple.test','2026-01-01','fr');
    INSERT INTO account_emails (email,account_id,confirmed) VALUES ('lise@exemple.test','lise','2026-01-01'), ('marc@exemple.test','marc','2026-01-01');`);
  return { raw, env: { PL: db, DEV: '1', ACCOUNTS_SECRET: 'test-secret', POCHETTE_URL: SITE, ...more } as Env };
}
/** What the console shows while `f` runs. */
async function shown(f: () => Promise<void>): Promise<string[]> {
  const log = console.log,
    out: string[] = [];
  console.log = (...a: unknown[]) => void out.push(a.join(' '));
  try {
    await f();
  } finally {
    console.log = log;
  }
  return out;
}
const send = (env: Env, id: string, asker = 'paul', kind: 'account' | 'link' | 'person' = 'account') =>
  shown(() => mailHolder(env, ask, { kind, id }, asker, 'en'));

test('to the account, in its language, else the one of the request; the link is the configured address', async () => {
  const { env } = setup();
  const [es] = await send(env, 'lise');
  assert.match(es, /to lise@exemple\.test: Una petición te espera en Pochette/);
  assert.ok(es.includes(SITE) && !es.includes('attacker'));
  assert.match((await send(env, 'marc'))[0], /to marc@exemple\.test: A request is waiting/);
});
test('none to a link, to someone without an account, nor to an account without a confirmed address', async () => {
  const { env } = setup();
  assert.deepEqual(await send(env, 'lise', 'paul', 'link'), []);
  assert.deepEqual(await send(env, 'lise', 'paul', 'person'), []);
  for (const id of ['zoe', 'bob', 'nobody']) assert.deepEqual(await send(env, id), [], id);
});
test('every language says when it may be freed, and escapes nothing by accident', () => {
  for (const lang of LANGS) {
    const m = askMail(lang, '2026-03-09T15:00:00.000Z', SITE);
    assert.ok(m.subject && !/[{}]/.test(m.subject + m.text + m.html), lang);
    assert.match(m.text, /2026/, lang);
    assert.ok(m.text.includes(SITE) && m.html.includes(`href="${SITE}"`), lang);
  }
});
test('the sign-in codes keep their share: a limit for one person, one for all, and none once the common count is high', async () => {
  const one = setup();
  let n = 0;
  for (let i = 0; i < ASK_MAILS.perAsker + 3; i++) n += +(await send(one.env, 'lise'))[0].startsWith('[simulated');
  assert.equal(n, ASK_MAILS.perAsker);
  const all = setup();
  n = 0;
  for (let i = 0; i < ASK_MAILS.perDay + 3; i++) n += +(await send(all.env, 'lise', 'p' + i))[0].startsWith('[simulated');
  assert.equal(n, ASK_MAILS.perDay);
  const busy = setup();
  busy.raw.exec(`INSERT INTO throttle (key,n,start) VALUES ('day:app',${ASK_MAILS.shared},${Date.now()})`);
  assert.deepEqual(await send(busy.env, 'lise'), ['Request email not sent: account.tooManyMailsToday']);
});
test('a failure is logged without an address, and never thrown', async () => {
  // Not a local run, and no mail key: the sending is refused.
  assert.deepEqual(await send(setup({ DEV: undefined }).env, 'lise'), ['Request email not sent: account.mailNotConfigured']);
  assert.deepEqual(await send(setup({ ACCOUNTS_SECRET: undefined }).env, 'lise'), ['Request email not sent: account.notConfigured']);
  const broken = setup();
  broken.raw.exec('DROP TABLE accounts');
  const out = await send(broken.env, 'lise');
  assert.equal(out.length, 1);
  assert.doesNotMatch(out[0], /lise|@/);
});
