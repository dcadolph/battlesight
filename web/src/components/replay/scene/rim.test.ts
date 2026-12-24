// Tests for the rims about a kit picture: distances, notches smoothed over, and even widths.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { distances, RIM_PAD, rimAlpha, rimField, rimStep } from './rim.ts';

test('distances match the nearest pixel measured by hand', () => {
  const w = 23, h = 17, set = new Set([5 * w + 4, 12 * w + 19, 0]);
  const got = distances((i) => set.has(i), w, h);
  for (let i = 0; i < w * h; i++) {
    const want = Math.min(...[...set].map((s) => Math.hypot((i % w) - (s % w), Math.floor(i / w) - Math.floor(s / w))));
    assert.ok(Math.abs(got[i] - want) < 1e-3, `pixel ${i}: ${got[i]} for ${want}`);
  }
});

/** plate returns a mask 60 by 100 with teeth along its left side, as a track has. */
function plate(): Uint8Array {
  const a = new Uint8Array(60 * 100);
  for (let y = 10; y < 90; y++) for (let x = 10; x < 50; x++) if (x >= 14 || y % 8 < 4) a[y * 60 + x] = 255;
  return a;
}

test('a toothed side leaves a straight rim', () => {
  const { field, w } = rimField(plate(), 60, 100), x = RIM_PAD + 10 - 12;
  const along = Array.from({ length: 50 }, (_, k) => field[(RIM_PAD + 25 + k) * w + x]);
  assert.ok(Math.max(...along) - Math.min(...along) < 0.6, `the rim wanders ${Math.max(...along) - Math.min(...along)} px`);
});

test('a rim is solid between its edges and clear outside them', () => {
  assert.equal(rimAlpha(3, 2, 6), 1);
  assert.equal(rimAlpha(0, 2, 6), 0);
  assert.equal(rimAlpha(8, 2, 6), 0);
  assert.equal(rimAlpha(6, 2, 6), 0.5);
  assert.equal(rimAlpha(0, 0, 6), 1);
});

test('a rim keeps its width within 3 percent, and close sizes share one', () => {
  for (const r of [3, 7.7, 20, 41]) assert.ok(Math.abs(rimStep(r) / r - 1) < 0.03, `${r} went to ${rimStep(r)}`);
  assert.equal(rimStep(20), rimStep(20.1));
  assert.equal(rimStep(0), 0);
});
