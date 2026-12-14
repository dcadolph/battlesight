// Tests for the people panel's list: who a chapter names, and from when.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { namedPeople } from './people.ts';
import type { Chapter } from './types';

test('a chapter names each person once, from the first time it names them', () => {
  const blue = { name: 'Colonel Blue', link: 'https://example.org/b' };
  const gray = { name: 'General Gray', link: 'https://example.org/g' };
  const cases: [string, Pick<Chapter, 'marks' | 'sentences'>, [string, number][]][] = [
    ['no one', { sentences: [{ at: 0, text: 'x', clip: 'c' }] }, []],
    ['a mark alone names its person at the mark', {
      marks: [{ id: 'm1', t: 9000, person: blue }],
      sentences: [{ at: 0, text: 'x', clip: 'c' }],
    } as unknown as Chapter, [['Colonel Blue', 9000]]],
    ['a sentence that refs a later mark names the person when it starts', {
      marks: [{ id: 'm1', t: 9000, person: blue }],
      sentences: [{ at: 2000, text: 'Blue holds.', clip: 'c', refs: [{ text: 'Blue', mark: 'm1' }] }],
    } as unknown as Chapter, [['Colonel Blue', 2000]]],
    ['two people in order, a person ref and a mark', {
      marks: [{ id: 'm1', t: 1000, person: blue }],
      sentences: [{ at: 500, text: 'Gray comes.', clip: 'c', refs: [{ text: 'Gray', person: gray }] }],
    } as unknown as Chapter, [['General Gray', 500], ['Colonel Blue', 1000]]],
  ];
  for (const [name, ch, want] of cases) assert.deepEqual(namedPeople(ch).map((n) => [n.name, n.t]), want, name);
});
