// A camp as a plain outlined rectangle that draws itself, and the mark of a town in ruins. Both stand
// on the ground, under every body. The maths here is pure so the checks can test it.

import type { Fixture } from './types';

type Pt = [number, number];
type Ink = [number, number, number];

/** CAMP_KIND and RUIN_KIND are the fixture kinds of a camp's outline and of a town in ruins. */
export const CAMP_KIND = 'camp';
export const RUIN_KIND = 'ruin';

/** CITY_KIND is the fixture kind of a city's dot in its side's color. */
export const CITY_KIND = 'city';

/** FILL_FROM is the share of a camp's outline drawn when its ground starts to take the side's color. */
const FILL_FROM = 0.7;

/** BRIGHT is how light a side's color must be, from 0 to 1, to show as a line on the ground. A darker
 * side draws its camp in its light shade. */
const BRIGHT = 0.4;

/** FAR_PPM and NEAR_PPM are the scales, in px a meter, between which a camp and a ruin come in. In a far
 * view each is a point. */
const FAR_PPM = 0.02;
const NEAR_PPM = 0.05;

/** RUIN is a broken wall as three stubs of uneven height, each an outline with x from -1 to 1 along the
 * ground and y up from it. */
export const RUIN: Pt[][] = [
  [[-1, 0], [-1, 0.86], [-0.8, 0.86], [-0.74, 0.58], [-0.56, 0.52], [-0.46, 0.2], [-0.38, 0.16], [-0.38, 0]],
  [[-0.22, 0], [-0.2, 0.34], [-0.06, 0.46], [0.1, 0.26], [0.24, 0.3], [0.28, 0]],
  [[0.44, 0], [0.48, 0.3], [0.62, 0.56], [0.72, 0.6], [0.74, 1], [0.94, 0.94], [1, 0]],
];

/** campScaleAlpha returns how strongly a camp or a ruin shows at a scale in px a meter. */
export function campScaleAlpha(ppm: number): number {
  return Math.max(0, Math.min(1, (ppm - FAR_PPM) / (NEAR_PPM - FAR_PPM)));
}

/** campRing returns a camp's corners in meters round its middle at c, from the left end of its front on
 * round by the right and back to where it began. */
export function campRing(c: Pt, fx: Pick<Fixture, 'size' | 'facing'>): Pt[] {
  const [wide, deep] = fx.size ?? [0, 0], a = ((fx.facing ?? 0) * Math.PI) / 180, cs = Math.cos(a), sn = Math.sin(a);
  const at = (along: number, ahead: number): Pt => [c[0] + ahead * cs + along * sn, c[1] + ahead * sn - along * cs];
  const w = wide / 2, h = deep / 2;
  return [at(-w, h), at(w, h), at(w, -h), at(-w, -h), at(-w, h)];
}

/** campAt returns how much of a camp's outline is drawn at t, how far its ground has taken its color,
 * and how strongly it all shows, each from 0 to 1. */
export function campAt(fx: Pick<Fixture, 'laid' | 'gone'>, t: number): { drawn: number; filled: number; alpha: number } {
  const part = (w: [number, number]) => Math.max(0, Math.min(1, (t - w[0]) / (w[1] - w[0])));
  const drawn = fx.laid ? part(fx.laid) : 1;
  return { drawn, filled: Math.max(0, (drawn - FILL_FROM) / (1 - FILL_FROM)), alpha: fx.gone ? 1 - part(fx.gone) : 1 };
}

/** pulseAt returns how far a ring has run out from a city at t, from 0 to 1, once in each of its lit
 * windows, or undefined outside them. */
export function pulseAt(lit: [number, number][] | undefined, t: number): number | undefined {
  const w = lit?.find(([from, to]) => t > from && t < to);
  return w && (t - w[0]) / (w[1] - w[0]);
}

/** campInk returns the color a camp's outline draws in: its side's own where that is bright enough to
 * read on the ground, and the side's light shade where it is not. */
export function campInk(own: Ink, light: Ink): Ink {
  return (0.2126 * own[0] + 0.7152 * own[1] + 0.0722 * own[2]) / 255 >= BRIGHT ? own : light;
}
