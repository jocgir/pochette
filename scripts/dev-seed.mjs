// Made-up people and lists in the local databases, to try Pochette (npm run dev) from every side: a parent, a
// grandmother, an uncle, the child, and a neighbour with a personal link. Running it again starts over.
// Usage: npm run db:local, then npm run dev:seed
import { execFileSync } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const secret = (existsSync('.dev.vars') ? readFileSync('.dev.vars', 'utf8') : '').match(/^ACCOUNTS_SECRET=(.+)$/m)?.[1].trim();
if (!secret) throw new Error('No ACCOUNTS_SECRET in .dev.vars: run « npx descaps-secrets local » first (see README.md).');
const dir = mkdtempSync(join(tmpdir(), 'pochette-seed-'));
const run = (db, sql) => {
  const file = join(dir, `${db}.sql`);
  writeFileSync(file, sql);
  // --local: never the real databases.
  execFileSync('npx', ['wrangler', 'd1', 'execute', db, '--local', '--file', file], { stdio: ['ignore', 'ignore', 'inherit'] });
};
const T = new Date().toISOString();
const q = v => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? v : `'${String(v).replaceAll("'", "''")}'`);
const insert = (table, cols, rows) =>
  `INSERT OR REPLACE INTO ${table} (${cols}) VALUES ${rows.map(r => `(${r.map(q).join(',')})`).join(', ')};\n`;

const people = [
  ['alex', 'Alex', 'parent'],
  ['lise', 'Mamie Lise', 'grandmother'],
  ['marc', 'Oncle Marc', 'uncle'],
  ['mia', 'Mia', 'the child'],
];
const id = p => `dev-${p}`;
run(
  'PL',
  insert('groups', 'id,name,created,created_by', [['dev-group', 'Famille Test', T, id('alex')]]) +
    insert(
      'accounts',
      'id,email,created',
      people.map(([p]) => [id(p), `${p}@example.test`, T]),
    ) +
    insert(
      'account_emails',
      'email,account_id,confirmed',
      people.map(([p]) => [`${p}@example.test`, id(p), T]),
    ) +
    insert(
      'sessions',
      'hash,account_id,created,seen,agent',
      people.map(([p]) => [createHash('sha256').update(id(p)).digest('hex'), id(p), T, T, null]),
    ) +
    insert(
      'members',
      'id,group_id,name,email,account_id,is_admin,active,in_memory,created',
      people.map(([p, name]) => [`dev-m-${p}`, 'dev-group', name, `${p}@example.test`, null, Number(p === 'alex'), 1, 0, T]),
    ) +
    insert('families', 'id,group_id,name,pos', [['dev-family', 'dev-group', 'Les grands-parents', 1]]) +
    insert('member_families', 'member_id,family_id', [['dev-m-lise', 'dev-family']]) +
    insert('guardians', 'child_id,parent_id', [['dev-m-mia', 'dev-m-alex']]),
);

const idea = (n, list, title, more = {}) => [
  `dev-idea-${n}`,
  list,
  title,
  JSON.stringify(more.links ?? []),
  more.price,
  more.note,
  n,
  more.by?.[0],
  more.by?.[1],
  more.exchange,
  more.by ? T : null,
  // Asked for, this many days ago.
  more.asked ? new Date(Date.now() - more.asked * 864e5).toISOString() : null,
  more.on,
  more.from,
  more.thanks,
  T,
];
run(
  'DB',
  `DELETE FROM gift_lists WHERE id LIKE 'dev-%'; DELETE FROM gift_notices WHERE holder_id LIKE 'dev-%';\n` +
    insert('gift_lists', 'id,owner,name,child,word,created', [
      ['dev-list-mia', id('alex'), 'Mia', 1, 'Taille 6 ans. Elle adore les renards et les histoires de forêt.', T],
      ['dev-list-alex', id('alex'), 'Alex', 0, null, T],
    ]) +
    insert('gift_list_people', 'list_id,member_id', [['dev-list-mia', 'dev-m-mia']]) +
    insert('gift_shares', 'list_id,kind,target,group_id', [
      ['dev-list-mia', 'group', 'dev-group', 'dev-group'],
      ['dev-list-alex', 'group', 'dev-group', 'dev-group'],
    ]) +
    insert('gift_links', 'id,list_id,name,created', [['dev-link', 'dev-list-mia', 'Voisine Rita', T]]) +
    insert(
      'gift_ideas',
      'id,list_id,title,links,price,note,pos,holder_kind,holder_id,exchange,reserved_at,asked_at,received_on,given_by,thanks,created',
      [
        idea(1, 'dev-list-mia', 'Renard en peluche', { price: '35 $', links: ['https://example.com/renard'], by: ['account', id('lise')] }),
        idea(2, 'dev-list-mia', 'Livre sur la forêt', { price: '22 $', note: 'Couverture rigide' }),
        idea(3, 'dev-list-mia', 'Train en bois', { price: '49,99 $', by: ['person', 'dev-pigeon'], exchange: 'dev-exchange' }),
        idea(4, 'dev-list-mia', 'Bottes de pluie', { note: 'Pointure 28, jaunes', by: ['link', 'dev-link'], asked: 2 }),
        idea(5, 'dev-list-mia', 'Jeu de mémoire'),
        idea(6, 'dev-list-mia', 'Casse-tête', {
          by: ['account', id('marc')],
          on: T.slice(0, 10),
          from: 'Oncle Marc',
          thanks: 'Merci! On l’a fait trois fois.',
        }),
        idea(7, 'dev-list-alex', 'Tuque en laine', { price: '40 $', by: ['account', id('lise')], asked: 8 }),
        idea(8, 'dev-list-alex', 'Café en grains'),
      ],
    ),
);
rmSync(dir, { recursive: true });
const token = `dev-link.${createHmac('sha256', secret).update('pochette-link:dev-link:1').digest().subarray(0, 18).toString('base64url')}`;
// 127.0.0.1 and not localhost: there, the session of another app of descaps.ca run locally would be in the way.
console.log(`Ready. Start the app (npm run dev), then open http://127.0.0.1:8798 and, in the browser's console, become someone:
${people.map(([p, , who]) => `  document.cookie = 'pl_session=${id(p)}; path=/'; location.reload()   // ${who}`).join('\n')}
or sign in on the page with alex@example.test: the code shows there.
The neighbour's personal link, without an account (use a private window):
  http://127.0.0.1:8798/#g=${token}
The parent asked the neighbour, 2 days ago, to free « Bottes de pluie »: her link shows it. « Tuque en laine », on Alex's own
list, was asked for 8 days ago without an answer from Lise: Marc may free it, and Alex sees nothing.`);
