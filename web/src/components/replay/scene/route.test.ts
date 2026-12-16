// Tests for march routes: where the head is between dated towns, the path drawn behind it, and
// the note a chapter with a route carries, and which side of its dot a town name takes.
// Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/route.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { NOTE_DRAWN_BY_US, nameSide, routeAt, routeNote } from './route.ts';
import type { MarchRoute } from './types';

const route: MarchRoute = {
  id: 'r', name: 'Column', side: 'c',
  towns: [
    { name: 'A', at: [39.6, -77.8], t: 1000, row: 'a' },
    { name: 'B', at: [39.9, -77.6], t: 5000, row: 'b' },
    { name: 'C', at: [40.2, -77.2], t: 9000, row: 'c' },
  ],
};

test('before its first town a route draws nothing', () => {
  assert.deepEqual(routeAt(route, 500), { reached: 0, head: null, path: [], from: null });
});

test('at its first town the head stands there with no way to point yet', () => {
  assert.deepEqual(routeAt(route, 1000), { reached: 1, head: [39.6, -77.8], path: [[39.6, -77.8]], from: null });
});

test('between two towns the head moves evenly in time along the straight leg', () => {
  const at = routeAt(route, 3000);
  assert.equal(at.reached, 1);
  assert.ok(at.head);
  assert.ok(Math.abs(at.head[0] - 39.75) < 1e-9 && Math.abs(at.head[1] + 77.7) < 1e-9);
  assert.deepEqual(at.path, [[39.6, -77.8], at.head]);
  assert.deepEqual(at.from, [39.6, -77.8]);
});

test('a reached town stays a corner of the path, and the head points from the last town', () => {
  const at = routeAt(route, 7000);
  assert.equal(at.reached, 2);
  assert.deepEqual(at.path.slice(0, 2), [[39.6, -77.8], [39.9, -77.6]]);
  assert.deepEqual(at.from, [39.9, -77.6]);
});

test('after its last town the head holds there, pointing along the last leg', () => {
  assert.deepEqual(routeAt(route, 20000), { reached: 3, head: [40.2, -77.2], path: route.towns.map((w) => w.at), from: [39.9, -77.6] });
});

test('a chapter with a route says its path between towns is drawn by us, and one without says nothing', () => {
  assert.equal(routeNote([route]), NOTE_DRAWN_BY_US);
  assert.equal(NOTE_DRAWN_BY_US, 'Route between towns drawn by us.');
  assert.equal(routeNote([]), null);
  assert.equal(routeNote(undefined), null);
});

test('a town name lies on the side its legs lean away from', () => {
  // A first town whose leg runs north takes its name below.
  assert.equal(nameSide([100, 100], [[110, 20]]), 'below');
  // A town between a leg south and a leg northeast takes its name on the left.
  assert.equal(nameSide([100, 100], [[95, 180], [170, 60]]), 'left');
  // A last town reached from the southwest takes its name on the right.
  assert.equal(nameSide([100, 100], [[30, 140]]), 'right');
  // A lone town, or a leg of no length, keeps the name above.
  assert.equal(nameSide([100, 100], []), 'above');
  assert.equal(nameSide([100, 100], [[100, 100]]), 'above');
  // A last town reached from the north, where the head rests and its route's name lies below,
  // takes its name on the side away from both.
  assert.equal(nameSide([100, 100], [[120, 20]]), 'below');
  assert.equal(nameSide([100, 100], [[120, 20]], true), 'left');
});
