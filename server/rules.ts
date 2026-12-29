// Four rules, each decided here and nowhere else. The first three were proposed with the mock-up and are not confirmed yet.
// (Confirmed, and therefore not here: one reservation per idea everywhere, and « Taken in a Pigeon exchange » without a name.)
import type { Taken } from '../shared/api.ts';
import type { IdeaRow } from './types.ts';
import type { Holder } from './reservations.ts';

/** Rule 1. What a relative learns of an idea: free, taken by them, or « taken », never by whom nor in which group. */
export const takenFor = (i: IdeaRow, who: Holder): Taken =>
  !i.holder_kind ? null : i.holder_kind === who.kind && i.holder_id === who.id ? 'me' : 'other';

/** Rule 2. Cancelling a whole exchange frees what was reserved in it, everywhere, and tells each person, who may take
 *  the idea again if the gift is already bought. false: the reservations outlive the exchange. */
export const CANCEL_FREES = true;

/** Rule 3. Taking back a personal link keeps what its person reserved, so that no gift is bought twice. false: frees it. */
export const REVOKED_LINK_KEEPS = true;

/** Rule 4, confirmed. Nobody frees an idea someone else took without asking first. A child's list: its parents may ask; an
 *  adult's: the relatives who see it; never whoever receives, nor through a personal link. The holder says yes (it is free)
 *  or no (it stays taken). After this many days without an answer, whoever may ask may free it, and the holder is told. */
export const ANSWER_DAYS = 7;
/** Rule 4 too. After a no, how many days before asking again: neither pestered, nor locked for ever. */
export const ASK_AGAIN_DAYS = 30;
