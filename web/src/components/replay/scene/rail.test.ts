// Tests for the rail's time readout.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { clock } from './rail.ts';

test('the readout shows minutes and whole seconds', () => {
  const cases: [string, number, string][] = [
    ['zero', 0, '0:00'],
    ['under a second rounds down', 999, '0:00'],
    ['seconds pad to two places', 5000, '0:05'],
    ['a minute and change', 65400, '1:05'],
    ['the Omaha chapter end', 90479, '1:30'],
    ['ten minutes', 600000, '10:00'],
    ['a negative time reads as zero', -2500, '0:00'],
  ];
  for (const [name, ms, want] of cases) assert.equal(clock(ms), want, name);
});
