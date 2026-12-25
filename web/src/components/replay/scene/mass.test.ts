/// <reference types="node" />
// Tests for the body that has no ranks: its outline, its grain, and how fire holds it.
// Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/mass.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { PieceAt } from './engine.ts';
import { frameOf, pieceAt } from './engine.ts';
import { FLECKS_MOST, flecksOf, massAt, massPoints, PERSON_M2, PIN_RAMP_MS, pinnedAt, runnersOf, stepAt, thickAt, thinned } from './mass.ts';
import type { Chapter, Piece } from './types.ts';

const f = frameOf({ frame: [0, 0] });
const ch = { endMs: 20000, effects: [] } as unknown as Chapter;
const LEN = 360, DEPTH = 139, STRENGTH = 2000;

/** body returns a mass that goes 600 m west in ten seconds and is then held by fire. */
function body(): Piece {
  const key = (t: number, lon: number) => ({ t, lat: 0, lon, face: 180, len: LEN, depth: DEPTH });
  return {
    id: 'm', side: 'z', kind: 'mass', name: 'M', strength: STRENGTH, keys: [key(0, 0.01), key(10000, 0.01 - 600 / f.mlon)],
    states: [{ kind: 'pinned', from: 10000, to: 20000 }],
  } as unknown as Piece;
}

/** shape returns the outline and motion of a mass at t. */
function shape(p: Piece, t: number, k = 0) {
  const st = pieceAt(f, ch, p, t), m = massAt(f, ch, p, st, t);
  return { st, m, o: massPoints(ch, p, st, m, t, k) };
}

/** area returns the ground an outline covers in square meters. */
function area(o: { front: [number, number][]; rear: [number, number][] }): number {
  const r = [...o.front, ...o.rear.slice().reverse()];
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1];
  return Math.abs(a) / 2;
}

/** leads returns how far each point of a front stands ahead of its middle, for a body facing west. */
const leads = (st: PieceAt, front: [number, number][]) => front.map(([x]) => st.x - x);

test('a mass looks the same after a seek as it did in play', () => {
  const p = body(), before = JSON.stringify(shape(p, 5200));
  for (const t of [0, 19000, 10400, 300]) shape(p, t);
  assert.equal(JSON.stringify(shape(p, 5200)), before);
});

test('a mass covers the ground its strength calls for', () => {
  for (const t of [0, 5000, 10000, 15000]) for (const k of [0, 1, 2, 3]) {
    const ratio = area(shape(body(), t, k).o) / (STRENGTH * PERSON_M2);
    assert.ok(ratio > 0.85 && ratio < 1.15, `t ${t} seed ${k}: ${ratio.toFixed(3)}`);
  }
});

test('the front is uneven and ripples as the mass moves', () => {
  const p = body(), a = shape(p, 4000), b = shape(p, 5000), la = leads(a.st, a.o.front), lb = leads(b.st, b.o.front);
  const most = Math.max(...la.map((v, i) => Math.abs(v - lb[i])));
  assert.ok(most > 5 && most < DEPTH / 2, `ripple ${most.toFixed(1)} m`);
});

test('the front never jumps from one frame to the next', () => {
  const p = body();
  let last = leads(shape(p, 0).st, shape(p, 0).o.front);
  for (let t = 16; t < 14000; t += 16) {
    const s = shape(p, t), now = leads(s.st, s.o.front);
    now.forEach((v, i) => assert.ok(Math.abs(v - last[i]) < 3, `t ${t} step ${i}`));
    last = now;
  }
});

test('fire stalls the front, draws it back, and settles it', () => {
  const p = body(), a = shape(p, 14000), b = shape(p, 17000), moving = shape(p, 5000);
  assert.deepEqual(a.o, b.o);
  const mean = (v: number[]) => v.reduce((x, y) => x + y, 0) / v.length;
  assert.ok(mean(leads(a.st, a.o.front)) < mean(leads(moving.st, moving.o.front)));
  const held = leads(a.st, a.o.front).slice(12, -12);
  assert.ok(Math.max(...held) - Math.min(...held) > 5, 'a held front never dresses into a line');
});

test('fire takes hold over its ramp and lets go the same way', () => {
  const p = { ...body(), states: [{ kind: 'pinned', from: 1000, to: 5000 }] } as Piece;
  assert.equal(pinnedAt(p, 1000), 0);
  assert.equal(pinnedAt(p, 1000 + PIN_RAMP_MS), 1);
  assert.equal(pinnedAt(p, 5000), 1);
  assert.equal(pinnedAt(p, 5000 + PIN_RAMP_MS), 0);
  p.states![0].ramp = 400;
  assert.equal(pinnedAt(p, 1400), 1);
});

test('a mass knows how far it has gone and which way', () => {
  const p = body(), half = shape(p, 5000).m, held = shape(p, 15000).m;
  assert.ok(half.gone > 200 && half.gone < 400 && half.go > 0.9);
  assert.ok(half.way[0] < -0.999 && Math.abs(half.way[1]) < 1e-6);
  assert.ok(Math.abs(held.gone - 600) < 0.01);
  assert.equal(held.go, 0);
  assert.equal(held.pin, 1);
});

test('two masses side by side have two shapes', () => {
  assert.notDeepEqual(shape(body(), 0, 0).o, shape(body(), 0, 1).o);
  assert.notDeepEqual(flecksOf(0), flecksOf(1));
});

test('the grain fills the body evenly, whole or in part', () => {
  const all = flecksOf(3);
  assert.equal(all.length, FLECKS_MOST);
  assert.equal(flecksOf(3), all);
  for (const x of all) assert.ok(Math.abs(x.u) < 0.5 && x.v > 0 && x.v < 1);
  for (const n of [80, FLECKS_MOST]) {
    const part = all.slice(0, n), left = part.filter((x) => x.u < 0).length, near = part.filter((x) => x.v > 0.5).length;
    assert.ok(Math.abs(left / n - 0.5) < 0.1 && Math.abs(near / n - 0.5) < 0.1, `${n}: ${left} left, ${near} near`);
  }
});

test('fire thins the front and never the rear', () => {
  const all = flecksOf(2), kept = (near: boolean) => {
    const part = all.filter((x) => (near ? x.v > 0.85 : x.v < 0.4));
    return part.reduce((s, x) => s + thinned(x, 1), 0) / part.length;
  };
  assert.equal(kept(false), 1);
  assert.ok(kept(true) > 0.2 && kept(true) < 0.7);
  assert.ok(all.every((x) => thinned(x, 0) === 1));
});

test('steps and shares across the body match, and its ends close', () => {
  assert.equal(stepAt(0), stepAt(0.5) / 2);
  assert.equal(stepAt(-0.5), 0);
  assert.equal(thickAt(0), 1);
  assert.equal(thickAt(0.5), 0);
});

test('the few ahead keep to the body front and are the same each time', () => {
  const a = runnersOf(12, 5);
  assert.deepEqual(a, runnersOf(12, 5));
  assert.notDeepEqual(a, runnersOf(12, 8));
  assert.ok(a.every((r) => Math.abs(r.u) <= 0.42 && r.off >= 0 && r.off <= 1));
});
