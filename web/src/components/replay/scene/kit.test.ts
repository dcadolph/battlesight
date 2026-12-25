/// <reference types="node" />
// Tests for the 1914 kit's pure rules: the true footprint and fixed mark switch, and the air
// sortie's flight, checked as Unit 24 lists. Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/kit.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { luminance } from '../look.ts';
import { artTurn, BLOCK_CASE_PX, BLOCK_HALO_PX, blockDepthPx, blockHalf, BURN_IN_MS, burnAt, CASE_DARK, CASE_LIGHT, COMPANY_BLOCK_PX, coverOf, craftYaw, fadeRuns, flameTongues, flightPath, GRAZE_DEPTH, GRAZE_REACH, grazeAt, groundShot, hullTurn, isKit, joinPosts, KIT_ART, KIT_ART_MARK_PX, KIT_PLAN, KIT_TWO_TONE, wakeFoam, YAW_DEG, YAW_SWAY_DEG, KIT_MARK_DEPTH_PX, KIT_MARK_PX, KIT_MIN_PX, KIT_SETS, kitSize, looseAlpha, lostParts, shotsAt, smokeAt, SMOKE_PUFFS, SORTIE_ART, SORTIE_PX, sortieAt, spanRing, tankUnder, tideEdge, zigzag } from './kit.ts';
import type { PostMark, SortiePath } from './kit.ts';

type Pt = [number, number];

// One unit is one px here, so the checks read in px.
const OUT: SortiePath = { route: [[0, 0], [400, 120], [800, 0]], from: 1000, ms: 6000, returns: true, count: 5, spacing: 14, turn: 8 };

/** near returns the distance between two points. */
const near = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

test('every kit picture belongs to a kind or a sortie, and every set names known pictures', () => {
  const used = new Set([...Object.values(KIT_SETS).flat(), ...SORTIE_ART]);
  assert.deepEqual([...used].sort(), Object.keys(KIT_ART).sort());
  assert.ok(isKit('company') && isKit('obstacles') && !isKit('foot') && !isKit('tank'));
});

test('a kind draws at its true footprint from 14 px and as its fixed mark below', () => {
  assert.deepEqual(kitSize('company', 140, 30, 0.1, false), { mark: false, px: 14 });
  assert.deepEqual(kitSize('company', 139, 30, 0.1, false), { mark: true, px: KIT_MARK_PX.company[0] });
  // A ship's footprint is its length, the key's depth, not its beam.
  assert.deepEqual(kitSize('warship', 11, 106, 0.5, true), { mark: false, px: 106 * 0.5 });
  // A vehicle or ship never draws under its mark: a true length of 21 px still draws the mark.
  assert.deepEqual(kitSize('warship', 11, 106, 0.2, true), { mark: true, px: KIT_MARK_PX.warship[1] });
  assert.equal(kitSize('craft', 3, 11, 0.2, true).mark, true);
  assert.equal(kitSize('craft', 3, 11, 0.2, true).px, KIT_MARK_PX.craft[1]);
  assert.ok(KIT_MIN_PX === 14);
});

test('marks step up in size from tank to landing craft to warship, from 28 px on a desk and 22 on a phone', () => {
  for (const i of [0, 1]) {
    assert.ok(KIT_MARK_PX.armor[i] < KIT_MARK_PX.craft[i] && KIT_MARK_PX.craft[i] < KIT_MARK_PX.warship[i]);
    assert.ok(KIT_MARK_PX.armor[i] >= [28, 22][i] && SORTIE_PX[i] >= [28, 22][i]);
    assert.ok(KIT_MARK_DEPTH_PX[i] * 2.6 >= KIT_MARK_PX.company[i]);
  }
});

test('(a) every aircraft starts at the origin and a flight that returns ends there', () => {
  const s0 = sortieAt(OUT, OUT.from).sprites, s1 = sortieAt(OUT, OUT.from + OUT.ms).sprites;
  assert.equal(s0.length, 5);
  for (const sp of [...s0, ...s1]) assert.ok(near([sp.x, sp.y], [0, 0]) <= 1, `sprite at ${sp.x}, ${sp.y}`);
  const one = { ...OUT, returns: false };
  for (const sp of sortieAt(one, one.from + one.ms).sprites) assert.ok(near([sp.x, sp.y], [800, 0]) <= 1);
});

test('(a) control: a flight marked as not returning does not come home', () => {
  const one = { ...OUT, returns: false }, end = sortieAt(one, one.from + one.ms).sprites[0];
  assert.ok(near([end.x, end.y], [0, 0]) > 1);
});

test('(b) at the strike time the lead is within 2 px of the target', () => {
  const at = sortieAt(OUT, 0).strike, lead = sortieAt(OUT, at).sprites[0];
  assert.ok(at > OUT.from && at < OUT.from + OUT.ms);
  assert.ok(near([lead.x, lead.y], [800, 0]) <= 2, `lead ${near([lead.x, lead.y], [800, 0])} px off`);
});

test('(c) no heading jumps over 30 degrees between frames at 60 a second', () => {
  let last: number | null = null, worst = 0;
  for (let t = OUT.from; t <= OUT.from + OUT.ms; t += 1000 / 60) {
    const h = sortieAt(OUT, t).sprites[0].heading;
    if (last !== null) {
      let d = Math.abs(h - last) % (2 * Math.PI);
      if (d > Math.PI) d = 2 * Math.PI - d;
      worst = Math.max(worst, (d * 180) / Math.PI);
    }
    last = h;
  }
  assert.ok(worst <= 30, `worst jump ${worst.toFixed(1)} degrees`);
});

test('(d) the out and home tracks lie 6 px or more apart at their middles', () => {
  const { pts, outLen } = flightPath(OUT);
  let run = 0, out: Pt | null = null;
  for (let i = 1; i < pts.length && !out; i++) {
    run += near(pts[i], pts[i - 1]);
    if (run >= outLen / 2) out = pts[i];
  }
  const gap = Math.min(...pts.slice(Math.floor(pts.length / 2)).map((p) => near(p, out!)));
  assert.ok(gap >= 6, `gap ${gap.toFixed(1)} px`);
});

test('(e) the V holds its spacing within 1 px while it cruises', () => {
  for (const t of [2000, 3000, 5000]) {
    const [lead, w1, w2] = sortieAt(OUT, t).sprites;
    for (const w of [w1, w2]) assert.ok(Math.abs(near([lead.x, lead.y], [w.x, w.y]) - OUT.spacing * Math.SQRT2) <= 1);
  }
});

test('a sortie draws nothing outside its time', () => {
  assert.equal(sortieAt(OUT, OUT.from - 1).sprites.length, 0);
  assert.equal(sortieAt(OUT, OUT.from + OUT.ms + 1).sprites.length, 0);
});

test('smoke rises, drifts along its line, and clears, with no puff off the line', () => {
  const line: Pt[] = [[0, 0], [1000, 0]];
  assert.equal(smokeAt(line, 2000, 10000, 1999).length, 0);
  assert.equal(smokeAt(line, 2000, 10000, 12001).length, 0);
  const rising = smokeAt(line, 2000, 10000, 2300), full = smokeAt(line, 2000, 10000, 6000);
  assert.equal(full.length, SMOKE_PUFFS);
  assert.ok(Math.max(...rising.map((p) => p.a)) < Math.max(...full.map((p) => p.a)));
  for (const p of full) assert.ok(p.x >= 0 && p.x <= 1000 && Math.abs(p.y) <= 30);
  // A puff drifts toward the line's end over a second.
  const a = smokeAt(line, 2000, 10000, 6000)[0], b = smokeAt(line, 2000, 10000, 7000)[0];
  assert.ok(b.x > a.x);
});

test('a sector span keeps both ends on its ground line under a keystone camera', () => {
  // A stand-in tilted camera: ground farther up the screen draws narrower.
  const P = (x: number, y: number): Pt => { const k = 1 / (1 + y / 2000); return [500 + x * k, 400 - y * k]; };
  // Facing 300 degrees: the ground line runs 30 degrees off east, so the keystone skews it.
  const x = 400, y = 600, face = 300, a = (face * Math.PI) / 180;
  const ring = spanRing(P, x, y, face, 500, 10);
  const l = P(x - Math.sin(a) * 500, y + Math.cos(a) * 500), r = P(x + Math.sin(a) * 500, y - Math.cos(a) * 500);
  // The bar's middle line runs through the projected ground ends.
  assert.ok(near([(ring[0][0] + ring[3][0]) / 2, (ring[0][1] + ring[3][1]) / 2], l) < 1e-6);
  assert.ok(near([(ring[1][0] + ring[2][0]) / 2, (ring[1][1] + ring[2][1]) / 2], r) < 1e-6);
  // The front edge lies on the side the piece faces.
  const side = (p: Pt) => Math.sign((r[0] - l[0]) * (p[1] - l[1]) - (r[1] - l[1]) * (p[0] - l[0]));
  assert.equal(side(ring[0]), side(P(x + Math.cos(a) * 50, y + Math.sin(a) * 50)));
});

test('a sector company block is never smaller than its least size, and takes its true size when wider', () => {
  const cases: { name: string; len: number; depth: number; ppm: number; phone: boolean; half: number; dep: number }[] = [
    { name: 'far out on a desk, the least size holds', len: 150, depth: 25, ppm: 0.2, phone: false, half: 140, dep: 18 },
    { name: 'far out on a phone, the phone least size holds', len: 150, depth: 25, ppm: 0.2, phone: true, half: 110, dep: 15 },
    { name: 'close in, the true frontage and depth hold', len: 150, depth: 25, ppm: 1, phone: false, half: 75, dep: 25 },
  ];
  for (const c of cases) {
    assert.equal(blockHalf(c.len, c.ppm, c.phone), c.half, c.name);
    assert.equal(blockDepthPx(c.depth, c.ppm, c.phone), c.dep, c.name);
  }
});

test('a block loses its parts nearest the loss point first, one after another, and a small share still loses one', () => {
  const cases: { name: string; n: number; losses: number; at: number; p: number; want: number[] }[] = [
    { name: 'no losses', n: 6, losses: 0, at: 0, p: 1, want: [0, 0, 0, 0, 0, 0] },
    { name: 'two thirds at the middle, done', n: 6, losses: 2 / 3, at: 0, p: 1, want: [0, 1, 1, 1, 1, 0] },
    { name: 'two thirds at the middle, halfway', n: 6, losses: 2 / 3, at: 0, p: 0.5, want: [0, 0, 1, 1, 0, 0] },
    { name: 'a ninth at the right end still loses one part', n: 6, losses: 1 / 9, at: 0.5, p: 1, want: [0, 0, 0, 0, 0, 1] },
    { name: 'a quarter at the left end, partway', n: 6, losses: 0.25, at: -0.4, p: 0.75, want: [1, 0.5, 0, 0, 0, 0] },
    { name: 'before the waver', n: 6, losses: 2 / 3, at: 0, p: 0, want: [0, 0, 0, 0, 0, 0] },
  ];
  for (const c of cases) assert.deepEqual(lostParts(c.n, c.losses, c.at, c.p), c.want, c.name);
});

test('lost parts fade out away from the body, and evenly between two standing parts', () => {
  const cases: { name: string; last: number[]; want: ReturnType<typeof fadeRuns> }[] = [
    { name: 'no losses', last: [0, 0, 0, 0, 0, 0], want: [] },
    { name: 'the right end', last: [0, 0, 0, 0, 1, 1], want: [{ i: 4, j: 6, body: 'left' }] },
    { name: 'the left end', last: [1, 0, 0, 0, 0, 0], want: [{ i: 0, j: 1, body: 'right' }] },
    { name: 'the middle', last: [0, 1, 1, 1, 1, 0], want: [{ i: 1, j: 5, body: 'both' }] },
    { name: 'the whole block', last: [1, 1, 1, 1, 1, 1], want: [{ i: 0, j: 6, body: 'both' }] },
    { name: 'both ends', last: [1, 0, 0, 0, 1, 1], want: [{ i: 0, j: 1, body: 'right' }, { i: 4, j: 6, body: 'left' }] },
  ];
  for (const c of cases) assert.deepEqual(fadeRuns(c.last), c.want, c.name);
});

test("a company block's rims stay thinner than its fill and hold it on any ground", () => {
  const hex = (rgb: string) => `#${rgb.match(/\d+/g)!.map((v) => Number(v).toString(16).padStart(2, '0')).join('')}`;
  const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  const dark = luminance(hex(CASE_DARK)), light = luminance(hex(CASE_LIGHT)), blue = luminance('#6aa8ff');
  for (const i of [0, 1]) {
    const rims = 2 * (BLOCK_CASE_PX[i] + BLOCK_HALO_PX[i]);
    assert.ok(rims < 0.4 * (COMPANY_BLOCK_PX.depth[i] + rims), 'the fill takes at least three fifths of the block');
    assert.ok(BLOCK_CASE_PX[i] >= 1.5 && BLOCK_HALO_PX[i] >= 1.5, 'each rim is wide enough to see');
  }
  assert.ok(ratio(blue, dark) >= 3, 'the fill holds against its casing');
  for (let g = 0; g <= 1; g += 0.01) {
    assert.ok(Math.max(ratio(g, dark), ratio(g, light), ratio(g, blue)) >= 3, `one tone holds on a ground of luminance ${g.toFixed(2)}`);
  }
});

test('shots of fire are alive only from their firing for their life, and none fire after the fire ends', () => {
  const cases: { name: string; t: number; want: { i: number; age: number }[] }[] = [
    { name: 'before the first shot', t: 900, want: [] },
    { name: 'the first shot', t: 1100, want: [{ i: 0, age: 100 }] },
    { name: 'two shots alive', t: 1600, want: [{ i: 0, age: 600 }, { i: 1, age: 100 }] },
    { name: 'the last shot lives on after the fire ends', t: 3300, want: [{ i: 3, age: 800 }] },
    { name: 'all gone', t: 4000, want: [] },
  ];
  for (const c of cases) assert.deepEqual(shotsAt(1000, 2000, 500, 800, c.t), c.want, c.name);
});

test('a boat-section craft marks between a tank and an LCT, and its picture sets its mark', () => {
  for (const ph of [0, 1]) {
    assert.ok(KIT_ART_MARK_PX.lcvp[ph] > KIT_MARK_PX.armor[ph] && KIT_ART_MARK_PX.lcvp[ph] < KIT_MARK_PX.craft[ph]);
  }
  const cases: { name: string; art?: string; phone: boolean; want: number }[] = [
    { name: 'an lcvp on a desk', art: 'lcvp', phone: false, want: KIT_ART_MARK_PX.lcvp[0] },
    { name: 'an lcvp on a phone', art: 'lcvp', phone: true, want: KIT_ART_MARK_PX.lcvp[1] },
    { name: 'an lct keeps its kind mark', art: 'lct', phone: false, want: KIT_MARK_PX.craft[0] },
    { name: 'no picture keeps the kind mark', phone: false, want: KIT_MARK_PX.craft[0] },
  ];
  for (const c of cases) assert.equal(kitSize('craft', 3, 11, 0.5, c.phone, c.art).px, c.want, c.name);
});

/** bowOff returns how many degrees a bow pointing at screen angle rot points off dir. */
function bowOff(rot: number, dir: [number, number]): number {
  const d = Math.atan2(dir[1], dir[0]) - rot;
  return Math.abs((Math.atan2(Math.sin(d), Math.cos(d)) * 180) / Math.PI);
}

test('a moving craft points its bow within 25 degrees of its travel, whatever its course', () => {
  for (const view of ['lcvp', 'lct', 'lci']) {
    assert.equal(KIT_ART[view], 'hull', view);
    assert.ok(KIT_TWO_TONE.has(KIT_PLAN[view]), `${view} draws a two-tone picture from above`);
  }
  for (let deg = 0; deg < 360; deg += 7.5) {
    const dir: [number, number] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
    for (let seed = 0; seed < 40; seed++) {
      for (const t of [0, 517, 1200, 33000, 61234]) {
        // A picture cut bow up, turned by rot, points its bow rot minus a quarter turn.
        const bow = hullTurn(dir, craftYaw(seed, t)) - Math.PI / 2;
        assert.ok(bowOff(bow, dir) <= 25, `course ${deg}, seed ${seed}, t ${t}: ${bowOff(bow, dir).toFixed(1)} degrees off`);
      }
    }
  }
  assert.ok(YAW_DEG + YAW_SWAY_DEG <= 10, 'the yaw stays a few degrees');
  // Control: a bow-up picture left unturned runs broadside to a craft heading across the screen.
  assert.ok(bowOff(-Math.PI / 2, [1, 0]) > 25, 'the check catches a broadside craft');
});

test('a wake drops foam only astern while the craft moves, and every puff fades with age', () => {
  const shape = { life: 3000, step: 60, spread: 6, start: 2, r0: 1.5, r1: 6, a0: 0.5 };
  const run = (t: number): [number, number] => [0, t / 100];
  const foam = wakeFoam(run, 10000, shape);
  assert.ok(foam.length > 0 && foam.length <= 3 * Math.ceil(shape.life / shape.step) + 3, `${foam.length} puffs`);
  for (const f of foam) {
    assert.ok(f.y <= 100 + 1e-9, 'no foam ahead of the bow');
    assert.ok(f.a >= 0 && f.a <= shape.a0, 'opacity within its start');
  }
  const still = wakeFoam(() => [5, 5], 10000, shape);
  assert.equal(still.length, 0, 'a craft at rest leaves no wake');
  // A puff's opacity falls as it ages, so the trail fades astern.
  const mean = (fs: { a: number }[]) => fs.reduce((s, f) => s + f.a, 0) / fs.length;
  assert.ok(mean(foam.filter((f) => f.y < 85)) < mean(foam.filter((f) => f.y > 90 && f.y < 98)), 'the trail fades astern');
});

test('grazing fire stays within its reach of the target and sweeps along it over time', () => {
  let lo = Infinity, hi = -Infinity;
  for (let seed = 0; seed < 30; seed++) {
    for (let t = 0; t < 20000; t += 97) {
      for (let r = 0; r < 6; r++) {
        const g = grazeAt(seed, t, r, 6);
        assert.ok(Math.abs(g.along) <= GRAZE_REACH && Math.abs(g.across) <= GRAZE_DEPTH);
        lo = Math.min(lo, g.along); hi = Math.max(hi, g.along);
      }
    }
  }
  assert.ok(lo < -1 && hi > 1, 'the sweep crosses past both ends');
});

test('every pictured part of a work never draws under its mark, and a plain work keeps the old rule', () => {
  const works = KIT_SETS.strongpoint;
  assert.deepEqual(works, ['casemate', 'h677', 'pillbox', 'mg-pit', 'tobruk', 'gun-pit', 'mortar-pit', 'shelter']);
  for (const [art, i] of works.flatMap((a) => [[a, 0], [a, 1]]) as [string, number][]) {
    const mark = KIT_ART_MARK_PX[art][i];
    // A 16 m casemate at 1.2 px a meter is 19 px, still under its mark.
    assert.deepEqual(kitSize('strongpoint', 16, 12, (mark - 1) / 16, i === 1, art), { mark: true, px: mark }, art);
    assert.deepEqual(kitSize('strongpoint', 16, 12, (mark + 1) / 16, i === 1, art), { mark: false, px: mark + 1 }, art);
  }
  assert.deepEqual(kitSize('strongpoint', 16, 12, 1, false), { mark: false, px: 16 });
  // A part's mark reads on a phone: at least 18 px, 36 device px.
  for (const art of works) assert.ok(KIT_ART_MARK_PX[art][1] >= 18, art);
});

test('a top view turns its front, the gun of a pit included, along its facing', () => {
  // The screen's y runs down. A picture cut nose up and turned by artTurn points its front along fx, fy.
  const front = (name: string, fx: number, fy: number): Pt => {
    const r = artTurn(name, fx, fy), cut = ((name === 'mg-pit' ? 41 : 0) * Math.PI) / 180;
    // The front as cut is up turned cut clockwise: (sin cut, -cos cut). Rotate it by r.
    const x = Math.sin(cut), y = -Math.cos(cut);
    return [x * Math.cos(r) - y * Math.sin(r), x * Math.sin(r) + y * Math.cos(r)];
  };
  for (const name of ['casemate', 'pillbox', 'gun-pit', 'mg-pit', 'sherman']) {
    for (const deg of [0, 37, 90, 180, 251, 300]) {
      const fx = Math.cos((deg * Math.PI) / 180), fy = Math.sin((deg * Math.PI) / 180), [x, y] = front(name, fx, fy);
      assert.ok(near([x, y], [fx, fy]) < 1e-9, `${name} at ${deg}`);
    }
  }
});

test('a trench zigzags either side of its line within its teeth, and keeps its ends', () => {
  const line: Pt[] = [[0, 0], [60, 0], [60, 45]];
  const z = zigzag(line, 6, 2.5);
  assert.deepEqual(z[0], line[0]);
  assert.deepEqual(z[z.length - 1], line[2]);
  // 105 px of line in 6 px teeth is 18 teeth.
  assert.equal(z.length, 19);
  // Every tooth stands its amplitude off the line, a tooth at the bend no farther.
  const toLine = (p: Pt) => Math.min(...line.slice(1).map((b, i) => {
    const a = line[i], dx = b[0] - a[0], dy = b[1] - a[1], u = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(p[0] - a[0] - u * dx, p[1] - a[1] - u * dy);
  }));
  const offs = z.slice(1, -1).map(toLine);
  assert.ok(offs.every((o) => o <= 2.5 + 1e-9), `teeth ${offs}`);
  assert.ok(offs.filter((o) => Math.abs(o - 2.5) < 1e-9).length >= offs.length - 1, `teeth ${offs}`);
  // Teeth alternate sides along the first leg.
  const first = z.slice(1, 9).map((q) => Math.sign(q[1]));
  for (let i = 1; i < first.length; i++) assert.notEqual(first[i], first[i - 1]);
  // A line shorter than a tooth comes back as it is.
  assert.deepEqual(zigzag([[0, 0], [4, 0]], 6, 2.5), [[0, 0], [4, 0]]);
});

test('a rising tide holds before it starts, moves evenly between edges, and holds at the last', () => {
  const low: Pt[] = [[0, 0], [10, 0]], mid: Pt[] = [[0, 4], [10, 6]], high: Pt[] = [[0, 8], [10, 8]];
  const rise = [{ t: 2000, route: mid }, { t: 4000, route: high }];
  assert.deepEqual(tideEdge(low, 1000, rise, 500), low);
  assert.deepEqual(tideEdge(low, 1000, rise, 1500), [[0, 2], [10, 3]]);
  assert.deepEqual(tideEdge(low, 1000, rise, 2000), mid);
  assert.deepEqual(tideEdge(low, 1000, rise, 3000), [[0, 6], [10, 7]]);
  assert.deepEqual(tideEdge(low, 1000, rise, 9000), high);
  assert.deepEqual(tideEdge(low, 1000, [], 9000), low);
});

test('fire on open ground falls inside its spread, spread over the whole disk, the same each frame', () => {
  const land: Pt = [500, -200], spread = 120, n = 4000;
  let inner = 0, east = 0;
  for (let seed = 0; seed < n; seed++) {
    const p = groundShot(land, spread, seed);
    assert.deepEqual(groundShot(land, spread, seed), p);
    const r = near(p, land);
    assert.ok(r <= spread + 1e-9, `shot ${seed} falls ${r} m out`);
    if (r <= spread / Math.SQRT2) inner++;
    if (p[0] > land[0]) east++;
  }
  // An even spread over the area puts half the shots inside the circle of half the area, and half
  // on either side of the point.
  assert.ok(Math.abs(inner / n - 0.5) < 0.03, `inner share ${inner / n}`);
  assert.ok(Math.abs(east / n - 0.5) < 0.03, `east share ${east / n}`);
  assert.notDeepEqual(groundShot(land, spread, 1), groundShot(land, spread, 2));
  assert.deepEqual(groundShot(land, 0, 7), land);
});

test('a fire catches over its first moments, holds, and dies down only before a window that ends early', () => {
  const end = 90000, early = { from: 10000, to: 20000 }, late = { from: 10000, to: end };
  const cases: [string, { from: number; to: number }, number, number][] = [
    ['before it starts', early, 9999, 0],
    ['as it starts', early, 10000, 0],
    ['halfway through catching', early, 10000 + BURN_IN_MS / 2, 0.5],
    ['caught', early, 15000, 1],
    ['dying down', early, 20000 - BURN_IN_MS / 2, 0.5],
    ['after it ends', early, 20001, 0],
    ['to the chapter end, still full at the end', late, end, 1],
  ];
  for (const [name, s, t, want] of cases) assert.ok(Math.abs(burnAt(s, t, end) - want) < 1e-9, `${name}: ${burnAt(s, t, end)}`);
});

test('a fire flickers with time, holds still at one moment, and two fires flicker apart', () => {
  const a = flameTongues(1, 5000), b = flameTongues(1, 5000), c = flameTongues(1, 5120), d = flameTongues(2, 5000);
  assert.deepEqual(a, b);
  assert.ok(a.some((q, i) => Math.abs(q.h - c[i].h) > 0.01), 'flames move between moments');
  assert.ok(a.some((q, i) => Math.abs(q.h - d[i].h) > 0.01), 'seeds flicker apart');
  for (const t of [0, 1234, 77777]) {
    for (const q of flameTongues(3, t)) {
      assert.ok(q.h > 0.3 && q.h <= 1.2, `height ${q.h}`);
      assert.ok(Math.abs(q.lean) <= 0.13, `lean ${q.lean}`);
    }
  }
});

test('a tank goes under a company it would hide', () => {
  const tank: [number, number, number, number] = [0, 0, 20, 20], on: typeof tank = [10, 5, 60, 18], off: typeof tank = [20, 5, 60, 18];
  const cases: [string, number, number, boolean, typeof tank, boolean][] = [
    ['a wreck under a company listed before it', 5, 2, true, on, true],
    ['a wreck under a company listed after it', 2, 5, true, on, true],
    ['a working tank under a company listed after it', 2, 5, false, on, true],
    ['a working tank over a company listed before it', 5, 2, false, on, false],
    ['a wreck that only meets the company edge to edge', 2, 5, true, off, false],
  ];
  for (const [name, at, other, wrecked, company, want] of cases) assert.equal(tankUnder(at, other, wrecked, tank, company), want, name);
});

test('a shot from no placed gun comes up from nothing over the first half of its way', () => {
  assert.equal(looseAlpha(0), 0);
  assert.equal(looseAlpha(0.25), 0.5);
  assert.equal(looseAlpha(0.5), 1);
  assert.equal(looseAlpha(0.9), 1);
});

test('two marks cover each other by the share of the smaller one', () => {
  const at = (x: number, y: number, px: number) => ({ at: [x, y] as Pt, px });
  assert.equal(coverOf(at(0, 0, 20), at(0, 0, 20)), 1);
  assert.equal(coverOf(at(0, 0, 20), at(10, 0, 20)), 0.5);
  assert.equal(coverOf(at(0, 0, 20), at(10, 10, 20)), 0.25);
  assert.equal(coverOf(at(0, 0, 20), at(30, 0, 20)), 0);
  assert.equal(coverOf(at(0, 0, 40), at(4, 4, 10)), 1, 'a small mark inside a large one');
  assert.equal(coverOf(at(0, 0, 0), at(0, 0, 20)), 0);
});

test('works of one strongpoint that cover each other by more than a third join, and no others', () => {
  const work = (id: string, x: number, art = 'mg-pit', post: string | undefined = 'west'): PostMark => ({ id, post, art, at: [x, 0], px: 20 });
  // 13 px apart is a cover of 0.35, and 14 px one of 0.3.
  assert.deepEqual(joinPosts([work('a', 0), work('b', 14)]), []);
  assert.deepEqual(joinPosts([work('a', 0), work('b', 13)]), [{ lead: 'a', ids: ['a', 'b'], at: [6.5, 0] }]);
  assert.deepEqual(joinPosts([work('a', 0), work('b', 4, 'mg-pit', 'east')]), [], 'works of two strongpoints');
  assert.deepEqual(joinPosts([work('a', 0, 'mg-pit', ''), work('b', 4, 'mg-pit', '')]), [], 'works of no strongpoint');
  assert.deepEqual(joinPosts([]), []);
  // The picture that stands for them all is the heaviest work's, and the whole strongpoint joins.
  assert.deepEqual(joinPosts([work('mg', 0), work('gun', 6, 'gun-pit'), work('pill', 12, 'pillbox'), work('far', 62)]), [{ lead: 'gun', ids: ['far', 'gun', 'mg', 'pill'], at: [20, 0] }]);
  // Each strongpoint is judged on its own.
  assert.deepEqual(joinPosts([work('a', 0), work('b', 4), work('c', 0, 'mg-pit', 'east'), work('d', 40, 'mg-pit', 'east')]).map((j) => j.ids), [['a', 'b']]);
});
