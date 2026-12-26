// Tests for direction on the stage: where east and west lie for a camera's bearing, and which
// sentences bring up the edge words and when.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { eastOf, EDGE_IN_MS, EDGE_OUT_MS, edgesFor, edgeSteps, edgeToward, edgeWordAlpha, namesDirection, nextEdgeSpot, shareEdges } from './compass.ts';

test('east and west lie on the edges a camera at each bearing puts them', () => {
  const cases: [string, number, string, string][] = [
    ['north-facing', 0, 'right', 'left'],
    ['south-facing', 180, 'left', 'right'],
    ['east-facing', 90, 'top', 'bottom'],
    ['west-facing', 270, 'bottom', 'top'],
    ['the Omaha camera, south-southwest from the sea', 210, 'left', 'right'],
  ];
  for (const [name, bearing, east, west] of cases) {
    assert.deepEqual(edgesFor(bearing), { east, west }, name);
  }
  const [x, y] = eastOf(180);
  assert.ok(Math.abs(x + 1) < 1e-9 && Math.abs(y) < 1e-9, 'a south-facing camera puts east straight left');
});

test('only a sentence naming east or west brings up the edge words', () => {
  const yes = ['At the western end, in front of the Vierville draw', 'Farther east, Company E', 'They drift West.', 'the EASTERN half'];
  const no = ['Company G lands on Easy Red', 'toward the northeast corner', 'the westward drift', 'Company A grounds on Dog Green'];
  for (const s of yes) assert.ok(namesDirection(s), s);
  for (const s of no) assert.ok(!namesDirection(s), s);
});

test('the edge words come in with their sentence and go after it', () => {
  const ss = [{ at: 0, text: 'It is half past six.' }, { at: 10000, text: 'At the western end, a tank company.' }, { at: 20000, text: 'Company A grounds.' }];
  assert.equal(edgeWordAlpha(ss, 5000), 0, 'nothing before the sentence');
  assert.equal(edgeWordAlpha(ss, 10000), 0, 'starts at nothing');
  assert.equal(edgeWordAlpha(ss, 10000 + EDGE_IN_MS / 2), 0.5, 'halfway in');
  assert.equal(edgeWordAlpha(ss, 15000), 1, 'full through the sentence');
  assert.equal(edgeWordAlpha(ss, 20000 + EDGE_OUT_MS / 2), 0.5, 'halfway out after the next starts');
  assert.equal(edgeWordAlpha(ss, 20000 + EDGE_OUT_MS), 0, 'gone');
  assert.equal(edgeWordAlpha([{ at: 0, text: 'Farther east.' }], 99999), 1, 'the last sentence holds to the end');
});

test('an edge word holds its spot, goes whole when covered, and only then moves', () => {
  let at = nextEdgeSpot({ spot: -1, show: 0 }, [true, true], 1);
  assert.deepEqual(at, { spot: 0, show: 1 });
  // Another spot coming clear does not move it, and a cover starts it out where it stands.
  assert.deepEqual(nextEdgeSpot({ spot: 1, show: 1 }, [true, true], 0.5), { spot: 1, show: 1 });
  at = nextEdgeSpot(at, [false, true], 0.5);
  assert.deepEqual(at, { spot: 0, show: 0.5 });
  at = nextEdgeSpot(at, [false, true], 0.5);
  assert.deepEqual(at, { spot: 1, show: 0.5 });
  // With no clear spot the word is gone.
  assert.deepEqual(nextEdgeSpot({ spot: 1, show: 0.4 }, [false, false], 0.5), { spot: -1, show: 0 });
});

test('a place out of view points past the edge it lies toward, and one in view past none', () => {
  assert.equal(edgeToward([100, 100], 390, 844), null);
  assert.equal(edgeToward([700, 300], 390, 844), 'right');
  assert.equal(edgeToward([-50, 500], 390, 844), 'left');
  assert.equal(edgeToward([200, 1400], 390, 844), 'bottom');
  assert.equal(edgeToward([200, -300], 390, 844), 'top');
});

test('an edge word follows the sentences it is asked for', () => {
  const ss = [{ at: 1000, text: 'Guns on the hill fire.' }, { at: 5000, text: 'They go east.' }];
  assert.equal(edgeWordAlpha(ss, 3000, (i) => i === 0), 1);
  assert.equal(edgeWordAlpha(ss, 9000, (i) => i === 0), 0);
});

test('places past one edge share a word, and places past others keep their own', () => {
  const texas = { name: 'TEXAS', edge: 'top' as const, a: 0.4 }, mccook = { name: 'MCCOOK', edge: 'top' as const, a: 1 };
  const inland = { name: 'COLLEVILLE', edge: 'left' as const, a: 1 };
  assert.deepEqual(shareEdges([texas, inland, mccook]), [{ name: 'TEXAS, MCCOOK', edge: 'top', a: 1 }, inland]);
  assert.deepEqual(texas, { name: 'TEXAS', edge: 'top', a: 0.4 }, 'the list given is left alone');
  assert.deepEqual(shareEdges([]), []);
});

test('an edge word tries its nearest rows first, and one at a side has more below', () => {
  const top = edgeSteps('top'), side = edgeSteps('right');
  assert.equal(top[0], 0);
  assert.deepEqual(side.slice(0, top.length), top, 'a word with room keeps the spot it had');
  assert.ok(side.slice(top.length).every((k) => k > Math.max(...top)), 'the rows it gains lie further down');
  assert.deepEqual(edgeSteps('left'), side);
  assert.deepEqual(edgeSteps('bottom'), top);
});
