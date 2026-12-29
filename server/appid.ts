// Pochette's id for descaps-common's shared accounts.
import type { AppId } from 'descaps-common';

// TODO: replace with 'pochette' once descaps-common lists it (apps/index.ts, APP_IDS), then use its id in the app
// switcher too (src/ui/layout.ts). Until then « My account » and « Manage the group » refuse an unknown id, so Pochette
// borrows Pigeon's: the image chosen here is the one Pigeon shows. Only the choice of image depends on it.
export const ACCOUNT_APP: AppId = 'pigeon';
