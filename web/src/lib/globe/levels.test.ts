/// <reference types="node" />
// Tests for the tile level arithmetic. Run with Node's own runner, which strips the types:
// node --test web/src/lib/globe/levels.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { allSettled, capLifted, engineLevel, levelBase, levelThresholds, tileThreshold } from './levels.ts';

// DEFAULT_COUNT is the number of thresholds three-slippy-map-globe keeps.
const DEFAULT_COUNT = 30;

test('levelBase scales with the canvas height', () => {
  const tests = [
    { Height: 900, Fov: 50, WantBase: 23.69 },
    { Height: 1800, Fov: 50, WantBase: 47.38 },
    { Height: 0, Fov: 50, WantBase: 0 },
  ];
  for (const [testNum, tc] of tests.entries()) {
    assert.ok(Math.abs(levelBase(tc.Height, tc.Fov) - tc.WantBase) < 0.01, `test ${testNum}: got ${levelBase(tc.Height, tc.Fov)}`);
  }
});

test('tileThreshold caps only the cap level at one radius', () => {
  const base = levelBase(900, 50);
  assert.equal(tileThreshold(base, 4, 4), 1);
  assert.ok(tileThreshold(base, 4, 5) > 1);
  assert.ok(tileThreshold(base, 5, 5) < 1);
  assert.equal(tileThreshold(base, 3, 4), base / 8);
});

test('levelThresholds refuses a canvas with no height', () => {
  const tests = [
    { Base: 0, WantNull: true },
    { Base: -1, WantNull: true },
    { Base: Number.NaN, WantNull: true },
    { Base: Number.POSITIVE_INFINITY, WantNull: true },
    { Base: 23.69, WantNull: false },
  ];
  for (const [testNum, tc] of tests.entries()) {
    const got = levelThresholds(DEFAULT_COUNT, tc.Base, 5);
    assert.equal(got === null, tc.WantNull, `test ${testNum}`);
    if (got) assert.equal(got.length, DEFAULT_COUNT, `test ${testNum}`);
  }
});

test('zero thresholds would send the engine to its deepest level', () => {
  const zeros = new Array(DEFAULT_COUNT).fill(0);
  assert.equal(engineLevel(zeros, 1.1, 0, 12), 12);
});

test('engineLevel picks the level the thresholds call for', () => {
  const base = levelBase(900, 50);
  const capped = levelThresholds(DEFAULT_COUNT, base, 4);
  const lifted = levelThresholds(DEFAULT_COUNT, base, 5);
  assert.ok(capped && lifted);
  const tests = [
    { Name: 'whole planet under the first cap', Thresholds: capped, Altitude: 2.05, WantLevel: 4 },
    { Name: 'battle framing under the first cap', Thresholds: capped, Altitude: 1.1, WantLevel: 4 },
    { Name: 'battle framing once the cap lifts', Thresholds: lifted, Altitude: 1.1, WantLevel: 5 },
    { Name: 'close in past the cap', Thresholds: lifted, Altitude: 0.3, WantLevel: 7 },
    { Name: 'at the camera floor', Thresholds: lifted, Altitude: 0.06, WantLevel: 9 },
  ];
  for (const tc of tests) {
    assert.equal(engineLevel(tc.Thresholds, tc.Altitude, 0, 12), tc.WantLevel, tc.Name);
  }
});

test('allSettled needs every asked tile settled and at least one asked', () => {
  const tests = [
    { Asked: 0, Settled: 0, Want: false },
    { Asked: 140, Settled: 139, Want: false },
    { Asked: 140, Settled: 140, Want: true },
    { Asked: 140, Settled: 141, Want: true },
  ];
  for (const [testNum, tc] of tests.entries()) {
    assert.equal(allSettled(tc.Asked, tc.Settled), tc.Want, `test ${testNum}`);
  }
});

test('capLifted stays lifted once the first level has filled', () => {
  const tests = [
    { Lifted: false, Filled: false, Want: false },
    { Lifted: false, Filled: true, Want: true },
    { Lifted: true, Filled: false, Want: true },
    { Lifted: true, Filled: true, Want: true },
  ];
  for (const [testNum, tc] of tests.entries()) {
    assert.equal(capLifted(tc.Lifted, tc.Filled), tc.Want, `test ${testNum}`);
  }
});
