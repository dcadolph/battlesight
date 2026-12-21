// Tests for the burial plots: how a plot's marker draws on, how its fills rise and hold, and how
// its size follows its count of graves.
// Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/plots.test.ts

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { isPlot, PLOT_FADE_PPM, PLOT_MIN_PX, plotAt, plotRadiusPx, plotScaleAlpha } from './plots.ts';
import type { Fixture, Scene } from './types.ts';

const plot: Fixture = {
  id: 'lot', kind: 'plot', at: [39.82, -77.23], label: 'Maine', graves: 104, laid: [1000, 3000],
  fills: [{ from: 4000, to: 6000, share: 0.4, row: 'r' }, { from: 8000, to: 9000, share: 0.9, row: 'r' }],
};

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
  assert.ok(Math.abs(at(6000) - 0.4) < 1e-9);
  assert.ok(Math.abs(at(7900) - 0.4) < 1e-9);
  assert.ok(Math.abs(at(8500) - 0.65) < 1e-9);
  assert.ok(Math.abs(at(20000) - 0.9) < 1e-9);
  for (let t = 0, last = 0; t < 10000; t += 50) {
    assert.ok(at(t) >= last, `share falls at ${t}`);
    last = at(t);
  }
});

test('a plot with no fills stays empty', () => {
  assert.equal(plotAt({ ...plot, fills: undefined }, 99999).share, 0);
});

test('a marker grows with the root of its graves and never shrinks past the floor', () => {
  const big = plotRadiusPx({ ...plot, graves: 900 }, 2), small = plotRadiusPx({ ...plot, graves: 100 }, 2);
  assert.ok(Math.abs(big / small - 3) < 1e-9);
  assert.equal(plotRadiusPx({ ...plot, graves: 1 }, 0.1), PLOT_MIN_PX);
});

test('plots fade out in a shot too wide to tell them apart', () => {
  assert.equal(plotScaleAlpha(0.1), 0);
  assert.equal(plotScaleAlpha(PLOT_FADE_PPM[0]), 0);
  assert.ok(Math.abs(plotScaleAlpha((PLOT_FADE_PPM[0] + PLOT_FADE_PPM[1]) / 2) - 0.5) < 1e-9);
  assert.equal(plotScaleAlpha(PLOT_FADE_PPM[1]), 1);
  assert.equal(plotScaleAlpha(3), 1);
});

test('only a plot with a place is a plot', () => {
  assert.ok(isPlot(plot));
  assert.ok(!isPlot({ ...plot, at: undefined }));
  assert.ok(!isPlot({ ...plot, kind: 'house' }));
});

test("Gettysburg's cemetery lots are laid before they fill, and fill to the dedication's share", () => {
  const url = new URL('../../../../../data/scenes/gettysburg-1863/scene.json', import.meta.url);
  const sc = JSON.parse(readFileSync(url, 'utf8')) as Scene;
  const ch = sc.chapters.find((c) => c.id === 'cemetery')!;
  const lots = (ch.fixtures ?? []).filter(isPlot);
  assert.equal(lots.length, 22);
  for (const fx of lots) {
    const first = fx.fills![0];
    assert.equal(plotAt(fx, first.from).laid, 1, `${fx.id} fills before it is laid`);
    assert.ok(Math.abs(plotAt(fx, ch.endMs).share - 1188 / 3512) < 1e-3, `${fx.id} share`);
  }
});
