// What the API answers, as the page reads it.
export interface Ok {
  ok: true;
}
export interface ErrorResponse {
  error: string;
  code: string;
}
export interface MyGroup {
  id: string;
  name: string;
  admin: boolean;
}
/** GET /api/session */
export interface SessionView {
  enabled: boolean;
  site: string | null;
  signedIn: boolean;
  email: string | null;
  name: string | null;
  lang: string | null;
  needsEmail: boolean;
  image: string | null;
  groups: MyGroup[];
}

export type ShareKind = 'group' | 'family' | 'member';
export interface ShareTarget {
  kind: ShareKind;
  id: string;
}
export interface ShareView extends ShareTarget {
  name: string;
  group: string;
}
export interface ShareGroup {
  id: string;
  name: string;
  families: { id: string; name: string }[];
  members: { id: string; name: string }[];
}
/** A child I am a responsible parent of, in one group. */
export interface Child {
  id: string;
  name: string;
  group: string;
}
/** GET /api/share-options */
export interface ShareOptions {
  groups: ShareGroup[];
  children: Child[];
}

/** Whether an idea is taken, for those who may know: by me, by someone, or free. */
export type Taken = 'me' | 'other' | null;
/** Who took it, for the parents: a name, or only that it was in an exchange of Pigeon. */
export type TakenBy = { kind: 'name'; name: string } | { kind: 'exchange' };

/**
 * Where asking whoever took an idea to free it stands, for whoever may ask. It never says who took it, nor who asked.
 * can: nobody asks. waiting: asked `on`, no answer yet. overdue: the same for too long, the idea may be freed. refused: the
 * holder keeps it. next: when the idea may be freed without an answer, or asked for again.
 */
export interface Asking {
  state: 'can' | 'waiting' | 'overdue' | 'refused';
  on?: string;
  next?: string;
}
export interface Idea {
  id: string;
  title: string;
  links: string[];
  price: string | null;
  note: string | null;
  photo: string | null;
  /** Left out for the person who will receive the gift, and for parents who keep the surprise. */
  taken?: Taken;
  /** For the parents alone. */
  by?: TakenBy;
  /** Taken by someone else, for whoever may ask for it. */
  asking?: Asking;
  /** Taken by me, and someone asks me to free it: from this instant, they may do so without my answer. */
  answerBy?: string;
}
export interface Received {
  id: string;
  title: string;
  photo: string | null;
  memory: string | null;
  on: string;
  givenBy: string | null;
  thanks: string | null;
}
export interface GuestLink {
  id: string;
  name: string;
  token: string;
}
/**
 * What someone is to a list: « manage » a child's parent, « own » the person who will receive the gifts (their own list,
 * or a child with an account), « read » a relative, « guest » someone with a personal link.
 */
export type Role = 'manage' | 'own' | 'read' | 'guest';
export interface ListView {
  id: string;
  name: string;
  child: boolean;
  word: string | null;
  role: Role;
  /** May change the list: its owner, and a child's responsible parents. */
  edit: boolean;
  ideas: Idea[];
  /** For whoever may change it. */
  own?: { mine: boolean; hide: boolean; people: string[]; shares: ShareView[]; links: GuestLink[]; received: Received[] };
}
export interface ListCard {
  id: string;
  name: string;
  child: boolean;
  role: Role;
  count: number;
  /** How many ideas are taken, for those who may know. */
  taken?: number;
  photos: { id: string; title: string; photo: string | null; taken?: Taken }[];
}
/** An idea I take care of. */
export interface Holding extends Idea {
  list: string;
  /** The list is its owner's own: they must not learn that the idea is taken. */
  own: boolean;
}
/** A gift I gave, with its thanks. */
export interface Given {
  id: string;
  title: string;
  list: string;
  photo: string | null;
  on: string;
  thanks: string | null;
}
export interface Notice {
  id: string;
  what: 'removed' | 'released' | 'exchange';
  title: string;
  list: string;
  /** The list is its owner's own: they must not learn that the idea was taken. */
  own: boolean;
  /** The idea is still there: it may be taken again. */
  again: boolean;
}
/** GET /api/lists */
export interface Home {
  lists: ListCard[];
  holding: Holding[];
  given: Given[];
  notices: Notice[];
}
/** GET /api/guest/:token */
export interface GuestView {
  name: string;
  /** The list's own receiver (or a parent keeping the surprise) opened the link: nothing is said, nothing can be taken. */
  preview: boolean;
  list: ListView;
  given: Given[];
  notices: Notice[];
}
/** POST /api/ideas/read-link */
export interface PageRead {
  url: string;
  title: string;
  price: string | null;
  image: string | null;
  blocked: boolean;
}
export interface Created {
  id: string;
}
