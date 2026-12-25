// Tests for the height mender: which heights count on a ground, the mended tile address, and how
// a corrupt patch is filled from the good heights around it.

import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import { cragBox, cragURL, HEIGHT_SLACK_M, heightRange, holds, mendedURL, mendHeights, MENDED_TILES, ownFolder, ownTile, parseCragURL, parseMendedURL, SKIRT_M, standAlone } from './heights.ts';
import type { TileBoxes } from './heights.ts';
import type { Crag } from './types';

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

test("a battle's own tile names its folder, and a shared or a mended one does not", () => {
  assert.equal(ownFolder('https://example.com/scenes/omaha-1944/heights/13/2322/3111.png'), 'https://example.com/scenes/omaha-1944/heights');
  assert.equal(ownFolder('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/13/2322/3111.png'), null);
  assert.equal(ownFolder('/heights/13/2322/3111.png'), null);
});

test('a folder holds the tiles inside its boxes and no other', () => {
  const boxes: TileBoxes = { 9: [277, 190, 280, 192] };
  for (const at of [[9, 277, 190], [9, 280, 192], [9, 278, 191]] as const) assert.ok(holds(boxes, [...at]), `${at}`);
  for (const at of [[9, 276, 190], [9, 281, 191], [9, 278, 189], [9, 278, 193], [10, 278, 191]] as const) assert.ok(!holds(boxes, [...at]), `${at}`);
});

test("every battle's own height tiles are the ones its folder lists", () => {
  const scenes = new URL('../../../../public/scenes/', import.meta.url);
  const dirs = readdirSync(scenes).map((b) => new URL(`${b}/heights/`, scenes)).filter((d) => existsSync(d));
  assert.ok(dirs.length >= 2);
  for (const dir of dirs) {
    const boxes = JSON.parse(readFileSync(new URL('tiles.json', dir), 'utf8')) as TileBoxes;
    const listed = Object.entries(boxes).flatMap(([z, [west, north, east, south]]) => {
      const out: string[] = [];
      for (let x = west; x <= east; x++) for (let y = north; y <= south; y++) out.push(`${z}/${x}/${y}`);
      return out;
    });
    const files = readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.png')).map((f) => f.slice(0, -4));
    assert.deepEqual(files.sort(), listed.sort(), dir.pathname);
  }
});

test('a crag stands alone on flat ground at its foot', () => {
  // A tile four pixels wide and one tall at zoom 0, so each pixel is 90 degrees of longitude.
  const px = new Uint8ClampedArray(16), set = (i: number, m: number) => { px[i * 4] = (m + 32768) >> 8; px[i * 4 + 1] = (m + 32768) & 255; px[i * 4 + 3] = 255; };
  [1300, 1200, 1290, 1260].forEach((m, i) => set(i, m));
  standAlone(px, 4, 1, [0, 0, 0], { foot: 1235, line: [[-10, -100], [-10, 100], [10, 100], [10, -100], [-10, -100]], crest: [[-5, 0], [5, 0]] });
  const at = (i: number) => px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768;
  // The first and last lie outside the box, and the second below the foot. The third stands on the skirt
  // and keeps its rise but for what its slope takes to come in from nothing.
  assert.deepEqual([0, 1, 3].map(at), [1235, 1235, 1235]);
  assert.ok(at(2) > 1235 + SKIRT_M + 38 && at(2) <= 1235 + SKIRT_M + 47, `${at(2)}`);
});

test("a crag's shade comes in from flat ground with no step, and its crest stands highest", () => {
  // A tile at zoom 15 over a hill 200 m across that rises 60 m from its foot to a round top.
  const z = 15, n = 2 ** z, x = 19174, y = 19070, w = 256, m = 111320;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / n))) * 180) / Math.PI, lon = ((x + 0.5) / n) * 360 - 180, wide = m * Math.cos((lat * Math.PI) / 180);
  const ring = Array.from({ length: 33 }, (_, i): [number, number] => [lat + (100 / m) * Math.sin((i * Math.PI) / 16), lon + (100 / wide) * Math.cos((i * Math.PI) / 16)]);
  const c = { foot: 1235, line: ring, crest: [[lat - 40 / m, lon], [lat + 40 / m, lon]] as [number, number][] };
  const step = (360 / n / w) * wide, px = new Uint8ClampedArray(w * w * 4);
  for (let i = 0; i < w * w; i++) {
    const off = Math.hypot((i % w) + 0.5 - w / 2, Math.floor(i / w) + 0.5 - w / 2) * step, v = 1235 + 60 * (1 - (off / 100) ** 2) + 32768;
    px.set([v >> 8, v & 255, (v % 1) * 256, 255], i * 4);
  }
  standAlone(px, w, w, [z, x, y], c);
  const row = Array.from({ length: w }, (_, i) => { const k = ((w / 2) * w + i) * 4; return px[k] * 256 + px[k + 1] + px[k + 2] / 256 - 32768 - 1235; });
  assert.equal(row[0], 0);
  assert.ok(Math.abs(row.indexOf(Math.max(...row)) - w / 2) <= 1);
  // The skirt is all but level, and the slope starts at less than half its own steepness, 5 m a pixel.
  const foot = Math.round(w / 2 - 100 / step), climb = (i: number) => row[i] - row[i - 1];
  for (let i = 1; i < foot; i++) assert.ok(Math.abs(climb(i)) < 0.15, `${i}: ${climb(i)}`);
  assert.ok(climb(foot + 1) < 2.5, `${climb(foot + 1)}`);
});

test('a crag address carries its foot, its line, its crest, and the mended address under it', () => {
  const g = { low: 1130, high: 1330 }, crag = { foot: 1235, line: [[-28.35, 30.65], [-28.354, 30.654], [-28.35, 30.65]], crest: [[-28.351, 30.651], [-28.352, 30.652]], row: 'hill' } as Crag;
  const url = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/14/9586/9538.png';
  assert.deepEqual(cragBox(crag, 0), [30.65, -28.354, 30.654, -28.35]);
  const [west, south, east, north] = cragBox(crag);
  assert.ok(west < 30.65 && south < -28.354 && east > 30.654 && north > -28.35);
  assert.deepEqual(parseCragURL(cragURL(url, g, crag)), { foot: 1235, line: crag.line, crest: crag.crest, url: mendedURL(url, g) });
  assert.equal(parseCragURL(mendedURL(url, g)), null);
});
