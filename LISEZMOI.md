# Pochette

[English](README.md)

Des listes d'idées de cadeaux, pour un enfant ou pour soi, partagées avec les proches. Quand quelqu'un s'occupe d'une idée,
les autres voient qu'elle est prise : aucun cadeau n'est acheté en double, et la personne qui le recevra n'en sait rien. Une
des applications de [descaps.ca](https://descaps.ca), avec le même compte et les mêmes groupes. Sans publicité, logiciel
libre (AGPL-3.0).

## Ce qu'elle fait

- **Des listes** : une par enfant, tenue par ses parents responsables, ou la sienne. Une idée a des liens, une photo, un prix
  approximatif et une précision, dans l'ordre choisi.
- **Coller le lien d'une boutique** : le titre, le prix et la photo du produit remplissent le formulaire. Si le site refuse,
  le lien est gardé.
- **Le partage** avec des groupes, des sous-groupes et des personnes de descaps.ca, et avec n'importe qui d'autre par un lien
  personnel : un par personne, qui réserve et annule sans compte.
- **« Je m'en occupe »** : une seule réservation par idée, peu importe où elle est faite. De deux personnes au même instant,
  une seule l'obtient.
- **Demander de libérer une idée prise** : les parents d'un enfant, ou les proches qui voient la liste d'un adulte, le
  demandent; la personne qui l'a prise répond oui (l'idée est libre) ou non (elle reste prise, et on peut la redemander
  30 jours plus tard). Après 7 jours sans réponse, qui peut demander peut libérer l'idée, après un avertissement : le cadeau
  est peut-être déjà acheté. La personne qui l'avait prise en est avertie et peut la reprendre. Personne ne libère plus une
  idée d'un seul geste. Une demande s'affiche dans Pochette et Pigeon; la personne qui a un compte reçoit aussi un courriel,
  un seul, qui ne nomme ni le cadeau ni personne. Avec un lien personnel, ou dans Pigeon sans compte, il faut ouvrir l'app
  pour la voir.
- **Les cadeaux reçus** : l'idée passe aux archives avec sa date, qui l'a offerte, une photo et un remerciement, que lit la
  personne qui l'avait réservée.
- **Des avis** : qui avait pris une idée est averti quand elle est retirée ou libérée.
- Douze langues, clair et sombre, installable.

## Qui voit quoi

| | Les idées | Qu'une idée est prise | Par qui | Demande de la libérer | Modifie la liste |
|---|---|---|---|---|---|
| Qui reçoit les cadeaux (sa propre liste, ou un enfant qui a un compte) | oui | **jamais** | jamais | jamais | sa propre liste seulement |
| Les parents d'un enfant | oui | oui, sauf s'ils gardent la surprise | oui, mais pas pour un échange Pigeon | oui, sauf s'ils gardent la surprise | oui |
| Un proche avec qui la liste est partagée | oui | oui | non | sur la liste d'un adulte | non |
| Un lien personnel | oui | oui | non | non | non |
| Toute autre personne | non (404) | non | non | non | non |

Les règles sont dans [server/access.ts](server/access.ts) et [server/views.ts](server/views.ts). Pour qui ne doit pas savoir,
[test/api.test.mjs](test/api.test.mjs) fait deux listes semblables, dont une avec des idées prises et demandées, et compare chaque
réponse : le statut, les en-têtes et le contenu.

Quatre règles se décident chacune à un seul endroit, [server/rules.ts](server/rules.ts). Toutes sont confirmées.

Les textes ne sont pas chiffrés dans la base de données : la personne qui l'administre peut les lire.

## Comment elle est faite

Cloudflare Pages et Functions, D1, TypeScript; aucun cadriciel dans la page. Les comptes, les groupes, les langues et l'app
installable viennent de [descaps-common](https://github.com/jocgir/descaps-common).

- `DB` est la base de Pigeon, où Pochette a ses propres tables (`gift_…`), suivies dans `pochette_migrations`.
- `PL` est la base partagée de descaps.ca (celle de Potluck). Pochette y lit les groupes et y connecte les gens; elle n'en
  change jamais le schéma.
- [server/reservations.ts](server/reservations.ts) contient le seul SQL qui réserve ou libère une idée. Il accepte un échange,
  pour Pigeon, qui pige dans ces listes. Pigeon a une copie de ce fichier, et ses tests comparent les deux : changez-le ici
  d'abord, puis copiez-le là-bas.
- Le jeton d'un lien personnel est calculé à partir de son identifiant, de sa version et d'`ACCOUNTS_SECRET`; il n'est jamais
  gardé. Remplacer un lien augmente sa version.
- Les photos sont dans la base; seul [server/photos.ts](server/photos.ts) y touche, pour pouvoir les déplacer un jour.
- Les courriels ([server/mail.ts](server/mail.ts)) partent avec la clé que partagent toutes les apps de descaps.ca, 90 par
  jour, codes de connexion compris. Les demandes en envoient au plus 20 par jour, 10 pour une même personne qui demande, et
  aucun une fois que 60 des 90 ont servi. En local, avec `DEV=1` et sans clé, ils s'affichent seulement dans la console du
  serveur.
- descaps-common ne compte pas encore Pochette parmi ses applications : voir le TODO de [server/appid.ts](server/appid.ts).

## La lancer

```bash
npm install
cp wrangler.example.toml wrangler.toml
printf 'ACCOUNTS_SECRET=local-secret\nDEV=1\n' > .dev.vars
npm run db:local
npm run dev:seed
npm run dev
```

`npm run dev:seed` ajoute une famille inventée et ses listes aux bases locales, et dit comment ouvrir l'app comme chaque
personne. On peut aussi s'inscrire sur http://127.0.0.1:8798 : le code s'affiche dans la page.

`npm run lint`, `npm run typecheck`, `npm test` et `npm run build` sont ce que la CI exécute.

## La mettre en ligne

Pochette est à https://pochette.descaps.ca (Cloudflare Pages, projet `pochette`). Rien n'est automatique : pousser sur `main`
lance seulement les tests.

1. `npx descaps-secrets local` écrit `wrangler.toml`, et `npx descaps-secrets push` dit quels secrets manquent à Cloudflare
   (`--yes` les envoie) : [secrets.json](secrets.json) contient des références à 1Password, jamais une valeur.
2. `npm run db:remote` applique les migrations. Elles passent avant le code qui en a besoin, celui de Pigeon compris : sans
   `0002`, Pigeon fait comme si Pochette n'était pas là.
3. `npm run deploy` construit l'app et la publie.
