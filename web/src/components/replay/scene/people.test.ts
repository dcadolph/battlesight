// Tests for the people panel's list: who a chapter names, and from when, who the playing sentence
// speaks, and how far the panel scrolls to show them.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { namedPeople, scrollToShow, spokenAt } from './people.ts';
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

test('the playing sentence speaks the people its refs name, once each, and none before it starts', () => {
  const blue = { name: 'Colonel Blue', link: 'https://example.org/b' };
  const gray = { name: 'General Gray', link: 'https://example.org/g' };
  const ch = {
    marks: [{ id: 'm1', t: 9000, person: blue }],
    sentences: [
      { at: 1000, text: 'Gray comes.', clip: 'c', refs: [{ text: 'Gray', person: gray }] },
      { at: 5000, text: 'Blue holds, and Blue waits for Gray.', clip: 'c', refs: [{ text: 'Blue', mark: 'm1' }, { text: 'Blue holds', person: blue }, { text: 'Gray', person: gray }] },
      { at: 8000, text: 'Night.', clip: 'c' },
    ],
  } as unknown as Chapter;
  assert.deepEqual(spokenAt(ch, 500), []);
  assert.deepEqual(spokenAt(ch, 1000), ['General Gray']);
  assert.deepEqual(spokenAt(ch, 6000), ['Colonel Blue', 'General Gray']);
  assert.deepEqual(spokenAt(ch, 8000), []);
});

test('the panel scrolls as little as it can to show the spoken rows, and shows their top when they do not fit', () => {
  // Rows already in view leave the scroll alone.
  assert.equal(scrollToShow(100, 300, 150, 250), 100);
  // Rows above the view bring their top to the panel's top.
  assert.equal(scrollToShow(400, 300, 50, 110), 50);
  // Rows below the view bring their bottom to the panel's foot.
  assert.equal(scrollToShow(0, 300, 350, 410), 110);
  // Rows taller than the panel show their top.
  assert.equal(scrollToShow(0, 300, 200, 600), 200);
});
