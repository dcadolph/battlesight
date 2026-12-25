// Tests for the night look: the chip's hour and date, the sun's height, the step each chip gives,
// the fade between steps, and the filter the map's canvas takes.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { DARK, FLOOR_BRIGHTNESS, FLOOR_SATURATE, NIGHT_FADE_MS, NIGHT_SHORT_MS, SHADE, darkAt, dayOfYear, hourOf, lightOf, lightOfSun, lightSteps, nightFilter, shadeAt, sunHeight, WARM_SATURATE, WARM_SEPIA } from './night.ts';
import type { Light } from './night.ts';
import type { Chapter, Scene } from './types';

/** GETTYSBURG is the latitude of the Gettysburg scene's frame. */
const GETTYSBURG = 39.812;

/** JULY_2 is July 2 as a day of the year. */
const JULY_2 = 183;

test('the chip names an hour', () => {
  const cases: [string, number | null][] = [
    ['July 2 · about 6:30 p.m.', 18.5],
    ['July 1 · about 7 p.m.', 19],
    ['June 30 · 10:30 p.m.', 22.5],
    ['July 2 · 1 a.m.', 1],
    ['July 2 · by 7 a.m.', 7],
    ['July 1 · 8 to 9 a.m.', 8],
    ['July 3 · about 12 p.m.', 12],
    ['July 3 · 12 a.m.', 0],
    ['July 2 · near midnight', 0],
    ['July 1 · about noon', 12],
    ['July 2 · dusk', null],
    ['July 1 · night', null],
    ['July 4', null],
  ];
  for (const [text, want] of cases) assert.equal(hourOf(text), want, text);
});

test('the chip names a date', () => {
  const cases: [string, number | null][] = [
    ['July 2 · dusk', JULY_2],
    ['June 25 · 1 a.m.', 176],
    ['January 1', 1],
    ['November 19, 1863', 323],
    ['July 1 to 2', 182],
    ['evening', null],
  ];
  for (const [text, want] of cases) assert.equal(dayOfYear(text), want, text);
});

test('the sun keeps the Naval Observatory times at Gettysburg on July 2, 1863', () => {
  // The Observatory gives rise 4:44 a.m., set 7:41 p.m., and civil twilight 4:12 a.m. to 8:13
  // p.m., Eastern time. Gettysburg's local mean time runs 8 minutes 58 seconds behind it.
  const lmt = (h: number, m: number) => h + (m - 8.97) / 60;
  const cases: [string, number, number][] = [
    ['sunset', lmt(19, 41), -0.833],
    ['sunrise', lmt(4, 44), -0.833],
    ['the end of civil twilight', lmt(20, 13), -6],
    ['the start of civil twilight', lmt(4, 12), -6],
  ];
  for (const [name, hour, want] of cases) {
    const got = sunHeight(GETTYSBURG, JULY_2, hour);
    assert.ok(Math.abs(got - want) < 0.25, `${name}: ${got.toFixed(2)} degrees, want ${want}`);
  }
  assert.ok(sunHeight(GETTYSBURG, JULY_2, 12) > 70, 'the sun stands high at noon');
  assert.ok(sunHeight(GETTYSBURG, JULY_2, 0) < -25, 'the sun stands low at midnight');
});

test('the sun sets the step by its height', () => {
  const cases: [number, Light][] = [[40, 'day'], [6, 'day'], [5.9, 'dusk'], [0, 'dusk'], [-0.1, 'nightfall'], [-6, 'nightfall'], [-6.1, 'night'], [-40, 'night']];
  for (const [deg, want] of cases) assert.equal(lightOfSun(deg), want, `${deg} degrees`);
});

test('each chip maps to its step', () => {
  const cases: [string, string, string, Light][] = [
    ['an afternoon hour', 'July 2 · about 5 p.m.', 'July 2', 'day'],
    ['an hour with the sun 10 degrees up', 'July 2 · about 6:30 p.m.', 'July 2', 'day'],
    ['an hour with the sun 4 degrees up', 'July 1 · about 7 p.m.', 'July 1 to 2', 'dusk'],
    ['an hour just after sunset', 'July 2 · 7:45 p.m.', 'July 2', 'nightfall'],
    ['an hour in civil twilight', 'July 2 · about 8 p.m.', 'July 2', 'nightfall'],
    ['an hour past civil twilight', 'July 2 · 8:30 p.m.', 'July 2', 'night'],
    ['an hour of full night', 'June 30 · 10:30 p.m.', 'June 28 to 30', 'night'],
    ['near midnight', 'July 2 · near midnight', 'July 2', 'night'],
    ['an hour after midnight', 'July 2 · 1 a.m.', 'July 1 to 2', 'night'],
    ['an hour before sunrise', 'July 3 · 4:15 a.m.', 'July 3', 'nightfall'],
    ['an hour just after sunrise', 'July 3 · 5 a.m.', 'July 3', 'dusk'],
    ['an hour after sunrise', 'July 2 · by 7 a.m.', 'July 1 to 2', 'day'],
    ['an hour dated by the day', 'about 9 p.m.', 'July 2', 'night'],
    ['an hour with no date', 'about 11 p.m.', 'Day two', 'day'],
    ['a range at its first hour', 'July 1 · 8 to 9 a.m.', 'July 1', 'day'],
    ['noon', 'July 1 · about noon', 'July 1', 'day'],
    ['dusk', 'July 2 · dusk', 'July 2', 'dusk'],
    ['nightfall', 'July 2 · nightfall', 'July 2', 'nightfall'],
    ['after dark', 'July 2 · after dark', 'July 2', 'night'],
    ['night', 'July 1 · night', 'July 1 to 2', 'night'],
    ['first light', 'July 3 · first light', 'July 3', 'dusk'],
    ['evening', 'July 1 · evening', 'July 1 to 2', 'day'],
    ['sunrise', '216 BC · Sunrise', '216 BC', 'dusk'],
    ['morning', '216 BC · Morning', '216 BC', 'day'],
    ['toward evening', '216 BC · Toward evening', '216 BC', 'dusk'],
    ['morning', 'July 3 · morning', 'July 3', 'day'],
    ['early afternoon', 'July 2 · early afternoon', 'July 1 to 2', 'day'],
    ['a date alone', 'June 29', 'June 28 to 30', 'day'],
  ];
  for (const [name, text, day, want] of cases) assert.equal(lightOf(text, day, GETTYSBURG), want, name);
});

/** clocked returns a chapter's clock fields from labels as [at, text], ending at endMs. */
function clocked(day: string, labels: [number, string][], endMs = 120000): Pick<Chapter, 'clock' | 'day' | 'endMs'> {
  return { day, endMs, clock: labels.map(([at, text]) => ({ at, text, row: 'r' })) };
}

test('an evening takes the light of the hour after it on the same date', () => {
  const cases: [string, [number, string][], Light[]][] = [
    ['an evening before 7 p.m. on July 1', [[0, 'July 1 · evening'], [16300, 'July 1 · about 7 p.m.']], ['dusk', 'dusk']],
    ['an evening before an afternoon hour', [[0, 'July 2 · evening'], [5000, 'July 2 · about 5 p.m.']], ['day', 'day']],
    ['an evening before words', [[0, 'July 1 · evening'], [16300, 'July 1 · night']], ['day', 'night']],
    ['an evening before another date', [[0, 'July 1 · evening'], [16300, 'July 2 · 1 a.m.']], ['day', 'night']],
    ['an evening last', [[0, 'July 1 · evening']], ['day']],
  ];
  for (const [name, labels, want] of cases) assert.deepEqual(lightSteps(clocked('July 1 to 2', labels), GETTYSBURG), want, name);
});

test('a night shorter than six seconds goes only to dusk', () => {
  const cases: [string, [number, string][], number, Light[]][] = [
    ['the Invasion at 1 a.m.', [[0, 'June 24'], [70500, 'June 25 · 1 a.m.'], [75100, 'June 25']], 115680, ['day', 'dusk', 'day']],
    ['a run of night labels long enough together', [[0, 'July 2'], [10000, 'July 2 · nightfall'], [13000, 'July 2 · night'], [16000, 'July 3']], 30000, ['day', 'nightfall', 'night', 'day']],
    ['a run of night labels too short together', [[0, 'July 2'], [10000, 'July 2 · nightfall'], [12000, 'July 2 · night'], [15000, 'July 3']], 30000, ['day', 'dusk', 'dusk', 'day']],
    ['a night cut short by the chapter end', [[0, 'July 2'], [26000, 'July 2 · night']], 30000, ['day', 'dusk']],
    ['a night held to the chapter end', [[0, 'July 2'], [24000, 'July 2 · night']], 24000 + NIGHT_SHORT_MS, ['day', 'night']],
    ['a short dusk stays dusk', [[0, 'July 2'], [10000, 'July 2 · dusk'], [11000, 'July 3']], 30000, ['day', 'dusk', 'day']],
  ];
  for (const [name, labels, end, want] of cases) assert.deepEqual(lightSteps(clocked('July 2', labels, end), GETTYSBURG), want, name);
});

test('the ground dims through the chapter and fades between steps', () => {
  const dusk = clocked('July 2', [[0, 'July 2 · about 6:30 p.m.'], [24700, 'July 2 · dusk'], [60000, 'July 2 · nightfall'], [86400, 'July 2 · night']]);
  const fishhook = clocked('July 1 to 2', [[0, 'July 1 · evening'], [16300, 'July 1 · about 7 p.m.'], [27700, 'July 1 · night'], [37200, 'July 2 · 1 a.m.'], [44400, 'July 2 · by 7 a.m.']]);
  const half = NIGHT_FADE_MS / 2;
  const cases: [string, Pick<Chapter, 'clock' | 'day' | 'endMs'>, number, number][] = [
    ['daylight at the start', dusk, 0, 0],
    ['daylight up to the dusk label', dusk, 24699, 0],
    ['halfway into dusk', dusk, 24700 + half, DARK.dusk / 2],
    ['dusk once the fade ends', dusk, 24700 + NIGHT_FADE_MS, DARK.dusk],
    ['halfway from dusk to nightfall', dusk, 60000 + half, (DARK.dusk + DARK.nightfall) / 2],
    ['full night to the end', dusk, 111747, DARK.night],
    ['the Fishhook opens at dusk', fishhook, 0, DARK.dusk],
    ['the Fishhook eases from dusk into night', fishhook, 27700 + half, (DARK.dusk + DARK.night) / 2],
    ['night holds across the next night label', fishhook, 37200 + half, DARK.night],
    ['halfway to first light', fishhook, 44400 + half, DARK.night / 2],
    ['day once the night lifts', fishhook, 44400 + NIGHT_FADE_MS, 0],
    ['a night label at the start holds at once', clocked('July 4', [[0, 'July 4 · night']]), 0, DARK.night],
    ['the chapter day before the first label', clocked('July 2', [[5000, 'July 2 · night']]), 1000, 0],
    ['no clock at all', { day: 'November 19', endMs: 10000 }, 5000, 0],
  ];
  for (const [name, ch, t, want] of cases) assert.ok(Math.abs(darkAt(ch, t, GETTYSBURG) - want) < 1e-9, `${name}: ${darkAt(ch, t, GETTYSBURG)}, want ${want}`);
});

test('a label that comes before the fade ends fades on from where the ground stood', () => {
  const ch = clocked('July 2', [[0, 'July 2 · about 5 p.m.'], [10000, 'July 2 · dusk'], [10000 + NIGHT_FADE_MS / 2, 'July 2 · about 5 p.m.']]);
  const t = 10000 + NIGHT_FADE_MS / 2;
  assert.ok(Math.abs(darkAt(ch, t, GETTYSBURG) - DARK.dusk / 2) < 1e-9, 'no jump at the second label');
  assert.equal(darkAt(ch, t + NIGHT_FADE_MS, GETTYSBURG), 0);
});

test('a fade of 0 snaps to each step', () => {
  const ch = clocked('July 2', [[0, 'July 2 · about 5 p.m.'], [10000, 'July 2 · night']]);
  assert.equal(darkAt(ch, 9999, GETTYSBURG, 0), 0);
  assert.equal(darkAt(ch, 10000, GETTYSBURG, 0), DARK.night);
});

test('the filter dims to the floor and no further', () => {
  assert.equal(nightFilter(0), 'none');
  assert.equal(nightFilter(1), `brightness(${FLOOR_BRIGHTNESS.toFixed(3)}) saturate(${FLOOR_SATURATE.toFixed(3)})`);
  assert.equal(nightFilter(3), nightFilter(1));
  assert.equal(nightFilter(0, true), 'none');
  assert.equal(nightFilter(DARK.dusk, true), `${nightFilter(DARK.dusk)} sepia(${WARM_SEPIA.toFixed(3)}) saturate(${(1 + WARM_SATURATE).toFixed(3)})`);
  assert.equal(nightFilter(DARK.dusk / 2, true), `${nightFilter(DARK.dusk / 2)} sepia(${(WARM_SEPIA / 2).toFixed(3)}) saturate(${(1 + WARM_SATURATE / 2).toFixed(3)})`);
  assert.equal(nightFilter(0.5), `brightness(${(1 - (1 - FLOOR_BRIGHTNESS) / 2).toFixed(3)}) saturate(${(1 - (1 - FLOOR_SATURATE) / 2).toFixed(3)})`);
});

test('a covered sun dims the ground 12 percent and eases both ways', () => {
  const ch = { shade: { from: 10000, to: 20000, row: 'x' } }, half = NIGHT_FADE_MS / 2;
  const cases: [string, number, number][] = [
    ['before it', 9999, 0],
    ['half way in', 10000 + half, SHADE / 2],
    ['held', 15000, SHADE],
    ['at its end', 20000, SHADE],
    ['half way out', 20000 + half, SHADE / 2],
    ['after it', 20000 + NIGHT_FADE_MS, 0],
  ];
  for (const [name, t, want] of cases) assert.ok(Math.abs(shadeAt(ch, t) - want) < 1e-9, `${name}: ${shadeAt(ch, t)}, want ${want}`);
  assert.equal(shadeAt({}, 15000), 0);
  assert.equal(shadeAt(ch, 10000, 0), SHADE);
  assert.match(nightFilter(SHADE), /^brightness\(0\.880\)/);
});

/** gettysburg reads the Gettysburg scene. */
function gettysburg(): Scene {
  return JSON.parse(readFileSync(new URL('../../../../../data/scenes/gettysburg-1863/scene.json', import.meta.url), 'utf8')) as Scene;
}

test('no change of depth in the Gettysburg chapters is shorter than the fade', () => {
  const sc = gettysburg(), step = 50;
  for (const ch of sc.chapters) {
    const lat = (ch.frame ?? sc.frame)[0];
    let dir = 0, from = 0;
    for (let t = step, prev = darkAt(ch, 0, lat); t <= ch.endMs + step; t += step) {
      const x = Math.min(t, ch.endMs), d = darkAt(ch, x, lat), now = Math.sign(Math.round((d - prev) * 1e9));
      if (now !== dir) {
        // A change that ends, or turns back, before the fade's length has passed would snap.
        if (dir !== 0) assert.ok(x - step - from >= NIGHT_FADE_MS - step, `${ch.id}: a change from ${from} ms ends after ${x - step - from} ms`);
        dir = now;
        from = x - step;
      }
      prev = d;
    }
  }
});

test('the Gettysburg chapters open and dim as the design reads them', () => {
  const sc = gettysburg();
  const at = (id: string, t: number) => {
    const ch = sc.chapters.find((c) => c.id === id)!;
    return darkAt(ch, t, (ch.frame ?? sc.frame)[0]);
  };
  const cases: [string, string, number, number][] = [
    ['the Fishhook opens at dusk', 'fishhook', 0, DARK.dusk],
    ['the Fishhook lifts by 7 a.m.', 'fishhook', 44400 + NIGHT_FADE_MS, 0],
    ['Culp\'s Hill at dusk opens in daylight', 'culps-dusk', 0, 0],
    ['Culp\'s Hill at dusk ends in full night', 'culps-dusk', 111747, DARK.night],
    ['Culp\'s Hill in the morning opens at dusk', 'culps-morning', 0, DARK.dusk],
    ['the Invasion goes only to dusk at 1 a.m.', 'invasion', 70500 + NIGHT_FADE_MS, DARK.dusk],
    ['Pickett\'s Charge stays in daylight', 'picketts-charge', 30000, 0],
  ];
  for (const [name, id, t, want] of cases) assert.ok(Math.abs(at(id, t) - want) < 1e-9, `${name}: ${at(id, t)}, want ${want}`);
});
