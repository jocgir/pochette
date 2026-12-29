# Pochette

[Français](LISEZMOI.md)

Gift idea lists, for a child or for oneself, shared with relatives and friends. When someone takes care of an idea, the
others see that it is taken, so no gift is bought twice, and whoever will receive it learns nothing. One of the apps of
[descaps.ca](https://descaps.ca), with the same account and the same groups. No ads, free software (AGPL-3.0).

## What it does

- **Lists**: one per child, kept by the responsible parents, or one's own. Ideas have links, a photo, an approximate price
  and a note, in the order chosen.
- **Paste a shop's link**: the product's title, price and photo fill the form. A site that refuses keeps its link.
- **Sharing** with groups, sub-groups and people of descaps.ca, and with anyone else by a personal link: one per person,
  who reserves and cancels without an account.
- **« I'll take care of it »**: one reservation per idea, wherever it is made. Of two people at the same instant, one gets it.
- **Asking to free a taken idea**: a child's parents, or the relatives who see an adult's list, ask; whoever took it answers
  yes (it is free) or no (it stays taken, and may be asked for again 30 days later). After 7 days without an answer, whoever
  may ask may free it, after a warning that the gift may already be bought; its holder is told and may take it again.
  Nobody frees an idea at once any more. A request shows in Pochette and Pigeon; a holder with an account also gets one
  email, which names neither the gift nor anyone. Through a personal link, or in Pigeon without an account, it is only
  seen by opening the app.
- **Gifts received**: an idea goes to the archive with its date, who gave it, a photo and a thank-you note, which whoever had
  reserved it reads.
- **Notices**: whoever took an idea is told when it is removed or freed.
- Twelve languages, light and dark, installable.

## Who sees what

| | Ideas | That an idea is taken | By whom | Asks to free it | Changes the list |
|---|---|---|---|---|---|
| Whoever receives the gifts (their own list, or a child with an account) | yes | **never** | never | never | their own list only |
| A child's parents | yes | yes, unless they keep the surprise | yes, but not for a Pigeon exchange | yes, unless they keep the surprise | yes |
| A relative the list is shared with | yes | yes | no | on an adult's list | no |
| A personal link | yes | yes | no | no | no |
| Anyone else | no (404) | no | no | no | no |

The rules are in [server/access.ts](server/access.ts) and [server/views.ts](server/views.ts). For whoever must not know,
[test/api.test.mjs](test/api.test.mjs) makes two lists alike, one with ideas taken and asked for, and compares every answer: status, headers
and body.

Four rules are each decided in one place, [server/rules.ts](server/rules.ts). All are confirmed.

The texts are not encrypted in the database: whoever administers it can read them.

## How it is built

Cloudflare Pages and Functions, D1, TypeScript; no framework in the page. Accounts, groups, languages and the installable
app come from [descaps-common](https://github.com/jocgir/descaps-common).

- `DB` is Pigeon's database, where Pochette has its own tables (`gift_…`), tracked in `pochette_migrations`.
- `PL` is the shared database of descaps.ca (Potluck's). Pochette reads the groups and signs people in; it never changes
  its schema.
- [server/reservations.ts](server/reservations.ts) holds the only SQL that reserves or frees an idea. It takes an optional
  exchange, for Pigeon, which draws from these lists. Pigeon has a copy of this file, and its tests compare the two: change
  it here first, then copy it there.
- A personal link's token is computed from its id, its version and `ACCOUNTS_SECRET`; it is never kept. Replacing a link
  raises its version.
- Photos are kept in the database; only [server/photos.ts](server/photos.ts) touches them, so they can move elsewhere.
- The emails ([server/mail.ts](server/mail.ts)) go out with the key every app of descaps.ca shares, 90 a day, sign-in codes
  included. Requests send at most 20 a day, 10 for one person asking, and none once 60 of the 90 are used. Locally, with
  `DEV=1` and no key, they are only shown in the server's console.
- descaps-common does not list Pochette among its apps yet: see the TODO in [server/appid.ts](server/appid.ts).

## Run it

```bash
npm install
cp wrangler.example.toml wrangler.toml
printf 'ACCOUNTS_SECRET=local-secret\nDEV=1\n' > .dev.vars
npm run db:local
npm run dev:seed
npm run dev
```

`npm run dev:seed` adds a made-up family with its lists to the local databases, and says how to open the app as each person.
Or sign up on http://127.0.0.1:8798: the code shows on the page.

`npm run lint`, `npm run typecheck`, `npm test` and `npm run build` are what the CI runs.

## Put it online

Pochette is at https://pochette.descaps.ca (Cloudflare Pages, project `pochette`). Nothing is automatic: a push to `main` only
runs the tests.

1. `npx descaps-secrets local` writes `wrangler.toml`, and `npx descaps-secrets push` says which secrets Cloudflare lacks
   (`--yes` sends them): [secrets.json](secrets.json) holds references to 1Password, never a value.
2. `npm run db:remote` applies the migrations. They go before the code that needs them, Pigeon's included: without `0002`,
   Pigeon does as if Pochette was not there.
3. `npm run deploy` builds and publishes.
