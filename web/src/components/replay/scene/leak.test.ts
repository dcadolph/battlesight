/// <reference types="node" />
// Tests for the men who run out through a ring's open seams: where they start, how they go, and that they fade.
// Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/leak.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { runnersAt } from './leak.ts';
import type { RingAt } from './ring.ts';
import { openAt } from './ring.ts';
import type { Ring, RingLeak } from './types.ts';

const leak: RingLeak = { seam: 1, from: 5000, ms: 4000, reach: 150 };
const ring: Ring = { id: 'ring', come: [1000, 3000], keys: [], middle: { piece: 'in' }, arcs: [{ piece: 'a', from: 0 }, { piece: 'b', from: 90 }, { piece: 'c', from: 200 }], leaks: [leak] };
/** at is the ring 600 m by 200 m whose height runs up the frame, with bodies 80 m deep round it. */
const at: RingAt = { x: 0, y: 0, ca: 0, sa: 1, rx: 300, ry: 100, deep: 80, come: 1, thin: 0 };
const desk = { ppm: 0.8, phone: false }, phone = { ppm: 0.3, phone: true };

test('only the seam that leaks opens, before the first man and until the last is out', () => {
  for (const [i, t, want] of [[1, 4000, 0], [1, 5000, 1], [1, 9000, 1], [1, 9700, 0], [0, 6000, 0], [2, 6000, 0]]) assert.equal(openAt(ring, i, t), want, `${i} ${t}`);
  assert.ok(openAt(ring, 1, 4650) > 0 && openAt(ring, 1, 4650) < 1);
  assert.equal(openAt({ ...ring, leaks: undefined }, 1, 6000), 0);
});

test('nobody runs outside the time of a leak', () => {
  for (const t of [0, 4999, 9001]) assert.equal(runnersAt(ring, at, leak, t, desk).length, 0);
  assert.ok(runnersAt(ring, at, leak, 7000, desk).length > runnersAt(ring, at, leak, 7000, phone).length);
});

test('they start inside, go out through the seam, and fade to nothing by the end of their reach', () => {
  for (const v of [desk, phone]) for (let t = 5100; t < 9000; t += 130) {
    for (const { at: [x, y], way, alpha } of runnersAt(ring, at, leak, t, v)) {
      assert.ok(y >= 70 - 1e-6 && y <= 330, `${y}`);
      assert.ok(Math.abs(way[0]) < 1e-9 && Math.abs(way[1] - 1) < 1e-9);
      // In the seam they keep to a file a few pixels wide.
      if (y > 100 && y < 180) assert.ok(Math.abs(x) * v.ppm < 3, `${x * v.ppm}`);
      if (y > 325) assert.ok(alpha < 0.05);
    }
  }
});

test('they show at full strength until they are well clear of the ring', () => {
  for (const v of [desk, phone]) for (let t = 5600; t < 8600; t += 130) for (const { at: [, y], alpha } of runnersAt(ring, at, leak, t, v)) if (y > 130 && y < 230) assert.ok(alpha > 0.99, `${y} ${alpha}`);
});

test('one man never turns back', () => {
  const deep = (t: number) => Math.max(...runnersAt(ring, at, leak, t, desk).map((r) => r.at[1]));
  for (let t = 5100; t < 6900; t += 100) assert.ok(deep(t + 100) > deep(t), `${t}`);
});
