// The rules the page and the server share: limits and kinds.
export const LIMITS = {
  title: 140,
  name: 60,
  price: 30,
  note: 400,
  word: 400,
  thanks: 400,
  url: 2000,
  links: 5,
  shares: 200,
  people: 20,
  lists: 40,
  guests: 40,
  /** Ideas of a list still open, and all those of its archive. */
  ideas: 200,
  received: 1000,
  photoBytes: 1_000_000,
  /** The photos of one list: they are kept in the database. */
  listBytes: 40_000_000,
};
export type PhotoKind = 'idea' | 'memory';
