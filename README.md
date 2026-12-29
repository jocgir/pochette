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
- **Gifts received**: an idea goes to the archive with its date, who gave it, a photo and a thank-you note, which whoever had
  reserved it reads.
- **Notices**: whoever took an idea is told when it is removed or freed.
- Twelve languages, light and dark, installable.

## Who sees what

| | Ideas | That an idea is taken | By whom | Changes the list |
|---|---|---|---|---|
| Whoever receives the gifts (their own list, or a child with an account) | yes | **never** | never | their own list only |
| A child's parents | yes | yes, unless they keep the surprise | yes, but not for a Pigeon exchange | yes |
| A relative the list is shared with, or a personal link | yes | yes | no | no |
| Anyone else | no (404) | no | no | no |

The rules are in [server/access.ts](server/access.ts) and [server/views.ts](server/views.ts). For whoever must not know,
[test/api.test.mjs](test/api.test.mjs) makes two lists alike, one with ideas taken, and compares every answer: status, headers
and body.

Four rules are proposed and not confirmed yet; each is decided in one place, [server/rules.ts](server/rules.ts).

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

Not done yet: there is no deployment. The migrations (`npm run db:remote`) must go before the code that needs them.
