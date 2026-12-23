// Tests for the title card's height: it keeps its usual place over clear ground, moves to the
// nearest clear height when a unit stands there, and clears every unit in both battles' chapters.
// Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/card.test.ts

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { cardAlpha, cardEnd, cardFrames, cardShift, coveredArea, flatProject } from './card.ts';
import { camAt, frameOf, stageFit } from './engine.ts';
import type { CamMode } from './engine.ts';
import type { Chapter, Rig, Scene } from './types.ts';

type Pt = [number, number];
type Box = [number, number, number, number];

/** rect returns a rectangle's corners. */
const rect = (x0: number, y0: number, x1: number, y1: number): Pt[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const card: Box = [100, 200, 300, 260];

test('the flat projection centers its view, turns with its bearing, and shrinks what lies far off', () => {
  const rig = (b: number, p: number): Rig => ({ c: [-77.23, 39.82], z: 14, b, p });
  const at = (r: Rig, lon: number, lat: number) => flatProject(r, 800, 600)(lon, lat).map((v) => Math.round(v * 100) / 100);
  assert.deepEqual(at(rig(30, 50), -77.23, 39.82), [400, 300]);
  const [nx, ny] = at(rig(0, 0), -77.23, 39.83), [ex, ey] = at(rig(90, 0), -77.23, 39.83);
  assert.ok(nx === 400 && ny < 300, 'north is up at bearing 0');
  assert.ok(ex < 400 && Math.abs(ey - 300) < 0.01, 'north is left at bearing 90');
  const far = 300 - at(rig(0, 60), -77.23, 39.822)[1], close = at(rig(0, 60), -77.23, 39.818)[1] - 300;
  assert.ok(far > 0 && close > far);
});

test('the covered area is the part of a polygon inside the box', () => {
  assert.equal(coveredArea(rect(0, 0, 50, 50), card), 0);
  assert.equal(coveredArea(rect(90, 190, 110, 210), card), 100);
  assert.equal(coveredArea(rect(0, 0, 400, 400), card), 200 * 60);
  assert.equal(coveredArea([[100, 200], [120, 200], [100, 220]], card), 200);
});

test('the card keeps its usual height with no unit under it', () => {
  assert.equal(cardShift(card, 20, 700, []), 0);
  assert.equal(cardShift(card, 20, 700, [[rect(100, 400, 300, 420)]]), 0);
  // A unit level with the card but off to its side never moves it.
  assert.equal(cardShift(card, 20, 700, [[rect(320, 200, 400, 260)]]), 0);
});

test('the card moves to the nearest height clear of every unit in every frame', () => {
  const clear = (dy: number, frames: Pt[][][]) => frames.every((rings) => rings.every((r) => coveredArea(r, [card[0], card[1] + dy, card[2], card[3] + dy]) === 0));
  const low = [[rect(150, 250, 200, 270)]], high = [[rect(150, 190, 200, 210)]];
  assert.ok(cardShift(card, 20, 700, low) < 0, 'a unit at its foot sends it up');
  assert.ok(cardShift(card, 20, 700, high) > 0, 'a unit at its top sends it down');
  // The unit walks up under the card, so the height must clear the last frame too.
  const walks = [[rect(150, 280, 200, 300)], [rect(150, 240, 200, 260)], [rect(150, 150, 200, 170)]];
  assert.ok(clear(cardShift(card, 20, 700, walks), walks));
});

test('the card keeps the widest room the shot allows', () => {
  const gap = (dy: number, top: number, foot: number) => Math.min(card[1] + dy - top, foot - (card[3] + dy));
  // Units above and below leave 100 px for a card 60 px tall: 16 px either side fits.
  const roomy = [[rect(150, 100, 200, 180), rect(150, 280, 200, 300)]];
  assert.ok(gap(cardShift(card, 20, 270, roomy), 180, 280) >= 16);
  // With 80 px between them only 8 px either side fits, and the card still takes it.
  const tight = [[rect(150, 100, 200, 190), rect(150, 270, 200, 300)]];
  assert.ok(gap(cardShift(card, 195, 265, tight), 190, 270) >= 8);
});

test('the card stays between the chrome and the caption, and covers the least when no height is clear', () => {
  const wall = [[rect(150, 0, 160, 255)]];
  assert.ok(cardShift(card, 20, 700, wall) > 0);
  // With no room below, every height lies on the wall, and the lowest covers the least of it.
  const dy = cardShift(card, 180, 290, wall);
  assert.ok(card[1] + dy >= 180 && card[3] + dy <= 290);
  assert.equal(dy, 30);
});

test('the card shows until its first camera move ends the fade', () => {
  const ch = { camera: { views: {}, beats: [{ view: 'a', t: 0 }, { view: 'b', from: 2000, to: 4000 }] } } as unknown as Chapter;
  assert.equal(cardEnd(ch), 2600);
  assert.equal(cardAlpha(ch, 1999), 1);
  assert.equal(cardAlpha(ch, 2300), 0.5);
  assert.equal(cardAlpha(ch, 2600), 0);
  assert.equal(cardEnd({ camera: { views: {}, beats: [] } } as unknown as Chapter), 0);
});

// Each size is the stage's, below the top bar and the strip, with the height those took.
const SIZES: [string, number, number, number][] = [['phone', 390, 690, 154], ['tablet', 768, 880, 144], ['desk', 1080, 780, 0]];
for (const battle of ['gettysburg-1863', 'omaha-1944']) {
  const scene = JSON.parse(readFileSync(new URL(`../../../../../data/scenes/${battle}/scene.json`, import.meta.url), 'utf8')) as Scene;
  test(`a title card finds a height clear of every unit in ${battle}`, () => {
    for (const ch of scene.chapters) {
      for (const [size, W, H, lost] of SIZES) {
        for (const mode of ['story', 'top', 'tilt'] as CamMode[]) {
          const view = (t: number): Rig => { const v = camAt(ch, t, mode, W); return { ...v, z: v.z + stageFit(H, lost, 104) }; };
          const frames = cardFrames(ch, frameOf(scene, ch), view, W, H, W < 520);
          const half = Math.min(W / 2 - 14, 260) + 10, box: Box = [W / 2 - half, H * 0.24 - 50, W / 2 + half, H * 0.24 + 44];
          const dy = cardShift(box, 40, H - 110, frames);
          const worst = Math.max(...frames.map((rings) => rings.reduce((s, r) => s + coveredArea(r, [box[0], box[1] + dy, box[2], box[3] + dy]), 0)));
          assert.equal(worst, 0, `${ch.id} at ${size} in ${mode} covers ${worst.toFixed(0)} px², moved ${dy}`);
        }
      }
    }
  });
}
