// Tests for march routes: where the head is between dated towns, the path drawn behind it, and
// the note a chapter with a route carries, which side of its dot a town name takes, and that a
// town several routes meet, or one a column comes back to, is named once.
// Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/route.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cameFrom, inWindows, NOTE_BARE, NOTE_DRAWN_BY_US, nameSide, ownsName, routeAt, routeNote, routeShown, routeTowns, sideOrder, townVisits } from './route.ts';
import type { MarchRoute } from './types';

const route: MarchRoute = {
  id: 'r', name: 'Column', side: 'c',
  towns: [
    { name: 'A', at: [39.6, -77.8], t: 1000, row: 'a' },
    { name: 'B', at: [39.9, -77.6], t: 5000, row: 'b' },
    { name: 'C', at: [40.2, -77.2], t: 9000, row: 'c' },
  ],
};

/** way returns the point a route's head points away from at t. */
function way(r: MarchRoute, t: number) {
  const at = routeAt(r, t);
  return at.head && cameFrom(at.path, at.head, 0);
}

test('before its first town a route draws nothing', () => {
  assert.deepEqual(routeAt(route, 500), { reached: 0, head: null, path: [] });
});

test('at its first town the head stands there with no way to point yet', () => {
  assert.deepEqual(routeAt(route, 1000), { reached: 1, head: [39.6, -77.8], path: [[39.6, -77.8]] });
});

test('between two towns the head moves evenly in time along the straight leg', () => {
  const at = routeAt(route, 3000);
  assert.equal(at.reached, 1);
  assert.ok(at.head);
  assert.ok(Math.abs(at.head[0] - 39.75) < 1e-9 && Math.abs(at.head[1] + 77.7) < 1e-9);
  assert.deepEqual(at.path, [[39.6, -77.8], at.head]);
  assert.deepEqual(way(route, 3000), [39.6, -77.8]);
});

test('a reached town stays a corner of the path, and the head points from the last town', () => {
  const at = routeAt(route, 7000);
  assert.equal(at.reached, 2);
  assert.deepEqual(at.path.slice(0, 2), [[39.6, -77.8], [39.9, -77.6]]);
  assert.deepEqual(way(route, 7000), [39.9, -77.6]);
});

test('after its last town the head holds there, pointing along the last leg', () => {
  assert.deepEqual(routeAt(route, 20000), { reached: 3, head: [40.2, -77.2], path: route.towns.map((w) => w.at) });
  assert.deepEqual(way(route, 20000), [39.9, -77.6]);
});

test('a chapter with a route says its path between towns is drawn by us, and one without says nothing', () => {
  for (const t of [0, 5000, 20000]) assert.equal(routeNote([route], t), NOTE_DRAWN_BY_US);
  assert.equal(NOTE_DRAWN_BY_US, 'Route between towns drawn by us.');
  assert.equal(routeNote([], 0), null);
  assert.equal(routeNote(undefined, 0), null);
});

test('a bare route names no towns, and says it is ours only while it shows', () => {
  const bare: MarchRoute = { ...route, id: 'bare', bare: true, alpha: [[10000, 1], [11000, 0]] };
  assert.deepEqual(routeTowns([bare]), []);
  assert.deepEqual(routeTowns([bare, route]).map((w) => [w.name, w.stops[0][0]]), [['A', 1], ['B', 1], ['C', 1]]);
  assert.deepEqual([500, 1000, 10500, 11000].map((t) => routeShown(bare, t)), [false, true, true, false]);
  assert.deepEqual([500, 1000, 10500, 11000].map((t) => routeNote([bare], t)), [null, NOTE_BARE, NOTE_BARE, null]);
  assert.equal(NOTE_BARE, 'Route drawn by us.');
  assert.equal(routeNote([bare, route], 500), NOTE_DRAWN_BY_US);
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

/** held is a route whose column holds at B, listed twice, before its last leg to C. */
const held: MarchRoute = {
  id: 'h', name: 'Column', side: 'c',
  towns: [
    { name: 'A', at: [39.6, -77.8], t: 1000, row: 'a' },
    { name: 'B', at: [39.9, -77.6], t: 5000, row: 'b' },
    { name: 'B', at: [39.9, -77.6], t: 7000, row: 'b2' },
    { name: 'C', at: [40.2, -77.2], t: 9000, row: 'c' },
  ],
};

test('a column holding at a town keeps pointing the way it came', () => {
  // Resting on the first visit, holding between the two, and resting on the second, the head
  // stays at B and points from A.
  for (const t of [5000, 6000, 7000]) assert.deepEqual(way(held, t), [39.6, -77.8]);
  assert.deepEqual(routeAt(held, 6000).head, [39.9, -77.6]);
  // On the last leg it points from B again, and at the end from B.
  assert.deepEqual(way(held, 8000), [39.9, -77.6]);
  assert.deepEqual(way(held, 9000), [39.9, -77.6]);
});

test('a head only just off a town still points the way it came', () => {
  assert.deepEqual(cameFrom([[0, 0], [10, 0], [10.3, 0.3]], [10.3, 0.3], 0.5), [0, 0]);
  assert.deepEqual(cameFrom([[0, 0], [10, 0], [11, 1]], [11, 1], 0.5), [10, 0]);
  assert.equal(cameFrom([[0, 0], [0.2, 0]], [0.2, 0], 0.5), null);
});

test('a town listed twice is one visit group, so the stage names it once', () => {
  assert.deepEqual(townVisits(held), [[0], [1, 2], [3]]);
  assert.deepEqual(townVisits(route), [[0], [1], [2]]);
  // The same name at another point is another town.
  const twin: MarchRoute = { ...held, towns: [held.towns[0], { ...held.towns[1], at: [39.95, -77.6] }, held.towns[2]] };
  assert.deepEqual(townVisits(twin), [[0], [1], [2]]);
});

test("a town's priority windows gather from every visit, and hold from their start to their end", () => {
  const first: MarchRoute = { ...route, towns: [route.towns[0], { ...route.towns[1], priority: [[6000, 8000]] }, route.towns[2]] };
  const towns = routeTowns([first]);
  assert.deepEqual(towns.map((w) => w.priority), [[], [[6000, 8000]], []]);
  assert.equal(inWindows(towns[1].priority, 5999), false);
  assert.equal(inWindows(towns[1].priority, 6000), true);
  assert.equal(inWindows(towns[1].priority, 8000), true);
  assert.equal(inWindows(towns[1].priority, 8001), false);
  assert.equal(inWindows(undefined, 7000), false);
});

test('a town several routes meet, or one a column holds at, is named once with every leg', () => {
  const other: MarchRoute = {
    id: 'o', name: 'Other', side: 'c',
    towns: [
      { name: 'D', at: [39.5, -78.0], t: 0, row: 'd' },
      { name: 'B', at: [39.9, -77.6], t: 2000, row: 'b2' },
      { name: 'B', at: [39.9, -77.6], t: 4000, row: 'b3' },
      { name: 'E', at: [40.1, -77.9], t: 6000, row: 'e' },
    ],
  };
  const towns = routeTowns([route, other]);
  assert.deepEqual(towns.map((w) => w.name), ['A', 'B', 'C', 'D', 'E']);
  const b = towns[1];
  assert.deepEqual(b.stops, [[0, 1], [1, 1], [1, 2]]);
  assert.deepEqual(b.legs, [[39.6, -77.8], [40.2, -77.2], [39.5, -78.0], [40.1, -77.9]]);
  // A town of the same name at another point is another town.
  const moved: MarchRoute = { ...other, towns: [{ name: 'A', at: [39.7, -77.8], t: 0, row: 'x' }] };
  assert.equal(routeTowns([route, moved]).filter((w) => w.name === 'A').length, 2);
  assert.deepEqual(routeTowns([]), []);
});

test('a town one column comes back to and another passes through is one name, and the held head points the way it came', () => {
  // back leaves B for D and returns to B, so B is two visits on one route, and held also meets B.
  const back: MarchRoute = {
    id: 'k', name: 'Back', side: 'u',
    towns: [
      { name: 'B', at: [39.9, -77.6], t: 0, row: 'k0' },
      { name: 'D', at: [39.5, -78.0], t: 2000, row: 'k1' },
      { name: 'B', at: [39.9, -77.6], t: 4000, row: 'k2' },
    ],
  };
  assert.deepEqual(townVisits(back), [[0, 2], [1]]);
  const towns = routeTowns([held, back]);
  assert.deepEqual(towns.map((w) => w.name), ['A', 'B', 'C', 'D']);
  const b = towns[1];
  assert.deepEqual(b.stops, [[0, 1], [0, 2], [1, 0], [1, 2]]);
  // Every leg through B once, and never B itself.
  assert.deepEqual(b.legs, [[39.6, -77.8], [40.2, -77.2], [39.5, -78.0]]);
  // The head resting on the second visit of held, and on the return to B, points from the last
  // town that is not B.
  assert.deepEqual(way(held, 7000), [39.6, -77.8]);
  assert.deepEqual(way(back, 5000), [39.5, -78.0]);
  assert.equal(routeAt(back, 5000).reached, 3);
});

test('a town name tries the opposite side, then above, then below, then any side left', () => {
  assert.deepEqual(sideOrder('right'), ['right', 'left', 'above', 'below']);
  assert.deepEqual(sideOrder('left'), ['left', 'right', 'above', 'below']);
  assert.deepEqual(sideOrder('above'), ['above', 'below', 'right', 'left']);
  assert.deepEqual(sideOrder('below'), ['below', 'above', 'right', 'left']);
});

test('a town name keeps off its own dot and never stands nearer another town', () => {
  const own: [number, number] = [100, 100];
  assert.equal(ownsName([60, 78, 140, 93], own, []), true);
  // One line down from above lands the name on its own dot.
  assert.equal(ownsName([60, 93, 140, 108], own, []), false);
  // Right of its dot, but over the next town's, or as near to it.
  assert.equal(ownsName([107, 92, 187, 108], own, [[150, 104]]), false);
  assert.equal(ownsName([107, 92, 187, 108], own, [[194, 100]]), false);
  assert.equal(ownsName([107, 92, 187, 108], own, [[198, 100]]), true);
});
