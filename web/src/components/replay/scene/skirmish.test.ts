/// <reference types="node" />
// Tests for light troops: where each person of the row stands, how they throw, and at whom.
// Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/skirmish.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { PieceAt } from './engine.ts';
import { DOTS, dotsAt, FLY_MS, roomAhead } from './skirmish.ts';

const ON = { len: 1300, deep: 50, ppm: 0.9 };

/** body returns a body at x, y facing face, len long and depth deep. */
function body(x: number, y: number, face: number, len = 1300, depth = 50): PieceAt {
  return { x, y, face, len, depth, alpha: 1 } as unknown as PieceAt;
}

test('a row stands along its whole front, with as many again for up close', () => {
  for (const n of DOTS) {
    const dots = dotsAt(n, 4, 0, ON, 0);
    assert.deepEqual([dots.length, dots.filter((q) => q.late).length], [2 * n, n]);
    const first = dots.filter((q) => !q.late).map((q) => q.along).sort((a, b) => a - b);
    first.forEach((a, i) => assert.ok(i === 0 || a - first[i - 1] < (2 * ON.len) / n, `a gap at ${i}`));
    for (const q of dots) assert.ok(Math.abs(q.along) < ON.len / 2 + 5 && Math.abs(q.ahead) < ON.deep / 2 + 5);
  }
});

test('people shift smoothly, and no one throws unless the body fights', () => {
  for (const stir of [0, 1]) {
    let was = dotsAt(42, 4, 0, ON, stir), thrown = 0;
    for (let t = 33; t < 20000; t += 33) {
      const now = dotsAt(42, 4, t, ON, stir);
      now.forEach((q, i) => {
        assert.ok(Math.hypot(q.along - was[i].along, q.ahead - was[i].ahead) * ON.ppm < 1.2, `person ${i} jumps at ${t}`);
        if (q.throws >= 0) thrown++;
      });
      was = now;
    }
    assert.equal(thrown > 0, stir > 0);
  }
});

test('what is thrown leaves as its thrower stands farthest out, and flies its time', () => {
  let flying = 0;
  for (let t = 0; t < 60000; t += 10) {
    const q = dotsAt(42, 4, t, ON, 1)[7];
    if (q.throws >= 0) flying += 10;
    if (q.throws >= 0 && q.throws < 10 / FLY_MS) assert.ok(Math.abs(q.ahead - q.from[1]) * ON.ppm < 0.1);
  }
  const each = dotsAt(42, 4, 0, ON, 1).length && flying / FLY_MS;
  assert.ok(each > 6 && each < 14, `${each} throws in a minute`);
});

test('a row throws at the nearest enemy ahead of it and within reach', () => {
  const own = body(0, 0, 90), at = (...q: PieceAt[]) => { const r = roomAhead(own, q); return r === undefined ? r : Math.round(r); };
  assert.equal(at(body(0, 100, -90)), 50);
  assert.equal(at(body(0, 100, -90), body(0, 170, -90)), 50);
  assert.equal(at(body(0, 170, 0, 60, 1000)), 115);
  assert.equal(at(body(0, -100, 90)), undefined, 'one behind it');
  assert.equal(at(body(0, 400, -90)), undefined, 'one out of reach');
  assert.equal(at(body(1500, 100, -90)), undefined, 'one to the side');
  assert.equal(at(), undefined);
});
