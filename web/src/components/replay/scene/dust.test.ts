/// <reference types="node" />
// Tests for dust: when it rises, how it goes over the ground, and how much it may cover.
// Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/dust.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BODY_ALPHA, hazeOf, OPEN_ALPHA, patchesAt } from './dust.ts';
import type { DustRun, Patch } from './dust.ts';

const RUN: DustRun = { line: [[-700, 0], [0, 40], [700, 0]], drift: [0, 900], from: 10000, ms: 40000, end: 60000 };

/** seen returns how much dust a set of patches holds. */
const seen = (q: Patch[]) => q.reduce((a, p) => a + p.thick, 0);

test('dust rises along its line and opens the ground ahead of it in turn', () => {
  assert.deepEqual([patchesAt(RUN, 9999).length, patchesAt(RUN, 50001).length], [0, 0]);
  assert.equal(seen(patchesAt(RUN, 10000)), 0);
  const reach = (t: number) => Math.max(...patchesAt(RUN, t).filter((p) => p.thick > 0.05).map((p) => p.y));
  assert.ok(reach(10800) < 400, `it stands ${reach(10800)} m on after 0.8 s`);
  assert.ok(reach(10800) < reach(11600) && reach(11600) < reach(12600));
  assert.ok(reach(13000) > 600);
});

test('dust settles before its end, and not at the chapter\'s end', () => {
  assert.ok(seen(patchesAt(RUN, 49900)) < 0.05 && seen(patchesAt(RUN, 45000)) > 4);
  const on = { ...RUN, ms: 50000 };
  assert.ok(seen(patchesAt(on, 60000)) > 4);
});

test('dust up from the first frame lies over all its ground at once', () => {
  const p = patchesAt({ ...RUN, from: 0 }, 0).filter((q) => q.thick > 0.05).map((q) => q.y);
  assert.ok(Math.min(...p) < 250 && Math.max(...p) > 600);
});

test('patches drift slowly and none comes or goes at once', () => {
  let was = patchesAt(RUN, 10000);
  for (let t = 10100; t <= 50000; t += 100) {
    const now = patchesAt(RUN, t);
    now.forEach((p, i) => {
      assert.ok(Math.abs(p.thick - was[i].thick) < 0.09, `patch ${i} changes by ${p.thick - was[i].thick} at ${t}`);
      if (p.thick > 0.02 && was[i].thick > 0.02) assert.ok(Math.hypot(p.x - was[i].x, p.y - was[i].y) < 2, `patch ${i} jumps at ${t}`);
    });
    was = now;
  }
});

test('no pile of patches covers more than its share', () => {
  const spots = Array.from({ length: 200 }, (_, i) => ({ at: [60 + i % 7, 60] as [number, number], wide: [50, 0] as [number, number], long: [0, 70] as [number, number], thick: 1 }));
  const haze = hazeOf(spots, 12, 12, 12);
  assert.ok(Math.max(...haze) <= 1 && Math.max(...haze) > 0.99);
  assert.equal(haze[0], 0);
  assert.ok(OPEN_ALPHA <= 0.35 && BODY_ALPHA <= 0.1);
});
