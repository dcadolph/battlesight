/// <reference types="node" />
// Tests for the light on a trench or a body while a sentence speaks of it.
// Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/lit.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { litAt } from './engine.ts';

const END = 20000;

test('a body with no lit windows never brightens', () => {
  for (const t of [0, 5000, END]) assert.equal(litAt(undefined, t, END), 0);
});

test('a body brightens over a second, holds, and settles back by the end of its window', () => {
  const lit = [[4000, 8000]];
  assert.deepEqual([3999, 4000, 5000, 6000, 7000, 8000, 9000].map((t) => litAt(lit, t, END)), [0, 0, 1, 1, 1, 0, 0]);
  assert.ok(litAt(lit, 4500, END) > 0 && litAt(lit, 4500, END) < 1);
  assert.ok(litAt(lit, 7500, END) > 0 && litAt(lit, 7500, END) < 1);
});

test('a body brightens again in each window', () => {
  const lit = [[1000, 3000], [9000, 12000]];
  assert.deepEqual([2000, 6000, 10000].map((t) => litAt(lit, t, END)), [1, 0, 1]);
});
