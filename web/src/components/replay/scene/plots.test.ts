// Tests for the burial plots: the ground each covers, how its stones stand in rows and rise, and
// that no section goes unnamed through the shot that shows them.
// Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/plots.test.ts

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { camAt, stageFit } from './engine.ts';
import { crossedPlots, placePlotNames, turnAlpha } from './plotnames.ts';
import { GRAVES_PER_STONE, gravesPerStone, isPlot, PLOT_FADE_PPM, plotAt, plotScaleAlpha, raisedStones, SINGLE_STONE_PPM, stoneRows, wedgeOutline } from './plots.ts';
import type { Project } from './project.ts';
import type { Fixture, PlotWedge, Rig, Scene } from './types.ts';

const plot: Fixture & { wedge: PlotWedge } = {
  id: 'lot', kind: 'plot', at: [39.82, -77.23], label: 'Maine', graves: 104, laid: [1000, 3000],
  wedge: { center: [39.82, -77.23], r: [45, 57], from: [20, 20], to: [5, 5], rows: 3 },
  fills: [{ from: 4000, to: 6000, share: 0.4, row: 'r' }, { from: 8000, to: 9000, share: 0.9, row: 'r' }],
};

const scene = JSON.parse(readFileSync(new URL('../../../../../data/scenes/gettysburg-1863/scene.json', import.meta.url), 'utf8')) as Scene;
const cemetery = scene.chapters.find((c) => c.id === 'cemetery')!;
const lots = (cemetery.fixtures ?? []).filter(isPlot);

// flatProject projects as the map does over flat ground: 512 px tiles and a 36.87 degree lens.
function flatProject(rig: Rig, W: number, H: number): Project {
  const lat0 = (rig.c[1] * Math.PI) / 180, ppm = (512 * 2 ** rig.z) / (40075016.7 * Math.cos(lat0));
  const b = (rig.b * Math.PI) / 180, p = (rig.p * Math.PI) / 180, eye = 1.5 * H;
  return (lon, lat) => {
    const e = (lon - rig.c[0]) * 111320 * Math.cos(lat0) * ppm, n = (lat - rig.c[1]) * 111320 * ppm;
    const x = e * Math.cos(b) - n * Math.sin(b), y = e * Math.sin(b) + n * Math.cos(b);
    const k = eye / (eye + y * Math.sin(p));
    return [W / 2 + x * k, H / 2 - y * Math.cos(p) * k];
  };
}

test('a plot is not there before it is laid and whole after', () => {
  assert.equal(plotAt(plot, 0).laid, 0);
  assert.equal(plotAt(plot, 2000).laid, 0.5);
  assert.equal(plotAt(plot, 3000).laid, 1);
  assert.equal(plotAt({ ...plot, laid: undefined }, 0).laid, 1);
});

test('a plot fills in steps and holds between them', () => {
  const at = (t: number) => plotAt(plot, t).share;
  assert.equal(at(3500), 0);
  assert.ok(Math.abs(at(5000) - 0.2) < 1e-9);
  assert.ok(Math.abs(at(7900) - 0.4) < 1e-9);
  assert.ok(Math.abs(at(20000) - 0.9) < 1e-9);
  for (let t = 0, last = 0; t < 10000; t += 50) {
    assert.ok(at(t) >= last, `share falls at ${t}`);
    last = at(t);
  }
});

test('plots fade out in a shot too wide to tell them apart', () => {
  assert.equal(plotScaleAlpha(PLOT_FADE_PPM[0]), 0);
  assert.equal(plotScaleAlpha(PLOT_FADE_PPM[1]), 1);
});

test('every grave has one stone up close, and one stone stands for four from farther out', () => {
  assert.equal(gravesPerStone(SINGLE_STONE_PPM), 1);
  assert.equal(gravesPerStone(SINGLE_STONE_PPM - 0.01), GRAVES_PER_STONE);
  for (const fx of lots) {
    const rows = stoneRows(fx, 1);
    assert.equal(rows.length, fx.wedge.rows);
    assert.equal(rows.reduce((s, r) => s + r.stones, 0), fx.graves, fx.id);
    rows.forEach((r, i) => assert.equal(r.first, i ? rows[i - 1].first + rows[i - 1].stones : 0, `${fx.id} row ${i}`));
  }
  assert.ok(cemetery.note?.includes('one stone stands for four'));
});

test("Gettysburg's 22 sections lie clear of each other on the plan, each round its lot number", () => {
  assert.equal(lots.length, 22);
  const inside = ([la, lo]: number[], ring: number[][]) => ring.reduce((odd, [a, b], i) => {
    const [c, d] = ring[(i + 1) % ring.length];
    return (a > la) !== (c > la) && lo < ((d - b) * (la - a)) / (c - a) + b ? !odd : odd;
  }, false);
  const rings = lots.map((fx) => wedgeOutline(fx.wedge));
  lots.forEach((fx, i) => {
    assert.ok(inside(fx.at!, rings[i]), `${fx.id}'s number is outside its section`);
    rings.forEach((ring, j) => assert.ok(i === j || !ring.some((p) => inside(p, rings[i])), `${lots[j].id} runs into ${fx.id}`));
  });
});

test('the reburials raise 1,188 stones by the dedication, evenly by state, row by row', () => {
  for (const fx of lots) assert.equal(plotAt(fx, fx.fills![0].from).laid, 1, `${fx.id} fills before it is laid`);
  const raised = lots.map((fx) => raisedStones(fx, plotAt(fx, cemetery.endMs).share, 1));
  assert.equal(raised.reduce((a, b) => a + b, 0), 1188);
  lots.forEach((fx, i) => assert.ok(Math.abs(raised[i] - (fx.graves! * 1188) / 3555) <= 1, fx.id));
});

test('a section with no room for its name is reported, never dropped in silence', () => {
  const project = flatProject(camAt(cemetery, 50000, 'story', 1080), 1080, 780);
  const placed = placePlotNames(lots, project, [1080, 780], [[0, 0, 1080, 780]], () => [80, 16]);
  assert.equal(placed.missing.length, lots.length);
});

// WIDTHS holds each name's drawn width on a wide screen, in px, measured in Chromium in the
// overlay's own font. Its box adds 5 px each side, and a phone draws names at nine tenths.
const WIDTHS: Record<string, number> = {
  Unknown: 66, Illinois: 54, 'West Virginia': 95, Delaware: 67, 'Rhode Island': 93, 'New Hampshire': 104, Vermont: 61,
  'New Jersey': 75, Wisconsin: 70, Connecticut: 89, Minnesota: 73, Maryland: 68, 'U.S. Regulars': 92, Maine: 41,
  Michigan: 64, 'New York': 66, Pennsylvania: 92, Massachusetts: 103, Ohio: 33, Indiana: 54,
};

// Each stage is the map's own box as measured in a browser, with the room its caption takes at the
// foot and the height the top bar and strip took from it, which the camera pulls back for.
const stages: [string, number, number, number, number][] = [['desk', 1120, 772, 90, 0], ['desk, small', 1080, 780, 110, 0], ['tablet', 768, 847, 90, 112], ['phone', 390, 615, 100, 112]];
// CROSSING lists the stages too small to name the inner ring from the open middle, where lines
// still cross the outer ring. A stage that no longer needs its place here fails.
const CROSSING = new Set(['tablet, top', 'phone, story', 'phone, top', 'phone, tilt']);
for (const [name, W, H, caption, lost] of stages) {
  for (const mode of ['story', 'top', 'tilt'] as const) {
    test(`every section is named through the shot, and the half circle fills it: ${name}, ${mode}`, () => {
      const [from, to] = lots[0].labels![0], foot: [number, number, number, number] = [W * 0.05, H - caption, W * 0.95, H];
      const scale = W < 520 ? 0.9 : 1;
      const size = (fx: Fixture): [number, number] => [WIDTHS[fx.label!] * scale + 10, 9.5 * scale * 1.3 + 4];
      const title = cemetery.fixtures!.find((fx) => fx.id === 'national-cemetery')!;
      const seen = new Set<string>();
      const rigAt = (t: number): Rig => { const v = camAt(cemetery, t, mode, W); return { ...v, z: v.z + stageFit(H, lost, 104) }; };
      let held: { key: string; placed: ReturnType<typeof placePlotNames> } | undefined;
      for (let t = from; t < to; t += 250) {
        const project = flatProject(rigAt(t), W, H);
        const [tla, tlo] = W < 520 ? title.at! : title.wideAt!, [tx, ty] = project(tlo, tla);
        const box: [number, number, number, number] = [tx - 40, ty - 32, tx + 40, ty + 32];
        // As in the overlay, a still camera keeps its layout.
        const key = JSON.stringify(rigAt(t));
        if (held?.key !== key) held = { key, placed: placePlotNames(lots, project, [W, H], [foot, box], size) };
        const { placed } = held;
        const crossed = placed.names.filter((n) => crossedPlots(n, lots, project).length).map((n) => n.id);
        assert.equal(placed.split, !CROSSING.has(`${name}, ${mode}`), `at ${t} the inner ring is ${placed.split ? '' : 'not '}named from the middle`);
        assert.equal(crossed.length > 0, CROSSING.has(`${name}, ${mode}`), `at ${t} lines cross other sections: ${crossed}`);
        assert.ok(box[0] >= 0 && box[2] <= W && !lots.some((fx) => wedgeOutline(fx.wedge).some(([la, lo]) => { const [x, y] = project(lo, la); return x > box[0] && x < box[2] && y > box[1] && y < box[3]; })), `the title is off the map or on a section at ${t}`);
        assert.deepEqual(placed.missing, [], `at ${t} no room for ${placed.missing}`);
        for (const n of placed.names) if (turnAlpha(n.turn, placed.turns, from, to, t, 300) > 0.5) seen.add(n.id);
        const pts = lots.flatMap((fx) => wedgeOutline(fx.wedge).map(([la, lo]) => project(lo, la)));
        const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), tall = Math.max(...ys) - Math.min(...ys), wide = Math.max(...xs) - Math.min(...xs);
        assert.ok(Math.min(...xs) >= 0 && Math.max(...xs) <= W && Math.min(...ys) >= 0 && Math.max(...ys) <= H - caption, `a section is off the clear map at ${t}: x ${Math.min(...xs).toFixed(0)}..${Math.max(...xs).toFixed(0)} of ${W}, y ${Math.min(...ys).toFixed(0)}..${Math.max(...ys).toFixed(0)} of ${H - caption}`);
        assert.ok(Math.max(tall / (H - caption), wide / W) > 0.6, `the half circle fills only ${wide.toFixed(0)} by ${tall.toFixed(0)} at ${t}`);
        assert.ok(placed.turns <= (W < 520 ? 2 : 1), `the names take ${placed.turns} turns at ${t}`);
      }
      assert.equal(seen.size, lots.length);
    });
  }
}
