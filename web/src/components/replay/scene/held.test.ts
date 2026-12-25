// Tests for the held line: what is drawn as it forms, holds, bends, and breaks, the pressed
// stretch that takes the seam, the frayed ends at a gap, how it thins in a close shot, and the
// drill's gray brigade going through the gap and nowhere else. The straight line cases match the
// Go checker's TestHeldStretches, so the stage draws what the checker checks.
// Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/held.test.ts

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { frameOf, pieceAt } from './engine.ts';
import { CLOSE_PPM, FIELD_PPM, FRAY_INK, heldAt, heldFade, heldInk, heldView, isHeld, SEAM_FADE_MS } from './held.ts';
import type { Chapter, Fixture, LatLon, Scene } from './types.ts';

type Pt = [number, number];

const f = frameOf({ frame: [40, -77] });
const east = (m: number): LatLon => [40, -77 + m / f.mlon];
const north = (p: LatLon, m: number): LatLon => [p[0] + m / f.mlat, p[1]];

/** line is the straight 1,000 m line east from the frame, which forms, bends its middle 100 m
 * north, and breaks between 40 and 60 percent of its length. */
const line: Fixture = {
  id: 'line', kind: '', role: 'held', side: 'u', line: [east(0), east(500), east(1000)], ruling: 'test',
  states: [
    { kind: 'forming', from: 1000, to: 3000 },
    { kind: 'bent', from: 4000, to: 6000, line: [east(0), north(east(500), 100), east(1000)] },
    { kind: 'broken', from: 7000, to: 9000, gap: [0.4, 0.6] },
  ],
};

/** ends returns each stretch's first and last x and its farthest y north, rounded. */
function ends(t: number, fray = 0): number[][] {
  return heldAt(f, line, t, fray).stretches.map((s) => [Math.round(s[0][0]), Math.round(s[s.length - 1][0]), Math.round(Math.max(...s.map((p) => p[1])))]);
}

/** near reports whether two lists of rounded numbers agree within tol. */
function near(got: number[][], want: number[][], tol = 6): boolean {
  return got.length === want.length && got.every((r, i) => r.every((v, k) => Math.abs(v - want[i][k]) <= tol));
}

test('only a fixture with the held role and two or more points is a held line', () => {
  assert.equal(isHeld(line), true);
  assert.equal(isHeld({ ...line, role: undefined }), false);
  assert.equal(isHeld({ ...line, line: [east(0)] }), false);
});

test('the line draws nothing before it forms, then forms from its first point, eased', () => {
  assert.deepEqual(ends(500), []);
  assert.ok(near(ends(2000), [[0, 500, 0]]), JSON.stringify(ends(2000)));
  assert.ok(near(ends(3500), [[0, 1000, 0]]), JSON.stringify(ends(3500)));
});

test('a line with no forming state is on the ground from the start and holds', () => {
  const still: Fixture = { ...line, states: [] };
  assert.deepEqual(heldAt(f, still, 0).stretches.length, 1);
  assert.deepEqual(heldAt(f, still, 0), heldAt(f, still, 30000));
});

test('a bend moves the points across its window, and its shape lasts', () => {
  assert.ok(near(ends(5000), [[0, 1000, 50]]), JSON.stringify(ends(5000)));
  assert.ok(near(ends(6500), [[0, 1000, 100]]), JSON.stringify(ends(6500)));
});

test('a gap opens from its middle outward and stays open', () => {
  assert.ok(near(ends(8000), [[0, 450, 90], [550, 1000, 90]]), JSON.stringify(ends(8000)));
  assert.ok(near(ends(9500), [[0, 400, 80], [600, 1000, 80]]), JSON.stringify(ends(9500)));
});

test('a fade takes the whole line out across its window, eased, and it is gone after', () => {
  const fading: Fixture = { ...line, states: [...line.states!, { kind: 'fading', from: 10000, to: 12000 }] };
  assert.equal(heldFade(line, 30000), 1);
  assert.equal(heldFade(fading, 9500), 1);
  assert.equal(heldFade(fading, 11000), 0.5);
  assert.equal(heldFade(fading, 12000), 0);
  // While it fades the line keeps its shape and its gap, and after the fade nothing is drawn.
  assert.deepEqual(heldAt(f, fading, 11000), heldAt(f, line, 11000));
  assert.deepEqual(heldAt(f, fading, 12000).stretches, []);
});

test('a fade with a gap takes only that part out, with the frayed end beside it', () => {
  const part: Fixture = { ...line, states: [...line.states!, { kind: 'fading', from: 10000, to: 12000, gap: [0, 0.4] }] };
  assert.equal(heldFade(part, 12000), 1);
  assert.deepEqual(heldAt(f, part, 9900, 20), heldAt(f, line, 9900, 20));
  const mid = heldAt(f, part, 11000, 20);
  assert.deepEqual(mid.alphas, [0.5, 1]);
  assert.deepEqual(mid.ends.map((e) => e.alpha), [0.5, 1]);
  const gone = heldAt(f, part, 12000, 20);
  assert.deepEqual(gone.stretches, heldAt(f, line, 12000, 20).stretches.slice(1));
  assert.deepEqual(gone.ends.map((e) => e.into[0] < 0), [true]);
});

test('a fade that starts inside a stretch splits it there', () => {
  const part: Fixture = { ...line, states: [{ kind: 'fading', from: 0, to: 2000, gap: [0.5, 1] }] };
  assert.deepEqual(heldAt(f, part, 1000).alphas, [1, 0.5]);
  assert.equal(heldAt(f, part, 2000).stretches.length, 1);
});

test('the pressed stretch takes the seam while it bends, and the seam dies out after', () => {
  const during = heldAt(f, line, 5000);
  assert.equal(during.seams.length, 1);
  assert.equal(during.seams[0].a, 1);
  // The middle point moves north, so the press came from the south, and the seam lies on that face.
  assert.ok(Math.abs(during.seams[0].toward[0]) < 1e-9 && Math.abs(during.seams[0].toward[1] + 1) < 1e-9);
  // The middle point moved, so both segments beside it are pressed: the whole line here.
  const s = during.seams[0].line;
  assert.ok(Math.abs(s[0][0]) < 1 && Math.abs(s[s.length - 1][0] - 1000) < 1);
  const fading = heldAt(f, line, 6000 + SEAM_FADE_MS / 2);
  assert.ok(Math.abs(fading.seams[0].a - 0.5) < 1e-9);
  assert.deepEqual(heldAt(f, line, 6000 + SEAM_FADE_MS + 1).seams, []);
  assert.deepEqual(heldAt(f, line, 3500).seams, []);
});

test('only the segments beside a moved point are pressed', () => {
  const four: Fixture = {
    ...line, line: [east(0), east(300), east(600), east(900)],
    states: [{ kind: 'bent', from: 0, to: 1000, line: [east(0), east(300), east(600), north(east(900), 50)] }],
  };
  const seam = heldAt(f, four, 500).seams[0].line;
  assert.ok(Math.abs(seam[0][0] - 600) < 1, JSON.stringify(seam));
  assert.ok(Math.abs(seam[seam.length - 1][0] - 900) < 1, JSON.stringify(seam));
});

test('a gap has two frayed ends that point into it, the solid line stopping short of each edge', () => {
  const open = heldAt(f, line, 9500, 20);
  assert.equal(open.ends.length, 2);
  const [left, right] = open.ends;
  // The bent line rises 100 m over its first 500 m, so 40 percent of its length lies at x 400.
  assert.ok(Math.abs(left.edge[0] - 400) < 1 && Math.abs(right.edge[0] - 600) < 1);
  assert.ok(left.into[0] > 0 && right.into[0] < 0, 'each end points into the gap');
  assert.ok(Math.abs(Math.hypot(left.edge[0] - left.base[0], left.edge[1] - left.base[1]) - 20) < 0.5);
  assert.ok(near(ends(9500, 20), [[0, 380, 76], [620, 1000, 76]], 2), JSON.stringify(ends(9500, 20)));
  // Half open, the fray is half as long, and the ends report how far the gap has opened.
  const half = heldAt(f, line, 8000, 20);
  assert.equal(half.ends[0].open, 0.5);
  assert.ok(Math.abs(Math.hypot(half.ends[0].edge[0] - half.ends[0].base[0], half.ends[0].edge[1] - half.ends[0].base[1]) - 10) < 0.5);
  assert.deepEqual(heldAt(f, line, 6500, 20).ends, []);
});

test('the line is full in the field shot and 2.5 px on a 5 px casing at 70 percent in the close shot', () => {
  assert.deepEqual(heldInk(0.1), { line: 3, casing: 6, alpha: 1 });
  assert.deepEqual(heldInk(FIELD_PPM), { line: 3, casing: 6, alpha: 1 });
  assert.deepEqual(heldInk(CLOSE_PPM), { line: 2.5, casing: 5, alpha: 0.7 });
  assert.deepEqual(heldInk(4), { line: 2.5, casing: 5, alpha: 0.7 });
  const mid = heldInk((FIELD_PPM + CLOSE_PPM) / 2);
  assert.ok(mid.line < 3 && mid.line > 2.5 && mid.alpha < 1 && mid.alpha > 0.7);
  // The casing keeps twice the line's width at every shot.
  for (const ppm of [0.1, FIELD_PPM, 0.45, CLOSE_PPM, 4]) assert.equal(heldInk(ppm).casing, heldInk(ppm).line * 2);
});

test("a gap's frayed ends are drawn at full strength at every shot", () => {
  assert.deepEqual(FRAY_INK, heldInk(0.1));
  assert.equal(FRAY_INK.alpha, 1);
  // At every shot the fray is at least as wide and as strong as the line it frays from.
  for (const ppm of [0.1, FIELD_PPM, 0.45, CLOSE_PPM, 4]) {
    const ink = heldInk(ppm);
    assert.ok(FRAY_INK.line >= ink.line && FRAY_INK.casing >= ink.casing && FRAY_INK.alpha >= ink.alpha, `at ${ppm}`);
  }
});

test('in the drill the gray brigade goes through the gap and crosses the blue line nowhere else', () => {
  const sc = JSON.parse(readFileSync(new URL('../../../../../internal/battles/testdata/chapters/held-drill/scene.json', import.meta.url), 'utf8')) as Scene;
  const ch = sc.chapters[0], fr = frameOf(sc, ch), blue = ch.fixtures!.find((x) => x.id === 'blue-line')!;
  const gray = ch.pieces.find((p) => p.id === 'gray')!;
  const cross = (p: Pt, q: Pt, r: Pt, s: Pt) => {
    const turn = (a: Pt, b: Pt, c: Pt) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    return turn(r, s, p) * turn(r, s, q) < 0 && turn(p, q, r) * turn(p, q, s) < 0;
  };
  let throughGap = -1;
  for (let t = 100; t <= ch.endMs; t += 100) {
    const a = pieceAt(fr, ch, gray, t - 100), b = pieceAt(fr, ch, gray, t);
    const leg: [Pt, Pt] = [[a.x, a.y], [b.x, b.y]];
    for (const s of heldAt(fr, blue, t).stretches) {
      for (let i = 1; i < s.length; i++) assert.equal(cross(leg[0], leg[1], s[i - 1], s[i]), false, `crosses the drawn line at ${t}`);
    }
    // The whole shape, gap and all, is crossed once: that is the passage through the gap.
    const whole = heldAt(fr, { ...blue, states: blue.states!.filter((st) => st.kind !== 'broken') }, t).stretches.flat();
    for (let i = 1; i < whole.length; i++) if (cross(leg[0], leg[1], whole[i - 1], whole[i])) throughGap = t;
  }
  assert.ok(throughGap > 24000, `the gray brigade passes the line at ${throughGap}, after the gap opens`);
});

test('a view knows every line it will hold from its start, and says while the camera moves', () => {
  const ch = { id: 'c', endMs: 12000, pieces: [], fixtures: [line], camera: { views: {}, beats: [{ view: 'a', t: 0 }, { view: 'b', from: 500, to: 900 }, { view: 'c', from: 3500, to: 3900 }] } } as unknown as Chapter;
  assert.equal(heldView(f, { ...ch, fixtures: [] }, 0), null);
  const at = (t: number) => heldView(f, ch, t)!;
  assert.deepEqual([at(0).i, at(499).i, at(500).i, at(3499).i, at(3500).i], [0, 0, 1, 1, 2]);
  assert.deepEqual([at(499).moving, at(500).moving, at(899).moving, at(900).moving], [false, true, true, false]);
  assert.deepEqual(at(0).lines, [], 'the line forms after the first view ends');
  assert.ok(at(500).lines.some((l) => Math.round(l.pts[l.pts.length - 1][0]) === 1000), 'the whole line counts before it forms');
  assert.ok(at(500).lines.every((l) => l.side === (line.side ?? '')), 'each line keeps the side that holds it');
  assert.equal(at(500).lines, at(3400).lines, 'the lines do not change in a view');
});
