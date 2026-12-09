/// <reference types="node" />
// Tests for the stage's name rules. Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/names.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { moveVerdict, shortName, spokenUnit, tokens } from './names.ts';
import type { MoveVerdict } from './names.ts';

test('tokens spell out short forms, ordinals, possessives, and plurals', () => {
  assert.deepEqual(tokens("72nd Mech Bde"), ['72nd', 'mechanized', 'brigade']);
  assert.deepEqual(tokens("the Sixth Army's flank"), ['the', '6th', 'army', 'flank']);
  assert.deepEqual(tokens('Soviets'), ['soviet']);
  assert.deepEqual(tokens('Pass'), ['pass']);
});

test('shortName cuts the note', () => {
  assert.equal(shortName('LVII Panzer Corps (Hoth)'), 'LVII Panzer Corps');
  assert.equal(shortName('(Reserve)'), 'Reserve');
});

const spoken: { Label: string; Text: string; Want: boolean }[] = [
  { Label: '72nd Mech Bde', Text: 'The 72nd Mechanized Brigade holds the northern approach.', Want: true },
  { Label: 'Kyiv Defense HQ', Text: 'Russian columns close on Kyiv from the north.', Want: false },
  { Label: 'LVII Panzer Corps (Hoth)', Text: 'Hoth strikes north from Kotelnikovo.', Want: true },
  { Label: '6th Army (waiting)', Text: 'Paulus has fuel for one of two options.', Want: false },
  { Label: '6th Army (waiting)', Text: "The Sixth Army waits in the pocket.", Want: true },
  { Label: '1st Division', Text: 'On the 1st of July the line holds.', Want: false },
  { Label: 'Persian van (crowded)', Text: 'The Persian van crowds into the strait.', Want: true },
  { Label: 'Greek fleet (waiting)', Text: 'The Persians row in at dawn.', Want: false },
];

test('spokenUnit matches names the narration speaks and no others', () => {
  for (const c of spoken) assert.equal(spokenUnit(c.Label, c.Text), c.Want, `${c.Label} in "${c.Text}"`);
});

const moves: { Label: string | undefined; Units: string[]; Text: string; Want: MoveVerdict }[] = [
  { Label: 'Wintergewitter north', Units: ['LVII Panzer Corps'], Text: "Wintergewitter, Manstein's Relief. Hoth strikes north.", Want: 'drawn' },
  { Label: '6th Panzer push', Units: ['6th Panzer Division'], Text: 'The 6th Panzer reaches the Myshkova.', Want: 'echo' },
  { Label: 'Manstein recalls', Units: ['6th Army'], Text: 'On the 23rd Manstein calls off the relief.', Want: 'drawn' },
  { Label: 'Little Saturn', Units: ['1st Guards Army'], Text: 'Saturn and the Italian Collapse. Operation Little Saturn breaks the Italian 8th Army.', Want: 'drawn' },
  { Label: 'Tatsinskaya raid', Units: ['24th Tank Corps'], Text: 'The 24th Tank Corps raids the airfield at Tatsinskaya.', Want: 'drawn' },
  { Label: 'Soviet counterattack', Units: ['51st Army'], Text: 'The Soviets are already counterattacking his flanks.', Want: 'drawn' },
  { Label: 'Feigned retreat', Units: ['Norman cavalry'], Text: 'The Normans wheel away in a feigned flight.', Want: 'drawn' },
  { Label: 'Flank march', Units: ['Prussian left'], Text: 'The Prussians close on the town.', Want: 'unspoken' },
  { Label: 'Kobayashi Val strike', Units: ['Hiryu'], Text: 'Hiryu launches eighteen dive bombers.', Want: 'unspoken' },
  { Label: 'The Persian fleet rows into the strait', Units: [], Text: 'The Persian fleet rows into the strait.', Want: 'long' },
  { Label: undefined, Units: [], Text: '', Want: 'none' },
];

test('moveVerdict draws short spoken moves and never echoes a unit', () => {
  for (const c of moves) assert.equal(moveVerdict(c.Label, c.Units, c.Text), c.Want, `${c.Label}`);
});
