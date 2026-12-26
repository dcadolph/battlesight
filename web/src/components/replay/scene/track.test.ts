// Tests for a dirt track's outline and a fence's posts.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { linePart, postsAlong, trackRing } from './track.ts';

type Pt = [number, number];
const line: Pt[] = [[0, 0], [200, 0], [200, 150]];
/** off is how far a point stands from the line. */
const off = ([x, y]: Pt) => Math.min(...line.slice(1).map(([bx, by], i) => {
  const [ax, ay] = line[i], dx = bx - ax, dy = by - ay, u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - ax - u * dx, y - ay - u * dy);
}));

test('a track not begun has no outline', () => {
  assert.deepEqual(trackRing(line, 0, 5), []);
  assert.deepEqual(trackRing([[0, 0]], 1, 5), []);
});

test('a track grows along its line to its end and no farther', () => {
  const half = trackRing(line, 0.5, 5), whole = trackRing(line, 1, 5);
  assert.ok(half.every(([x, y]) => x <= 175.01 && Math.abs(y) < 8));
  assert.ok(Math.abs(Math.max(...whole.map((p) => p[1])) - 150) < 0.01);
  assert.deepEqual(trackRing(line, 1.4, 5), whole);
});

test('its edges are uneven, stay near the half width, and hold still as it grows', () => {
  const some = trackRing(line, 0.5, 5), whole = trackRing(line, 1, 5), body = whole.map(off).filter((d) => d > 2.9);
  assert.ok(Math.max(...whole.map(off)) <= 7.01);
  assert.ok(Math.max(...body) - Math.min(...body) > 1);
  // The points well behind the end being cut do not move.
  for (let k = 0; k < 9; k++) assert.deepEqual(some[k], whole[k]);
});

test('linePart gives nothing before it begins, a part that ends on the line, and the whole at 1', () => {
  const line: [number, number][] = [[0, 0], [100, 0], [100, 100]];
  assert.deepEqual(linePart(line, 0), []);
  assert.deepEqual(linePart(line, 0.25), [[0, 0], [50, 0]]);
  assert.deepEqual(linePart(line, 0.75), [[0, 0], [100, 0], [100, 50]]);
  assert.deepEqual(linePart(line, 1), line);
});

test('posts stand a gap apart along the line, centered on it, and never off it', () => {
  assert.deepEqual(postsAlong([[0, 0], [100, 0]], 30), [[5, 0], [35, 0], [65, 0], [95, 0]]);
  const posts = postsAlong(line, 30);
  assert.equal(posts.length, 12);
  assert.ok(posts.every((p) => off(p) < 1e-9));
  assert.deepEqual(postsAlong([[0, 0], [20, 0]], 30), [[10, 0]]);
});

test('a line of one point or no length has no posts', () => {
  assert.deepEqual(postsAlong([[0, 0]], 30), []);
  assert.deepEqual(postsAlong([[5, 5], [5, 5]], 30), []);
});
