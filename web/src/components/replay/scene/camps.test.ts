import assert from 'node:assert/strict';
import { test } from 'node:test';

import { campAt, campInk, campRing, campScaleAlpha, pulseAt, RUIN } from './camps.ts';

test('a camp is a closed rectangle of its size round its middle, its front the way it faces', () => {
  const ring = campRing([100, 50], { size: [640, 480], facing: 90 });
  assert.equal(ring.length, 5);
  assert.deepEqual(ring.map((p) => p.map(Math.round)), [[-220, 290], [420, 290], [420, -190], [-220, -190], [-220, 290]]);
});

test('a camp turned to any facing keeps its sides', () => {
  for (const facing of [0, 52.5, 142.5, 232.5]) {
    const r = campRing([0, 0], { size: [640, 480], facing });
    const len = (i: number) => Math.hypot(r[i + 1][0] - r[i][0], r[i + 1][1] - r[i][1]);
    assert.ok(Math.abs(len(0) - 640) < 1e-9 && Math.abs(len(1) - 480) < 1e-9);
  }
});

test('a camp draws its outline first, then takes its color, stands, and fades', () => {
  const fx = { laid: [1000, 2000], gone: [5000, 6000] } as { laid: [number, number]; gone: [number, number] };
  assert.deepEqual([500, 1500, 2000, 5500, 7000].map((t) => campAt(fx, t)), [
    { drawn: 0, filled: 0, alpha: 1 }, { drawn: 0.5, filled: 0, alpha: 1 }, { drawn: 1, filled: 1, alpha: 1 },
    { drawn: 1, filled: 1, alpha: 0.5 }, { drawn: 1, filled: 1, alpha: 0 },
  ]);
  assert.deepEqual(campAt({}, 0), { drawn: 1, filled: 1, alpha: 1 });
});

test('a bright side draws its camp in its own color and a dark one in its light shade', () => {
  const light: [number, number, number] = [227, 205, 238];
  assert.deepEqual(campInk([242, 182, 58], light), [242, 182, 58]);
  assert.deepEqual(campInk([94, 36, 112], light), light);
});

test('a camp and a ruin leave a far view and show whole at a field', () => {
  assert.equal(campScaleAlpha(0.012), 0);
  assert.equal(campScaleAlpha(0.09), 1);
});

test('a ruin is stubs of wall that stand apart on the ground', () => {
  for (const s of RUIN) assert.equal(Math.min(...s.map((p) => p[1])), 0);
  RUIN.slice(1).forEach((s, i) => assert.ok(Math.min(...s.map((p) => p[0])) > Math.max(...RUIN[i].map((p) => p[0]))));
});

test('a ring runs out from a city once in each lit window and not outside one', () => {
  const lit: [number, number][] = [[1000, 3000], [6000, 8000]];
  assert.deepEqual([0, 1000, 1500, 2000, 3000, 5000, 7000, 9000].map((t) => pulseAt(lit, t)), [undefined, undefined, 0.25, 0.5, undefined, undefined, 0.5, undefined]);
  assert.equal(pulseAt(undefined, 2000), undefined);
});
