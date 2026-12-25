// Tests for the people panel's list: who a chapter names, and from when, who the playing sentence
// speaks, and how far the panel scrolls to show them.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { badgeAt, markStands, namedPeople, nameParts, PERSON_ROOM_PX, personInView, scrollToShow, spokenAt } from './people.ts';
import type { PieceAt } from './engine';
import type { Chapter, Mark } from './types';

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

test('the playing sentence lists its people in the order it last speaks them, whatever the order of its refs', () => {
  const blue = { name: 'Colonel Blue', link: 'https://example.org/b' };
  const gray = { name: 'General Gray', link: 'https://example.org/g' };
  const ch = {
    sentences: [
      { at: 0, text: 'Gray sent Blue in.', clip: 'c', refs: [{ text: 'Blue', person: blue }, { text: 'Gray', person: gray }] },
      { at: 1000, text: 'Blue saw Gray, and Blue fell back.', clip: 'c', refs: [{ text: 'Blue saw', person: blue }, { text: 'Gray', person: gray }, { text: 'Blue fell', person: blue }] },
    ],
  } as unknown as Chapter;
  assert.deepEqual(spokenAt(ch, 0), ['General Gray', 'Colonel Blue']);
  assert.deepEqual(spokenAt(ch, 1000), ['General Gray', 'Colonel Blue']);
});

test('the panel scrolls as little as it can to show the spoken rows', () => {
  // No rows leave the scroll alone.
  assert.equal(scrollToShow(100, 300, []), 100);
  // Rows already in view leave the scroll alone.
  assert.equal(scrollToShow(100, 300, [[150, 190], [210, 250]]), 100);
  // Rows above the view bring their top to the panel's top.
  assert.equal(scrollToShow(400, 300, [[50, 110]]), 50);
  // Rows below the view bring their bottom to the panel's foot.
  assert.equal(scrollToShow(0, 300, [[350, 410]]), 110);
});

test('when the spoken rows do not fit, the panel shows the newest name, the one spoken last', () => {
  // The newest name sits at the foot of the rows: its bottom goes to the panel's foot.
  assert.equal(scrollToShow(0, 300, [[0, 40], [560, 600]]), 300);
  // The newest name sits at the top of the rows: its top goes to the panel's top.
  assert.equal(scrollToShow(0, 300, [[560, 600], [100, 140]]), 100);
  // The newest name sits between the others: the panel moves as little as it can to show it.
  assert.equal(scrollToShow(0, 300, [[0, 40], [900, 940], [400, 440]]), 140);
  assert.equal(scrollToShow(200, 300, [[0, 40], [900, 940], [400, 440]]), 200);
  for (const rows of [[[0, 40], [560, 600]], [[560, 600], [100, 140]], [[0, 40], [900, 940], [400, 440]]] as [number, number][][]) {
    const s = scrollToShow(0, 300, rows), [top, bottom] = rows[rows.length - 1];
    assert.ok(top >= s && bottom <= s + 300, `newest row ${top} to ${bottom} in view at ${s}`);
  }
});

test('a name shows only while its person stands in the frame, clear of the edge and the panels', () => {
  const panel: [number, number, number, number] = [100, 500, 300, 600], r = PERSON_ROOM_PX;
  const cases: [string, [number, number], boolean][] = [
    ['the middle', [200, 300], true],
    ['far off the left', [-900, 300], false],
    ['far off the right', [1300, 300], false],
    ['at the right edge', [390 - r / 2, 300], false],
    ['just clear of the edge', [390 - r, 300], true],
    ['at the top', [200, r / 2], false],
    ['under a panel', [200, 550], false],
  ];
  for (const [name, at, want] of cases) assert.equal(personInView(at, 390, 700, [panel]), want, name);
});

test('a name that breaks across caption lines keeps a part on each line', () => {
  const cases: { name: string; lines: string[]; want: string[] }[] = [
    { name: 'Norman Cota', lines: ['Colonel Charles', 'Canham and Norman Cota land'], want: ['1:Norman Cota'] },
    { name: 'Charles Canham', lines: ['Colonel Charles', 'Canham and Norman Cota land'], want: ['0:Charles', '1:Canham'] },
    { name: 'Norman Cota', lines: ["General Norman", "Cota's command party"], want: ['0:Norman', '1:Cota'] },
    { name: 'A B C', lines: ['x A', 'B', 'C y'], want: ['0:A', '1:B', '2:C'] },
    { name: 'George Taylor', lines: ['Colonel Charles', 'Canham'], want: [] },
  ];
  for (const { name, lines, want } of cases) {
    assert.deepEqual(nameParts(lines, name).map((p) => `${p.line}:${lines[p.line].slice(p.from, p.to)}`), want, name);
  }
});

test('a symbol stands to the end, but one with windows and no label goes with the last', () => {
  const cases: [string, Pick<Mark, 'label' | 'labels'>, number, number][] = [
    ['no windows', {}, 99000, 1],
    ['a label with windows', { label: 'Cross falls', labels: [[1000, 5000]] }, 99000, 1],
    ['before the last window ends', { labels: [[1000, 2000], [3000, 5000]] }, 4600, 1],
    ['half gone', { labels: [[1000, 2000], [3000, 5000]] }, 4800, 0.5],
    ['after the last window', { labels: [[1000, 5000]] }, 5000, 0],
  ];
  for (const [name, m, t, want] of cases) assert.equal(markStands(m, t), want, name);
});

test('a badge goes with a commander who rides a piece, and stays where a man fell', () => {
  const rider = { x: 300, y: -40 } as PieceAt, project = (x: number, y: number): [number, number] => [x / 10, -y / 10];
  const cases: [string, Mark['kind'], PieceAt | undefined, [number, number]][] = [
    ['a post that rides', 'post', rider, [30, 4]],
    ['a post that stands', 'post', undefined, [19, -4]],
    ['a fall on the ground', 'fell', rider, [19, -4]],
  ];
  for (const [name, kind, at, want] of cases) assert.deepEqual(badgeAt({ kind } as Mark, [7, 8], [12, -12], at, project), want, name);
});
