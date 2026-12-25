/// <reference types="node" />
// Tests for the part of a line's front that fires.
// Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/body.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { firesBack, firingAt, firingGap, frontPoint } from './body.ts';
import type { PieceAt } from './engine.ts';
import type { PieceState } from './types.ts';

const fight: PieceState = { kind: 'fight', from: 0, to: 1000 };

test('a whole front fires along nine tenths of its length', () => {
  assert.equal(firingAt(fight, 0), -0.45);
  assert.equal(firingAt(fight, 1), 0.45);
  assert.equal(firingGap(fight, 300), 300);
});

test('part of a front keeps its smoke to that part and thins it to match', () => {
  const half: PieceState = { ...fight, firing: [0, 0.5] };
  assert.ok(firingAt(half, 0) > 0 && firingAt(half, 1) < 0.5);
  assert.equal(firingGap(half, 300), 600);
});

test('the left half of a line that faces west is its south half', () => {
  const st = { x: 0, y: 0, face: 180, len: 120, depth: 45 } as PieceAt;
  const half: PieceState = { ...fight, firing: [0, 0.5] };
  for (const h of [0, 0.5, 1]) assert.ok(frontPoint(st, firingAt(half, h), 8)[1] < 0);
});

test('a body back to back sends every other puff from its rear, and a plain front sends none', () => {
  assert.deepEqual([0, 1, 2, 3].map((n) => firesBack({ ...fight, both: true }, n)), [false, true, false, true]);
  assert.deepEqual([0, 1, 2, 3].map((n) => firesBack(fight, n)), [false, false, false, false]);
});
