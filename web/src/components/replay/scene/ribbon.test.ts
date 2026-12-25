/// <reference types="node" />
// Tests for the body whose front bends: its curve, its keys, its least size, and the side it faces.
// Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/ribbon.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { frameOf, legAt, pieceAt } from './engine.ts';
import { companiesOf, curveOf, edgesAt, facesAt, keepCompanies, middleOf, outlineOf, RIBBON_POINTS, ribbonAt, SLICES, stirAt, trembleAt, TURN_MS } from './ribbon.ts';
import type { View } from './ribbon.ts';
import type { Chapter, Key, Piece, RibbonFace, RibbonGrain } from './types.ts';

const f = frameOf({ frame: [0, 0] });
const ch = { endMs: 60000, effects: [] } as unknown as Chapter;
const ALONG = [-450, -300, -150, 0, 150, 300, 450];
const BOW = [0, 90, 150, 170, 150, 90, 0], FLAT = [0, 0, 0, 0, 0, 0, 0], HOLLOW = [0, -90, -150, -170, -150, -90, 0];

/** key returns a key of a body 900 m long at the frame's middle, facing east. */
function key(t: number, ahead: number[], depth = 60, more: Partial<Key> = {}): Key {
  return { t, lat: 0, lon: 0, face: 0, len: 900, depth, front: ALONG.map((x, i) => [x, ahead[i]]), depths: ALONG.map(() => depth), ...more } as Key;
}

/** body returns a ribbon of a grain with the keys given. */
function body(grain: RibbonGrain, keys: Key[], more: Partial<Piece> = {}): Piece {
  return { id: 'r', side: 'z', kind: 'ribbon', name: 'R', grain, keys, ...more } as unknown as Piece;
}

/** view returns a flat view straight down at ppm pixels to a meter. */
function view(ppm: number, phone: boolean): View {
  return { P: (x: number, y: number) => [x * ppm, -y * ppm], ppm, phone } as unknown as View;
}

/** thickness returns how thick an outline is on the screen at slice k, square to its front. */
function thickness(p: Piece, v: View, t: number, k: number): number {
  const o = outlineOf(p, ribbonAt(f, p, t), v), s = (q: [number, number]) => v.P(q[0], q[1]);
  const a = s(o.front[Math.max(0, k - 1)]), b = s(o.front[Math.min(SLICES, k + 1)]), m = s(o.front[k]), r = s(o.rear[k]);
  return Math.abs((r[0] - m[0]) * (b[1] - a[1]) - (r[1] - m[1]) * (b[0] - a[0])) / Math.hypot(b[0] - a[0], b[1] - a[1]);
}

test('curveOf passes through every point, by the figures the checker holds too', () => {
  const xs = [-420, -300, -150, 0, 130, 290, 420], ys = [0, 60, 150, 190, 140, 70, -10], c = curveOf(xs, ys);
  assert.equal(c.length, 49);
  ys.forEach((y, i) => assert.ok(Math.abs(c[i * 8] - y) < 1e-9));
  for (const [k, want] of [[4, 29], [12, 107.083], [20, 179.667], [29, 162.656], [44, 31.944]]) assert.ok(Math.abs(c[k] - want) < 0.001, `step ${k} is ${c[k]}`);
});

test('a front that is level at every point stays level between them', () => {
  assert.ok(curveOf(ALONG, FLAT).every((y) => y === 0));
});

test('ribbonAt goes from bow through flat to hollow, slow at each end', () => {
  const p = body('companies', [key(0, BOW), key(8000, FLAT), key(16000, HOLLOW)]), mid = (t: number) => ribbonAt(f, p, t).ahead[24];
  assert.deepEqual([0, 8000, 16000].map(mid), [170, 0, -170]);
  assert.equal(mid(4000), 85);
  assert.ok(170 - mid(800) < 6 && mid(4400) < 85 - 8, 'it starts slow and is quickest halfway');
  for (let t = 0; t < 16000; t += 250) assert.ok(mid(t + 250) <= mid(t), `it goes back out at ${t}`);
});

test('a shift and a turn move the whole plan', () => {
  const p = body('files', [key(0, BOW), key(1000, BOW, 60, { lat: 0.001, face: 90 })]), a = outlineOf(p, ribbonAt(f, p, 0), view(1, false)), b = outlineOf(p, ribbonAt(f, p, 1000), view(1, false));
  a.front.forEach(([x, y], i) => {
    assert.ok(Math.abs(b.front[i][0] + y) < 1e-6 && Math.abs(b.front[i][1] - x - 0.001 * f.mlat) < 1e-6);
  });
});

test('the far edge stands straight back from the front all along it', () => {
  const p = body('files', [key(0, BOW)]), o = outlineOf(p, ribbonAt(f, p, 0), view(1, false));
  assert.equal(o.front.length, SLICES + 1);
  o.front.forEach(([x, y], i) => assert.ok(Math.abs(x - o.rear[i][0] - 60) < 1e-6 && Math.abs(y - o.rear[i][1]) < 1e-9));
});

test('no body draws thinner than a viewer can see, at any distance, and its front never leaves its place', () => {
  for (const grain of ['files', 'companies', 'parts'] as const) for (const phone of [false, true]) for (const ppm of [0.05, 0.1, 0.2, 0.5, 1, 2]) for (const at of [0, 8000, 16000]) {
    const p = body(grain, [key(0, BOW, 25), key(8000, FLAT, 25), key(16000, HOLLOW, 25)]), v = view(ppm, phone);
    const near = outlineOf(p, ribbonAt(f, p, at), view(9, phone)), o = outlineOf(p, ribbonAt(f, p, at), v);
    assert.deepEqual(o.front, near.front);
    for (let k = 0; k <= SLICES; k++) assert.ok(thickness(p, v, at, k) >= (phone ? 7 : 9) - 1e-6, `${grain} at ${ppm}, slice ${k}: ${thickness(p, v, at, k)}`);
  }
});

test('a body of companies draws thinner than a close one of no less depth at every size', () => {
  for (const phone of [false, true]) for (let ppm = 0.05; ppm < 3; ppm *= 1.3) {
    const thin = body('companies', [key(0, FLAT, 30)]), close = body('files', [key(0, FLAT, 60)]), v = view(ppm, phone), mid = SLICES / 2;
    assert.ok(thickness(thin, v, 0, mid) <= 0.8 * thickness(close, v, 0, mid), `at ${ppm}: ${thickness(thin, v, 0, mid)} by ${thickness(close, v, 0, mid)}`);
  }
});

test('facesAt goes from one side to the other over the time before the key that turns it', () => {
  const keys = [key(0, FLAT), key(10000, FLAT), key(12000, FLAT, 60, { faces: 'left' }), key(20000, FLAT, 60, { faces: 'left' })];
  const at = (t: number, s: RibbonFace) => facesAt(keys, t)[s];
  for (const t of [0, 9000, 12000 - TURN_MS]) assert.deepEqual(facesAt(keys, t), { front: 1, left: 0, right: 0 });
  for (const t of [12000, 15000, 30000]) assert.deepEqual(facesAt(keys, t), { front: 0, left: 1, right: 0 });
  for (let t = 12000 - TURN_MS; t < 12000; t += 50) assert.ok(at(t + 50, 'front') <= at(t, 'front') && at(t + 50, 'left') >= at(t, 'left'));
  assert.ok(at(12000 - TURN_MS / 2, 'front') < 0.2 && at(12000 - TURN_MS / 2, 'left') < 0.2, 'the two never light together');
});

test('a body closes up from its gap to the room its grain keeps', () => {
  const p = body('files', [key(0, FLAT, 60, { gap: 0.6 }), key(1000, FLAT)]);
  assert.equal(ribbonAt(f, p, 0).gap, 0.6);
  assert.ok(Math.abs(ribbonAt(f, p, 500).gap - 0.45) < 1e-9);
  assert.equal(ribbonAt(f, p, 1000).gap, 0.3);
  assert.equal(ribbonAt(f, body('parts', [key(0, FLAT)]), 0).gap, 0);
});

test('companiesOf counts the companies of an open body and not the room between them', () => {
  const close = body('files', [key(0, FLAT, 220, { len: 1650 })]), open = body('files', [key(0, FLAT, 220, { len: 2310, gap: 0.5 }), key(1000, FLAT, 220, { len: 1650 })]);
  assert.equal(companiesOf(open), companiesOf(close));
});

test('companiesOf holds while a body opens out, bends and narrows', () => {
  assert.equal(companiesOf(body('companies', [key(0, BOW, 50), key(1000, FLAT, 50, { len: 400 })])), companiesOf(body('companies', [key(0, FLAT, 50)])));
  assert.equal(companiesOf(body('companies', [key(0, FLAT, 130, { len: 500 }), key(1000, FLAT, 50)])), companiesOf(body('companies', [key(0, FLAT, 50)])));
  assert.equal(companiesOf(body('companies', [key(0, BOW, 50)])) % 2, 0);
  assert.equal(companiesOf(body('files', [key(0, BOW)])) % 8, 0);
  assert.equal(companiesOf(body('parts', [key(0, FLAT)])), 1);
});

test('keepCompanies gives a body the most companies it has in any chapter, and leaves other kinds alone', () => {
  const wide = body('files', [key(0, FLAT, 220, { len: 1650 })]), narrow = body('files', [key(0, FLAT, 240, { len: 1340 })]), other = { ...body('files', [key(0, FLAT)]), id: 'other' };
  const horse = { ...wide, kind: 'horse' } as Piece, most = companiesOf(wide);
  assert.notEqual(companiesOf(narrow), most);
  const own = companiesOf(other);
  keepCompanies([{ pieces: [wide, horse] }, { pieces: [narrow, other] }]);
  assert.deepEqual([wide, narrow, other].map((p) => companiesOf(p)), [most, most, own]);
  assert.equal(horse.companies, undefined);
});

test('the front trembles only in a fight, and only back from its line', () => {
  const p = body('files', [key(0, FLAT)], { states: [{ kind: 'fight', from: 5000, to: 9000 }] } as Partial<Piece>);
  assert.deepEqual([0, 5000, 5500, 8500, 9000, 12000].map((t) => stirAt(p, t)), [0, 0, 1, 1, 0, 0]);
  for (let s = 0; s <= 1; s += 0.02) for (let t = 0; t < 8000; t += 170) assert.ok(trembleAt(s, t, 1.3) >= 0 && trembleAt(s, t, 1.3) <= 1);
});

test('middleOf puts a hollow body where it draws, not at its own place', () => {
  const p = body('files', [key(0, HOLLOW)]), st = middleOf(f, outlineOf(p, ribbonAt(f, p, 0), view(1, false)), pieceAt(f, ch, p, 0));
  assert.ok(Math.abs(st.x + 200) < 1e-6 && Math.abs(st.y) < 1e-6 && Math.abs(st.len - 900) < 1e-6 && Math.abs(st.depth - 60) < 1e-6);
});

test('legAt gives the keys around a time and the eased share between them', () => {
  const keys = [key(0, FLAT), key(1000, FLAT), key(3000, FLAT, 60, { ease: 'linear' })], leg = (t: number) => { const { a, b, u } = legAt(keys, t); return [a.t, b.t, u]; };
  assert.deepEqual(leg(250), [0, 1000, 0.125]);
  assert.deepEqual(leg(1500), [1000, 3000, 0.25]);
  assert.equal(leg(-1)[2], 0);
  assert.equal(keys[0].front!.length, RIBBON_POINTS);
});

test('edgesAt brings the edges of the companies in as they part, and some edge is always full', () => {
  const cases: { Open: number; Want: [number, number]; Why: string }[] = [
    { Open: 0, Want: [0, 1], Why: 'a close body has the edge around it alone' },
    { Open: 0.05, Want: [0.1, 1], Why: 'companies that barely part show a faint edge, not a dark one' },
    { Open: 0.5, Want: [1, 1], Why: 'half open, both are full' },
    { Open: 1, Want: [1, 0], Why: 'a body stood open has no line across the room between its companies' },
  ];
  for (const { Open, Want, Why } of cases) assert.deepEqual(edgesAt(Open).map((v) => +v.toFixed(6)), Want, Why);
  for (let k = 0; k < 100; k++) {
    const a = edgesAt(k / 100), b = edgesAt((k + 1) / 100);
    assert.equal(Math.max(...a), 1);
    assert.ok(Math.abs(a[0] - b[0]) < 0.03 && Math.abs(a[1] - b[1]) < 0.03, `no step at ${k}`);
  }
});
