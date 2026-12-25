/// <reference types="node" />
// Tests for a mass that has come apart: how its people leave the body, move about, and go round
// whoever stands among them.
// Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/loose.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { frameOf, pieceAt } from './engine.ts';
import { crowdOf, type Foe, FRAYED, frayAt, goneAt, leftOf, looseAt, roundFoe } from './loose.ts';
import { flecksOf, massAt, massPoints, stepAt } from './mass.ts';
import type { Chapter, Piece } from './types.ts';

const f = frameOf({ frame: [0, 0] });
const ch = { endMs: 20000, effects: [] } as unknown as Chapter;
const LEN = 500, DEPTH = 300, MOST = 200;

/** body returns a mass that goes 300 m west in ten seconds and comes apart as it goes. */
function body(): Piece {
  const key = (t: number, lon: number, loose?: number) => ({ t, lat: 0, lon, face: 180, len: LEN, depth: DEPTH, loose });
  return {
    id: 'm', side: 'z', kind: 'mass', name: 'M', strength: 3000,
    keys: [key(0, 0.01), key(2000, 0.01), key(12000, 0.01 - 300 / f.mlon, 1)],
  } as unknown as Piece;
}

/** crowd returns the people of a mass at t, with the body they left. */
function crowd(t: number, foes: Foe[] = [], loose = looseAt(body(), t), n = MOST) {
  const p = body(), st = pieceAt(f, ch, p, t), m = massAt(f, p, st, t), o = massPoints(ch, p, st, m, t, 1);
  return { st, o, people: crowdOf(o, st, m, loose, t, 1, n, foes) };
}

/** foeAt returns a body of the other side that stands off from the middle of the mass at t. */
function foeAt(t: number, east = 0, north = 0): Foe {
  const st = pieceAt(f, ch, body(), t);
  return { x: st.x + east, y: st.y + north, face: 30, len: 58, depth: 42, hold: 1 };
}

test('a mass comes apart between its keys and stays as its last key says', () => {
  assert.equal(looseAt(body(), 0), 0);
  assert.equal(looseAt(body(), 2000), 0);
  const mid = looseAt(body(), 7000);
  assert.ok(mid > 0.3 && mid < 0.7, `${mid}`);
  assert.equal(looseAt(body(), 20000), 1);
});

test('no one shows while the body is whole, and everyone has left it once it has frayed away', () => {
  assert.equal(crowd(1000).people.length, 0);
  assert.equal(crowd(8000, [], FRAYED).people.length, MOST);
});

test('people leave where the fraying edge passes them, and start from their places in the body', () => {
  const loose = 0.25, { o, people } = crowd(8000, [], loose), flecks = flecksOf(1), last = o.front.length - 1;
  const left = new Set(people.map((p) => p.nth));
  assert.ok(left.size > 20 && left.size < MOST - 20, `${left.size} have left`);
  for (let i = 0; i < MOST; i++) {
    const s = stepAt(flecks[i].u) / last;
    assert.equal(left.has(i), flecks[i].v > 1 - frayAt(loose, s, 1), `person ${i}`);
    assert.equal(left.has(i), loose > goneAt(s, flecks[i].v, 1), `person ${i}`);
  }
  for (const p of people.filter((x) => x.out < 0.2)) {
    const { u, v } = flecks[p.nth], s = stepAt(u), j = Math.floor(s), q = s - j;
    const [x, y] = [0, 1].map((c) => {
      const rear = o.rear[j][c] + (o.rear[j + 1][c] - o.rear[j][c]) * q, front = o.front[j][c] + (o.front[j + 1][c] - o.front[j][c]) * q;
      return rear + (front - rear) * v;
    });
    assert.ok(Math.hypot(p.x - x, p.y - y) < 3, `person ${p.nth} starts ${Math.hypot(p.x - x, p.y - y).toFixed(1)} m off`);
  }
});

test('a body frays from its front to its rear, unevenly and never back', () => {
  for (const s of [0, 0.3, 0.5, 0.8, 1]) {
    assert.equal(frayAt(0, s, 1), 0);
    assert.equal(frayAt(FRAYED, s, 1), 1);
    for (let l = 0; l < FRAYED; l += 0.01) assert.ok(frayAt(l + 0.01, s, 1) >= frayAt(l, s, 1));
  }
  const edge = Array.from({ length: 41 }, (_, i) => frayAt(FRAYED / 2, i / 40, 1));
  assert.ok(Math.max(...edge) - Math.min(...edge) > 0.2, 'the edge has tongues');
});

/** reach returns how far apart the ends of a piece stand and how deep it is on average, as shares of
 * the length and depth of the body it is left from. */
function reach(o: { front: [number, number][]; rear: [number, number][] }): [number, number] {
  const ring = [...o.front, ...o.rear.slice().reverse()], ys = ring.map((p) => p[1]), wide = Math.max(...ys) - Math.min(...ys);
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) area += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return [wide / LEN, Math.abs(area) / 2 / wide / DEPTH];
}

test('a body closes in from its ends as it frays, and never leaves a ribbon along its rear', () => {
  const p = body(), st = pieceAt(f, ch, p, 8000), m = massAt(f, p, st, 8000);
  for (let k = 0; k < 8; k++) {
    const o = massPoints(ch, p, st, m, 8000, k);
    assert.deepEqual(leftOf(o, 0, k), [o], 'a whole body is left as it is');
    assert.deepEqual(leftOf(o, FRAYED, k), [], 'nothing is left of it in the end');
    assert.ok(leftOf(o, 0.97 * FRAYED, k).length > 0, 'it takes all the time it is given');
    for (let l = 0.02; l < FRAYED; l += 0.01) for (const part of leftOf(o, l, k)) {
      // The thinner it gets, the shorter it is.
      const [wide, deep] = reach(part);
      assert.ok(wide < 0.35 + 2 * deep, `seed ${k} loose ${l.toFixed(2)}: ${wide.toFixed(2)} of its length, ${deep.toFixed(2)} of its depth`);
    }
  }
});

test('the pieces left of a body change a little at a time, and each comes to a point', () => {
  const p = body(), st = pieceAt(f, ch, p, 8000), m = massAt(f, p, st, 8000), step = 0.004;
  for (let k = 0; k < 8; k++) {
    const o = massPoints(ch, p, st, m, 8000, k), all = (l: number) => leftOf(o, l, k).reduce((a, q) => a + reach(q)[0] * reach(q)[1], 0);
    for (let l = 0; l < FRAYED; l += step) assert.ok(Math.abs(all(l + step) - all(l)) < 0.03, `seed ${k} loose ${l.toFixed(3)}`);
    for (const part of leftOf(o, 0.4, k)) for (const i of [0, part.front.length - 1]) assert.deepEqual(part.front[i], part.rear[i]);
  }
});

test('people never jump from one frame to the next, with someone among them or not', () => {
  for (const foes of [[], [foeAt(8000)]]) for (let t = 1000; t < 15000; t += 1000 / 60) {
    const a = crowd(t, foes).people, b = new Map(crowd(t + 1000 / 60, foes).people.map((p) => [p.nth, p]));
    // Someone whose way leads over the very middle of a foe swings round it, and does so out of sight.
    for (const p of a) {
      const q = b.get(p.nth), far = q ? Math.hypot(p.x - q.x, p.y - q.y) : 0;
      assert.ok(q && far * p.out < 3, `person ${p.nth} at ${t.toFixed(0)}: ${far.toFixed(1)} m, ${p.out.toFixed(2)} shown`);
    }
  }
});

test('the crowd is round, with no one off in its corners', () => {
  const { st, people } = crowd(15000);
  const inCorner = people.filter((p) => Math.abs(p.x - st.x) > 0.52 * DEPTH && Math.abs(p.y - st.y) > 0.52 * LEN);
  assert.equal(inCorner.length, 0);
});

test('people leave the ground of a body among them and close round every side of it', () => {
  for (const [east, north] of [[0, 0], [60, 90], [-70, -60]]) {
    const foe = foeAt(15000, east, north), { people } = crowd(15000, [foe]), r = (foe.face * Math.PI) / 180;
    const sides = [0, 0, 0, 0];
    for (const p of people) {
      const dx = p.x - foe.x, dy = p.y - foe.y, a = dx * Math.cos(r) + dy * Math.sin(r), b = -dx * Math.sin(r) + dy * Math.cos(r);
      assert.ok(Math.abs(a) > foe.depth / 2 || Math.abs(b) > foe.len / 2, 'someone stands on the body');
      if (Math.hypot(dx, dy) > foe.len * 1.5) continue;
      sides[Math.abs(a) / foe.depth > Math.abs(b) / foe.len ? (a > 0 ? 0 : 1) : b > 0 ? 2 : 3]++;
      const toward = -(dx * p.way[0] + dy * p.way[1]) / Math.hypot(dx, dy);
      if (Math.hypot(dx, dy) < foe.len) assert.ok(toward > 0.3, `someone against the body looks away: ${toward.toFixed(2)}`);
    }
    assert.ok(sides.filter((n) => n > 0).length >= 3, `sides ${sides}`);
  }
});

test('people close in as the body among them goes', () => {
  const foe = foeAt(15000), at: [number, number] = [foe.x + 20, foe.y + 10];
  const far = (hold: number) => { const [[x, y]] = roundFoe(at, { ...foe, hold }, 0.3); return Math.hypot(x - foe.x, y - foe.y); };
  assert.ok(far(1) > far(0.5) && far(0.5) > far(0));
  assert.ok(Math.abs(far(0) - Math.hypot(20, 10)) < 1e-9);
});

test('fewer people are the same people', () => {
  const all = crowd(15000).people, some = crowd(15000, [], 1, 60).people;
  assert.equal(some.length, 60);
  some.forEach((p, i) => assert.deepEqual(p, all[i]));
});
