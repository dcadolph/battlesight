import assert from 'node:assert/strict';
import { test } from 'node:test';

import { TENT_PX, tentSpots, tentsAlpha, tentsUp } from './tents.ts';

test('a camp close up holds every tent in strict rows around its middle', () => {
  const spots = tentSpots(0.63, TENT_PX[0]);
  assert.equal(spots.length, 12);
  assert.equal(new Set(spots.map((p) => p[0])).size, 3);
  assert.equal(new Set(spots.map((p) => p[1])).size, 4);
  for (const k of [0, 1]) assert.ok(Math.abs(spots.reduce((a, p) => a + p[k], 0)) < 1e-9);
});

test('no two tents touch at any scale, and a camp never goes below one', () => {
  for (const px of TENT_PX) for (const ppm of [0.02, 0.07, 0.15, 0.27, 0.4, 0.63, 1.2]) {
    const s = tentSpots(ppm, px);
    assert.ok(s.length >= 1);
    s.forEach((a, i) => s.slice(i + 1).forEach((b) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) * ppm > px)));
  }
});

test('tents leave a far view and show whole at a field', () => {
  assert.equal(tentsAlpha(0.012), 0);
  assert.equal(tentsAlpha(0.15), 1);
});

test('tents go up row by row, stand, and come down the same way', () => {
  const fx = { laid: [1000, 2000], gone: [5000, 6000] } as { laid: [number, number]; gone: [number, number] };
  assert.deepEqual([500, 1000, 1500, 2000, 4000, 5500, 6000, 9000].map((t) => tentsUp(fx, t, 12)), [0, 0, 6, 12, 12, 6, 0, 0]);
  assert.equal(tentsUp({}, 0, 12), 12);
});
