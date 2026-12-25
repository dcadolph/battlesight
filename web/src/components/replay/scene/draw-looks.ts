// Draws a body that asks for a look of its own in place of its kind's plain bar. looks.ts holds where each
// look draws, and each has its own file for how.

import type { Outline } from './body';
import type { Drawer } from './draw';
import { drawRiders } from './draw-riders';
import type { RibbonLook } from './draw-ribbon';
import { drawSkirmishers } from './draw-skirmish';
import { drawTroops } from './draw-troops';
import type { PieceAt } from './engine';
import { roomAhead } from './skirmish';
import type { Piece } from './types';

/** Field is every piece on the ground and where it is. */
export interface Field {
  pieces: Piece[];
  states: Map<string, PieceAt>;
}

/** GONE is how faint an enemy may be before no one throws at it. */
const GONE = 0.3;

/** drawLook draws one body in its look at scene time t, lit by lit, 0 to 1. The caller notes its outline
 * for the labels first. */
export function drawLook(d: Drawer, p: Piece, body: Outline, look: RibbonLook, t: number, lit: number, on: Field): void {
  if (p.look === 'riders') { drawRiders(d, p, body, look, t, lit); return; }
  if (p.look === 'skirmishers') {
    const enemies = on.pieces.filter((q) => q.side !== p.side).map((q) => on.states.get(q.id)!).filter((q) => q.alpha > GONE);
    drawSkirmishers(d, p, body, look, t, lit, roomAhead(on.states.get(p.id)!, enemies));
    return;
  }
  drawTroops(d, p, body, look, t);
  d.light(body, look.alpha * lit);
}
