// Tests for the rout and the rally: each side's rout colors and the rally flash's timing.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { frayReach, RALLY_MS, rallyAt, routColors } from './rout.ts';
import type { PieceState } from './types';

test('each side routs in its own colors', () => {
  const cases: [string, string, string][] = [
    ['u', 'rgb(84,112,170)', '63,125,232'],
    ['c', 'rgb(168,90,80)', '196,70,56'],
    ['x', 'rgb(168,90,80)', '196,70,56'],
  ];
  for (const [side, broken, wake] of cases) {
    assert.deepEqual(routColors(side), { broken, wake }, side);
  }
});

test('a body rallies only when its break ends inside the chapter', () => {
  const end = 10000;
  const rallied: PieceState[] = [{ kind: 'broken', from: 2000, to: 6000 }];
  const routed: PieceState[] = [{ kind: 'broken', from: 2000, to: end }];
  const streamed: PieceState[] = [{ kind: 'broken', from: 2000, to: 6000 }, { kind: 'waver', from: 6000, to: 8000 }];
  const cases: [string, PieceState[] | undefined, number, number][] = [
    ['no states', undefined, 6000, 0],
    ['before the break ends', rallied, 5999, 0],
    ['at the break end', rallied, 6000, 1],
    ['halfway through the flash', rallied, 6000 + RALLY_MS / 2, 0.5],
    ['after the flash', rallied, 6000 + RALLY_MS + 1, 0],
    ['a break to the chapter end', routed, end, 0],
    ['a fight, not a break', [{ kind: 'fight', from: 2000, to: 6000 }], 6000, 0],
    ['a break handed to a waver, at the break end', streamed, 6000, 0],
    ['a break handed to a waver, at the waver end', streamed, 8000, 1],
    ['a break handed to a waver that runs to the end', [streamed[0], { kind: 'waver', from: 6000, to: end }], end, 0],
  ];
  for (const [name, states, t, want] of cases) {
    assert.equal(rallyAt({ states }, end, t), want, name);
  }
});

test('a line frays by its depth, and a column by a quarter of its frontage', () => {
  const cases: [string, { waver: number; depth: number; len: number }, number][] = [
    ['a steady line', { waver: 0, depth: 40, len: 350 }, 0],
    ['a wavering line', { waver: 1, depth: 40, len: 350 }, 22],
    ['a wavering street column', { waver: 1, depth: 170, len: 70 }, 9.625],
    ['a column half wavered', { waver: 0.5, depth: 170, len: 70 }, 4.8125],
  ];
  for (const [name, st, want] of cases) assert.equal(frayReach(st), want, name);
});
