// Tests for a chapter's own frame and ground: each falls back to the scene's, and a chapter frame
// centered on a region keeps the flat frame's drift at its edges small.
// Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/frame.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { frameOf, groundOf, toLatLon, toXY } from './engine.ts';
import type { LatLon, SceneGround } from './types';

const field: SceneGround = { low: 140, high: 185, exaggeration: 1.8, credit: 'field' };
const region: SceneGround = { low: 90, high: 650, exaggeration: 1.8, credit: 'region', scale: 'region' };
const scene = { frame: [39.83, -77.24] as LatLon, ground: field };

test("a chapter takes its own frame and ground, and the scene's when it has none", () => {
  assert.equal(frameOf(scene, { frame: [39.85, -77.45] }).lat0, 39.85);
  assert.equal(frameOf(scene, {}).lat0, 39.83);
  assert.equal(frameOf(scene).lon0, -77.24);
  assert.equal(groundOf(scene, { ground: region }), region);
  assert.equal(groundOf(scene, {}), field);
  assert.equal(groundOf(scene, null), field);
});

test('a town round-trips through the chapter frame exactly', () => {
  const f = frameOf(scene, { frame: [39.85, -77.45] }), p: LatLon = [40.2015, -77.1889];
  const [x, y] = toXY(f, p), back = toLatLon(f, x, y);
  assert.ok(Math.abs(back[0] - p[0]) < 1e-12 && Math.abs(back[1] - p[1]) < 1e-12);
});

test("measured from a frame at the region's middle, a leg in the south is nearer true than from the field's frame", () => {
  // Fredericksburg to Culpeper, about 48 km on the ground at 38.4 degrees north.
  const a: LatLon = [38.3032, -77.4605], b: LatLon = [38.4732, -77.9967];
  const truth = 2 * 6371000 * Math.asin(Math.sqrt(Math.sin(((b[0] - a[0]) * Math.PI) / 360) ** 2 + Math.cos((a[0] * Math.PI) / 180) * Math.cos((b[0] * Math.PI) / 180) * Math.sin(((b[1] - a[1]) * Math.PI) / 360) ** 2));
  const len = (f: ReturnType<typeof frameOf>) => {
    const [ax, ay] = toXY(f, a), [bx, by] = toXY(f, b);
    return Math.hypot(bx - ax, by - ay);
  };
  const fieldErr = Math.abs(len(frameOf(scene)) - truth), regionErr = Math.abs(len(frameOf(scene, { frame: [38.9, -77.6] })) - truth);
  assert.ok(regionErr < fieldErr, `region ${regionErr.toFixed(0)} m, field ${fieldErr.toFixed(0)} m`);
});
