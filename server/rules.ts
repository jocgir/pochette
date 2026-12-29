// Four rules proposed with the mock-up and not confirmed yet. Each is decided here and nowhere else.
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

/** Rule 4. A parent may free an idea of their child's list; whoever had taken it is told. */
export const PARENT_MAY_FREE = true;
