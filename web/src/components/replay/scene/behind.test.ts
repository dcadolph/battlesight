/// <reference types="node" />
// Tests for what stands behind the camera: a point there goes far below the frame, never over it,
// and a line is cut where it passes behind. Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/behind.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cutLine, DEEP, inView, toScreen } from './behind.ts';

type Pt = [number, number];

const W = 1440, H = 836, FOCAL = 1.5 * H, UP = 300;

/** LEVEL is a pixel matrix for a camera UP units over the origin that looks level along y. */
const LEVEL = [FOCAL, 0, 0, 0, W / 2, H / 2, 0, 1, 0, -FOCAL, 0, 0, 0, FOCAL * UP, 0, 0];
/** ground projects a point on flat ground through LEVEL. */
const ground = ([x, y]: Pt): Pt => toScreen(LEVEL, x, y, 0, W, H);

test('a point in front of the camera projects as the map projects it', () => {
  const [x, y] = ground([100, 1000]);
  assert.ok(Math.abs(x - (W / 2 + FOCAL * 0.1)) < 1e-9);
  assert.ok(Math.abs(y - (H / 2 + FOCAL * 0.3)) < 1e-9);
  assert.ok(inView([x, y], H));
});

test('a point behind the camera is out of view, far below the frame and on its own side', () => {
  const tests: { name: string; at: Pt; side: number }[] = [
    { name: 'behind on the right', at: [200, -500], side: 1 },
    { name: 'behind on the left', at: [-200, -500], side: -1 },
    { name: 'at the camera', at: [50, 0], side: 1 },
  ];
  for (const { name, at, side } of tests) {
    const p = ground(at);
    assert.ok(!inView(p, H), name);
    assert.ok(p[1] >= DEEP * H, name);
    assert.equal(Math.sign(p[0] - W / 2), side, name);
  }
});

test('ground behind that stands higher than the camera is still out of view', () => {
  assert.ok(!inView(toScreen(LEVEL, 0, -500, UP * 3, W, H), H));
});

test('a line is cut where it passes behind, and what is left keeps its true direction', () => {
  const a: Pt = [-300, 2000], b: Pt = [100, -2000], runs = cutLine([a, b], ground, H);
  assert.equal(runs.length, 1);
  assert.deepEqual(runs[0][0], ground(a));
  const end = runs[0][1], mid = ground([(a[0] * 3 + b[0]) / 4, (a[1] * 3 + b[1]) / 4]);
  assert.ok(inView(end, H) && end[1] > H, 'the cut end is out of the frame but in front');
  const turn = (end[0] - runs[0][0][0]) * (mid[1] - runs[0][0][1]) - (end[1] - runs[0][0][1]) * (mid[0] - runs[0][0][0]);
  assert.ok(Math.abs(turn) / Math.hypot(end[0] - runs[0][0][0], end[1] - runs[0][0][1]) < 1e-6, 'the cut line lies on the whole one');
});

test('a line that dips behind and comes back is two runs, and one wholly behind is none', () => {
  assert.equal(cutLine([[-500, 900], [0, -900], [500, 900]], ground, H).length, 2);
  assert.deepEqual(cutLine([[-500, -900], [500, -900]], ground, H), []);
});

test('a line in front is left as it is', () => {
  const pts: Pt[] = [[-500, 900], [0, 700], [500, 900]];
  assert.deepEqual(cutLine(pts, ground, H), [pts.map(ground)]);
});

test('a closed outline stays one ring when part of it is behind', () => {
  const rings = cutLine([[-100, 900], [100, 900], [100, -900], [-100, -900]], ground, H, true);
  assert.equal(rings.length, 1);
  assert.equal(rings[0].length, 4);
  assert.ok(rings[0].every((p) => inView(p, H)));
  assert.deepEqual(cutLine([[-100, -900], [100, -900], [0, -800]], ground, H, true), []);
});
