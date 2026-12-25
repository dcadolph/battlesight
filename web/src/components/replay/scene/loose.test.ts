/// <reference types="node" />
// Tests for a mass that has come apart: how its people leave the body, move about, and go round
// whoever stands among them.
// Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/loose.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { frameOf, pieceAt } from './engine.ts';
import { inPoly } from './leads.ts';
import { crowdOf, type Foe, FRAYED, goneAt, leftOf, looseAt, roundFoe } from './loose.ts';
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

/** bodyAt returns the place at share u across a body and v from its rear to its front. */
function bodyAt(o: { front: [number, number][]; rear: [number, number][] }, u: number, v: number): [number, number] {
  const s = stepAt(u), j = Math.floor(s), q = s - j;
  return [0, 1].map((c) => {
    const rear = o.rear[j][c] + (o.rear[j + 1][c] - o.rear[j][c]) * q, front = o.front[j][c] + (o.front[j + 1][c] - o.front[j][c]) * q;
    return rear + (front - rear) * v;
  }) as [number, number];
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
  const loose = 0.25, { o, people } = crowd(8000, [], loose), flecks = flecksOf(1), last = o.front.length - 1, parts = leftOf(o, loose, 1);
  const left = new Set(people.map((p) => p.nth));
  assert.ok(left.size > 20 && left.size < MOST - 20, `${left.size} have left`);
  for (let i = 0; i < MOST; i++) {
    const s = stepAt(flecks[i].u) / last, at = goneAt(s, flecks[i].v, 1);
    assert.equal(left.has(i), loose > at, `person ${i}`);
    // Whoever is not right at the edge stands in a piece that is left, or has left them all.
    if (Math.abs(at - loose) > 0.02) assert.equal(left.has(i), !parts.some((q) => inPoly(bodyAt(o, flecks[i].u, flecks[i].v), q.ring)), `person ${i}`);
  }
  for (const p of people.filter((x) => x.out < 0.2)) {
    const [x, y] = bodyAt(o, flecks[p.nth].u, flecks[p.nth].v);
    assert.ok(Math.hypot(p.x - x, p.y - y) < 3, `person ${p.nth} starts ${Math.hypot(p.x - x, p.y - y).toFixed(1)} m off`);
  }
});

/** areaOf returns the area inside a ring, under 0 when it runs the other way round. */
const areaOf = (r: [number, number][]) => r.reduce((a, p, i) => { const q = r[(i + r.length - 1) % r.length]; return a + (q[0] * p[1] - p[0] * q[1]) / 2; }, 0);

/** whole returns a body with its outline, for each of eight shapes. */
const whole = Array.from({ length: 8 }, (_, k) => {
  const p = body(), st = pieceAt(f, ch, p, 8000);
  return { k, o: massPoints(ch, p, st, massAt(f, p, st, 8000), 8000, k) };
});

test('a body frays from the side it faces, and its rear middle goes last', () => {
  for (const { k } of whole) {
    const row = (v: number, from = 0.1, to = 0.9) => { let a = 0; for (let i = 0; i <= 40; i++) a += goneAt(from + ((to - from) * i) / 40, v, k) / 41; return a; };
    assert.ok(row(0.95) < 0.5 * row(0.5) && row(0.5) < row(0.15), `seed ${k}: ${row(0.95).toFixed(2)} ${row(0.5).toFixed(2)} ${row(0.15).toFixed(2)}`);
    assert.ok(row(0.2, 0.4, 0.6) > row(0.2, 0, 0.2) && row(0.2, 0.4, 0.6) > row(0.2, 0.8, 1), `seed ${k}: an end outlasts the middle`);
  }
});

test('what is left of a body gets smaller by even steps, from all of it to nothing', () => {
  for (const { k, o } of whole) {
    const all = (l: number) => leftOf(o, l, k).reduce((a, q) => a + Math.abs(areaOf(q.ring)), 0), full = all(0), step = 0.004;
    assert.deepEqual(leftOf(o, 0, k).map((q) => q.ring), [[...o.front, ...o.rear.slice().reverse()]], 'a whole body is left as it is');
    assert.deepEqual(leftOf(o, FRAYED, k), [], 'nothing is left of it in the end');
    assert.ok(all(1e-6) > 0.99 * full && all(0.98 * FRAYED) > 0, 'it takes all the time it is given');
    for (let l = 0; l < FRAYED; l += step) {
      const went = (all(l) - all(l + step)) / full;
      assert.ok(went > -1e-6 && went < 0.025, `seed ${k} loose ${l.toFixed(3)}: ${went.toFixed(3)} went at once`);
      assert.ok(Math.abs(all(l) / full - (1 - l / FRAYED)) < 0.08, `seed ${k} loose ${l.toFixed(3)}: ${(all(l) / full).toFixed(2)} left`);
    }
  }
});

test('a fraying body breaks into pieces with no hole in them and no side cut straight', () => {
  for (const { k, o } of whole) assert.ok([0.1, 0.2, 0.3, 0.4, 0.5, 0.55].some((l) => leftOf(o, l, k).length > 1), `seed ${k} never breaks up`);
  for (const { k, o } of whole) for (let l = 0.03; l < FRAYED; l += 0.03) for (const { ring, front } of leftOf(o, l, k)) {
    // A hole's ring would run the other way round from a piece's.
    assert.ok(areaOf(ring) * areaOf(leftOf(o, 1e-6, k)[0].ring) > 0, `seed ${k} loose ${l.toFixed(2)}: a hole`);
    for (const run of front) for (let i = 0; i < run.length; i++) {
      const j = run.findIndex((p, n) => n > i && Math.hypot(p[0] - run[i][0], p[1] - run[i][1]) > LEN / 3);
      if (j < 0) break;
      const [ax, ay] = run[i], dx = run[j][0] - ax, dy = run[j][1] - ay, long = Math.hypot(dx, dy);
      const off = Math.max(...run.slice(i, j).map(([x, y]) => Math.abs((x - ax) * dy - (y - ay) * dx) / long));
      assert.ok(off > long / 100, `seed ${k} loose ${l.toFixed(2)}: straight for ${long.toFixed(0)} m`);
    }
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
