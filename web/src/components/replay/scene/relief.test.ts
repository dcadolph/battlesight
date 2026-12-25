/// <reference types="node" />
// Tests for the hillshade's evened height tiles: the border each fills from its own heights and
// from the tile beside it, and the one relief they share. Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/relief.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { carryEdges, evenRelief, evenTile, evenZoom, ownRelief } from './relief.ts';
import type { Heights, ReliefTile } from './relief.ts';

const DIM = 8;

/** tile returns a height tile over a surface, its border filled as the map fills it at first, with the
 * nearest cell inside. */
function tile(at: (x: number, y: number) => number): Heights {
  const stride = DIM + 2, data = new Uint32Array(stride * stride), px = new Uint8Array(data.buffer), near = (v: number) => Math.max(0, Math.min(DIM - 1, v));
  for (let y = -1; y <= DIM; y++) for (let x = -1; x <= DIM; x++) {
    const v = Math.round((at(near(x), near(y)) + 32768) * 256);
    px.set([v >> 16, (v >> 8) & 255, v & 255, 255], ((y + 1) * stride + x + 1) * 4);
  }
  return { dim: DIM, stride, data, redFactor: 256, greenFactor: 1, blueFactor: 1 / 256, baseShift: 32768, backfillBorder: () => { data.fill(0); } };
}

/** height reads a cell in meters, the border at -1 and DIM. */
function height(h: Heights, x: number, y: number): number {
  const px = new Uint8Array(h.data.buffer), i = ((y + 1) * h.stride + x + 1) * 4;
  return px[i] * h.redFactor + px[i + 1] * h.greenFactor + px[i + 2] * h.blueFactor - h.baseShift;
}

test("a height tile's border carries its own ground past the edge, corners too", () => {
  const cases: [string, (x: number, y: number) => number][] = [
    ['flat', () => 1200],
    ['an even slope', (x, y) => 1200 + 3 * x - 2 * y],
  ];
  for (const [name, at] of cases) {
    const h = tile(at);
    carryEdges(h);
    for (let y = -1; y <= DIM; y++) for (let x = -1; x <= DIM; x++) assert.equal(height(h, x, y), at(x, y), `${name} at ${x}, ${y}`);
  }
});

test('the slope at an edge is the one the ground has there, where the first border halved it', () => {
  const at = (x: number) => 1200 + 4 * x, slope = (h: Heights) => (height(h, 1, 3) - height(h, -1, 3)) / 2, h = tile(at);
  assert.equal(slope(h), 2);
  carryEdges(h);
  assert.equal(slope(h), 4);
});

/** key names a tile in these tests, and ground returns the arrived tile at x, y of a zoom, cut out of one
 * surface that runs on under its neighbors. gap is how much of the surface the tiles leave out between them,
 * in cells. */
const key = (z: number, x: number, y: number) => `${z}/${x}/${y}`;
function ground(at: (x: number, y: number) => number, z: number, x: number, y: number, gap = 0): ReliefTile & { dem: Heights } {
  const step = DIM + gap, beside = [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 1]].map(([dx, dy]) => [key(z, x + dx, y + dy), {}]);
  return { tileID: { overscaledZ: z, canonical: { z, x, y } }, dem: tile((i, j) => at(x * step + i, y * step + j)), neighboringTiles: Object.fromEntries(beside), needsHillshadePrepare: false };
}

const alone = () => undefined;

test('an evened tile is not filled by the map, and is evened once', () => {
  const t = ground((x, y) => 1200 + x + y, 13, 4, 4);
  assert.deepEqual(evenTile(t, true, alone), []);
  assert.ok(t.needsHillshadePrepare);
  const [border, factor] = [height(t.dem, -1, 0), t.dem.redFactor];
  t.dem.backfillBorder();
  evenTile(t, true, alone);
  assert.deepEqual([height(t.dem, -1, 0), t.dem.redFactor], [border, factor]);
  // A tile with no heights yet is left alone.
  assert.deepEqual(evenTile({ tileID: t.tileID }, true, alone), []);
});

test('two tiles side by side read one slope across their edge, whichever comes first, with the gap taken out', () => {
  const at = (x: number, y: number) => 1200 + 4 * x + 2 * y;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    for (const gap of [0, 0.5]) {
      const a = ground(at, 13, 4, 4, gap), b = ground(at, 13, 4 + dx, 4 + dy, gap), held = new Map([[key(13, 4, 4), a]]);
      evenTile(a, false, alone);
      a.needsHillshadePrepare = false;
      assert.deepEqual(evenTile(b, false, (k) => held.get(k)), [a]);
      assert.ok(a.needsHillshadePrepare);
      const edge = (h: Heights, sx: number, sy: number) => {
        const [x, y] = [sx < 0 ? 0 : sx > 0 ? DIM - 1 : 3, sy < 0 ? 0 : sy > 0 ? DIM - 1 : 3];
        return Math.abs(height(h, x + sx, y + sy) - height(h, x, y));
      };
      const want = dx ? 4 : 2, name = `${dx}, ${dy} with a gap of ${gap}`;
      assert.ok(Math.abs(edge(a.dem, dx, dy) - want) < 0.02, name);
      assert.ok(Math.abs(edge(b.dem, -dx, -dy) - want) < 0.02, name);
    }
  }
});

test('a tile joins across the date line, and never to one of another zoom or at its corner', () => {
  const at = (x: number) => 1200 + x, last = ground(at, 3, 7, 2), first = ground(at, 3, 0, 2);
  evenTile(last, false, alone);
  first.neighboringTiles = { west: {} };
  assert.deepEqual(evenTile(first, false, () => last), [last]);
  const corner = ground(at, 3, 1, 3), t = ground(at, 3, 0, 2);
  evenTile(corner, false, alone);
  assert.deepEqual(evenTile(t, false, (k) => (k === key(3, 1, 3) ? corner : undefined)), []);
});

test('evened tiles of every zoom draw one relief, and only when asked', () => {
  const drawn = (z: number, level: boolean) => {
    const t = ground((x) => 1200 + 4 * x, z, 0, 0);
    evenTile(t, level, alone);
    return (height(t.dem, 4, 3) - height(t.dem, 3, 3)) * ownRelief(z);
  };
  for (const z of [11, 12, 13, 14, 15]) assert.ok(Math.abs(drawn(z, true) - drawn(10, true)) < 1e-6, `zoom ${z}`);
  assert.ok(drawn(14, false) > drawn(15, false) * 1.2);
});

test("a map zoom shows an evened tile at the relief the map's own rule gives the middle of the view", () => {
  for (const zoom of [9.5, 12, 13.5, 14, 15.4]) assert.ok(Math.abs(evenRelief(zoom) * ownRelief(10) - ownRelief(zoom + 1)) < 1e-9, `zoom ${zoom}`);
  assert.equal(evenRelief(5), 1);
});

test('a phone reads its evened tiles finer than a desk, and no view leans far from its middle', () => {
  const lean = (w: number, h: number) => evenZoom(13, w, h) - 13;
  assert.ok(lean(390, 844) > lean(768, 1024) && lean(768, 1024) > lean(1440, 900));
  for (const [w, h] of [[390, 844], [768, 1024], [1440, 900], [3840, 2160], [0, 0]]) assert.ok(Math.abs(lean(w, h)) <= 0.5, `${w} by ${h}`);
});
