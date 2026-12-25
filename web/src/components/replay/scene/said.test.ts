// Tests for the spoken name rule: which unit names a sentence says. Node 22 or later strips the
// types: node --test web/src/components/replay/scene/said.test.ts

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { placesIn, saidIn, saidNames } from './said.ts';
import type { Named } from './said.ts';
import type { Chapter } from './types.ts';

const foot = (...names: string[]): Named[] => names.map((name) => ({ name, kind: 'foot' }));
const companies = (...names: string[]): Named[] => names.map((name) => ({ name, kind: 'company' }));
const tests: { Name: string; Text: string; Stage: Named[]; Want: string[] }[] = [
  { Name: 'spelled number', Text: 'The Sixth Wisconsin charges.', Stage: foot('6th Wisconsin'), Want: ['6th Wisconsin'] },
  { Name: 'two-word number', Text: 'He sent the Twenty-seventh Indiana.', Stage: foot('27th Indiana', '7th Indiana'), Want: ['27th Indiana'] },
  { Name: 'its state alone', Text: 'The Maine line swung down.', Stage: foot('20th Maine'), Want: ['20th Maine'] },
  { Name: 'its state in another unit', Text: "Law's Alabama brigade came up.", Stage: foot("Law's brigade", '15th Alabama'), Want: ["Law's brigade"] },
  { Name: 'a commander', Text: 'Edward Cross fell.', Stage: foot("Cross's brigade"), Want: ["Cross's brigade"] },
  { Name: 'a longer word', Text: 'They crossed toward the wall across the road.', Stage: foot("Cross's brigade", "Ward's brigade"), Want: [] },
  { Name: 'a common word', Text: 'Behind a hidden stone wall.', Stage: foot('Stone'), Want: [] },
  { Name: 'a given name', Text: 'Daniel Sickles moved forward.', Stage: foot("Daniel's brigade"), Want: [] },
  { Name: 'a surname after a given one', Text: 'Junius Daniel, who led one, judged it.', Stage: foot("Daniel's brigade"), Want: ["Daniel's brigade"] },
  { Name: "a place's name", Text: 'They held Cemetery Hill and Oak Hill.', Stage: foot("Hill's corps"), Want: [] },
  { Name: 'a surname that is also ground', Text: 'Longstreet and Hill began crossing.', Stage: foot("Hill's corps"), Want: ["Hill's corps"] },
  { Name: 'an army by its commander', Text: 'Lee judged that it meant to cover Washington.', Stage: foot("Lee's army"), Want: [] },
  { Name: 'an army by name', Text: "Lee set out to draw Hooker's Union army away.", Stage: foot("Lee's army", "Hooker's army"), Want: ["Hooker's army"] },
  { Name: 'a company with its regiment', Text: 'Company G of the 16th lands.', Stage: companies('Company G, 116th', 'Company G, 16th'), Want: ['Company G, 16th'] },
  { Name: 'a company alone, one on the stage', Text: 'Company A is out of action.', Stage: companies('Company A, 116th'), Want: ['Company A, 116th'] },
  { Name: 'a company alone, two on the stage', Text: 'Company G halts.', Stage: companies('Company G, 116th', 'Company G, 16th'), Want: [] },
  { Name: "another unit's company", Text: "Their Company D and the Rangers' Company B climb.", Stage: companies('Company D, 116th', 'Company B, 116th'), Want: [] },
  { Name: 'a battalion', Text: 'The third battalion of the 116th comes in.', Stage: companies('Third battalion, 116th', '1st Battalion, 16th'), Want: ['Third battalion, 116th'] },
  { Name: 'a whole regiment', Text: 'The 18th Infantry begins landing.', Stage: companies('2d Battalion, 18th'), Want: ['2d Battalion, 18th'] },
  { Name: "a company's regiment", Text: 'Company A of the 116th Infantry grounds.', Stage: companies('Company A, 116th', '1st Battalion, 116th'), Want: ['Company A, 116th'] },
  { Name: 'rangers with a number', Text: 'The Fifth Rangers pass.', Stage: companies('5th Rangers', '2d Ranger companies'), Want: ['5th Rangers'] },
  { Name: 'rangers with none', Text: 'He finds Rangers in the fields.', Stage: companies('5th Rangers', '2d Ranger companies'), Want: ['5th Rangers', '2d Ranger companies'] },
  { Name: 'a work by its place', Text: 'The strongpoint guarding the Vierville draw, then the pillbox in front of E-1.', Stage: [{ name: 'Vierville strongpoint', kind: 'strongpoint' }, { name: 'E-1 pillbox', kind: 'strongpoint' }, { name: 'F-1 strongpoint', kind: 'strongpoint' }], Want: ['Vierville strongpoint', 'E-1 pillbox'] },
  { Name: 'ships', Text: 'Two destroyers close in.', Stage: [{ name: 'Destroyer', kind: 'warship' }], Want: ['Destroyer'] },
];

for (const { Name, Text, Stage, Want } of tests) {
  test(`said: ${Name}`, () => assert.deepEqual([...saidNames(Text, Stage)], Want));
}

test('a route says its unit too', () => {
  const ch = { sentences: [{ at: 0, text: "Ewell's corps followed." }], pieces: [], routes: [{ name: "Ewell's corps" }] } as unknown as Chapter;
  assert.deepEqual([...saidIn(ch)[0]], ["Ewell's corps"]);
});

test('a name in plain words is said without its first capital', () => {
  const stage = ['Two guns', 'Right horn', 'Zulu army', 'Natal Native Horse'].map((name) => ({ name, kind: 'foot' as const }));
  assert.deepEqual([...saidNames("The line's rifles and two guns fire.", stage)], ['Two guns']);
  assert.deepEqual([...saidNames('The right horn runs past the natal native horse.', stage)], ['Right horn']);
});

test('the morning of July first says these units, sentence by sentence', () => {
  const scene = JSON.parse(readFileSync(new URL('../../../../../data/scenes/gettysburg-1863/scene.json', import.meta.url), 'utf8')) as { chapters: Chapter[] };
  const ch = scene.chapters.find((c) => c.id === 'july1-morning')!;
  assert.deepEqual(saidIn(ch).map((s) => [...s].sort()), [[], ["Buford's cavalry"], ['Cutler', 'Iron Brigade'], ['Iron Brigade'], ['Archer', 'Iron Brigade'],
    ['Cutler', 'Davis'], ['6th Wisconsin', 'New York regiments'], ['Eleventh Corps', "Rodes's division"]]);
});

test('a sentence says the places it names, with their capitals', () => {
  const ch = { sentences: [{ at: 0, text: "It bent at a peach orchard and ran to the rocks of Devil's Den." }, { at: 1, text: 'They climbed Big Round Top.' }], pieces: [],
    places: [{ text: "Devil's Den" }, { text: 'Peach Orchard' }, { text: 'Little Round Top' }, { text: 'Big Round Top' }] } as unknown as Chapter;
  assert.deepEqual(placesIn(ch).map((s) => [...s]), [["Devil's Den"], ['Big Round Top']]);
});

test('a sentence says the labeled ground it names, but no line or house', () => {
  const ch = { sentences: [{ at: 0, text: 'Company A grounds on Dog Green, near the Codori Farm.' }], pieces: [],
    fixtures: [{ kind: 'label', label: 'Dog Green' }, { kind: 'label', label: 'Dog White' }, { kind: 'house', label: 'Codori Farm' }] } as unknown as Chapter;
  assert.deepEqual([...placesIn(ch)[0]], ['Dog Green']);
});

test('a sentence says the towns of its march routes too, once each', () => {
  const towns = ['Gettysburg', 'York', 'Frederick'].map((name) => ({ name }));
  const ch = { sentences: [{ at: 0, text: "Early's division reached Gettysburg on its way to York." }], pieces: [], routes: [{ towns }, { towns }] } as unknown as Chapter;
  assert.deepEqual([...placesIn(ch)[0]], ['Gettysburg', 'York']);
});

test('a renamed route is said by both its names', () => {
  const ch = { pieces: [], routes: [{ name: "Hooker's army", renamed: { t: 5, name: "Meade's army", row: 'r' } }], sentences: [{ at: 0, text: "Now Hooker's army left." }, { at: 9, text: "Meade's army came up." }] };
  assert.deepEqual(saidIn(ch as unknown as Chapter).map((s) => [...s]), [["Hooker's army"], ["Meade's army"]]);
});

test('a sentence says the ridges, roads, and streams it names', () => {
  const ch = { sentences: [{ at: 0, text: "Cavalry holds McPherson's Ridge." }, { at: 9000, text: 'The brigade wades the run.' }], pieces: [], names: [{ text: "McPherson's Ridge" }, { text: 'Willoughby Run' }] } as unknown as Chapter;
  assert.deepEqual(placesIn(ch).map((s) => [...s]), [["McPherson's Ridge"], []]);
});
