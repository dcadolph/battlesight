/// <reference types="node" />
// Tests for musket fire's pure rules: the fixed light rate each way, one-way fire, the window, and
// where a dot leaves and lands. Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/musket.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { MUSKET_EVERY_MS, MUSKET_FLIGHT_MS, MUSKET_SPAN, musketDots, musketStart } from './musket.ts';

/** starts returns every dot of one way that starts in a window, by stepping the clock. */
function starts(from: number, ms: number, seed: number, back: boolean, oneWay = false): number[] {
  const seen = new Set<number>();
  for (let t = from; t <= from + ms; t += 10) {
    for (const d of musketDots(from, ms, seed, oneWay, t)) if (d.back === back) seen.add(d.i);
  }
  return [...seen].sort((a, b) => a - b);
}

test('each body sends about one dot a second at the other, whatever the window', () => {
  for (const ms of [5000, 12000, 30000]) {
    for (const back of [false, true]) {
      const n = starts(20000, ms, 4, back).length, want = ms / MUSKET_EVERY_MS;
      assert.ok(Math.abs(n - want) <= 1, `${n} dots in ${ms} ms, want about ${want}`);
    }
  }
});

test('dots cross both ways, the way back half a beat behind', () => {
  assert.ok(starts(0, 8000, 2, false).length > 0 && starts(0, 8000, 2, true).length > 0);
  for (let i = 1; i < 6; i++) {
    const gap = musketStart(i, true, 9) - musketStart(i, false, 9);
    assert.ok(gap > 0 && gap < MUSKET_EVERY_MS, `dot ${i} back ${gap} ms after the dot out`);
  }
});

test('one-way fire sends the same dots out and none back', () => {
  for (const seed of [2, 4, 9]) {
    assert.deepEqual(starts(0, 8000, seed, true, true), []);
    assert.deepEqual(starts(0, 8000, seed, false, true), starts(0, 8000, seed, false));
  }
});

test('no dot flies outside the window, and every dot lands by its end', () => {
  assert.deepEqual(musketDots(10000, 6000, 1, false, 9999), []);
  assert.deepEqual(musketDots(10000, 6000, 1, false, 16001), []);
  assert.deepEqual(musketDots(10000, 0, 1, false, 10000), []);
  for (let t = 10000; t <= 16000; t += 25) {
    for (const d of musketDots(10000, 6000, 1, false, t)) {
      const s = musketStart(d.i, d.back, 1);
      assert.ok(s >= 0 && s + MUSKET_FLIGHT_MS <= 6000, `dot ${d.i} starts at ${s}`);
      assert.ok(d.u >= 0 && d.u <= 1);
    }
  }
});

test('a dot leaves and lands inside the fronts and is the same dot frame to frame', () => {
  for (let t = 0; t <= 9000; t += 50) {
    for (const d of musketDots(0, 9000, 7, false, t)) {
      assert.ok(Math.abs(d.out) <= MUSKET_SPAN / 2 && Math.abs(d.land) <= MUSKET_SPAN / 2);
      const later = musketDots(0, 9000, 7, false, t + 20).find((q) => q.i === d.i && q.back === d.back);
      if (later) assert.deepEqual([later.out, later.land], [d.out, d.land]);
    }
  }
});

test('two engagements with other seeds do not fire in step', () => {
  const a = musketStart(3, false, 1), b = musketStart(3, false, 2);
  assert.notEqual(a, b);
});
