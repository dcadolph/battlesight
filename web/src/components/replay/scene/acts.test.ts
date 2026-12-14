// Tests for the day markers: the chip's clock, the day cards, the title card's lines, and the
// rail's act labels.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { actOf, chipText, dayCard, railLabels, titleLines } from './acts.ts';
import type { Chapter, Scene } from './types';

/** chapter returns a bare chapter with the fields the markers read. */
function chapter(id: string, act: string | undefined, day: string, kicker = ''): Chapter {
  return { id, act, day, title: id, kicker, endMs: 1000, sentences: [], pieces: [], camera: { views: {}, beats: [] } };
}

const SCENE: Pick<Scene, 'acts' | 'chapters' | 'span'> = {
  span: 'July 1 to 3, 1863',
  acts: [
    { name: 'Day 1', card: 'Day one. Wednesday, July 1, 1863.' },
    { name: 'Day 3', card: 'Day three. Friday, July 3, 1863.' },
  ],
  chapters: [
    chapter('ridge', 'Day 1', 'July 1', 'Gettysburg · July 1, 1863 · Morning'),
    chapter('line', 'Day 1', 'July 1', 'Gettysburg · July 1, 1863 · Afternoon'),
    chapter('charge', 'Day 3', 'July 3', 'Gettysburg · July 3, 1863 · About 3 p.m.'),
  ],
};

test('the chip reads the latest clock label at scene time', () => {
  const ch = { day: 'July 1', clock: [{ at: 0, text: 'July 1 · 8 to 9 a.m.', row: 'r' }, { at: 5000, text: 'July 1 · about 10 a.m.', row: 'r' }] };
  const cases: [string, Pick<Chapter, 'clock' | 'day'>, number, string][] = [
    ['the first label from its start', ch, 0, 'July 1 · 8 to 9 a.m.'],
    ['the first label until the next', ch, 4999, 'July 1 · 8 to 9 a.m.'],
    ['the next label at its start', ch, 5000, 'July 1 · about 10 a.m.'],
    ['the last label to the end', ch, 60000, 'July 1 · about 10 a.m.'],
    ['the day before the first label', { day: 'July 1', clock: [{ at: 2000, text: 'July 1 · noon', row: 'r' }] }, 1000, 'July 1'],
    ['the day with no clock', { day: 'June 6' }, 1000, 'June 6'],
  ];
  for (const [name, c, t, want] of cases) assert.equal(chipText(c, t), want, name);
});

test('a chapter groups under its act, or its day when it has none', () => {
  assert.equal(actOf({ act: 'Day 3', day: 'July 3' }), 'Day 3');
  assert.equal(actOf({ day: 'June 6' }), 'June 6');
});

test('the day card shows when play enters an act', () => {
  const cases: [string, Pick<Scene, 'acts' | 'chapters'>, number, string | null][] = [
    ['the opening chapter opens its act', SCENE, 0, 'Day one. Wednesday, July 1, 1863.'],
    ['a second chapter of one act has none', SCENE, 1, null],
    ['a chapter after another act opens its own', SCENE, 2, 'Day three. Friday, July 3, 1863.'],
    ['an act with no card has none', { ...SCENE, acts: SCENE.acts?.slice(0, 1) }, 2, null],
    ['a chapter with no act has none', { chapters: [chapter('first-wave', undefined, 'June 6')] }, 0, null],
    ['a chapter past the end has none', SCENE, 9, null],
  ];
  for (const [name, sc, i, want] of cases) assert.equal(dayCard(sc, i), want, name);
});

test('the title card carries the span on the opening and the day card in place of the kicker', () => {
  assert.deepEqual(titleLines(SCENE, 0, 'Battle of Gettysburg'), {
    top: 'Battle of Gettysburg · July 1 to 3, 1863', day: 'Day one. Wednesday, July 1, 1863.', kicker: null,
  });
  assert.deepEqual(titleLines(SCENE, 0), { top: 'July 1 to 3, 1863', day: 'Day one. Wednesday, July 1, 1863.', kicker: null });
  assert.deepEqual(titleLines(SCENE, 1, 'Battle of Gettysburg'), { top: null, day: null, kicker: 'Gettysburg · July 1, 1863 · Afternoon' });
  assert.deepEqual(titleLines(SCENE, 2, 'Battle of Gettysburg'), { top: null, day: 'Day three. Friday, July 3, 1863.', kicker: null });
  assert.deepEqual(titleLines({ chapters: [chapter('first-wave', undefined, 'June 6', 'Omaha Beach')] }, 0, 'Omaha'), {
    top: null, day: null, kicker: 'Omaha Beach',
  });
});

test('an act label shows over its whole group even when no title fits', () => {
  // Five px a character stands in for the measure.
  const actW = (s: string) => s.length * 5;
  const titles = ['McPherson’s Ridge', 'The Line Breaks', 'Pickett’s Charge'];
  const titleW = (i: number) => titles[i].length * 5;
  const wide = railLabels(
    [{ day: 'Day 1', x0: 0, x1: 300 }, { day: 'Day 3', x0: 312, x1: 430 }],
    [{ i: 0, day: 'Day 1', x0: 0, x1: 140 }, { i: 1, day: 'Day 1', x0: 143, x1: 300 }, { i: 2, day: 'Day 3', x0: 312, x1: 430 }],
    actW, titleW,
  );
  assert.deepEqual(wide, {
    acts: [{ text: 'Day 1', x: 0 }, { text: 'Day 3', x: 312 }],
    titles: [{ i: 0, x: 31 }, { i: 1, x: 143 }, { i: 2, x: 343 }],
  });
  // On a phone thirteen chapters leave no room for a title, and the act labels still show.
  const narrow = railLabels(
    [{ day: 'Day 2', x0: 0, x1: 100 }, { day: 'Day 3', x0: 112, x1: 130 }],
    [{ i: 0, day: 'Day 2', x0: 0, x1: 24 }, { i: 1, day: 'Day 2', x0: 27, x1: 51 }, { i: 2, day: 'Day 2', x0: 54, x1: 100 }, { i: 3, day: 'Day 3', x0: 112, x1: 130 }],
    actW, () => 80,
  );
  assert.deepEqual(narrow, { acts: [{ text: 'Day 2', x: 0 }], titles: [] });
});
