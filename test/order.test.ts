// The rule of every app of descaps.ca: a list is put in order by dragging (descaps-common/ui/drag), never with ↑ / ↓ or
// before / after buttons on its items. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orderButtons } from 'descaps-common/ui/testing';

test('no list is put in order with arrows', () => {
  assert.deepEqual(orderButtons(['src', 'locales', 'public/index.html']), []);
});
