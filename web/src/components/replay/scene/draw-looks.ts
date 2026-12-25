// Draws a body that asks for a look of its own in place of its kind's plain bar. looks.ts holds where each
// look draws, and each has its own file for how.

import type { Outline } from './body';
import type { Drawer } from './draw';
import { drawRiders } from './draw-riders';
import type { RibbonLook } from './draw-ribbon';
import { drawTroops } from './draw-troops';
import type { Piece } from './types';

/** drawLook draws one body in its look at scene time t, lit by lit, 0 to 1. The caller notes its outline
 * for the labels first. */
export function drawLook(d: Drawer, p: Piece, body: Outline, look: RibbonLook, t: number, lit: number): void {
  if (p.look === 'riders') { drawRiders(d, p, body, look, t, lit); return; }
  drawTroops(d, p, body, look, t);
  d.light(body, look.alpha * lit);
}
