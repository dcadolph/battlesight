// Tests for the day markers: the chip's clock, the day cards, the title card's lines, the rail's
// act labels, and the end card's next button.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { actOf, chipText, dayCard, nextLabel, RAIL_LABEL_GAP, RAIL_OVERRUN, railLabels, shownWidth, titleLines } from './acts.ts';
import { railLayout } from './rail.ts';
import type { Chapter, Scene } from './types';

// CUT_LOSS is the most a cut title loses to its ellipsis and the letter dropped whole before it, in px,
// and shownW is a title's text left at that worst.
const CUT_LOSS = 20;
const shownW = (_: number, room: number) => room - CUT_LOSS;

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
    ['only the words of a clock told in words', { day: '216 BC', clock: [{ at: 0, text: '216 BC · Morning', row: 'r', fromSunrise: 137 }] }, 1000, '216 BC · Morning'],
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
    actW, titleW, shownW,
  );
  assert.deepEqual(wide, {
    acts: [{ text: 'Day 1', x: 0 }, { text: 'Day 3', x: 312 }],
    titles: [{ i: 0, x: 31 }, { i: 1, x: 143 }, { i: 2, x: 343 }],
  });
  // On a phone thirteen chapters leave no room for a title, and the act labels still show.
  const narrow = railLabels(
    [{ day: 'Day 2', x0: 0, x1: 100 }, { day: 'Day 3', x0: 112, x1: 130 }],
    [{ i: 0, day: 'Day 2', x0: 0, x1: 24 }, { i: 1, day: 'Day 2', x0: 27, x1: 51 }, { i: 2, day: 'Day 2', x0: 54, x1: 100 }, { i: 3, day: 'Day 3', x0: 112, x1: 130 }],
    actW, () => 80, shownW,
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
  assert.deepEqual(railLabels(groups, segs, actW, titleW, shownW), { acts, titles: [{ i: 0, x: 31 }, { i: 2, x: 293 }] });
  // Playing, the act's first chapter is named after the label and the title it runs over gives way.
  assert.deepEqual(railLabels(groups, segs, actW, titleW, shownW, 1, 430), { acts, titles: [{ i: 0, x: 31 }, { i: 1, x: 243 }] });
  // A playing title too long for its span at the rail's end moves left to stay on the rail.
  assert.deepEqual(railLabels(groups, segs, actW, titleW, shownW, 3, 430), { acts, titles: [{ i: 0, x: 31 }, { i: 3, x: 350 }] });
  // A playing title that fits its own span changes nothing.
  assert.deepEqual(railLabels(groups, segs, actW, titleW, shownW, 2, 430), railLabels(groups, segs, actW, titleW, shownW));
});

test("on a phone the playing chapter's title moves left of the next day's label, over its own day's", () => {
  const actW = (s: string) => s.length * 5;
  const groups = [{ day: 'Day 2', x0: 0, x1: 100 }, { day: 'Day 3', x0: 112, x1: 200 }];
  const segs = [
    { i: 0, day: 'Day 2', x0: 0, x1: 24 }, { i: 1, day: 'Day 2', x0: 27, x1: 51 },
    { i: 2, day: 'Day 2', x0: 54, x1: 100 }, { i: 3, day: 'Day 3', x0: 112, x1: 200 },
  ];
  const acts = [{ text: 'Day 2', x: 0 }, { text: 'Day 3', x: 112 }];
  assert.deepEqual(railLabels(groups, segs, actW, () => 80, shownW, -1, 200), { acts, titles: [] });
  // The middle chapter's title would run over the next day's label, so it moves left, whole.
  assert.deepEqual(railLabels(groups, segs, actW, () => 80, shownW, 1, 200), { acts: acts.slice(1), titles: [{ i: 1, x: 26 }] });
  // The last chapter's title stays on the rail, which pushes it back over its own act's label.
  assert.deepEqual(railLabels(groups, segs, actW, () => 80, shownW, 3, 200), { acts: [{ text: 'Day 2', x: 0 }], titles: [{ i: 3, x: 120 }] });
});

test("the playing title never touches another day's label, and After gives way to it", () => {
  const actW = (s: string) => s.length * 5;
  const groups = [{ day: 'Day 2', x0: 0, x1: 100 }, { day: 'Day 3', x0: 112, x1: 160 }, { day: 'After', x0: 172, x1: 230 }];
  const segs = [
    { i: 0, day: 'Day 2', x0: 0, x1: 40 }, { i: 1, day: 'Day 2', x0: 43, x1: 100 },
    { i: 2, day: 'Day 3', x0: 112, x1: 160 }, { i: 3, day: 'After', x0: 172, x1: 230 },
  ];
  const titleW = (i: number) => (i === 1 ? 150 : 80);
  const all = [{ text: 'Day 2', x: 0 }, { text: 'Day 3', x: 112 }, { text: 'After', x: 172 }];
  // Too long to show whole before Day 3, the title is cut there, over its own day's label.
  assert.deepEqual(railLabels(groups, segs, actW, titleW, shownW, 1, 230), { acts: all.slice(1), titles: [{ i: 1, x: 0, w: 106 }] });
  // A Day 3 title keeps its own spot, and After hides whole.
  assert.deepEqual(railLabels(groups, segs, actW, titleW, shownW, 2, 230), { acts: all.slice(0, 2), titles: [{ i: 2, x: 143 }] });
  // While After plays its label hides too, since the title does not fit beside it.
  assert.deepEqual(railLabels(groups, segs, actW, titleW, shownW, 3, 230), { acts: all.slice(0, 2), titles: [{ i: 3, x: 150 }] });
});

test('Before hides while a title needs its room, its own chapter\'s included', () => {
  const actW = (t: string) => t.length * 5;
  const groups = [{ day: 'Before', x0: 0, x1: 60 }, { day: 'Day 1', x0: 72, x1: 130 }, { day: 'Day 2', x0: 142, x1: 230 }];
  const segs = [{ i: 0, day: 'Before', x0: 0, x1: 60 }, { i: 1, day: 'Day 1', x0: 72, x1: 130 }, { i: 2, day: 'Day 2', x0: 142, x1: 230 }];
  const all = [{ text: 'Before', x: 0 }, { text: 'Day 1', x: 72 }, { text: 'Day 2', x: 142 }];
  assert.deepEqual(railLabels(groups, segs, actW, () => 110, shownW, 1, 230), { acts: all.slice(2), titles: [{ i: 1, x: 26 }] });
  // A Day 1 title that reaches only Day 1's label leaves Before alone.
  assert.deepEqual(railLabels(groups, segs, actW, () => 90, shownW, 1, 230), { acts: [all[0], all[2]], titles: [{ i: 1, x: 46 }] });
  // Its own chapter's title takes its place, whole or cut before Day 1.
  assert.deepEqual(railLabels(groups, segs, actW, () => 60, shownW, 0, 230), { acts: all.slice(1), titles: [{ i: 0, x: 6 }] });
  assert.deepEqual(railLabels(groups, segs, actW, () => 80, shownW, 0, 230), { acts: all.slice(1), titles: [{ i: 0, x: 0, w: 66 }] });
  // A title that fits beside the label leaves it alone.
  assert.deepEqual(railLabels(groups, segs, actW, () => 30, shownW, 0, 230), { acts: all, titles: [{ i: 0, x: 36 }, { i: 2, x: 173 }] });
});

test("a title held back from the rail's end starts after the day's label before it", () => {
  const actW = (t: string) => t.length * 5;
  const groups = [{ day: 'Day 3', x0: 100, x1: 160 }, { day: 'Day 4', x0: 172, x1: 200 }];
  const segs = [{ i: 0, day: 'Day 3', x0: 100, x1: 160 }, { i: 1, day: 'Day 4', x0: 172, x1: 200 }];
  const acts = [{ text: 'Day 3', x: 100 }];
  // With room past the rail's end it moves right whole, and with less it is cut there.
  assert.deepEqual(railLabels(groups, segs, actW, () => 75, shownW, 1, 200), { acts, titles: [{ i: 1, x: 131 }] });
  assert.deepEqual(railLabels(groups, segs, actW, () => 90, shownW, 1, 200), { acts, titles: [{ i: 1, x: 131, w: 79 }] });
});

test('a playing title that could show less than half its text is left off', () => {
  const actW = (t: string) => t.length * 5;
  const groups = [{ day: 'Day 1', x0: 0, x1: 60 }, { day: 'Day 2', x0: 72, x1: 200 }];
  const segs = [{ i: 0, day: 'Day 1', x0: 0, x1: 60 }, { i: 1, day: 'Day 2', x0: 72, x1: 200 }];
  const acts = [{ text: 'Day 1', x: 0 }, { text: 'Day 2', x: 72 }];
  // The room before Day 2 is 66 px, so 46 px of text at the worst.
  assert.deepEqual(railLabels(groups, segs, actW, () => 92, shownW, 0, 200), { acts: acts.slice(1), titles: [{ i: 0, x: 0, w: 66 }, { i: 1, x: 103 }] });
  assert.deepEqual(railLabels(groups, segs, actW, () => 93, shownW, 0, 200), { acts, titles: [{ i: 1, x: 103 }] });
});

test("a battle of one day leaves the day's label off where it would hide a chapter's name", () => {
  const actW = (t: string) => t.length * 5;
  const names = [{ i: 0, x: 0 }, { i: 1, x: 123 }, { i: 2, x: 246 }];
  const groups = [{ day: 'January 22', x0: 0, x1: 366 }];
  const segs = [{ i: 0, day: 'January 22', x0: 0, x1: 120 }, { i: 1, day: 'January 22', x0: 123, x1: 243 }, { i: 2, day: 'January 22', x0: 246, x1: 366 }];
  // The label takes 56 px of the first chapter's 120, so a name of 70 px has room only without it.
  for (const playing of [-1, 0, 1, 2]) assert.deepEqual(railLabels(groups, segs, actW, () => 70, shownW, playing, 366), { acts: [], titles: names }, `chapter ${playing}`);
  // With room for both, the label stays.
  assert.deepEqual(railLabels(groups, segs, actW, () => 60, shownW, 0, 366), { acts: [{ text: 'January 22', x: 0 }], titles: [{ i: 0, x: 56 }, ...names.slice(1)] });
  // A name with no room even without the label leaves it alone.
  assert.deepEqual(railLabels(groups, segs, actW, () => 130, shownW, 2, 366), { acts: [{ text: 'January 22', x: 0 }], titles: [{ i: 2, x: 236 }] });
  // A second day keeps the first one's label, whatever it hides.
  const two = [{ day: 'January 22', x0: 0, x1: 243 }, { day: 'January 23', x0: 246, x1: 366 }];
  assert.deepEqual(railLabels(two, segs.map((s) => (s.i === 2 ? { ...s, day: 'January 23' } : s)), actW, () => 70, shownW, 1, 366), {
    acts: [{ text: 'January 22', x: 0 }, { text: 'January 23', x: 246 }], titles: [{ i: 1, x: 123 }],
  });
});

test('a cut title is measured by the text left before its ellipsis', () => {
  const measure = (t: string) => t.length * 6;
  assert.equal(shownWidth('The Invasion', 51, measure), 42);
  assert.equal(shownWidth('The Invasion', 78, measure), 72);
  assert.equal(shownWidth('The Invasion', 5, measure), 0);
});

// WIDTHS holds the rail's label widths, in px, measured in Chromium in the rail's own fonts.
const WIDTHS: Record<string, number> = {
  'The Invasion': 69, 'Ten Roads': 56.3, 'McPherson\'s Ridge': 105.5, 'The Line Breaks': 87, 'The Fishhook': 73.1,
  'Sickles and the Round Tops': 150.3, 'The Wheatfield and the Peach Orchard': 211.2, 'Dusk at Culp\'s Hill': 100.3,
  'Culp\'s Hill, Morning': 107.7, 'The Cannonade': 85.4, 'Pickett\'s Charge': 90.7, 'The Road South': 86.5, 'The Cemetery': 77.1,
  'The first wave': 77, 'The shingle': 63.3, 'Up the bluffs': 71.1,
  'The Camp': 53.2, 'The Horns': 54.4, 'The Neck': 48.9,
  Before: 40.3, 'Day 1': 28.5, 'Day 2': 29.9, 'Day 3': 30.1, After: 33.1, 'D-Day': 33.1, 'January 22': 61.9,
};
// PHONE_RAIL_PX is the rail's width on a phone 360 px wide.
const PHONE_RAIL_PX = 336;
for (const id of ['gettysburg-1863', 'omaha-1944', 'battle-of-isandlwana']) {
  test(`no rail label touches another and no name is cut below half, at any width: ${id}`, () => {
    const scene = JSON.parse(readFileSync(new URL(`../../../../../data/scenes/${id}/scene.json`, import.meta.url), 'utf8')) as Scene;
    const chapters = scene.chapters.map((c) => ({ id: c.id, day: actOf(c), ms: c.endMs }));
    const wide = (t: string) => { assert.ok(WIDTHS[t], `no width for ${t}`); return WIDTHS[t]; };
    const actW = (t: string) => wide(t) * 1.15, titleW = (i: number) => wide(scene.chapters[i].title) + 4;
    for (let width = 240; width <= 1000; width++) {
      const L = railLayout(chapters, width);
      chapters.forEach((c, i) => {
        const got = railLabels(L.days, L.segs, actW, titleW, shownW, i, width), at = `${c.id} at ${width}`;
        const spans = [...got.acts.map((a) => [a.x, a.x + actW(a.text)]), ...got.titles.map((l) => [l.x, l.x + (l.w ?? titleW(l.i))])].sort((a, b) => a[0] - b[0]);
        spans.forEach(([x0, x1], k) => assert.ok(x0 >= 0 && x1 <= width + RAIL_OVERRUN + 0.01 && (!k || x0 >= spans[k - 1][1]), `${at}: labels touch or leave the rail`));
        // The playing chapter is named whole, or with half its text or more, or not at all when the
        // room between the labels that keep their place cannot hold half.
        const own = got.titles.find((l) => l.i === i), full = titleW(i);
        if (own) assert.ok(own.w === undefined || own.w - CUT_LOSS >= full / 2, `${at}: less than half the name shows`);
        // A battle of one day names every chapter from a phone's width up.
        if (L.days.length === 1 && width >= PHONE_RAIL_PX) assert.equal(got.titles.length, chapters.length, `${at}: a chapter is not named`);
        // The other days' labels all show.
        const kept = L.days.filter((d) => actW(d.day) <= d.x1 - d.x0 && d.day !== c.day && d.day !== 'Before' && d.day !== 'After').map((d) => ({ text: d.day, x: d.x0 }));
        for (const a of kept) assert.ok(got.acts.some((g) => g.text === a.text), `${at}: ${a.text} gave way`);
        if (!own) {
          const seg = L.segs[i], others = kept;
          const lo = Math.max(0, ...others.filter((a) => a.x <= seg.x0).map((a) => a.x + actW(a.text) + RAIL_LABEL_GAP));
          const hi = Math.min(width + RAIL_OVERRUN, ...others.filter((a) => a.x > seg.x0).map((a) => a.x - RAIL_LABEL_GAP));
          assert.ok(hi - lo - CUT_LOSS < full / 2, `${at}: the playing chapter is not named, with room for it`);
        }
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
