// Tests for the far place's locator: both points inside the box with north up, the compass word,
// and the land rings kept or dropped by distance.
// Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/far.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { locate, wayFrom } from './far.ts';
import type { Ring } from './far.ts';
import type { LatLon } from './types';

const gettysburg: LatLon = [39.83, -77.23];
const vicksburg: LatLon = [32.35, -90.88];

test('the far place lies southwest of Gettysburg, and the compass words go round', () => {
  assert.equal(wayFrom(gettysburg, vicksburg), 'southwest');
  assert.equal(wayFrom([0, 0], [0, 1]), 'east');
  assert.equal(wayFrom([0, 0], [1, 0]), 'north');
  assert.equal(wayFrom([0, 0], [0, -1]), 'west');
  assert.equal(wayFrom([0, 0], [-1, 0]), 'south');
});

test('both points sit inside the box, north up and east right', () => {
  const loc = locate(gettysburg, vicksburg, 76, 60);
  for (const [x, y] of [loc.here, loc.there]) assert.ok(x > 0 && x < 76 && y > 0 && y < 60, `${x}, ${y}`);
  assert.ok(loc.there[0] < loc.here[0], 'Vicksburg is west, so left');
  assert.ok(loc.there[1] > loc.here[1], 'Vicksburg is south, so lower');
  assert.equal(loc.land, '');
});

test('land near the two points is drawn, and land on the far side of the world is not', () => {
  const near: Ring = [[-85, 35], [-80, 35], [-80, 38], [-85, 38]];
  const far: Ring = [[120, 30], [125, 30], [125, 35], [120, 35]];
  const loc = locate(gettysburg, vicksburg, 76, 60, [near, far]);
  assert.equal((loc.land.match(/Z/g) ?? []).length, 1);
  assert.ok(loc.land.startsWith('M'));
});
