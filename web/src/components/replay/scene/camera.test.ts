/// <reference types="node" />
// Tests for the camera on a narrow screen: it pulls a rig's zoom out by the rig's own pull where
// it has one, else by the chapter's, and frames the rig's narrow center where it has one. Run with Node's own runner, which strips the
// types: node --test web/src/components/replay/scene/camera.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { camAt, openingBearing, stageFit, tiltWeight } from './engine.ts';
import type { Chapter, Rig } from './types.ts';

/** rig returns an overhead rig at zoom z with an optional narrow pull. */
const rig = (z: number, n?: number, nc?: [number, number]): Rig => ({ c: [0, 0], z, p: 0, b: 0, ...(n === undefined ? {} : { n }), ...(nc ? { nc } : {}) });

/** chapter returns a chapter that holds the wide view, then sets the close view at 1000 ms. */
const chapter = (closeN?: number): Chapter => ({
  id: 'c', day: '', title: '', kicker: '', endMs: 2000, sentences: [], pieces: [],
  camera: {
    views: { wide: { top: rig(13), tilt: rig(13) }, close: { top: rig(14, closeN), tilt: rig(14, closeN) } },
    beats: [{ view: 'wide', t: 0 }, { view: 'close', t: 1000 }],
    narrow: 1.4,
  },
} as unknown as Chapter);

const PULL = Math.log2(390 / 900);

test('a narrow screen pulls a rig out by the chapter narrow when the rig has no pull of its own', () => {
  assert.ok(Math.abs(camAt(chapter(), 0, 'top', 390).z - (13 + PULL * 1.4)) < 1e-9);
  assert.ok(Math.abs(camAt(chapter(), 1500, 'top', 390).z - (14 + PULL * 1.4)) < 1e-9);
});

test("a rig's own pull replaces the chapter narrow, and a wide screen is never pulled", () => {
  assert.ok(Math.abs(camAt(chapter(0.4), 1500, 'top', 390).z - (14 + PULL * 0.4)) < 1e-9);
  assert.ok(Math.abs(camAt(chapter(0), 1500, 'top', 390).z - 14) < 1e-9);
  assert.ok(Math.abs(camAt(chapter(0.4), 1500, 'top', 1440).z - 14) < 1e-9);
  assert.ok(Math.abs(camAt(chapter(0.4), 0, 'top', 390).z - (13 + PULL * 1.4)) < 1e-9);
});

test("a narrow screen frames a rig's narrow center, and a wide screen its center", () => {
  const ch = chapter();
  ch.camera.views.wide.top = rig(13, undefined, [-1, 2]);
  assert.deepEqual(camAt(ch, 0, 'top', 390).c, [-1, 2]);
  assert.deepEqual(camAt(ch, 0, 'top', 1440).c, [0, 0]);
  assert.deepEqual(camAt(ch, 1500, 'top', 390).c, [0, 0]);
});

test("a middle screen is pulled out by its rig's middle pull, and a phone and a desk are not", () => {
  const ch = chapter(0.4);
  ch.camera.views.close.top = { ...rig(14, 0.4, [-1, 2]), m: 1 };
  const tests = [
    { name: 'tablet', width: 768, t: 1500, z: 14 + Math.log2(768 / 1120) },
    { name: 'tablet on a rig with no middle pull', width: 768, t: 0, z: 13 },
    { name: 'desk', width: 1120, t: 1500, z: 14 },
    { name: 'wide desk', width: 1440, t: 1500, z: 14 },
    { name: 'phone', width: 390, t: 1500, z: 14 + PULL * 0.4 },
  ];
  for (const { name, width, t, z } of tests) assert.ok(Math.abs(camAt(ch, t, 'top', width).z - z) < 1e-9, name);
  assert.deepEqual(camAt(ch, 1500, 'top', 768).c, [0, 0]);
});

test('a move blends the middle pull', () => {
  const ch = chapter();
  ch.camera.views.close.top = { ...rig(14), m: 1 };
  ch.camera.beats = [{ view: 'wide', t: 0 }, { view: 'close', from: 0, to: 1000 }];
  assert.ok(Math.abs(camAt(ch, 500, 'top', 768).z - (13.5 + Math.log2(768 / 1120) * 0.5)) < 1e-9);
});

test('a tilt whose moves take no time holds from the first frame to the last, and others ease', () => {
  const ch = chapter();
  const tests = [
    { name: 'no time', tilt: { in: [0, 0], out: [2000, 2000] }, want: [[0, 1], [1, 1], [1999, 1], [2000, 1]] },
    { name: 'eased', tilt: { in: [0, 400], out: [1600, 2000] }, want: [[0, 0], [200, 0.5], [400, 1], [1600, 1], [1800, 0.5], [2000, 0]] },
  ];
  for (const { name, tilt, want } of tests) {
    ch.camera.tilt = [tilt] as typeof ch.camera.tilt;
    for (const [t, w] of want) assert.equal(tiltWeight(ch, t, 'story'), w, `${name} at ${t}`);
  }
});

test('stageFit keeps what showed above the caption on a stage that lost its top', () => {
  const tests = [
    { name: 'tablet', stage: 848, lost: 112, cap: 104 },
    { name: 'phone', stage: 622, lost: 112, cap: 104 },
  ];
  for (const { name, stage, lost, cap } of tests) {
    const k = 2 ** stageFit(stage, lost, cap), half = stage / 2, was = (stage + lost) / 2;
    assert.ok(k < 1, name);
    assert.ok(was * k <= half + 1e-9, `${name}: the old top edge is on the stage`);
    assert.ok(Math.abs((was - cap) * k - (half - cap)) < 1e-9, `${name}: the old caption line meets the new one`);
  }
});

test('stageFit leaves a stage that lost nothing alone, and fits the top alone on a very short one', () => {
  assert.equal(stageFit(848, 0, 104), 0);
  assert.equal(stageFit(0, 112, 104), 0);
  assert.ok(Math.abs(2 ** stageFit(168, 112, 104) - 168 / 280) < 1e-9);
});

/** pullBack returns a chapter that pulls back over 2 s, then moves in over 2 s with no rest between. */
const pullBack = (): Chapter => {
  const at = (x: number, z: number) => ({ top: { ...rig(z), c: [x, 0] as [number, number] }, tilt: { ...rig(z), c: [x, 0] as [number, number] } });
  return {
    ...chapter(),
    camera: { views: { a: at(0, 14), mid: at(5, 12), b: at(10, 14) }, beats: [{ view: 'a', t: 0 }, { view: 'mid', from: 1000, to: 3000 }, { view: 'b', from: 3000, to: 5000 }] },
  } as unknown as Chapter;
};

test('a pull back runs through its wide frame without a stop and rests at both ends', () => {
  const ch = pullBack(), x = (t: number) => camAt(ch, t, 'top', 1440).c[0], z = (t: number) => camAt(ch, t, 'top', 1440).z;
  const speed = (t: number) => (x(t + 25) - x(t - 25)) / 50;
  assert.equal(x(1000), 0);
  assert.equal(x(3000), 5);
  assert.equal(x(5000), 10);
  assert.ok(speed(3000) > 0.8 * (10 / 4000), 'the camera keeps its speed at the wide frame');
  assert.ok(speed(1025) < 0.2 * (10 / 4000) && speed(4975) < 0.2 * (10 / 4000), 'it starts and ends at rest');
  for (let t = 1000; t < 5000; t += 50) assert.ok(x(t + 50) >= x(t), `it never turns back at ${t}`);
  assert.equal(z(3000), 12);
  for (let t = 1000; t <= 5000; t += 50) assert.ok(z(t) >= 12 - 1e-9 && z(t) <= 14 + 1e-9, `the zoom never overshoots at ${t}`);
});

test('two moves with a rest between them each ease on their own', () => {
  const ch = pullBack();
  ch.camera.beats = [{ view: 'a', t: 0 }, { view: 'mid', from: 1000, to: 3000 }, { view: 'b', from: 3500, to: 5500 }];
  const x = (t: number) => camAt(ch, t, 'top', 1440).c[0];
  assert.equal(x(3000), 5);
  assert.equal(x(3250), 5);
  assert.ok(x(3050) === 5 && 5 - x(2950) < 0.02, 'it stops at the wide frame');
});

test('a chapter opens on its first view\'s overhead bearing, however its tilted views turn', () => {
  const ch = chapter();
  ch.camera.views.wide = { top: { ...rig(13), b: 210 }, tilt: { ...rig(13), b: -150 } };
  assert.equal(openingBearing(ch), 210);
});
