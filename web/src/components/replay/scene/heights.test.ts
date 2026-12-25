// Tests for the height mender: which heights count on a ground, the mended tile address, and how
// a corrupt patch is filled from the good heights around it.

import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';

import { cragBox, cragURL, HEIGHT_SLACK_M, heightRange, mendedURL, mendHeights, MENDED_TILES, ownTile, parseCragURL, parseMendedURL, standAlone } from './heights.ts';

/** tile returns Terrarium RGBA bytes for rows of heights. */
function tile(rows: number[][]): Uint8ClampedArray {
  const px = new Uint8ClampedArray(rows.length * rows[0].length * 4);
  rows.flat().forEach((h, i) => {
    const v = Math.max(0, Math.min(65535.99, h + 32768)), whole = Math.floor(v);
    px.set([whole >> 8, whole & 255, Math.floor((v - whole) * 256), 255], i * 4);
  });
  return px;
}

/** heights decodes Terrarium RGBA bytes back to heights. */
function heights(px: Uint8ClampedArray): number[] {
  const out: number[] = [];
  for (let i = 0; i < px.length; i += 4) out.push(px[i] * 256 + px[i + 1] + px[i + 2] / 256 - 32768);
  return out;
}

test("a height counts within the slack past the ground's low and high", () => {
  const [lo, hi] = heightRange({ low: 140, high: 185 });
  assert.deepEqual([lo, hi], [140 - HEIGHT_SLACK_M, 185 + HEIGHT_SLACK_M]);
  // Big Round Top stands above the field's ramp and still counts, and the format's ends do not.
  for (const h of [239, 90, 0]) assert.ok(h >= lo && h <= hi, `${h}`);
  for (const h of [-32768, 32767, -2900, 3298]) assert.ok(h < lo || h > hi, `${h}`);
});

test('a mended address carries the tile template and the ground, and reads back', () => {
  const url = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
  const m = mendedURL(url, { low: -20, high: 620.5 });
  assert.ok(m.startsWith('mended://'));
  assert.deepEqual(parseMendedURL(m.replace('{z}/{x}/{y}', '12/1161/1555')), {
    url: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/1161/1555.png', low: -20, high: 620.5,
  });
  assert.equal(parseMendedURL(url), null);
  // A ground with a far view's ramp counts the heights of both.
  assert.ok(mendedURL(url, { low: 1130, high: 1330, wide: { low: 125, high: 1455 } }).startsWith('mended://125/1455/'));
  assert.ok(mendedURL(url, { low: 1130, high: 1330, wide: { low: 1200, high: 1300 } }).startsWith('mended://1130/1330/'));
});

test('a tile whose heights all count comes back untouched', () => {
  const px = tile([[150, 151.5], [149, 160]]), before = px.slice();
  assert.equal(mendHeights(px, 2, 2, -900, 1200, 100), 0);
  assert.deepEqual(px, before);
});

test('a corrupt patch takes the good heights around it, from its edge inward', () => {
  const px = tile([
    [150, 150, 150, 150, 150],
    [150, -32768, 32767, -32768, 150],
    [150, 32767, -32768, 32767, 150],
    [150, 150, 150, 150, 150],
  ]);
  assert.equal(mendHeights(px, 5, 4, -900, 1200, 100), 6);
  for (const h of heights(px)) assert.ok(Math.abs(h - 150) < 0.01, `${h}`);
  // On a slope each mended height is the mean of its good neighbors, and the middle lands on the
  // slope's own middle.
  const row = [100, 200, 300, 400, 500];
  const bad = [-32768, 32767, -32768];
  const slope = tile([row, [100, ...bad, 500], [100, 200, 1e5, 400, 500], [100, ...bad, 500], row]);
  assert.equal(mendHeights(slope, 5, 5, -900, 1200, 0), 7);
  const got = heights(slope);
  for (const [i, want] of [[6, 500 / 3], [7, 300], [8, 1300 / 3], [12, 300]]) assert.ok(Math.abs(got[i] - want) < 0.01, `${i}: ${got[i]}`);
});

test('a tile with no good height takes the fill everywhere', () => {
  const px = tile([[-32768, 32767], [32767, -32768]]);
  assert.equal(mendHeights(px, 2, 2, -900, 1200, 100), 4);
  assert.deepEqual(heights(px), [100, 100, 100, 100]);
});

test('a shared tile with a known patch loads from the site, and every other tile does not', () => {
  const shared = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
  assert.equal(ownTile(`${shared}/13/2322/3111.png`), '/heights/13/2322/3111.png');
  assert.equal(ownTile(`${shared}/13/2322/3112.png`), null);
  assert.equal(ownTile('https://example.com/scenes/omaha-1944/heights/13/2322/3111.png'), null);
});

test('every mended tile listed is on the site, and every one on the site is listed', () => {
  const dir = new URL('../../../../public/heights/', import.meta.url);
  const files = readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.png')).map((f) => f.slice(0, -4));
  assert.deepEqual(files.sort(), [...MENDED_TILES].sort());
});

test('a crag stands alone on flat ground at its foot', () => {
  // A tile four pixels wide and one tall at zoom 0, so each pixel is 90 degrees of longitude.
  const px = new Uint8ClampedArray(16), set = (i: number, m: number) => { px[i * 4] = (m + 32768) >> 8; px[i * 4 + 1] = (m + 32768) & 255; px[i * 4 + 3] = 255; };
  [1300, 1200, 1290, 1260].forEach((m, i) => set(i, m));
  standAlone(px, 4, 1, [0, 0, 0], 1235, [-100, -10, 100, 10]);
  const at = (i: number) => px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768;
  // The first and last lie outside the box, and the second below the foot.
  assert.deepEqual([0, 1, 2, 3].map(at), [1235, 1235, 1290, 1235]);
});

test('a crag address carries its foot, its box, and the mended address under it', () => {
  const g = { low: 1130, high: 1330 }, crag = { foot: 1235, line: [[-28.35, 30.65], [-28.354, 30.654], [-28.35, 30.65]] as [number, number][] };
  const url = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/14/9586/9538.png';
  assert.deepEqual(cragBox(crag), [30.65, -28.354, 30.654, -28.35]);
  assert.deepEqual(parseCragURL(cragURL(url, g, crag)), { foot: 1235, box: [30.65, -28.354, 30.654, -28.35], url: mendedURL(url, g) });
  assert.equal(parseCragURL(mendedURL(url, g)), null);
});
