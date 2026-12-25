// Checks on the close ground's grass: the same picture every time, as dark as it is light, even from
// place to place, and meeting itself at its edges, so the repeat never shows.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { GRAIN_PX, grassGrain } from './grass.ts';

/** light returns how light each pixel makes the ground, from its ink's side and its strength. */
function light(px: Uint8ClampedArray): number[] {
  return Array.from({ length: px.length / 4 }, (_, i) => (px[i * 4] > 128 ? 1 : -1) * px[i * 4 + 3]);
}

/** mean returns the mean of some numbers. */
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

test('the grain is the same picture on every call', () => {
  assert.deepEqual(grassGrain(64), grassGrain(64));
});

test('the grain is as dark as it is light, over the whole and over every part', () => {
  const n = GRAIN_PX, v = light(grassGrain()), strength = mean(v.map(Math.abs)), part = n / 8;
  assert.ok(Math.abs(mean(v)) < strength * 0.02);
  for (let gy = 0; gy < 8; gy++) for (let gx = 0; gx < 8; gx++) {
    const cell = v.filter((_, i) => Math.floor((i % n) / part) === gx && Math.floor(i / n / part) === gy);
    assert.ok(Math.abs(mean(cell)) < strength * 0.1, `part ${gx},${gy} leans ${mean(cell)}`);
    assert.ok(Math.abs(mean(cell.map(Math.abs)) / strength - 1) < 0.1, `part ${gx},${gy} is uneven`);
  }
});

test('the grain meets itself at its edges as closely as it meets its neighbors inside', () => {
  const n = GRAIN_PX, v = light(grassGrain()), step = (x: number) => mean(Array.from({ length: n }, (_, y) => Math.abs(v[y * n + x] - v[y * n + ((x + 1) % n)])));
  const down = (y: number) => mean(Array.from({ length: n }, (_, x) => Math.abs(v[y * n + x] - v[((y + 1) % n) * n + x])));
  for (const across of [step, down]) assert.ok(Math.abs(across(n - 1) / across(n / 2) - 1) < 0.25);
});
