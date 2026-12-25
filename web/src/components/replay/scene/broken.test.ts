/// <reference types="node" />
// Tests for where a close body's lines break: which part goes, in what order, and which way its blocks turn.
// Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/broken.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { blocksOf, brokenAt, depthIn, outwardOf, ROWS, roughAt, turnAt, turned } from './broken.ts';
import type { Key, RibbonBreak } from './types.ts';

/** wing is a break of a body's right end, and whole a break of all of it. */
const wing: RibbonBreak = { from: 1000, to: 5000, part: [0, 0.3] }, whole: RibbonBreak = { from: 1000, to: 5000, part: [0, 1] };

test('a body breaks into the same blocks at every time, all of them inside it', () => {
  const p = { keys: [{ len: 1250 } as Key] }, a = blocksOf(p, 3);
  assert.deepEqual(a, blocksOf(p, 3));
  assert.notDeepEqual(a, blocksOf(p, 4));
  assert.equal(a.length % ROWS, 0);
  for (const b of a) {
    assert.ok(b.s > 0 && b.s < 1 && b.v > -0.01 && b.v < 1.01, `${b.s} ${b.v}`);
    if (b.round !== undefined) assert.ok(b.round > 0 && b.round < 1);
  }
});

test('fewer blocks stand at the ends of an oval than in its middle', () => {
  const stand = blocksOf({ keys: [{ len: 1250 } as Key] }, 3).filter((b) => b.round !== undefined);
  const at = (from: number, to: number) => stand.filter((b) => b.s >= from && b.s < to).length;
  assert.ok(at(0, 0.1) < at(0.45, 0.55), `${at(0, 0.1)} ${at(0.45, 0.55)}`);
});

test('depth runs from the edge to the middle, in a straight body and in an oval', () => {
  for (const round of [0, 1]) {
    assert.equal(depthIn(0.5, 0.5, round), 1);
    assert.ok(depthIn(0, 0.5, round) < 1e-9);
    assert.ok(depthIn(0.5, 0, round) < 1e-9);
  }
});

test('lines break only in the part given, the edge first, and stay broken', () => {
  const at = (s: number, depth: number, t: number) => brokenAt([wing], s, depth, t);
  for (const c of [
    { name: 'before it starts', s: 0.1, depth: 0, t: 900, want: 0 },
    { name: 'once it is over', s: 0.1, depth: 1, t: 5000, want: 1 },
    { name: 'long after', s: 0.1, depth: 0.5, t: 60000, want: 1 },
    { name: 'past its end', s: 0.6, depth: 0, t: 60000, want: 0 },
  ]) assert.equal(at(c.s, c.depth, c.t), c.want, c.name);
  assert.ok(at(0.1, 0, 2500) > at(0.1, 0.8, 2500));
  assert.equal(brokenAt(undefined, 0.1, 0, 5000), 0);
  assert.equal(brokenAt([wing, whole], 0.9, 0, 5000), 1);
});

test('the lines fade past a part, and a block there goes whole or not at all', () => {
  const s = 0.37, w = brokenAt([wing], s, 0, 5000);
  assert.ok(w > 0 && w < 1, `${w}`);
  assert.equal(brokenAt([wing], s, 0, 5000, { late: 0, own: 0.05 }), 1);
  assert.equal(brokenAt([wing], s, 0, 5000, { late: 0, own: 0.95 }), 0);
});

test('every block has turned by the end of a break', () => {
  for (const b of blocksOf({ keys: [{ len: 1250 } as Key] }, 5)) {
    assert.equal(brokenAt([whole], b.s, depthIn(b.s, b.v, 0), 5000, b), 1);
    assert.equal(brokenAt([whole], b.s, depthIn(b.s, b.v, 0), 1000, b), 0);
  }
  assert.equal(turnAt(0.1), 0);
  assert.equal(turnAt(1), 1);
});

test('blocks face out of the body from every side', () => {
  const deg = (s: number, v: number) => Math.round((outwardOf(s, v, [1, 0], [0, 1]) * 180) / Math.PI);
  assert.deepEqual([deg(1, 0.5), deg(0.5, 1), deg(0, 0.5), deg(0.5, 0)], [0, 90, 180, -90]);
});

test('a block turns the short way round', () => {
  const near = (a: number, b: number) => assert.ok(Math.abs(Math.sin((a - b) / 2)) < 1e-9, `${a} ${b}`);
  near(turned(3, -3, 0.5), Math.PI);
  near(turned(0, 1, 0.25), 0.25);
  near(turned(0.4, 0.4 + 2 * Math.PI, 0.5), 0.4);
});

test('a rough edge only gives inward, meets itself, and moves slowly', () => {
  for (let i = 0; i <= 200; i++) { const r = roughAt(i / 200, 40000, 3); assert.ok(r >= 0 && r <= 1); }
  assert.ok(Math.abs(roughAt(0, 40000, 3) - roughAt(1, 40000, 3)) < 1e-9);
  assert.ok(Math.abs(roughAt(0.3, 40000, 3) - roughAt(0.3, 40050, 3)) < 0.02);
});
