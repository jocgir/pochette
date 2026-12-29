// The environment, the table rows and the request bodies.
export interface Env {
  /** Pigeon's database, where Pochette has its own tables. */
  DB: D1Database;
  /** The shared database of descaps.ca (Potluck's): the accounts, their sessions and addresses, and the groups. */
  PL?: D1Database;
  /** The secret every app of descaps.ca holds: it keys the emailed codes, decrypts the mail key and signs the personal links. Never change it. */
  ACCOUNTS_SECRET?: string;
  /** The domain the session cookie is set for (descaps.ca), so that one sign-in is valid in every app. */
  COOKIE_DOMAIN?: string;
  /** '1' on a local run: without a mail key, the codes are not emailed but shown on the page. */
  DEV?: string;
  /** '1' with DEV=1 (the tests): no check of new passwords against known breaches, and pages of this machine may be read. */
  OFFLINE?: string;
  /** Pochette's address on the shared domain: elsewhere (pages.dev), people are sent there, to share the session. */
  POCHETTE_URL?: string;
}

/** An untrusted JSON body: each handler reads the fields it needs and checks them. */
export type Body = Record<string, unknown>;

export interface ListRow {
  id: string;
  owner: string;
  name: string;
  child: number;
  word: string | null;
  hide: number;
  created: string;
}
export interface IdeaRow {
  id: string;
  list_id: string;
  title: string;
  links: string;
  price: string | null;
  note: string | null;
  pos: number;
  photo: number;
  holder_kind: 'account' | 'link' | 'person' | null;
  holder_id: string | null;
  exchange: string | null;
  asked_at: string | null;
  refused_at: string | null;
  received_on: string | null;
  given_by: string | null;
  thanks: string | null;
  memory: number;
}
export interface LinkRow {
  id: string;
  list_id: string;
  name: string;
  version: number;
  revoked: string | null;
}
