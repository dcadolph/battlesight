/// <reference types="node" />
// Tests for the leader line geometry. Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/leads.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { GLIDE_MS, inFrame, inPoly, labelTries, LEAD_GAP, LEAD_RINGS, leadLine, leadSpots, segHitsBox, segHitsPoly, segsCross, shownShift, takeSpot, wholeNames } from './leads.ts';
import type { Box, LabelTry, NameSpot, Pt } from './leads.ts';

test('leadSpots tries the near ring first, below before above, aligned away from the piece', () => {
  const s = leadSpots(10);
  assert.equal(s.length, 8 * LEAD_RINGS.length);
  assert.deepEqual(s[0], [0, 10 + LEAD_RINGS[0], 0]);
  assert.deepEqual(s[1], [0, -(10 + LEAD_RINGS[0]), 0]);
  assert.deepEqual(s[2], [10 + LEAD_RINGS[0], 0, 1]);
  assert.deepEqual(s[3], [-(10 + LEAD_RINGS[0]), 0, -1]);
  assert.ok(s.slice(8).every(([x, y]) => Math.round(Math.hypot(x, y)) === 10 + LEAD_RINGS[1]));
});

test('leadLine runs from the piece edge to the label edge, leaving a gap at each end', () => {
  const box: Box = [40, -5, 90, 5];
  const l = leadLine([0, 0], box, 10);
  assert.ok(l);
  assert.deepEqual(l[0], [10 + LEAD_GAP, 0]);
  assert.deepEqual(l[1], [40 - LEAD_GAP, 0]);
  // A label right at the piece's edge gets no line.
  assert.equal(leadLine([0, 0], [14, -5, 60, 5], 10), null);
  // A label below aims at its top edge, at the nearest point.
  const d = leadLine([0, 0], [-20, 50, 20, 60], 10)!;
  assert.deepEqual(d[1], [0, 50 - LEAD_GAP]);
});

test('segsCross finds crossings and touches, and not near misses', () => {
  const cases: [Pt, Pt, Pt, Pt, boolean][] = [
    [[0, 0], [10, 10], [0, 10], [10, 0], true],
    [[0, 0], [10, 0], [5, 0], [5, 5], true],
    [[0, 0], [10, 0], [0, 1], [10, 1], false],
    [[0, 0], [4, 4], [5, 5], [9, 9], false],
    [[0, 0], [5, 5], [5, 5], [9, 0], true],
  ];
  for (const [a, b, c, d, want] of cases) assert.equal(segsCross(a, b, c, d), want, JSON.stringify([a, b, c, d]));
});

test('segHitsBox and segHitsPoly see a line through, into, or past a shape', () => {
  const box: Box = [10, 10, 20, 20];
  assert.equal(segHitsBox([0, 15], [30, 15], box), true);
  assert.equal(segHitsBox([15, 15], [40, 40], box), true);
  assert.equal(segHitsBox([0, 0], [30, 5], box), false);
  const sq: Pt[] = [[10, 10], [20, 10], [20, 20], [10, 20]];
  assert.equal(inPoly([15, 15], sq), true);
  assert.equal(inPoly([25, 15], sq), false);
  assert.equal(segHitsPoly([0, 15], [30, 15], sq), true);
  assert.equal(segHitsPoly([0, 0], [30, 5], sq), false);
  assert.equal(segHitsPoly([12, 12], [18, 18], sq), true);
});

test('labelTries keeps a unit off its own body first, and a free label tries one line each way', () => {
  const on = (dys: number[], strict: boolean): LabelTry[] => dys.map((dy) => ({ dy, strict }));
  const cases: [string, number[], boolean, LabelTry[]][] = [
    ['a free label', [], false, on([0, -10, 10], false)],
    ['a free label with an alternative', [30], false, on([0, -10, 10, 30, 20, 40], false)],
    ['a unit, off its body before on it', [], true, [...on([0, -10, 10, -20, 20], true), ...on([0, -10, 10, -20, 20], false)]],
  ];
  for (const [name, alts, owned, want] of cases) assert.deepEqual(labelTries(alts, 10, owned), want, name);
});

test('wholeNames shows a name in lines whole or not at all, and leaves other labels alone', () => {
  const got = wholeNames([{ ok: true, group: 'a' }, { ok: false, group: 'a' }, { ok: true, group: 'b' }, { ok: true }, { ok: false }]);
  assert.deepEqual(got, [false, false, true, true, false]);
});

test('a name follows the spot it holds, and slides to a new one from where it shows', () => {
  const s: NameSpot = { dx: 0, dy: 20, at: 0, gx: 0, gy: 0 };
  takeSpot(s, 3, 22, 1000, true);
  assert.deepEqual(shownShift(s, 1000), [3, 22]);
  takeSpot(s, 3, -40, 2000, true);
  assert.deepEqual(shownShift(s, 2000), [3, 22]);
  const [, half] = shownShift(s, 2000 + GLIDE_MS / 2);
  assert.ok(half < 22 && half > -40);
  assert.deepEqual(shownShift(s, 2000 + GLIDE_MS), [3, -40]);
});

test('a name that was not showing takes a new spot at once', () => {
  const s: NameSpot = { dx: 0, dy: 20, at: 0, gx: 0, gy: 0 };
  takeSpot(s, 0, -40, 2000, false);
  assert.deepEqual(shownShift(s, 2000), [0, -40]);
});

test('a point is in the frame only on the stage and under no chrome', () => {
  const chrome: Box[] = [[0, 0, 390, 60]];
  assert.ok(inFrame([200, 300], 390, 615, chrome));
  assert.ok(!inFrame([200, 30], 390, 615, chrome));
  assert.ok(!inFrame([-1, 300], 390, 615, chrome));
  assert.ok(!inFrame([391, 300], 390, 615, chrome));
});
