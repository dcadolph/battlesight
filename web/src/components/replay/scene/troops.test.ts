/// <reference types="node" />
// Tests for the bar of troops: its least size, its front, and the wedges along it.
// Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/troops.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { frameOf, pieceAt } from './engine.ts';
import { lookOutline } from './looks.ts';
import { SLICES } from './ribbon.ts';
import type { View } from './ribbon.ts';
import { barOf, wedgesIn, wedgesOf } from './troops.ts';
import type { Chapter, Key, Piece } from './types.ts';

const f = frameOf({ frame: [0, 0] });
const ch = { endMs: 60000, effects: [] } as unknown as Chapter;

/** horse returns a body of horse at the frame's middle, facing face, len long and depth deep. */
function horse(len: number, depth: number, face = 0, more: Partial<Piece> = {}): Piece {
  return { id: 'h', side: 'z', kind: 'horse', name: 'H', keys: [{ t: 0, lat: 0, lon: 0, face, len, depth } as Key], ...more } as unknown as Piece;
}

/** view returns a flat view straight down at ppm pixels to a meter. */
function view(ppm: number, phone = false): View {
  return { P: (x: number, y: number) => [x * ppm, -y * ppm], ppm, phone } as unknown as View;
}

test('a bar as large as its body keeps its size, and its front runs from its right end to its left', () => {
  const p = horse(340, 60), o = barOf(pieceAt(f, ch, p, 0), view(1));
  assert.equal(o.front.length, SLICES + 1);
  assert.deepEqual([o.front[0], o.front[SLICES], o.rear[0]].map((q) => q.map(Math.round)), [[30, -170], [30, 170], [-30, -170]]);
});

test('a bar too thin to see is thickened at the back, so its front stays where it is', () => {
  for (const phone of [false, true]) for (const face of [0, 65, 200]) for (const ppm of [0.03, 0.1, 0.2]) {
    const st = pieceAt(f, ch, horse(340, 60, face), 0), near = barOf(st, view(9, phone)), o = barOf(st, view(ppm, phone)), a = (face * Math.PI) / 180;
    const ahead = ([x, y]: [number, number]) => x * Math.cos(a) + y * Math.sin(a);
    assert.ok(Math.abs(ahead(o.front[9]) - ahead(near.front[9])) < 1e-6, 'the front moved');
    assert.ok((ahead(o.front[0]) - ahead(o.rear[0])) * ppm >= (phone ? 12 : 15) - 1e-6, `${ppm} is thin`);
  }
});

test('only a body that asks for a look has one', () => {
  const st = pieceAt(f, ch, horse(340, 60), 0);
  assert.equal(lookOutline(horse(340, 60), st, view(1)), undefined);
  assert.deepEqual(lookOutline(horse(340, 60, 0, { look: 'troops' }), st, view(1)), barOf(st, view(1)));
});

test('a bar shows wedges of one width until each troop has its own', () => {
  const p = horse(340, 60);
  assert.deepEqual([26, 52, 104, 130].map((px) => wedgesIn(p, px, false)), [2, 4, 8, 10]);
  assert.deepEqual([2000, 9000].map((px) => wedgesIn(p, px, false)), [21, 21]);
  assert.equal(wedgesIn(horse(20, 60), 900, true), 2);
  p.keys.push({ ...p.keys[0], t: 1000, len: 120 });
  assert.equal(wedgesIn(p, 9000, false), 21, 'the count fell as the body narrowed');
});

test('a wedge comes in smoothly as the camera nears, and never jumps', () => {
  const p = horse(340, 60);
  let was = wedgesIn(p, 20, false);
  for (let px = 20; px < 400; px += 0.25) {
    const n = wedgesIn(p, px, false);
    assert.ok(n >= was && n - was < 0.12, `${was} to ${n} at ${px}`);
    was = n;
  }
});

test('wedges stand on the far edge, point at the front, and never touch', () => {
  for (const n of [2, 3.5, 21]) {
    const all = wedgesOf(n);
    assert.equal(all.length, Math.ceil(n));
    all.forEach((w, i) => {
      assert.deepEqual(w.map((q) => q[1]), [0, 1, 0]);
      assert.ok(w[0][0] > 0 && w[0][0] < w[1][0] && w[1][0] < w[2][0]);
      assert.ok(i === 0 || w[0][0] > all[i - 1][2][0]);
    });
  }
});
