/// <reference types="node" />
// Tests for a ring: how its bodies bend into it, the seams between them, and how its middle thins.
// Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/ring.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Outline } from './body.ts';
import { frameOf } from './engine.ts';
import { SLICES } from './ribbon.ts';
import type { View } from './ribbon.ts';
import { deepOf, faceOf, GAP_PX, isTurned, leftAt, middleOutline, onRing, ringAt, SEAM_PX, seatOf, sharesAt, stepAt, turnedOutline } from './ring.ts';
import type { Key, Piece, Ring } from './types.ts';

type Pt = [number, number];

const f = frameOf({ frame: [0, 0] });

/** key returns a key at the frame's middle. */
function key(t: number, len: number, depth: number, more: Partial<Key> = {}): Key {
  return { t, lat: 0, lon: 0, face: 90, len, depth, ...more } as Key;
}

/** ring is a ring 1200 m by 400 m that draws in to half that, with an arc on each of its four sides. */
const ring: Ring = {
  id: 'ring', come: [1000, 3000], keys: [key(3000, 1200, 400), key(6000, 1200, 400), key(8000, 600, 200)],
  middle: { piece: 'in', thins: [9000, 11000] },
  arcs: [{ piece: 'top', from: 40 }, { piece: 'left', from: 140 }, { piece: 'low', from: 220 }, { piece: 'right', from: 320 }],
};
const pieces = [
  { id: 'in', keys: [key(0, 1200, 250)] }, { id: 'top', keys: [key(0, 1100, 80)] }, { id: 'low', keys: [key(0, 1100, 100)] },
  { id: 'left', keys: [key(0, 120, 400, { faces: 'right' })] }, { id: 'right', keys: [key(0, 100, 400, { faces: 'left' })] },
] as unknown as Piece[];
const named = (id: string) => pieces.find((p) => p.id === id)!;

/** view returns a flat view straight down at ppm pixels to a meter. */
const view = (ppm: number, phone = false) => ({ P: (x: number, y: number) => [x * ppm, -y * ppm], ppm, phone }) as unknown as View;

/** box returns the outline of a body w across and d deep with the middle of its front at a point, facing up. */
function box(x: number, y: number, w: number, d: number): Outline {
  const line = (dy: number) => Array.from({ length: SLICES + 1 }, (_, k): Pt => [x + w / 2 - (w * k) / SLICES, y + dy]);
  return { front: line(0), rear: line(-d) };
}

/** far returns how far apart two points are. */
const far = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

test('a ring stands from the start of its come, and holds its last key', () => {
  assert.equal(ringAt(f, undefined, pieces, 5000), undefined);
  assert.equal(ringAt(f, ring, pieces, 1000), undefined);
  for (const [t, come, thin, rx] of [[2000, 0.5, 0, 600], [3000, 1, 0, 600], [8000, 1, 0, 300], [10000, 1, 0.5, 300], [60000, 1, 1, 300]]) {
    const r = ringAt(f, ring, pieces, t)!;
    assert.deepEqual([r.come, r.thin, Math.round(r.rx)], [come, thin, rx], `${t}`);
  }
});

test('its bodies stand equally deep, each measured back from the side it faces', () => {
  assert.equal(deepOf(ring, pieces), 100);
  assert.deepEqual(['top', 'left', 'right'].map((id) => isTurned(named(id))), [false, true, true]);
});

test('the middle bends from its own outline into the oval', () => {
  const own = box(0, 100, 1200, 250), at = (t: number) => middleOutline(own, ringAt(f, ring, pieces, t)!);
  const start = at(1001);
  assert.ok(far(start.front[0], own.front[0]) < 1);
  const oval = at(3000);
  for (const [x, y] of [...oval.front, ...oval.rear]) assert.ok(Math.abs((x / 600) ** 2 + (y / 200) ** 2 - 1) < 1e-6, `${x} ${y}`);
  // It faces up, so its front is the upper half and its right end stays on the right.
  assert.ok(oval.front[0][0] > 599 && oval.front[SLICES / 2][1] > 199 && oval.rear[SLICES / 2][1] < -199);
});

test('the arcs stand outside the oval with a gap, and with a seam between each and the next', () => {
  for (const [ppm, phone, t] of [[0.7, false, 5000], [0.8, false, 8000], [0.25, true, 5000], [0.3, true, 8000]] as [number, boolean, number][]) {
    const r = ringAt(f, ring, pieces, t)!, v = view(ppm, phone);
    const seats = ring.arcs.map((a) => seatOf(named(a.piece), box(0, 0, 100, 100), ring, r, v, t)!);
    seats.forEach((s, i) => {
      for (const [x, y] of s.body.front) assert.ok((x / r.rx) ** 2 + (y / r.ry) ** 2 > 1, `${ring.arcs[i].piece} stands clear of the middle`);
      assert.ok(far(s.body.front[8], s.body.rear[8]) * ppm >= (phone ? 7 : 9) - 1e-6);
      // The next arc runs on from this one's right end, which lies at the larger angle.
      const seam = far(s.body.front[0], seats[(i + 1) % 4].body.front[SLICES]) * ppm;
      assert.ok(seam >= SEAM_PX && seam < SEAM_PX + 4, `seam ${seam}`);
    });
    const low = seats[2].body.front[SLICES / 2];
    assert.ok(Math.abs(low[1] + r.ry) * ppm >= GAP_PX);
  }
});

test('every arc faces the middle', () => {
  const r = ringAt(f, ring, pieces, 5000)!, want: Record<string, number> = { top: -90, left: 0, low: 90, right: 180 };
  for (const a of ring.arcs) {
    const got = faceOf(seatOf(named(a.piece), box(0, 0, 100, 100), ring, r, view(0.7), 5000)!.body);
    assert.ok(Math.abs(Math.sin(((got - want[a.piece]) * Math.PI) / 360)) < 0.03, `${a.piece} ${got}`);
  }
});

test('a body outside the ring has no seat', () => {
  const r = ringAt(f, ring, pieces, 5000)!;
  assert.equal(seatOf({ id: 'other', keys: [key(0, 1, 1)] } as unknown as Piece, box(0, 0, 1, 1), ring, r, view(1), 5000), undefined);
  assert.ok(seatOf(named('in'), box(0, 0, 1200, 250), ring, r, view(1), 5000)!.middle);
});

test('a turned body is read from the side it faces', () => {
  const o = box(0, 0, 100, 400);
  const right = turnedOutline(named('left'), o), left = turnedOutline(named('right'), o);
  assert.ok(right.front.every(([x]) => x === 50) && right.rear.every(([x]) => x === -50));
  assert.ok(left.front.every(([x]) => x === -50) && left.rear.every(([x]) => x === 50));
  // Its right end is on its right as it faces that side.
  assert.deepEqual([right.front[0][1], left.front[0][1]], [-400, 0]);
  assert.equal(turnedOutline(named('top'), o), o);
});

test('the steps of the middle and their shares undo each other', () => {
  for (const come of [0, 0.4, 1]) {
    const w = sharesAt(come);
    assert.deepEqual([w[0], w[SLICES]], [0, 1]);
    for (let k = 1; k < SLICES; k++) assert.ok(Math.abs(stepAt(w, w[k]) - k / SLICES) < 1e-9);
  }
});

test('a ring turns with the ground it stands on', () => {
  const r = ringAt(f, { ...ring, keys: [key(3000, 1200, 400, { face: 0 })] }, pieces, 5000)!, [x, y] = onRing(r, 100, 0);
  assert.ok(Math.abs(x) < 1e-6 && Math.abs(y + 100) < 1e-6, `${x} ${y}`);
});

test('the middle thins from its edge inward until none is left', () => {
  assert.equal(leftAt(0, 0), 1);
  assert.ok(leftAt(1, 1) < 1e-9);
  assert.ok(leftAt(0.4, 0.1) < leftAt(0.4, 0.5));
  for (let d = 0; d <= 1; d += 0.25) assert.ok(leftAt(0.6, d) <= leftAt(0.3, d));
});
