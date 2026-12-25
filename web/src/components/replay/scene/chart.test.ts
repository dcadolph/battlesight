import assert from 'node:assert/strict';
import { test } from 'node:test';

import { bodyAlpha, chartAt, dimAt, wideOf } from './chart.ts';
import type { SizeChart } from './types';

const CHART: SizeChart = {
  from: 1000, to: 9000, personM2: 8, bodies: [
    { name: 'Roman foot', side: 'r', kind: 'foot', people: 80000, deep: 320, at: 2000 },
    { name: 'Roman horsemen', side: 'r', kind: 'horse', people: 6000, deep: 160, at: 3000 },
    { name: "Hannibal's foot", side: 'c', kind: 'foot', people: 40000, deep: 320, at: 5000 },
    { name: "Hannibal's horsemen", side: 'c', kind: 'horse', people: 10000, deep: 160, at: 6000 },
  ],
};
const nameW = (s: string) => 12 + 6.6 * s.length;
const STAGES: [string, number, number, boolean][] = [['phone', 390, 615, true], ['small phone', 320, 420, true], ['tablet', 768, 800, false], ['desk', 1120, 772, false], ['wide', 1700, 900, false]];

test('a body covers the same ground a person in the chart, so its size is its number', () => {
  assert.deepEqual(CHART.bodies.map((b) => wideOf(CHART, b)), [2000, 300, 1000, 500]);
  for (const [name, W, H, phone] of STAGES) {
    const { scale, bodies } = chartAt(CHART, W, H, phone, nameW);
    for (const b of bodies) assert.ok(Math.abs((b.w * b.h) / b.body.people - 8 * scale * scale) < 1e-6, `${name} ${b.body.name}`);
  }
});

test('the chart stands in two rows, foot above horse, the first side on the left, every column on one edge', () => {
  for (const [name, W, H, phone] of STAGES) {
    const [rf, cf, rh, chh] = chartAt(CHART, W, H, phone, nameW).bodies;
    assert.deepEqual([rf, cf, rh, chh].map((b) => b.body.name), ['Roman foot', "Hannibal's foot", 'Roman horsemen', "Hannibal's horsemen"], name);
    assert.ok(rf.y === cf.y && rh.y === chh.y && rf.x === rh.x && cf.x === chh.x, name);
    assert.ok(rf.x + rf.w < cf.x && rf.y + rf.h < rh.nameY - 8, name);
    assert.ok(rf.nameX === rf.x && rh.nameX === rh.x, name);
  }
});

test('every body and every name of the chart stays on the stage and clear of the other', () => {
  for (const [name, W, H, phone] of STAGES) {
    const { bodies } = chartAt(CHART, W, H, phone, nameW);
    for (const b of bodies) {
      assert.ok(b.x >= 8 && b.x + b.w <= W - 8 && b.nameX >= 8 && b.nameX + nameW(b.body.name) <= W - 8, `${name} ${b.body.name}`);
      assert.ok(b.nameY > 60 && b.y + b.h < H * 0.72, `${name} ${b.body.name}`);
    }
    assert.ok(bodies[2].nameX + nameW('Roman horsemen') < bodies[3].nameX, name);
  }
});

test('the map dims before the first body, each comes in at its time, and all go together', () => {
  assert.deepEqual([900, 1700, 5000, 9000, 9700].map((t) => dimAt(CHART, t)), [0, 1, 1, 1, 0]);
  assert.deepEqual([2000, 2450, 9000, 9700].map((t) => bodyAlpha(CHART, CHART.bodies[0], t)), [0, 1, 1, 0]);
  assert.equal(bodyAlpha(CHART, CHART.bodies[3], 5900), 0);
});
