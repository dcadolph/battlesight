/// <reference types="node" />
// Tests for a wash: how strong it is over its region, when it shows, and where it falls on the screen.
// Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/wash.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fromMap, intoBox, mapPt, WASH_IN_MS, washAt, washField, washShow } from './wash.ts';
import type { Quad } from './wash.ts';

/** SQUARE is a region four degrees a side. */
const SQUARE: [number, number][] = [[42, 13], [42, 17], [38, 17], [38, 13]];

test('a wash is whole inside its region and nothing at its outline', () => {
  const f = washField(SQUARE);
  assert.ok(washAt(f, [0.5, 0.5]) > 0.99);
  for (const at of [[0, 0.5], [1, 0.5], [0.5, 0], [0.5, 1], [0, 0], [-0.2, 0.5], [0.5, 1.3]] as [number, number][]) {
    assert.ok(washAt(f, at) < 0.03, `${washAt(f, at)} at ${at}`);
  }
});

test('a wash has no edge to see', () => {
  const f = washField(SQUARE);
  let was = 0, faint = 0, strong = 0;
  for (let u = 0; u <= 0.5; u += 0.001) {
    const now = washAt(f, [u, 0.5]);
    assert.ok(now >= was - 1e-3, `it falls going in at ${u}`);
    if (now < 0.1) faint = u;
    if (now < 0.9) strong = u;
    was = now;
  }
  // It takes a good part of the region's width to go from faint to strong.
  assert.ok(strong - faint > 0.04, `it goes from faint to strong in ${strong - faint} of the width`);
});

test('a wash keeps to a region with a bay in it', () => {
  // The bay runs in from the south between two arms.
  const f = washField([[42, 13], [42, 17], [38, 17], [38, 15.8], [40.4, 15.8], [40.4, 14.2], [38, 14.2], [38, 13]]);
  assert.ok(washAt(f, [0.5, 0.8]) < 0.01);
  assert.ok(washAt(f, [0.15, 0.7]) > 0.5 && washAt(f, [0.85, 0.7]) > 0.5);
});

test('a wash comes up once and stays unless it has an end', () => {
  assert.deepEqual([washShow(1000, undefined, 1000), washShow(1000, undefined, 1000 + WASH_IN_MS), washShow(1000, undefined, 900000)], [0, 1, 1]);
  assert.deepEqual([washShow(1000, 8000, 5000), washShow(1000, 8000, 9000), washShow(1000, 8000, 9500)], [1, 0, 0]);
  const half = washShow(1000, undefined, 1000 + WASH_IN_MS / 2);
  assert.ok(half > 0.4 && half < 0.6);
});

test('mapPt and fromMap undo each other', () => {
  const [lat, lon] = fromMap(mapPt([40.6, 15.9]));
  assert.ok(Math.abs(lat - 40.6) < 1e-9 && Math.abs(lon - 15.9) < 1e-9);
});

test('intoBox finds a screen point\'s place in a flat and in a tilted box', () => {
  const flat: Quad = [[100, 50], [500, 50], [500, 250], [100, 250]], tilted: Quad = [[200, 50], [400, 50], [600, 300], [0, 300]];
  const near = (a: [number, number], b: [number, number]) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9, `${a} is not ${b}`);
  near(intoBox(flat)!(200, 150), [0.25, 0.5]);
  tilted.forEach(([x, y], i) => near(intoBox(tilted)!(x, y), [[0, 0], [1, 0], [1, 1], [0, 1]][i] as [number, number]));
  // The far half of a tilted box takes less than half the screen.
  assert.ok(intoBox(tilted)!(300, 175)[1] > 0.7);
  assert.equal(intoBox([[0, 0], [10, 0], [20, 0], [30, 0]]), null);
});
