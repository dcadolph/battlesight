/// <reference types="node" />
// Tests for picking city lights out of the night picture. Run with Node's own runner, which strips
// the types: node --test web/src/lib/globe/lights.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CITY_LIGHTS, CITY_RED_HIGH, CITY_RED_LOW } from './lights.ts';

/** strength is the shader's smoothstep on red, 0 to 255 in. */
function strength(red: number): number {
  const t = Math.min(1, Math.max(0, (red / 255 - CITY_RED_LOW) / (CITY_RED_HIGH - CITY_RED_LOW)));
  return t * t * (3 - 2 * t);
}

// Colors read from three-globe's earth-night.jpg, version 2.45.2: the brightest red within four
// pixels of a place with no city, and the median within four pixels of one.
test('bare land in the night picture gives no light, and a city does', () => {
  const dark = { Sahara: [30, 51, 80], Tibet: [30, 56, 81], Thar: [16, 58, 82], Greenland: [11, 59, 81], Tarim: [10, 37, 64] };
  for (const [name, [red]] of Object.entries(dark)) assert.equal(strength(red), 0, name);
  const cities = { Tokyo: [92, 95, 92], Shanghai: [91, 91, 88], Paris: [91, 87, 89] };
  for (const [name, [red]] of Object.entries(cities)) assert.ok(strength(red) > 0.5, `${name}: ${strength(red)}`);
});

test('the shader reads red alone, with whole float literals', () => {
  assert.equal(CITY_LIGHTS, 'float lights = smoothstep(0.140, 0.500, nraw.r);');
});
