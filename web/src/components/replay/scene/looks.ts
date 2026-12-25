// The looks a body may ask for in place of its kind's plain bar: where each one draws. Pure, so the
// stage, the title card, and the tests share it.

import type { Outline } from './body';
import type { PieceAt } from './engine';
import type { View } from './ribbon';
import { RIDERS_DEEP_PX, RIDERS_WIDE_PX } from './riders.ts';
import { barOf } from './troops.ts';
import type { Piece } from './types';

/** lookOutline returns the front and far edge, in frame meters, of a body as its look draws it, or
 * undefined when it asks for none. */
export function lookOutline(p: Pick<Piece, 'look'>, st: PieceAt, v: View): Outline | undefined {
  if (!p.look) return undefined;
  return p.look === 'riders' ? barOf(st, v, RIDERS_DEEP_PX, RIDERS_WIDE_PX) : barOf(st, v);
}
