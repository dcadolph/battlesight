// Tests for the end card's offer of the next battle in the same war.
// Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/nextwar.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { nextWarLead } from './nextwar.ts';

test('the short war name is used when the record has one', () => {
  assert.equal(nextWarLead('American Civil War', 'Civil War'), 'Next in the Civil War');
});

test('the full war name serves when there is no short one', () => {
  assert.equal(nextWarLead('Napoleonic Wars'), 'Next in the Napoleonic Wars');
  assert.equal(nextWarLead('Napoleonic Wars', ' '), 'Next in the Napoleonic Wars');
});
