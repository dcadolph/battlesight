// Tests for where a battery stands and how strongly it shows.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { gunNow, gunsAt } from './engine.ts';
import type { Gun } from './types.ts';

const gun: Gun = { id: 'a', side: 'u', at: [39.81, -77.235], face: 180, row: 'r' };

test('a battery with no windows stands in its place throughout', () => {
  assert.deepEqual(gunNow(gun, 0), { at: gun.at, alpha: 1 });
});

test('one with only a come window fades in where it stands', () => {
  const g: Gun = { ...gun, come: [1000, 3000] };
  assert.deepEqual([0, 2000, 3000].map((t) => gunNow(g, t).alpha), [0, 0.5, 1]);
  assert.deepEqual(gunNow(g, 1500).at, gun.at);
});

test('one with a from rolls in to its place, seen from early on', () => {
  const g: Gun = { ...gun, come: [1000, 4000], from: [39.81, -77.231] };
  assert.equal(gunNow(g, 900).alpha, 0);
  assert.deepEqual(gunNow(g, 1000).at, [39.81, -77.231]);
  assert.equal(gunNow(g, 1400).alpha, 1);
  const ways = [1000, 2000, 3000, 4000].map((t) => gunNow(g, t).at[1]);
  assert.ok(ways.every((x, i) => i === 0 || x < ways[i - 1]));
  assert.ok(Math.abs(gunNow(g, 4000).at[1] - gun.at[1]) < 1e-9);
});

test('one with a to rolls out from its place and fades over the last second', () => {
  const g: Gun = { ...gun, gone: [5000, 8000], to: [39.81, -77.231] };
  assert.deepEqual(gunNow(g, 5000), { at: gun.at, alpha: 1 });
  assert.equal(gunNow(g, 7000).alpha, 1);
  assert.equal(gunNow(g, 7500).alpha, 0.5);
  assert.equal(gunNow(g, 8000).alpha, 0);
  const ways = [5000, 6000, 7000, 8000].map((t) => gunNow(g, t).at[1]);
  assert.ok(ways.every((x, i) => i === 0 || x > ways[i - 1]));
  assert.ok(Math.abs(gunNow(g, 8000).at[1] + 77.231) < 1e-9);
});

test('one that rolls in and later out ends each way where it should', () => {
  const g: Gun = { ...gun, come: [1000, 3000], from: [39.81, -77.231], gone: [5000, 8000], to: [39.812, -77.232] };
  assert.deepEqual([1000, 3000, 5000].map((t) => gunNow(g, t).at), [[39.81, -77.231], gun.at, gun.at]);
  assert.ok(Math.abs(gunNow(g, 8000).at[0] - 39.812) < 1e-9);
});

test('one with a gone window fades out across it', () => {
  assert.equal(gunNow({ ...gun, gone: [5000, 6000] }, 5500).alpha, 0.5);
});

test('a battery that loses a gun shows three once the window is over', () => {
  const g: Gun = { ...gun, lost: { from: 1000, to: 2000, row: 'r' }, taken: { t: 2000, side: 'c', row: 'r' } };
  assert.deepEqual([0, 1500, 2000].map((t) => gunsAt(g, t)), [[1, 1, 1, 1], [1, 1, 1, 0.5], [1, 1, 1, 0]]);
  assert.deepEqual(gunsAt(gun, 5000), [1, 1, 1, 1]);
});
