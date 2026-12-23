// Tests for the day markers: the chip's clock, the day cards, the title card's lines, the rail's
// act labels, and the end card's next button.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { actOf, chipText, dayCard, nextLabel, RAIL_OVERRUN, railLabels, titleLines } from './acts.ts';
import { railLayout } from './rail.ts';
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

test('the rail always names the playing chapter, and a chapter title in its way gives way', () => {
  const actW = (s: string) => s.length * 5;
  const titles = ['The Wheatfield', 'Culp’s Hill, Morning', 'The Cannonade', 'Pickett’s Charge'];
  const titleW = (i: number) => titles[i].length * 5;
  const groups = [{ day: 'Day 2', x0: 0, x1: 200 }, { day: 'Day 3', x0: 212, x1: 430 }];
  const segs = [
    { i: 0, day: 'Day 2', x0: 0, x1: 200 }, { i: 1, day: 'Day 3', x0: 212, x1: 290 },
    { i: 2, day: 'Day 3', x0: 293, x1: 360 }, { i: 3, day: 'Day 3', x0: 363, x1: 430 },
  ];
  const acts = [{ text: 'Day 2', x: 0 }, { text: 'Day 3', x: 212 }];
  // With no chapter playing, an act's first chapter has no room after the act's label.
  assert.deepEqual(railLabels(groups, segs, actW, titleW), { acts, titles: [{ i: 0, x: 31 }, { i: 2, x: 293 }] });
  // Playing, the act's first chapter is named after the label and the title it runs over gives way.
  assert.deepEqual(railLabels(groups, segs, actW, titleW, 1, 430), { acts, titles: [{ i: 0, x: 31 }, { i: 1, x: 243 }] });
  // A playing title too long for its span at the rail's end moves left to stay on the rail.
  assert.deepEqual(railLabels(groups, segs, actW, titleW, 3, 430), { acts, titles: [{ i: 0, x: 31 }, { i: 3, x: 350 }] });
  // A playing title that fits its own span changes nothing.
  assert.deepEqual(railLabels(groups, segs, actW, titleW, 2, 430), railLabels(groups, segs, actW, titleW));
});

test("on a phone the playing chapter's title stops short of the next day's label, cut with an ellipsis", () => {
  const actW = (s: string) => s.length * 5;
  const groups = [{ day: 'Day 2', x0: 0, x1: 100 }, { day: 'Day 3', x0: 112, x1: 200 }];
  const segs = [
    { i: 0, day: 'Day 2', x0: 0, x1: 24 }, { i: 1, day: 'Day 2', x0: 27, x1: 51 },
    { i: 2, day: 'Day 2', x0: 54, x1: 100 }, { i: 3, day: 'Day 3', x0: 112, x1: 200 },
  ];
  const acts = [{ text: 'Day 2', x: 0 }, { text: 'Day 3', x: 112 }];
  assert.deepEqual(railLabels(groups, segs, actW, () => 80, -1, 200), { acts, titles: [] });
  // The middle chapter's title would run over the next day's label, so it is cut at that label.
  assert.deepEqual(railLabels(groups, segs, actW, () => 80, 1, 200), { acts, titles: [{ i: 1, x: 31, w: 75 }] });
  // The last chapter's title stays on the rail, which pushes it back over its own act's label.
  assert.deepEqual(railLabels(groups, segs, actW, () => 80, 3, 200), { acts: [{ text: 'Day 2', x: 0 }], titles: [{ i: 3, x: 120 }] });
});

test('Before and After give way to the playing title, and a day label it stops at keeps them clear', () => {
  const actW = (s: string) => s.length * 5;
  const groups = [{ day: 'Day 2', x0: 0, x1: 100 }, { day: 'Day 3', x0: 112, x1: 160 }, { day: 'After', x0: 172, x1: 230 }];
  const segs = [
    { i: 0, day: 'Day 2', x0: 0, x1: 40 }, { i: 1, day: 'Day 2', x0: 43, x1: 100 },
    { i: 2, day: 'Day 3', x0: 112, x1: 160 }, { i: 3, day: 'After', x0: 172, x1: 230 },
  ];
  const titleW = (i: number) => (i === 1 ? 150 : 80);
  const all = [{ text: 'Day 2', x: 0 }, { text: 'Day 3', x: 112 }, { text: 'After', x: 172 }];
  // Cut at Day 3, the long title never reaches After, which shows.
  assert.deepEqual(railLabels(groups, segs, actW, titleW, 1, 230), { acts: all, titles: [{ i: 1, x: 43, w: 63 }] });
  // A Day 3 title runs on over After, which gives way, and keeps its own act's label beside it.
  assert.deepEqual(railLabels(groups, segs, actW, titleW, 2, 230), { acts: all.slice(0, 2), titles: [{ i: 2, x: 143 }] });
});

test("a title held back from the rail's end starts after the day's label before it", () => {
  const actW = (t: string) => t.length * 5;
  const groups = [{ day: 'Day 3', x0: 100, x1: 160 }, { day: 'After', x0: 172, x1: 200 }];
  const segs = [{ i: 0, day: 'Day 3', x0: 100, x1: 160 }, { i: 1, day: 'After', x0: 172, x1: 200 }];
  const acts = [{ text: 'Day 3', x: 100 }];
  // With room past the rail's end it moves right whole, and with less it is cut there.
  assert.deepEqual(railLabels(groups, segs, actW, () => 75, 1, 200), { acts, titles: [{ i: 1, x: 131 }] });
  assert.deepEqual(railLabels(groups, segs, actW, () => 90, 1, 200), { acts, titles: [{ i: 1, x: 131, w: 79 }] });
});

// WIDTHS holds the rail's label widths, in px, measured in Chromium in the rail's own fonts.
const WIDTHS: Record<string, number> = {
  'The Invasion': 69, 'Ten Roads': 56.3, 'McPherson\'s Ridge': 105.5, 'The Line Breaks': 87, 'The Fishhook': 73.1,
  'Sickles and the Round Tops': 150.3, 'The Wheatfield and the Peach Orchard': 211.2, 'Dusk at Culp\'s Hill': 100.3,
  'Culp\'s Hill, Morning': 107.7, 'The Cannonade': 85.4, 'Pickett\'s Charge': 90.7, 'The Road South': 86.5, 'The Cemetery': 77.1,
  'The first wave': 77, 'The shingle': 63.3, 'Up the bluffs': 71.1,
  Before: 40.3, 'Day 1': 28.5, 'Day 2': 29.9, 'Day 3': 30.1, After: 33.1, 'D-Day': 33.1,
};
for (const id of ['gettysburg-1863', 'omaha-1944']) {
  test(`no rail label touches another while any chapter plays, at any width: ${id}`, () => {
    const scene = JSON.parse(readFileSync(new URL(`../../../../../data/scenes/${id}/scene.json`, import.meta.url), 'utf8')) as Scene;
    const chapters = scene.chapters.map((c) => ({ id: c.id, day: actOf(c), ms: c.endMs }));
    const wide = (t: string) => { assert.ok(WIDTHS[t], `no width for ${t}`); return WIDTHS[t]; };
    const actW = (t: string) => wide(t) * 1.15, titleW = (i: number) => wide(scene.chapters[i].title) + 4;
    for (let width = 240; width <= 1000; width++) {
      const L = railLayout(chapters, width);
      chapters.forEach((c, i) => {
        const got = railLabels(L.days, L.segs, actW, titleW, i, width), at = `${c.id} at ${width}`;
        const spans = [...got.acts.map((a) => [a.x, a.x + actW(a.text)]), ...got.titles.map((l) => [l.x, l.x + (l.w ?? titleW(l.i))])].sort((a, b) => a[0] - b[0]);
        spans.forEach(([x0, x1], k) => assert.ok(x0 >= 0 && x1 <= width + RAIL_OVERRUN + 0.01 && (!k || x0 >= spans[k - 1][1]), `${at}: labels touch or leave the rail`));
        assert.ok(got.titles.some((l) => l.i === i), `${at}: the playing chapter is not named`);
      });
    }
  });
}

test("the next button keeps the date joined to the title's last word", () => {
  assert.deepEqual(nextLabel('The Wheatfield and the Peach Orchard', 'July 2'), { lead: 'Next: The Wheatfield and the Peach ', tail: 'Orchard · July 2' });
  assert.deepEqual(nextLabel('Gettysburg', 'July 3'), { lead: 'Next: ', tail: 'Gettysburg · July 3' });
  const { lead, tail } = nextLabel('Culp’s Hill, Morning', 'July 3');
  assert.equal(lead + tail, 'Next: Culp’s Hill, Morning · July 3');
});
