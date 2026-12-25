// The looks a body may ask for in place of its kind's plain bar: where each one draws. Pure, so the
// stage, the title card, and the tests share it.

import type { Outline } from './body';
import type { PieceAt } from './engine';
import type { View } from './ribbon';
import { RIDERS_DEEP_PX, RIDERS_WIDE_PX } from './riders.ts';
import { SKIRMISH_DEEP_PX, SKIRMISH_WIDE_PX } from './skirmish.ts';
import { barOf, LEAST_DEEP_PX, LEAST_WIDE_PX } from './troops.ts';
import type { Piece, PieceLook } from './types';

/** LEAST_PX is how shallow and how narrow each look may draw, on a desk and on a phone. */
const LEAST_PX: Record<PieceLook, [deep: [number, number], wide: [number, number]]> = {
  troops: [LEAST_DEEP_PX, LEAST_WIDE_PX],
  riders: [RIDERS_DEEP_PX, RIDERS_WIDE_PX],
  skirmishers: [SKIRMISH_DEEP_PX, SKIRMISH_WIDE_PX],
};

/** lookOutline returns the front and far edge, in frame meters, of a body as its look draws it, or
 * undefined when it asks for none. */
export function lookOutline(p: Pick<Piece, 'look'>, st: PieceAt, v: View): Outline | undefined {
  return p.look && barOf(st, v, ...LEAST_PX[p.look]);
}
