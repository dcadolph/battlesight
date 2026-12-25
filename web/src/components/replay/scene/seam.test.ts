/// <reference types="node" />
// Tests for the ground cleared between two masses that touch.
// Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/seam.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cutSeam, type LaidMass } from './seam.ts';

type Pt = [number, number];
type Mark = { what: 'stroke' | 'fill'; how: string; ink: string; alpha: number; width: number };

const EDGE = 'rgb(38,28,18)';
/** FAINT is the ink the glow of a soft body leaves set on the canvas. */
const FAINT = 'rgba(216,208,177,0.24)';

/** square returns a square outline 100 px wide from x, a point every 10 px. */
function square(x: number): Pt[] {
  const side = (a: Pt, b: Pt) => Array.from({ length: 10 }, (_, i): Pt => [a[0] + ((b[0] - a[0]) * i) / 10, a[1] + ((b[1] - a[1]) * i) / 10]);
  const [a, b, c, d]: Pt[] = [[x, 0], [x + 100, 0], [x + 100, 100], [x, 100]];
  return [...side(a, b), ...side(b, c), ...side(c, d), ...side(d, a)];
}

/** marks returns what clearing the ground round a square draws, over the masses already there. */
function marks(ring: Pt[], over: LaidMass[]): Mark[] {
  const out: Mark[] = [], kept: object[] = [];
  const now = { globalCompositeOperation: 'source-over', strokeStyle: FAINT, fillStyle: FAINT, globalAlpha: 1, lineWidth: 1, lineCap: '', lineJoin: '' };
  const put = (what: Mark['what']) => () => out.push({ what, how: now.globalCompositeOperation, ink: what === 'fill' ? now.fillStyle : now.strokeStyle, alpha: now.globalAlpha, width: now.lineWidth });
  const none = () => {};
  const g = Object.assign(now, { save: () => kept.push({ ...now }), restore: () => Object.assign(now, kept.pop()), stroke: put('stroke'), fill: put('fill'), beginPath: none, moveTo: none, lineTo: none, clip: none });
  cutSeam(g as unknown as CanvasRenderingContext2D, { trace: none }, ring, { over, seed: 2, alpha: 0.8 }, EDGE);
  assert.equal(kept.length, 0, 'the canvas is left as it was');
  return out;
}

const inked = (m: Mark[]) => m.filter((x) => x.how !== 'destination-out');

test('a mass with a hard edge keeps its dark line along the ground between', () => {
  const m = inked(marks(square(90), [{ ring: square(0), soft: false }]));
  assert.ok(m.length > 5 && m.every((x) => x.ink === EDGE), `${m.length} steps of dark edge`);
});

test('a mass with a soft edge gets no dark line there, and fades out instead', () => {
  const m = marks(square(90), [{ ring: square(0), soft: true }]);
  assert.deepEqual(inked(m), []);
  const fade = m.filter((x) => x.alpha < 0.8);
  assert.ok(fade.length >= 3, `${fade.length} steps of fade`);
  // The widest step takes the least away, so the edge fades toward the ground.
  for (let i = 1; i < fade.length; i++) assert.ok(fade[i].width < fade[i - 1].width && fade[i].alpha > fade[i - 1].alpha);
});

test('what clears the ground is solid, so no faint strip of the earlier one is left', () => {
  for (const soft of [false, true]) for (const x of marks(square(90), [{ ring: square(0), soft }])) assert.notEqual(x.ink, FAINT, `${x.what}, soft ${soft}`);
});

test('ground is cleared between two that touch, whatever their edge, and nothing between two that do not', () => {
  for (const soft of [false, true]) {
    const m = marks(square(90), [{ ring: square(0), soft }]).filter((x) => x.how === 'destination-out' && x.alpha === 0.8);
    assert.ok(m.some((x) => x.what === 'fill') && m.some((x) => x.what === 'stroke' && x.width >= 2 * 3.4), `soft ${soft}`);
    assert.deepEqual(marks(square(200), [{ ring: square(0), soft }]), []);
  }
});
