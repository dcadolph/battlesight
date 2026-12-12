/// <reference types="node" />
// Tests for the camera on a narrow screen: it pulls a rig's zoom out by the rig's own pull where
// it has one, else by the chapter's, and frames the rig's narrow center where it has one. Run with Node's own runner, which strips the
// types: node --test web/src/components/replay/scene/camera.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { camAt } from './engine.ts';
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
