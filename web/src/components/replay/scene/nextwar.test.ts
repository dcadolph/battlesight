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

test('a war whose name takes no "the" goes without it', () => {
  const cases: [string, string][] = [
    ['World War II', 'Next in World War II'],
    ['World War I', 'Next in World War I'],
    ["Caesar's Civil War", "Next in Caesar's Civil War"],
    ["King Philip's War", "Next in King Philip's War"],
    ["Hundred Years' War", "Next in the Hundred Years' War"],
    ["American Indian Wars and Tecumseh's War", "Next in the American Indian Wars and Tecumseh's War"],
    ['Vietnam War', 'Next in the Vietnam War'],
  ];
  for (const [war, want] of cases) assert.equal(nextWarLead(war), want);
});
