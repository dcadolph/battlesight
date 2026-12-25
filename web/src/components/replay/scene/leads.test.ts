/// <reference types="node" />
// Tests for the leader line geometry. Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/leads.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { bandSpots, behindSpots, besideShift, boxSpots, cornerSpots, coveredShare, GLIDE_MS, groupLead, handedFrom, inFrame, inPoly, labelTries, LEAD_GAP, LEAD_RINGS, leadLine, leadSpots, lineGap, markGap, markSpots, namedOn, nearestOn, pathHitsBox, PLACE_SPOTS, placeSpots, ptsBox, readsOwn, segHitsBox, segHitsPoly, segsCross, shownShift, standOf, struck, takeSpot, tipLine, wholeNames, wideOr } from './leads.ts';
import type { Box, LabelTry, NameSpot, Pt, UnitMark } from './leads.ts';
import type { GroupName } from './types.ts';

test('leadSpots tries the near ring first, below before above, aligned away from the piece', () => {
  const s = leadSpots(10);
  assert.equal(s.length, 8 * LEAD_RINGS.length);
  assert.deepEqual(s[0], [0, 10 + LEAD_RINGS[0], 0]);
  assert.deepEqual(s[1], [0, -(10 + LEAD_RINGS[0]), 0]);
  assert.deepEqual(s[2], [10 + LEAD_RINGS[0], 0, 1]);
  assert.deepEqual(s[3], [-(10 + LEAD_RINGS[0]), 0, -1]);
  assert.ok(s.slice(8).every(([x, y]) => Math.round(Math.hypot(x, y)) === 10 + LEAD_RINGS[1]));
});

test('markSpots tries right while the words fit, and above first when over is set', () => {
  assert.deepEqual(markSpots(100, 80, 390, 34, false), [[26, 0, 1], [-12, 0, -1], [0, -34, 0], [0, 26, 0]]);
  assert.deepEqual(markSpots(300, 80, 390, 34, false)[0], [-12, 0, -1]);
  assert.deepEqual(markSpots(100, 80, 390, 30, true), [[0, -30, 0], [26, 0, 1], [-12, 0, -1], [0, 26, 0]]);
});

test('leadLine runs from the piece edge to the label edge, leaving a gap at each end', () => {
  const box: Box = [40, -5, 90, 5];
  const l = leadLine([0, 0], box, 10);
  assert.ok(l);
  assert.deepEqual(l[0], [10 + LEAD_GAP, 0]);
  assert.deepEqual(l[1], [40 - LEAD_GAP, 0]);
  // A label right at the piece's edge gets no line.
  assert.equal(leadLine([0, 0], [14, -5, 60, 5], 10), null);
  // A label below aims at its top edge, at the nearest point.
  const d = leadLine([0, 0], [-20, 50, 20, 60], 10)!;
  assert.deepEqual(d[1], [0, 50 - LEAD_GAP]);
});

test('segsCross finds crossings and touches, and not near misses', () => {
  const cases: [Pt, Pt, Pt, Pt, boolean][] = [
    [[0, 0], [10, 10], [0, 10], [10, 0], true],
    [[0, 0], [10, 0], [5, 0], [5, 5], true],
    [[0, 0], [10, 0], [0, 1], [10, 1], false],
    [[0, 0], [4, 4], [5, 5], [9, 9], false],
    [[0, 0], [5, 5], [5, 5], [9, 0], true],
  ];
  for (const [a, b, c, d, want] of cases) assert.equal(segsCross(a, b, c, d), want, JSON.stringify([a, b, c, d]));
});

test('pathHitsBox sees any run through a box, and never the gap between two runs', () => {
  const box: Box = [10, 10, 20, 20];
  assert.equal(pathHitsBox([[[0, 0], [5, 0]], [[0, 5], [0, 15], [30, 15]]], box), true);
  assert.equal(pathHitsBox([[[0, 15], [5, 15]], [[25, 15], [30, 15]]], box), false);
  assert.equal(pathHitsBox([[[15, 15]], []], box), false);
});

test('segHitsBox and segHitsPoly see a line through, into, or past a shape', () => {
  const box: Box = [10, 10, 20, 20];
  assert.equal(segHitsBox([0, 15], [30, 15], box), true);
  assert.equal(segHitsBox([15, 15], [40, 40], box), true);
  assert.equal(segHitsBox([0, 0], [30, 5], box), false);
  const sq: Pt[] = [[10, 10], [20, 10], [20, 20], [10, 20]];
  assert.equal(inPoly([15, 15], sq), true);
  assert.equal(inPoly([25, 15], sq), false);
  assert.equal(segHitsPoly([0, 15], [30, 15], sq), true);
  assert.equal(segHitsPoly([0, 0], [30, 5], sq), false);
  assert.equal(segHitsPoly([12, 12], [18, 18], sq), true);
});

test('labelTries keeps a unit off its own body first, and a free label tries one line each way', () => {
  const on = (dys: number[], strict: boolean): LabelTry[] => dys.map((dy) => ({ dy, strict }));
  const cases: [string, number[], boolean, LabelTry[]][] = [
    ['a free label', [], false, on([0, -10, 10], false)],
    ['a free label with an alternative', [30], false, on([0, -10, 10, 30, 20, 40], false)],
    ['a unit, off its body before on it', [], true, [...on([0, -10, 10, -20, 20], true), ...on([0, -10, 10, -20, 20], false)]],
  ];
  for (const [name, alts, owned, want] of cases) assert.deepEqual(labelTries(alts, 10, owned), want, name);
});

test('besideShift stands a name just right of its point, however long it is', () => {
  for (const w of [40, 130]) {
    assert.equal(besideShift([-w / 2, -10, w / 2, 2], true) - w / 2, 18);
    assert.equal(besideShift([-w / 2, -10, w / 2, 2], false) - w / 2, 22);
  }
});

test('wideOr moves a name to its wide point on every screen but a phone', () => {
  const at: [number, number] = [-28.3658, 30.666], wideAt: [number, number] = [-28.3617, 30.669];
  assert.deepEqual(wideOr({ at, wideAt }, true), at);
  assert.deepEqual(wideOr({ at, wideAt }, false), wideAt);
  assert.deepEqual(wideOr({ at }, false), at);
});

test('groupLead sets a group name farther out on a line, and gives a near name no line', () => {
  const b: Box = [0, 0, 40, 20], lead = groupLead(b);
  assert.deepEqual(lead?.spots.length, boxSpots(b).length);
  assert.ok(lead!.spots.every(([x, y], i) => Math.hypot(x, y) > Math.hypot(boxSpots(b)[i][0], boxSpots(b)[i][1])));
  assert.equal(groupLead(b, true), undefined);
});

test('namedOn keeps a wide name off a phone and a phone name off a wide screen', () => {
  const gr: GroupName = { id: 'g', name: 'G', named: [[0, 1000]] };
  assert.deepEqual([namedOn(gr, true), namedOn(gr, false)], [true, true]);
  assert.deepEqual([namedOn({ ...gr, wideLabel: true }, true), namedOn({ ...gr, wideLabel: true }, false)], [false, true]);
  assert.deepEqual([namedOn({ ...gr, phoneLabel: true }, true), namedOn({ ...gr, phoneLabel: true }, false)], [true, false]);
});

test('placeSpots tries a place name where labelTries does first, and around its point last', () => {
  const spots = placeSpots(-4, 20), usual = spots.slice(0, PLACE_SPOTS), last = spots.slice(PLACE_SPOTS);
  assert.deepEqual(usual.map(([x, y, al]) => [x, y + 4, al]), labelTries([], 20, false).map(({ dy }) => [0, dy, 0]));
  assert.ok(last.length > 0 && last.every(([x, , al]) => al === Math.sign(x)), 'a name beside its point reads away from it');
  const lines = last.map(([, y]) => Math.abs(y + 4) / 20);
  assert.deepEqual(lines, [...lines].sort((a, b) => a - b), 'level with the point first, then its corners, then two lines off');
  assert.equal(new Set(spots.map(String)).size, spots.length, 'no spot is tried twice');
});

test('struck is a held line through a name, or between the name and its own place', () => {
  const own: Box = [0, 0, 100, 20], line: Pt[][] = [[[90, -200], [90, 200]]];
  assert.equal(struck(own, own, [], 4), 0);
  assert.ok(struck(own, own, line, 4) > 0, 'the line runs through the last letter');
  assert.equal(struck(own, [-60, 0, 40, 20], line, 4), 0, 'clear on its own side');
  assert.equal(struck(own, [100, 0, 200, 20], line, 4), 1, 'clear, but on the far side');
  assert.ok(struck(own, [-16, 0, 84, 20], line, 8) > 0, 'nearer than the gap');
  assert.equal(struck(own, [60, 0, 160, 20], [[[55, -200], [55, 200]]], 4), 0, 'a place on the line may have its name on either side');
  assert.ok(struck(own, own, line, 0) < struck(own, own, [[[-50, 10], [150, 10]]], 0), 'a line along the word strikes more of it than one across');
});

test('lineGap is how far a box stands from a line, by its nearest edge or corner', () => {
  const b: Box = [0, 0, 100, 20];
  assert.equal(lineGap(b, [[50, -10], [50, 30]]), 0);
  assert.equal(lineGap(b, [[-20, 50], [120, 50]]), 30, 'a line under the box');
  assert.equal(lineGap(b, [[103, 24], [203, 24]]), 5, 'the end of a line off its corner');
});

test('wholeNames shows a name in lines whole or not at all, and leaves other labels alone', () => {
  const got = wholeNames([{ ok: true, group: 'a' }, { ok: false, group: 'a' }, { ok: true, group: 'b' }, { ok: true }, { ok: false }]);
  assert.deepEqual(got, [false, false, true, true, false]);
});

test('a name follows the spot it holds, and slides to a new one from where it shows', () => {
  const s: NameSpot = { dx: 0, dy: 20, at: 0, gx: 0, gy: 0 };
  takeSpot(s, 3, 22, 1000, true);
  assert.deepEqual(shownShift(s, 1000), [3, 22]);
  takeSpot(s, 3, -40, 2000, true);
  assert.deepEqual(shownShift(s, 2000), [3, 22]);
  const [, half] = shownShift(s, 2000 + GLIDE_MS / 2);
  assert.ok(half < 22 && half > -40);
  assert.deepEqual(shownShift(s, 2000 + GLIDE_MS), [3, -40]);
});

test('a name that was not showing takes a new spot at once', () => {
  const s: NameSpot = { dx: 0, dy: 20, at: 0, gx: 0, gy: 0 };
  takeSpot(s, 0, -40, 2000, false);
  assert.deepEqual(shownShift(s, 2000), [0, -40]);
});

test('a point is in the frame only on the stage and under no chrome', () => {
  const chrome: Box[] = [[0, 0, 390, 60]];
  assert.ok(inFrame([200, 300], 390, 615, chrome));
  assert.ok(!inFrame([200, 30], 390, 615, chrome));
  assert.ok(!inFrame([-1, 300], 390, 615, chrome));
  assert.ok(!inFrame([391, 300], 390, 615, chrome));
});

const mark = (id: string, side: string, pts: Pt[], more: Partial<UnitMark> = {}): UnitMark => ({ id, side, pts, box: ptsBox(pts), ...more });
const bar = (y: number): Pt[] => [[0, y], [100, y], [100, y + 10], [0, y + 10]];

test('markGap measures a box to an outline or an open line, and is 0 when they touch', () => {
  const g = markGap([20, 30, 60, 45], { pts: bar(0) });
  assert.equal(g.d, 20);
  assert.equal(g.line[0][1], 10);
  assert.equal(g.line[1][1], 30);
  // A box wholly inside an outline touches it, and one inside the bend of an open line does not.
  assert.equal(markGap([40, 3, 50, 7], { pts: bar(0) }).d, 0);
  const bend: Pt[] = [[0, 0], [100, 0], [100, 100]];
  assert.equal(markGap([20, 40, 40, 60], { pts: bend, open: true }).d, 40);
  // A small mark over a wide box is measured to the box's side, not to its corners.
  assert.equal(markGap([0, 0, 200, 20], { pts: [[95, 30], [105, 30], [105, 40], [95, 40]] }).d, 10);
  assert.equal(markGap([0, 0, 10, 10], { pts: [[13, 14]], open: true }).d, 5);
});

test('a name reads as its own only when its own unit is the nearest', () => {
  const marks = [mark('a', 'c', bar(0)), mark('b', 'c', bar(40))];
  assert.ok(readsOwn(standOf([20, 14, 60, 28], 'a', marks)));
  assert.ok(!readsOwn(standOf([20, 24, 60, 38], 'a', marks)));
  // Past the other unit, which then stands between.
  assert.ok(!readsOwn(standOf([20, 60, 60, 74], 'a', marks)));
  // A unit that draws nothing sets no rule.
  assert.equal(standOf([20, 60, 60, 74], 'z', marks), null);
  assert.ok(readsOwn(null));
});

test('a name never lies on the other side, and may share its own road with a friend', () => {
  const road: Pt[] = [[0, 0], [200, 0]];
  const friend = [mark('a', 'c', road, { open: true }), mark('b', 'c', road, { open: true })];
  assert.ok(readsOwn(standOf([20, 5, 60, 19], 'a', friend)));
  const foe = [mark('a', 'c', road, { open: true }), mark('b', 'u', road, { open: true })];
  assert.ok(readsOwn(standOf([20, 5, 60, 19], 'a', foe)));
  const s = standOf([20, -5, 60, 9], 'a', foe)!;
  assert.ok(s.onEnemy);
  assert.ok(!readsOwn(s));
  // A friend's mark under the name too does not hide the foe's.
  assert.ok(standOf([20, -5, 60, 9], 'a', [mark('a', 'c', road, { open: true }), mark('d', 'c', road, { open: true }), mark('b', 'u', road, { open: true })])!.onEnemy);
});

test('faint marks, things, and pieces of the same name claim nobody else\'s name', () => {
  const near = bar(20), box: Box = [20, 33, 60, 45];
  assert.ok(!readsOwn(standOf(box, 'a', [mark('a', 'c', bar(0)), mark('b', 'c', near)])));
  for (const more of [{ faint: true }, { thing: true }, { name: 'E Company' }]) {
    assert.ok(readsOwn(standOf(box, 'a', [mark('a', 'c', bar(0), { name: 'E Company' }), mark('b', 'c', near, more)])));
  }
});

test('nearestOn finds the nearest point along a line, its corners and its ends', () => {
  const line: [number, number][] = [[0, 0], [100, 0], [100, 100]];
  assert.deepEqual(nearestOn([40, -30], line), [40, 0]);
  assert.deepEqual(nearestOn([130, -20], line), [100, 0]);
  assert.deepEqual(nearestOn([-50, 10], line), [0, 0]);
  assert.deepEqual(nearestOn([90, 300], line), [100, 100]);
});

test('cornerSpots run out from each corner of the box, clear of it both ways', () => {
  const b: Box = [100, 100, 120, 110], s = cornerSpots(b);
  assert.ok(s.every(([x, , al]) => Math.abs(x) > 10 && Math.sign(x) === al), 'past its side and running away from it');
  assert.ok(s.every(([, y]) => Math.abs(y) - 10 > 5), 'a name 20 px tall clears its top or bottom');
  assert.ok(s[0][1] > 0 && s[1][1] > 0 && s[2][1] < 0 && s[3][1] < 0, 'under it first');
});

test('boxSpots stand clear of the box on every side, nearest under its middle, and farther with out', () => {
  const b: Box = [100, 100, 200, 160], s = boxSpots(b);
  assert.equal(s[0][0], 0);
  assert.ok(s.every(([x, y]) => Math.abs(x) > 50 || Math.abs(y) > 30));
  assert.deepEqual([s[2][2], s[3][2]], [1, -1]);
  const far = boxSpots(b, 34);
  assert.equal(far[0][1], s[0][1] + 34);
  assert.equal(far[2][0], s[2][0] + 34);
});

test('bandSpots stand off a body behind it first, then before it, clear of its depth', () => {
  const s = bandSpots([0, 0], [100, 0], [50, 20], 5, [50, 20]);
  assert.equal(s.length, 12 * LEAD_RINGS.length);
  assert.deepEqual(s[0], [0, 5 + LEAD_RINGS[0] - 20, 0]);
  assert.deepEqual(s[3], [0, -(5 + LEAD_RINGS[0]) - 20, 0]);
  // Past each end, the name starts or stops at the ring, on the body's own line.
  assert.deepEqual(s.slice(6).filter(([, y]) => Math.abs(y + 20) < 1e-9).map(([x, , al]) => [x, al]).slice(0, 2), [[50 + LEAD_RINGS[0], 1], [-50 - LEAD_RINGS[0], -1]]);
  // A body standing up and down the screen has its names set out to its sides.
  const up = bandSpots([0, 0], [0, 100], [20, 50], 5, [0, 50]);
  assert.deepEqual(up[0], [5 + LEAD_RINGS[0], 0, 1]);
  assert.deepEqual(up[3], [-(5 + LEAD_RINGS[0]), 0, -1]);
});

test('coveredShare returns the part of a unit a name covers, over all its pieces', () => {
  const bar: Pt[] = [[0, 0], [100, 0], [100, 20], [0, 20]], far: Pt[] = [[300, 0], [400, 0], [400, 20], [300, 20]];
  const cases: [Box, Pt[][], number][] = [
    [[-10, -10, 110, 30], [bar], 1],
    [[0, 0, 25, 40], [bar], 0.25],
    [[-50, 0, 25, 40], [bar, far], 0.125],
    [[0, 30, 100, 50], [bar], 0],
    [[0, 0, 10, 10], [], 0],
    // A bar at a slant is measured by its own shape, not by the box around it.
    [[0, 0, 10, 20], [[[0, 0], [20, 0], [0, 20]]], 0.75],
  ];
  for (const [b, polys, want] of cases) assert.ok(Math.abs(coveredShare(b, polys) - want) < 1e-9);
});

test('standOf tells how near the other side is when it is nearer than the unit itself', () => {
  const mark = (id: string, side: string, x: number): UnitMark => { const pts: Pt[] = [[x, 0], [x + 10, 0], [x + 10, 10], [x, 10]]; return { id, side, pts, box: ptsBox(pts) }; };
  const marks = [mark('a', 'c', 0), mark('friend', 'c', 70), mark('foe', 'u', 75)];
  assert.equal(standOf([40, 0, 60, 10], 'a', marks)!.foe, 15);
  assert.equal(standOf([12, 0, 32, 10], 'a', marks)!.foe, Infinity);
});

test('handedFrom keeps one label for a mass that changes its name, and for no other group', () => {
  const horn: GroupName = { id: 'horn', name: 'Right horn', pieces: ['a', 'b'], named: [[0, 500], [1000, 2001, 500, 1]] };
  const said: GroupName = { id: 'said', name: 'uNokhenke, right horn', pieces: ['b', 'a'], named: [[2000, 3001, 1, 1]] };
  const after: GroupName = { id: 'after', name: 'Right horn', pieces: ['a', 'b'], named: [[3000, 4000, 1, 500], [6000, 7000]] };
  const cases: { Group: GroupName; At: number; Others: GroupName[]; Want: string; Why: string }[] = [
    { Group: horn, At: 1500, Others: [said, after], Want: 'horn', Why: 'the first name is its own' },
    { Group: said, At: 2500, Others: [horn, after], Want: 'horn', Why: 'the second takes over from the first' },
    { Group: after, At: 3500, Others: [horn, said], Want: 'horn', Why: 'the third takes over through the second' },
    { Group: after, At: 6500, Others: [horn, said], Want: 'after', Why: 'a window after a gap starts afresh' },
    { Group: said, At: 5000, Others: [horn, after], Want: 'said', Why: 'no window is open' },
    { Group: said, At: 2500, Others: [{ ...horn, pieces: ['a'] }], Want: 'said', Why: 'the other names other pieces' },
    { Group: said, At: 2500, Others: [{ ...horn, guns: ['g'] }], Want: 'said', Why: 'the other names a battery too' },
    { Group: said, At: 2500, Others: [{ ...horn, named: [[1000, 2500]] }], Want: 'said', Why: 'the two show together for a while' },
    { Group: said, At: 2500, Others: [{ ...horn, named: [[1000, 1999]] }], Want: 'said', Why: 'there is a gap between them' },
  ];
  for (const c of cases) assert.equal(handedFrom([c.Group, ...c.Others], c.Group, c.At).id, c.Want, c.Why);
});

test('behindSpots stand straight behind the middle of a bent body and slide along to stay on the screen', () => {
  const far = behindSpots([200, 100], [200, 140], 80, 390, [200, 120]);
  assert.deepEqual(far.map(([x]) => x), [0, 0, 0]);
  assert.ok(far.every(([, y], i) => y >= 20 + 34 && (i === 0 || y > far[i - 1][1])));
  const edge = behindSpots([20, 100], [20, 140], 80, 390, [20, 120]);
  assert.ok(edge.every(([x]) => 20 + x - 40 === 5), 'the name keeps 5 px off the left side');
});

test('tipLine starts at the middle of a long side unless the name stands far from it', () => {
  const tips: Pt[] = [[200, 100], [200, 140]], near: [Pt, Pt] = [[150, 150], [170, 176]], b: Box = [160, 180, 240, 196];
  const l = tipLine(tips, b, near);
  assert.deepEqual([l[0][0], l[1][0]], [200, 200]);
  assert.ok(l[0][1] >= 140 && l[1][1] <= 180);
  assert.equal(tipLine(tips, [600, 180, 680, 196], [[580, 180], [595, 185]])[0][0], 580);
  assert.equal(tipLine([], b, near), near);
});
