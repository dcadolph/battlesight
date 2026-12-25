// The night look: how far the ground dims at a moment of a chapter, read from its clock chip. A
// chip that names an hour dims by where the sun stands then, at the chapter's place and on the
// chip's date; a chip with words and no hour takes a fixed step. A night too short to settle into
// goes only to dusk, and every change of depth eases in. Only the map's own canvas, the
// ground and its water, takes the dimming. The pieces, lines, labels, and effects draw over it
// undimmed. Pure, so the stage and the tests share it.

import type { Chapter } from './types';

/** Light names the steps of the night look, from full day to full night. */
export type Light = 'day' | 'dusk' | 'nightfall' | 'night';

/** DARK is how far each step dims, from 0 for full day to 1 for the floor, full night. */
export const DARK: Record<Light, number> = { day: 0, dusk: 0.35, nightfall: 0.7, night: 1 };

/** FLOOR_BRIGHTNESS and FLOOR_SATURATE are the ground's brightness and color at full night, the
 * floor the dimming never passes, so the pieces and their names stay as legible as by day. */
export const FLOOR_BRIGHTNESS = 0.5;
export const FLOOR_SATURATE = 0.6;

/** NIGHT_FADE_MS is how long, in scene time, the ground takes to pass from one chip's step to the
 * next. Counted in scene time, so a scrubbed frame and a played one dim alike. */
export const NIGHT_FADE_MS = 2500;

/** NIGHT_SHORT_MS is the shortest stretch of labels past dusk that dims past dusk. A shorter one
 * goes only to dusk, so a brief night does not flash dark and back. */
export const NIGHT_SHORT_MS = 6000;

/** DUSK_DEG, NIGHTFALL_DEG, and NIGHT_DEG are the sun's heights under which an hour takes the
 * dusk, nightfall, and night steps: the low light of its last hour up, the horizon, and the end of
 * civil twilight. */
const DUSK_DEG = 6;
const NIGHTFALL_DEG = 0;
const NIGHT_DEG = -6;

/** MONTHS lists the month names a chip's date is read from. */
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/** MONTH_DAYS is the first day of the year of each month, in a common year. */
const MONTH_DAYS = [1, 32, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335];

/** WORDS maps the words of a chip with no hour to their fixed step, tried in order. */
const WORDS: [RegExp, Light][] = [
  [/\bnightfall\b/, 'nightfall'],
  [/\bafter dark\b|\bnight\b|\bdarkness\b/, 'night'],
  [/\bdusk\b|\bsunset\b|\bsundown\b|\btwilight\b|\btoward evening\b|\bfirst light\b|\bdawn\b|\bdaybreak\b|\bsunrise\b/, 'dusk'],
];

/** HOUR reads a clock hour such as "7 p.m.", "10:30 p.m.", or "8 to 9 a.m.", whose first hour it
 * takes with the range's a.m. or p.m. */
const HOUR = /\b(\d{1,2})(?::(\d{2}))?\s*(?:to\s+\d{1,2}(?::\d{2})?\s*)?([ap])\.m\./;

/** hourOf returns the hour a chip names, in hours after midnight, or null when it names none.
 * Noon and midnight count as hours. */
export function hourOf(text: string): number | null {
  const s = text.toLowerCase();
  const m = HOUR.exec(s);
  if (m) {
    const h = Number(m[1]) % 12, min = m[2] ? Number(m[2]) : 0;
    return h + (m[3] === 'p' ? 12 : 0) + min / 60;
  }
  if (/\bmidnight\b/.test(s)) return 0;
  if (/\bnoon\b/.test(s)) return 12;
  return null;
}

/** dayOfYear returns the day of a common year of the first month and day the text names, such as
 * "July 2", or null when it names none. */
export function dayOfYear(text: string): number | null {
  const m = new RegExp(`\\b(${MONTHS.join('|')})\\s+(\\d{1,2})\\b`).exec(text.toLowerCase());
  return m ? MONTH_DAYS[MONTHS.indexOf(m[1])] + Number(m[2]) - 1 : null;
}

/** sunHeight returns the sun's height above the horizon, in degrees, at latitude lat on day of
 * the year doy at hour, read as local mean time, the time a place's clocks kept before standard
 * time. It follows NOAA's general solar position formulas, which put sunset at Gettysburg on
 * July 2, 1863 at 7:32 p.m. local mean time, as the Naval Observatory's 7:41 p.m. Eastern time
 * does nine minutes east. */
export function sunHeight(lat: number, doy: number, hour: number): number {
  const g = ((2 * Math.PI) / 365) * (doy - 1 + (hour - 12) / 24);
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g)
    + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const ha = ((hour * 60 + eq) / 4 - 180) * (Math.PI / 180), phi = lat * (Math.PI / 180);
  const cosZ = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(ha);
  return 90 - (Math.acos(Math.max(-1, Math.min(1, cosZ))) * 180) / Math.PI;
}

/** lightOfSun returns the step for a sun at height deg: day while it stands 6 degrees up or
 * more, dusk under that, nightfall once it is down, and night past civil twilight. */
export function lightOfSun(deg: number): Light {
  if (deg >= DUSK_DEG) return 'day';
  if (deg >= NIGHTFALL_DEG) return 'dusk';
  if (deg >= NIGHT_DEG) return 'nightfall';
  return 'night';
}

/** lightOf returns the step a chip's words give at latitude lat. An hour dims by the sun at that
 * hour on the chip's date, or the chapter's day when the chip names none; with no date, an hour
 * gives day. Words with no hour take their fixed step, and anything else is day. */
export function lightOf(text: string, day: string, lat: number): Light {
  const hour = hourOf(text);
  if (hour !== null) {
    const doy = dayOfYear(text) ?? dayOfYear(day);
    return doy === null ? 'day' : lightOfSun(sunHeight(lat, doy, hour));
  }
  const s = text.toLowerCase();
  return WORDS.find(([re]) => re.test(s))?.[1] ?? 'day';
}

/** EVENING matches a chip that says evening. */
const EVENING = /\bevening\b/;

/** lightSteps returns the step each of a chapter's clock labels gives at latitude lat. An evening
 * with no hour takes the light of the next label when that label gives an hour on the same date,
 * which says how late the evening was; otherwise it is day. A stretch of labels past dusk shorter
 * than NIGHT_SHORT_MS, to the next label or the chapter's end, goes only to dusk. */
export function lightSteps(ch: Pick<Chapter, 'clock' | 'day' | 'endMs'>, lat: number): Light[] {
  const clock = ch.clock ?? [];
  const steps = clock.map((c) => lightOf(c.text, ch.day, lat));
  clock.forEach((c, i) => {
    const next = clock[i + 1];
    if (!next || !EVENING.test(c.text.toLowerCase()) || hourOf(c.text) !== null || hourOf(next.text) === null) return;
    const date = dayOfYear(c.text) ?? dayOfYear(ch.day);
    if (date !== null && date === (dayOfYear(next.text) ?? dayOfYear(ch.day))) steps[i] = steps[i + 1];
  });
  for (let i = 0; i < steps.length;) {
    if (DARK[steps[i]] <= DARK.dusk) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < steps.length && DARK[steps[j + 1]] > DARK.dusk) j++;
    const end = clock[j + 1]?.at ?? ch.endMs;
    if (end - clock[i].at < NIGHT_SHORT_MS) for (let k = i; k <= j; k++) steps[k] = 'dusk';
    i = j + 1;
  }
  return steps;
}

/** darkAt returns how far the ground is dimmed at scene time t, from 0 to 1. Before the first
 * label the chapter's day sets it. Each label eases from where the dimming stood when it began to
 * its own step over fade ms, NIGHT_FADE_MS unless given, and a label at the chapter's start holds
 * from the first frame. A fade of 0, which only the night gate's control asks, snaps. */
export function darkAt(ch: Pick<Chapter, 'clock' | 'day' | 'endMs'>, t: number, lat: number, fade = NIGHT_FADE_MS): number {
  const steps = lightSteps(ch, lat);
  let from = DARK[lightOf(ch.day, ch.day, lat)], to = from, at = Number.NEGATIVE_INFINITY;
  const now = (x: number) => (fade <= 0 ? to : from + (to - from) * Math.min(1, Math.max(0, (x - at) / fade)));
  for (const [i, c] of (ch.clock ?? []).entries()) {
    if (c.at > t) break;
    const step = DARK[steps[i]];
    from = c.at <= 0 ? step : now(c.at);
    to = step;
    at = c.at;
  }
  return now(t);
}

/** SHADE is how far a partly covered sun dims the ground, a brightness 12 percent lower. */
export const SHADE = 0.12 / (1 - FLOOR_BRIGHTNESS);

/** shadeAt returns how far the chapter's covered sun dims the ground at scene time t. It eases in
 * from the start of its stretch and out from the end, each over fade ms. */
export function shadeAt(ch: Pick<Chapter, 'shade'>, t: number, fade = NIGHT_FADE_MS): number {
  const s = ch.shade;
  if (!s) return 0;
  const past = (at: number) => (fade <= 0 ? Number(t >= at) : Math.min(1, Math.max(0, (t - at) / fade)));
  return SHADE * Math.max(0, past(s.from) - past(s.to));
}

/** WARM_SEPIA is how much warm color a low sun lays over ground that asks for it, once it is down to dusk, and
 * WARM_SATURATE how much stronger that makes the ground's own color, so it glows and does not go gray. */
export const WARM_SEPIA = 0.24;
export const WARM_SATURATE = 0.35;

/** nightFilter returns the CSS filter that dims the map's canvas by dark, or 'none' by day. With warm, the
 * light of a low sun also colors the ground. */
export function nightFilter(dark: number, warm = false): string {
  if (dark <= 0) return 'none';
  const k = Math.min(1, dark);
  const b = 1 - (1 - FLOOR_BRIGHTNESS) * k, s = 1 - (1 - FLOOR_SATURATE) * k;
  const w = Math.min(1, k / DARK.dusk), low = warm ? ` sepia(${(WARM_SEPIA * w).toFixed(3)}) saturate(${(1 + WARM_SATURATE * w).toFixed(3)})` : '';
  return `brightness(${b.toFixed(3)}) saturate(${s.toFixed(3)})${low}`;
}
