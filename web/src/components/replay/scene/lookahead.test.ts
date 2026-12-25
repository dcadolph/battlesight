// Tests for the look ahead: a name takes the spot that lasts, moves only when none does, keeps off
// the names around it, and gives way to a name of higher rank. Node 22 or later strips the types:
// node --test web/src/components/replay/scene/lookahead.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { clash, HIDDEN, planNames, SAID_PLACE_RANK, SAID_RANK, SAID_TOWN_RANK, UNIT_RANK } from './lookahead.ts';
import type { Cand, PlanItem } from './lookahead.ts';

/** at returns a spot 40 px wide and 20 px tall, set off by dx and dy from a unit at x. */
const at = (id: number, dx: number, dy: number, x = 0, cost = id * 0.002): Cand => ({ id, dx, dy, box: [x + dx - 20, dy - 10, x + dx + 20, dy + 10], cost });
const step = (names: Record<string, Cand[]>, ranks: Record<string, number> = {}) =>
  new Map<string, PlanItem>(Object.entries(names).map(([k, cands], i) => [k, { rank: ranks[k] ?? 2, i, cands }]));
const spots = (plan: Map<string, Map<number, number>>, key: string) => [...plan.get(key)!.values()];

test('a name takes the spot that stays clear, not the first one', () => {
  const under = at(0, 0, 30), over = at(1, 0, -30);
  const steps = [...Array(3).fill(step({ a: [under, over] })), ...Array(20).fill(step({ a: [over] }))];
  assert.deepEqual(new Set(spots(planNames(steps), 'a')), new Set([1]));
});

test('a name moves once when no spot lasts', () => {
  const under = at(0, 0, 30), over = at(1, 0, -30);
  const steps = [...Array(20).fill(step({ a: [under] })), ...Array(10).fill(step({ a: [under, over] })), ...Array(20).fill(step({ a: [over] }))];
  const got = spots(planNames(steps), 'a');
  assert.equal(got.filter((s, i) => i > 0 && s !== got[i - 1]).length, 1);
  assert.ok(!got.includes(HIDDEN));
});

test('two names never take spots that touch', () => {
  const a = [at(0, 0, 30), at(1, 0, -30)], b = [at(0, 0, 30, 10), at(1, 0, -30, 10)];
  const plan = planNames(Array(10).fill(step({ a, b })));
  for (let n = 0; n < 10; n++) {
    const p = a.find((c) => c.id === plan.get('a')!.get(n)), q = b.find((c) => c.id === plan.get('b')!.get(n));
    assert.ok(p && q && !clash(p, q));
  }
});

test('a name gives way to one of higher rank, and never the other way', () => {
  const only = at(0, 0, 30), plan = planNames(Array(10).fill(step({ low: [only], high: [only] }, { high: 3 })));
  assert.deepEqual(new Set(spots(plan, 'high')), new Set([0]));
  assert.deepEqual(new Set(spots(plan, 'low')), new Set([HIDDEN]));
});

test('a name out for a while is planned again from the start when it is back', () => {
  const steps = [...Array(5).fill(step({ a: [at(0, 0, 30)] })), ...Array(5).fill(step({})), ...Array(5).fill(step({ a: [at(1, 0, -30)] }))];
  assert.deepEqual([...planNames(steps).get('a')!.keys()], [0, 1, 2, 3, 4, 10, 11, 12, 13, 14]);
});

test('a leader line keeps off another name', () => {
  const line: Cand = { ...at(100, 0, 80), line: [[0, 10], [0, 68]] };
  assert.ok(clash(line, at(0, 0, 30)));
  assert.ok(!clash(line, at(0, 60, 30)));
});

test('a name with somewhere else to go makes room for one boxed in', () => {
  const a = [at(0, 0, 30), at(1, 0, -30)], b = [at(0, 0, 30, 10)];
  const plan = planNames(Array(20).fill(step({ a, b })));
  assert.deepEqual(new Set(spots(plan, 'a')), new Set([1]));
  assert.deepEqual(new Set(spots(plan, 'b')), new Set([0]));
});

test('a boxed-in name stays out when making room would only hide its neighbor', () => {
  const plan = planNames(Array(20).fill(step({ a: [at(0, 0, 30)], b: [at(0, 0, 30, 10)] })));
  assert.deepEqual(new Set(spots(plan, 'a')), new Set([0]));
  assert.deepEqual(new Set(spots(plan, 'b')), new Set([HIDDEN]));
});

test('a name the sentence says takes the room while it is said, and only then', () => {
  const only = [at(0, 0, 30)], said = step({ a: only, b: only }, { b: SAID_RANK }), quiet = step({ a: only, b: only });
  const plan = planNames([...Array(10).fill(said), ...Array(30).fill(quiet)]), a = spots(plan, 'a'), b = spots(plan, 'b');
  assert.deepEqual(new Set(b.slice(0, 10)), new Set([0]));
  assert.deepEqual(new Set(a.slice(0, 10)), new Set([HIDDEN]));
  assert.ok(a.every((s, n) => s === HIDDEN || b[n] === HIDDEN));
});

test('a boxed-in name never makes one the sentence says hide', () => {
  const a = [at(0, 0, 30)], b = [at(0, 0, 30, 10)];
  const plan = planNames(Array(20).fill(step({ a, b }, { a: UNIT_RANK, b: SAID_RANK })));
  assert.deepEqual(new Set(spots(plan, 'b')), new Set([0]));
});

test('a spoken town keeps its one place and a spoken column moves off it', () => {
  const town = [at(0, 0, 30)], column = [at(0, 0, 30), at(1, 0, -30)];
  const plan = planNames(Array(10).fill(step({ column, town }, { column: SAID_RANK, town: SAID_TOWN_RANK })));
  assert.deepEqual(new Set(spots(plan, 'town')), new Set([0]));
  assert.deepEqual(new Set(spots(plan, 'column')), new Set([1]));
});

test('no name stands in the way between a unit and its name', () => {
  const far: Cand = { ...at(0, 0, 60), gap: [[0, 0], [0, 50]] }, between = at(0, 0, 30);
  assert.ok(clash(far, between) && clash(between, far));
  assert.ok(!clash({ ...far, gap: undefined }, between));
});

test('a name makes room for part of a sentence and takes it back when it must', () => {
  // The person outranks the place. Its right spot is open only at first, and its low spot, on the place, always.
  const place = at(0, 0, 30), low = at(0, 0, 30, 0, 0), right = at(1, 60, 0);
  const steps = [...Array(20).fill(step({ person: [low, right], place: [place] }, { person: 3, place: SAID_PLACE_RANK })),
    ...Array(20).fill(step({ person: [low], place: [place] }, { person: 3, place: SAID_PLACE_RANK }))];
  const plan = planNames(steps), person = spots(plan, 'person'), town = spots(plan, 'place');
  assert.ok(!person.includes(HIDDEN));
  assert.deepEqual(new Set(town.slice(0, 20)), new Set([0]));
  assert.deepEqual(new Set(town.slice(20)), new Set([HIDDEN]));
});

test('an ordinary name keeps out of the room round an event, and one the sentence says keeps off its words', () => {
  const near = at(0, 0, 30), event: Cand = { ...at(0, 0, 5), room: [-32, -17, 32, 27] };
  const plan = (rank: number) => new Set(spots(planNames(Array(10).fill(step({ event: [event], a: [near] }, { event: 3, a: rank }))), 'a'));
  assert.deepEqual(plan(UNIT_RANK), new Set([HIDDEN]));
  assert.deepEqual(plan(SAID_RANK), new Set([0]));
});
