/// <reference types="node" />
// Tests for the trail a body leaves: that it follows the way the body went, rounds its turns, and fades.
// Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/trail.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Frame } from './engine.ts';
import { placeAt } from './engine.ts';
import { OUT_MS, trailAt } from './trail.ts';
import type { Key, Trail } from './types.ts';

const f: Frame = { lat0: 0, lon0: 0, mlat: 100000, mlon: 100000 };
const key = (t: number, x: number, y: number): Key => ({ t, lat: y / 100000, lon: x / 100000, face: 0, len: 300, depth: 100, ease: 'linear', row: 'r' });
/** keys is a body that goes 1,000 m east in 5 s, turns, and goes 1,000 m north in 5 s. */
const keys = [key(1000, 0, 0), key(6000, 1000, 0), key(11000, 1000, 1000)];
const trail: Trail = { from: 1000, to: 11000, ms: 8000 };

test('there is no trail before the body sets off or once the last of it is gone', () => {
  for (const t of [0, 1000, 11000 + OUT_MS, 60000]) assert.equal(trailAt(f, keys, trail, t).length, 0, `${t}`);
  assert.ok(trailAt(f, keys, trail, 11000 + OUT_MS - 500).length > 1);
});

test('it ends at the body and is strongest there', () => {
  for (const t of [3000, 6000, 9000, 11000]) {
    const line = trailAt(f, keys, trail, t), end = line[line.length - 1], at = placeAt(f, keys, t);
    assert.ok(Math.hypot(end.at[0] - at.x, end.at[1] - at.y) < 1e-6, `${t}`);
    assert.ok(Math.abs(end.left - 1) < 1e-9 && Math.abs(end.half - 50) < 1e-9);
    for (let i = 1; i < line.length; i++) assert.ok(line[i].left > line[i - 1].left);
  }
});

test('it goes the way the body went, with the turn rounded off', () => {
  const line = trailAt(f, keys, trail, 9000);
  for (const { at: [x, y] } of line) assert.ok(x <= 1000 + 1e-6 && y >= -1e-6 && (y < 120 || x > 880), `${x} ${y}`);
  assert.ok(Math.min(...line.map(({ at: [x, y] }) => Math.hypot(1000 - x, y))) > 20);
});

test('a place goes once its time is up, and the whole band goes after the body stops leaving one', () => {
  assert.ok(Math.abs(trailAt(f, keys, trail, 11000)[0].left) < 1e-9);
  assert.ok(trailAt(f, keys, trail, 11000)[0].at[0] > 390);
  const last = (t: number) => trailAt(f, keys, trail, t).at(-1)!.left;
  assert.ok(last(12000) < last(11000) && last(14000) < last(12000));
});
