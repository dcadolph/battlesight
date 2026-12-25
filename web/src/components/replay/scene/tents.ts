// A camp's tents: small pale marks in strict rows at a place its source names. One mark is not one
// tent. The marks keep their size on the screen, so a wide view draws fewer of them.

import type { Fixture } from './types';

/** TENT is the pale gray a tent is drawn in, cooler and darker than any body's ivory. */
export const TENT = '#B9C0C4';

/** TENTS_KIND is the fixture kind of a camp's tents. */
export const TENTS_KIND = 'tents';

/** TENT_PX is a tent's size on a desk and on a phone. */
export const TENT_PX: [number, number] = [6, 4];

/** TENT_ROWS and TENT_FILE are how many rows a camp holds and how many tents stand in each, and
 * TENT_STEP_M is the ground from one to the next. Rows run north and south, as the camp faced east. */
const TENT_ROWS = 3;
const TENT_FILE = 4;
const TENT_STEP_M = 24;

/** TENT_GAP_PX is the least room between two tents. */
const TENT_GAP_PX = 3;

/** FAR_PPM and NEAR_PPM are the scales, in px a meter, between which tents come in. In a far view a
 * camp is a point. */
const FAR_PPM = 0.06;
const NEAR_PPM = 0.12;

/** tentsAlpha returns how strongly tents show at a scale in px a meter. */
export function tentsAlpha(ppm: number): number {
  return Math.max(0, Math.min(1, (ppm - FAR_PPM) / (NEAR_PPM - FAR_PPM)));
}

/** tentsUp returns how many of a camp's tents stand at t, out of all: the first share while they go
 * up or come down. */
export function tentsUp(fx: Pick<Fixture, 'laid' | 'gone'>, t: number, all: number): number {
  const part = (w: [number, number]) => Math.max(0, Math.min(1, (t - w[0]) / (w[1] - w[0])));
  const up = fx.laid ? part(fx.laid) : 1, down = fx.gone ? part(fx.gone) : 0;
  return Math.ceil(all * Math.min(up, 1 - down));
}

/** tentSpots returns where a camp's tents stand, in meters east and north of its middle, row by row
 * from the north. The rows and files thin together, evenly, until no two tents touch at ppm px a
 * meter with tents px wide, and never below one. */
export function tentSpots(ppm: number, px: number): [number, number][] {
  const skip = Math.max(1, Math.ceil((px + TENT_GAP_PX) / Math.max(TENT_STEP_M * ppm, 1e-9)));
  const rows = Math.max(1, Math.floor((TENT_ROWS - 1) / skip) + 1), file = Math.max(1, Math.floor((TENT_FILE - 1) / skip) + 1);
  const out: [number, number][] = [], step = TENT_STEP_M * skip;
  for (let j = 0; j < file; j++) for (let i = 0; i < rows; i++) out.push([(i - (rows - 1) / 2) * step, ((file - 1) / 2 - j) * step]);
  return out;
}
