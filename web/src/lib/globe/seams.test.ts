/// <reference types="node" />
// Tests for the base picture standing in for the tiles on the night side. Run with Node's own
// runner, which strips the types: node --test web/src/lib/globe/seams.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BASE_FLOOR, BASE_GAIN, BASE_POWER, BASE_TOP, HIDE_SEAMS, SEAM_FAR, SEAM_NEAR } from './seams.ts';

/** standIn is the shader's land color for a base picture color, in linear light. */
const standIn = (base: number[]): number[] =>
  base.map((v, i) => Math.min(BASE_TOP, BASE_GAIN[i] * v ** BASE_POWER[i] + BASE_FLOOR[i]));

// Mean land colors in linear light, the base picture's and the tiles', read from both pictures.
const places = {
  Siberia: { base: [0.076, 0.093, 0.035], tile: [0.026, 0.043, 0.034] },
  'Southeast Asia': { base: [0.089, 0.114, 0.037], tile: [0.035, 0.063, 0.047] },
  Brazil: { base: [0.086, 0.096, 0.032], tile: [0.031, 0.049, 0.034] },
  Europe: { base: [0.113, 0.14, 0.042], tile: [0.031, 0.053, 0.038] },
};

test('the base picture stands in close to the tiles over green land', () => {
  for (const [name, { base, tile }] of Object.entries(places)) {
    standIn(base).forEach((v, i) => assert.ok(Math.abs(v - tile[i]) < 0.025, `${name} ${'rgb'[i]}: ${v} for ${tile[i]}`));
  }
});

test('the base picture never draws brighter than its top, and brighter land stays brighter', () => {
  assert.deepEqual(standIn([1, 1, 1]), [BASE_TOP, BASE_TOP, BASE_TOP]);
  const [dim, bright] = [standIn([0.1, 0.1, 0.1]), standIn([0.3, 0.3, 0.3])];
  dim.forEach((v, i) => assert.ok(v < bright[i]));
});

test('the landing is past the blend and a chosen battle is before it', () => {
  assert.ok(SEAM_FAR < 2.05);
  assert.ok(SEAM_NEAR > 1.1);
});

test('the shader writes whole float literals', () => {
  assert.doesNotMatch(HIDE_SEAMS, /[^\w.]\d+[^\w.]/);
});
