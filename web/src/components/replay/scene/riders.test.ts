/// <reference types="node" />
// Tests for loose riders: where each is, how two change places, and how one rides out and back.
// Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/riders.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { frameOf, pieceAt } from './engine.ts';
import { lookOutline } from './looks.ts';
import { SLICES } from './ribbon.ts';
import type { View } from './ribbon.ts';
import { homesOf, matesOf, RIDERS, ridersAt } from './riders.ts';
import type { Chapter, Piece } from './types.ts';

const ON = { len: 900, deep: 170, ppm: 0.33 };
const f = frameOf({ frame: [0, 0] });
const ch = { endMs: 60000, effects: [] } as unknown as Chapter;

test('a body shows 30 to 40 riders, each with its own place inside the body', () => {
  for (const n of RIDERS) {
    assert.ok(n >= 30 && n <= 40);
    const homes = homesOf(n, 3);
    assert.equal(homes.length, n);
    homes.forEach(([x, y], i) => {
      assert.ok(Math.abs(x) <= 0.5 && Math.abs(y) <= 0.5);
      homes.forEach(([u, v], j) => assert.ok(i === j || Math.hypot((u - x) * 4, v - y) > 0.05, `${i} stands on ${j}`));
    });
  }
});

test('most riders have a neighbor to change places with, and that neighbor has them', () => {
  for (const seed of [1, 5, 9, 14]) {
    const mates = matesOf(homesOf(36, seed));
    mates.forEach((m, i) => assert.equal(mates[m], i));
    assert.ok(mates.filter((m, i) => m === i).length <= 8);
  }
});

test('two riders change places in time', () => {
  const homes = homesOf(36, 5), mates = matesOf(homes);
  let swaps = 0;
  for (let t = 0; t < 30000; t += 250) {
    const at = ridersAt(36, 5, t, ON, 0);
    mates.forEach((m, i) => {
      const own = Math.hypot(at[i].along - homes[i][0] * ON.len, at[i].ahead - homes[i][1] * ON.deep), its = Math.hypot(at[i].along - homes[m][0] * ON.len, at[i].ahead - homes[m][1] * ON.deep);
      if (its < own) swaps++;
    });
  }
  assert.ok(swaps > 500, `${swaps}`);
});

test('riders move smoothly, stay on their patch, and face with their body while they drift', () => {
  let was = ridersAt(36, 7, 0, ON, 0);
  for (let t = 33; t < 40000; t += 33) {
    const now = ridersAt(36, 7, t, ON, 0);
    now.forEach((q, i) => {
      assert.ok(Math.hypot(q.along - was[i].along, q.ahead - was[i].ahead) * ON.ppm < 2.5, `rider ${i} jumps at ${t}`);
      assert.ok(Math.abs(q.along) * ON.ppm < (ON.len / 2) * ON.ppm + 13 && Math.abs(q.ahead) * ON.ppm < (ON.deep / 2) * ON.ppm + 13, `rider ${i} is off its patch at ${t}`);
      assert.ok(q.way[1] > 0, `rider ${i} turns its back at ${t}`);
    });
    was = now;
  }
});

test('in a fight some ride out ahead and come back, and the ones behind stay', () => {
  const homes = homesOf(36, 7), out = homes.map(() => 0);
  let was = ridersAt(36, 7, 0, ON, 1);
  for (let t = 33; t < 20000; t += 33) {
    const now = ridersAt(36, 7, t, ON, 1), calm = ridersAt(36, 7, t, ON, 0);
    now.forEach((q, i) => {
      out[i] = Math.max(out[i], q.ahead - calm[i].ahead);
      assert.ok(q.ahead - calm[i].ahead <= 60.001);
      assert.ok(Math.hypot(q.along - was[i].along, q.ahead - was[i].ahead) * ON.ppm < 3.5, `rider ${i} jumps at ${t}`);
    });
    was = now;
  }
  homes.forEach(([, y], i) => assert.ok(y < -0.08 ? out[i] === 0 : out[i] > 30, `rider ${i} goes ${out[i]} m out`));
});

test('far off, the ground they ride over is kept deep enough for them, from its front back', () => {
  const p = { id: 'h', side: 'z', kind: 'horse', look: 'riders', keys: [{ t: 0, lat: 0, lon: 0, face: 0, len: 900, depth: 60 }] } as unknown as Piece;
  const v = { P: (x: number, y: number) => [x * 0.15, -y * 0.15], ppm: 0.15, phone: false } as unknown as View;
  const o = lookOutline(p, pieceAt(f, ch, p, 0), v)!;
  assert.equal(o.front.length, SLICES + 1);
  assert.deepEqual([o.front[0][0], Math.round((o.front[0][0] - o.rear[0][0]) * 0.15)], [30, 36]);
});
