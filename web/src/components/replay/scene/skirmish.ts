// Light troops: how a thin body of foot that fights in the open draws when its piece asks for it. Each
// person stands loosely in the row, shifts about, and in a fight steps out, throws, and steps back. This
// holds where they and what they throw are, all of it a pure function of scene time. draw-skirmish.ts puts
// them there.

import { hash, lerp, seg } from './engine.ts';
import type { PieceAt } from './engine';
import type { Ground } from './riders';

type Pt = [number, number];

/** DOTS is how many people a body shows, on a desk and on a phone. Up close as many again stand between
 * them. How many there were is the scene's to say. */
export const DOTS: Pt = [42, 34];
/** SKIRMISH_DEEP_PX and SKIRMISH_WIDE_PX are how shallow and how narrow the row may draw, on a desk and on
 * a phone. */
export const SKIRMISH_DEEP_PX: Pt = [14, 11];
export const SKIRMISH_WIDE_PX: Pt = [70, 56];

/** Dot is one person of the row at one time. */
export interface Dot {
  /** along is how far toward the body's left they are from its middle, and ahead how far toward its front,
   * in meters. */
  along: number;
  ahead: number;
  /** late is whether they show only up close. */
  late: boolean;
  /** throws is how far what they threw has gone, 0 to 1, or -1 when they have thrown nothing. from is where
   * it left their hand, along and ahead, and slant how far to the side it goes for each meter ahead. */
  throws: number;
  from: Pt;
  slant: number;
}

/** UNEVEN is how far a person stands from their even place in the row, as a share of the room each has. */
const UNEVEN = 0.8;
/** SHIFT_PX is how far a person shifts about, and SHIFT_MS the shortest and longest time that takes. */
const SHIFT_PX = 3;
const SHIFT_MS: Pt = [4200, 8200];
/** THROW_EVERY_MS is the time from one throw to the next, FLY_MS how long what is thrown flies, STEP_MS how
 * long a person takes to step out for a throw and as long to step back, and STEP_PX how far they step. */
const THROW_EVERY_MS: Pt = [4800, 8400];
export const FLY_MS = 850;
const STEP_MS = 700;
const STEP_PX = 7;
/** SLANT is how far to the side a throw goes for each meter ahead: the least and the most. */
const SLANT: Pt = [0.14, 0.36];

/** dotsAt returns the people of a row of n, and as many again that show up close, at t. */
export function dotsAt(n: number, seed: number, t: number, on: Ground, stir: number): Dot[] {
  return Array.from({ length: 2 * n }, (_, k): Dot => {
    const late = k >= n, i = seed * 61 + k * 3, room = 1 / n, own = (salt: number) => hash(i + salt * 7.3);
    const s = ((k % n) + (late ? 1 : 0.5)) * room + UNEVEN * room * (own(1) - 0.5) - 0.5;
    const wave = (salt: number) => Math.sin(2 * Math.PI * (t / lerp(...SHIFT_MS, own(salt)) + own(salt + 1)));
    const along = Math.min(0.5, s) * on.len + (SHIFT_PX * wave(2)) / on.ppm, back = (own(6) - 0.5) * on.deep + (0.6 * SHIFT_PX * wave(4)) / on.ppm;
    const every = lerp(...THROW_EVERY_MS, own(8)), n0 = t / every + own(9), into = (n0 - Math.floor(n0)) * every;
    const ahead = back + (stir * STEP_PX * Math.sin(Math.PI * seg(into, 0, 2 * STEP_MS)) ** 2) / on.ppm;
    const throws = stir > 0 && into >= STEP_MS && into <= STEP_MS + FLY_MS ? (into - STEP_MS) / FLY_MS : -1;
    return { along, ahead, late, throws, from: [along, back + (stir * STEP_PX) / on.ppm], slant: lerp(...SLANT, own(11)) };
  });
}

/** FAR_THROW_M is how far off an enemy may be for the row to throw at. */
const FAR_THROW_M = 220;

/** roomAhead returns how many meters lie between a body's front and the nearest of its enemies ahead of
 * it, or undefined when none is within reach. */
export function roomAhead(st: PieceAt, enemies: PieceAt[]): number | undefined {
  const a = (st.face * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  let least: number | undefined;
  for (const e of enemies) {
    const dx = e.x - st.x, dy = e.y - st.y, turn = ((e.face - st.face) * Math.PI) / 180, c = Math.abs(Math.cos(turn)), s = Math.abs(Math.sin(turn));
    const room = dx * ca + dy * sa - st.depth / 2 - (c * e.depth + s * e.len) / 2, aside = Math.abs(dy * ca - dx * sa);
    if (room > 0 && room < Math.min(least ?? Infinity, FAR_THROW_M) && aside < (st.len + c * e.len + s * e.depth) / 2) least = room;
  }
  return least;
}
