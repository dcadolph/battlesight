/// <reference types="node" />
// Tests for the body that has no ranks: its outline, its grain, and how fire holds it.
// Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/mass.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { PieceAt } from './engine.ts';
import { frameOf, pieceAt } from './engine.ts';
import { FIGURES_WIDE_PX, figuresGrow, figuresOf, FLECKS_MOST, flecksOf, HELD_V, heldAt, liftAt, lobesOf, massAt, massPoints, PIN_RAMP_MS, pinnedAt, runnersOf } from './mass.ts';
import type { Chapter, Piece } from './types.ts';

const f = frameOf({ frame: [0, 0] });
const ch = { endMs: 20000, effects: [] } as unknown as Chapter;
const LEN = 520, DEPTH = 192;

/** body returns a mass that goes 600 m west in ten seconds and is then held by fire. */
function body(): Piece {
  const key = (t: number, lon: number) => ({ t, lat: 0, lon, face: 180, len: LEN, depth: DEPTH });
  return {
    id: 'm', side: 'z', kind: 'mass', name: 'M', strength: 2000, keys: [key(0, 0.01), key(10000, 0.01 - 600 / f.mlon)],
    states: [{ kind: 'pinned', from: 10000, to: 20000 }],
  } as unknown as Piece;
}

/** shape returns the outline and motion of a mass at t. */
function shape(p: Piece, t: number, k = 0) {
  const st = pieceAt(f, ch, p, t), m = massAt(f, p, st, t);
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

test('a mass covers the ground its key gives, however its edge runs', () => {
  for (const t of [0, 5000, 10000, 15000]) for (const k of [0, 1, 2, 3]) {
    const ratio = area(shape(body(), t, k).o) / (LEN * DEPTH);
    assert.ok(ratio > 0.85 && ratio < 1.15, `t ${t} seed ${k}: ${ratio.toFixed(3)}`);
  }
});

test('the front is uneven and ripples as the mass moves', () => {
  const p = body(), a = shape(p, 4000), b = shape(p, 6000), la = leads(a.st, a.o.front), lb = leads(b.st, b.o.front);
  const most = Math.max(...la.map((v, i) => Math.abs(v - lb[i])));
  assert.ok(most > 5 && most < DEPTH / 2, `ripple ${most.toFixed(1)} m`);
});

test('the front never jumps from one frame to the next, held or fighting, early or late', () => {
  const held = body(), late = 400000;
  const fighting = { ...body(), keys: [body().keys[0]], states: [{ kind: 'fight', from: late, to: late + 6000 }] } as Piece;
  for (const [p, from, to] of [[held, 0, 14000], [fighting, late - 500, late + 7000]] as [Piece, number, number][]) {
    let last = leads(shape(p, from).st, shape(p, from).o.front);
    for (let t = from + 16; t < to; t += 16) {
      const s = shape(p, t), now = leads(s.st, s.o.front);
      now.forEach((v, i) => assert.ok(Math.abs(v - last[i]) < 2, `t ${t} step ${i}: ${Math.abs(v - last[i]).toFixed(1)} m`));
      last = now;
    }
  }
});

test('a front stirs while it fights hand to hand, and stops with the fight', () => {
  const p = { ...body(), keys: [body().keys[0]], states: [{ kind: 'fight', from: 1000, to: 9000 }] } as Piece;
  const moved = (a: number, b: number) => {
    const x = shape(p, a), y = shape(p, b), lx = leads(x.st, x.o.front), ly = leads(y.st, y.o.front);
    return Math.max(...lx.map((v, i) => Math.abs(v - ly[i])));
  };
  assert.ok(moved(3000, 4500) > 5);
  assert.equal(moved(0, 900), 0);
  assert.equal(moved(9000, 12000), 0);
});

test('a front changes slowly, over seconds, however fast the mass comes', () => {
  const fast = { ...body(), keys: [body().keys[0], { ...body().keys[1], lon: 0.01 - 4000 / f.mlon }], states: [] } as unknown as Piece;
  let last = shape(fast, 3000), most = 0;
  for (let t = 3100; t < 8000; t += 100) {
    const s = shape(fast, t), a = leads(last.st, last.o.front), b = leads(s.st, s.o.front);
    most = Math.max(most, ...a.map((v, i) => Math.abs(v - b[i])));
    last = s;
  }
  assert.ok(most > 0.5 && most < 0.05 * DEPTH, `${most.toFixed(1)} m in a tenth of a second`);
});

test('fire breaks the front into four to six lobes and leaves the rear as it was', () => {
  for (let k = 0; k < 12; k++) {
    const p = { ...body(), keys: [body().keys[0]], states: [{ kind: 'pinned', from: 0, to: 20000 }] } as Piece;
    const free = { ...p, states: [] } as Piece, a = shape(p, 8000, k), b = shape(free, 8000, k), all = lobesOf(k);
    assert.ok(all.length >= 4 && all.length <= 6);
    assert.equal(all[0].from, -0.5);
    assert.ok(Math.abs(all[all.length - 1].to - 0.5) < 1e-9);
    assert.deepEqual(a.o.rear, b.o.rear);
    // Between each two lobes the front lies farther back than at the middles beside it.
    const lead = leads(a.st, a.o.front), was = leads(b.st, b.o.front);
    const at = (u: number) => { const i = Math.round((lead.length - 1) * (Math.asin(2 * u) / Math.PI + 0.5)); return lead[i] - was[i]; };
    for (let i = 1; i < all.length; i++) {
      const mid = (l: { from: number; to: number }) => (l.from + l.to) / 2;
      if (Math.abs(all[i].from) > 0.38) continue;
      assert.ok(at(all[i].from) < Math.min(at(Math.max(mid(all[i - 1]), -0.42)), at(Math.min(mid(all[i]), 0.42))), `seed ${k} gap ${i}`);
    }
  }
});

test('one lobe lifts and sinks every two to three seconds, and not always the same one', () => {
  const tops: number[] = [], which = new Set<number>();
  for (let t = 10; t < 60000; t += 10) {
    const was = liftAt(2, t - 10).up, now = liftAt(2, t), next = liftAt(2, t + 10).up;
    assert.ok(now.up >= 0 && now.up <= 1 && Math.abs(now.up - was) < 0.05);
    if (now.up > 0.999 && was <= 0.999 && next >= was) { tops.push(t); which.add(now.from); }
  }
  for (let i = 1; i < tops.length; i++) assert.ok(tops[i] - tops[i - 1] >= 2000 && tops[i] - tops[i - 1] <= 3000);
  assert.ok(tops.length > 15 && which.size > 1);
});

test('with lifts off a held front stands still, never ahead of the one that lifts', () => {
  const p = { ...body(), keys: [body().keys[0]], states: [{ kind: 'pinned', from: 0, to: 60000 }] } as Piece;
  const front = (t: number, lifts: boolean) => { const st = pieceAt(f, ch, p, t); return leads(st, massPoints(ch, p, st, massAt(f, p, st, t), t, 2, lifts).front); };
  const still = front(2000, false);
  let most = 0;
  for (let t = 2000; t < 14000; t += 100) {
    assert.deepEqual(front(t, false), still);
    front(t, true).forEach((v, i) => { assert.ok(v >= still[i] - 1e-9); most = Math.max(most, v - still[i]); });
  }
  assert.ok(most > 5, `a lobe lifts ${most.toFixed(1)} m`);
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

test('a mass knows how much it moves and which way', () => {
  const p = body(), half = shape(p, 5000).m, held = shape(p, 15000).m;
  assert.ok(half.go > 0.9);
  assert.ok(half.way[0] < -0.999 && Math.abs(half.way[1]) < 1e-6);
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

test('fire changes the grain in the front third alone, and a lifted lobe is itself again', () => {
  const all = flecksOf(2), down = { from: 2, to: 3, tall: 1, up: 0 };
  assert.ok(all.filter((x) => x.v < HELD_V - 0.05).every((x) => heldAt(x, 1, down) === 0));
  const near = all.filter((x) => x.v > HELD_V + 0.05);
  assert.ok(near.every((x) => heldAt(x, 1, down) === 1 && heldAt(x, 0, down) === 0));
  const kept = near.filter((x) => x.gap >= 0.5).length / near.length;
  assert.ok(kept > 0.4 && kept < 0.6, `${kept} of the front is left`);
  assert.ok(near.every((x) => heldAt(x, 1, { from: -0.5, to: 0.5, tall: 1, up: 1 }) === 0));
});

test('the few ahead keep to the body front and are the same each time', () => {
  const a = runnersOf(12, 5);
  assert.deepEqual(a, runnersOf(12, 5));
  assert.notDeepEqual(a, runnersOf(12, 8));
  assert.ok(a.every((r) => Math.abs(r.u) <= 0.42 && r.off >= 0 && r.off <= 1));
});

test('a loose group is as wide as it says, in no rank, and the same each time', () => {
  const a = figuresOf(10, 3);
  assert.deepEqual(a, figuresOf(10, 3));
  assert.equal(a.length, 10);
  assert.ok(a[0][0] === -0.5 && a[9][0] === 0.5);
  assert.ok(a.every(([u, v], i) => v >= 0 && v <= 1 && (i === 0 || u > a[i - 1][0])), 'each stands past the last one');
  assert.ok(new Set(a.map(([, v]) => v.toFixed(2))).size > 7, 'they stand at different depths');
});

test('a loose group never draws under its least width', () => {
  assert.equal(figuresGrow(FIGURES_WIDE_PX * 2), 1);
  assert.ok([1, 8, 20, 43].every((wide) => Math.abs(wide * figuresGrow(wide) - FIGURES_WIDE_PX) < 1e-9));
});
