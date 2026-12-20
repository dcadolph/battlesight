// Tests for the stage loop's seek path: a jump lands where it was sent, even past a stop left
// from earlier play, and a stop reached in play holds time there.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { reachStop, seek, type Seekable } from './seek.ts';

test('a jump past a stop left from earlier play lands where it was sent', () => {
  // Culp's Hill, Morning: play from the middle of Ruger's sentence toward a stop two seconds on,
  // paused before it, then a jump to the middle of Steuart's charge.
  const L: Seekable = { t: 88000, follow: false, stopAt: 90000 };
  seek(L, 96200);
  assert.equal(reachStop(L), false);
  assert.deepEqual(L, { t: 96200, follow: true, stopAt: null });
});

test('a stop reached in play holds time at the stop, once', () => {
  const L: Seekable = { t: 90016, follow: true, stopAt: 90000 };
  assert.equal(reachStop(L), true);
  assert.deepEqual(L, { t: 90000, follow: true, stopAt: null });
  L.t = 90500;
  assert.equal(reachStop(L), false);
  assert.equal(L.t, 90500);
});

test('time short of a stop runs on', () => {
  const L: Seekable = { t: 89000, follow: true, stopAt: 90000 };
  assert.equal(reachStop(L), false);
  assert.deepEqual(L, { t: 89000, follow: true, stopAt: 90000 });
});
