// Draws a bar of troops: a dark-edged bar in its side's color with light wedges along it, their points
// at its front. troops.ts holds the geometry. Nothing here depends on an earlier frame.

import { inView } from './behind';
import type { Outline } from './body';
import type { Drawer } from './draw';
import { noPaint } from './draw-kit';
import { EDGE_PX, frontLine, gridOf, ringOf, WHOLE } from './draw-ribbon';
import type { RibbonLook } from './draw-ribbon';
import { lerp } from './engine';
import { wedgesIn, wedgesOf } from './troops';
import type { Piece } from './types';

type Pt = [number, number];

/** LINE_PX is how wide a wedge's line draws, on a desk and on a phone, and INSET how far wedges stand in
 * from the bar's front and its far edge, as a share of the bar's depth. */
const LINE_PX: Pt = [1.7, 1.35];
const INSET = 0.14;
/** FACING is the side of a bar that meets the enemy: always its front. */
const FACING = { faces: { front: 1, left: 0, right: 0 } };

/** drawTroops draws one bar at scene time t. The caller notes its outline for the labels first. */
export function drawTroops(d: Drawer, p: Piece, body: Outline, look: RibbonLook, t: number): void {
  if (noPaint.has(d.g)) return;
  const g = d.g, { ink } = look, desk = d.phone ? 1 : 0, tint = (c: number[], a = 1) => `rgba(${c.join(',')},${a})`;
  const all = [...body.front, ...body.rear.slice().reverse()], whole = all.every(([x, y]) => inView(d.P(x, y), d.H));
  const at = gridOf(d, body, p, FACING, look.seed, t), ring = whole ? ringOf(at, WHOLE) : d.ring(all);
  g.save();
  g.globalAlpha = look.alpha; g.lineJoin = 'round';
  g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 6; g.shadowOffsetX = 2; g.shadowOffsetY = 3;
  d.trace([ring], true); g.fillStyle = tint(ink.fill); g.fill(); g.shadowColor = 'transparent';
  if (whole) {
    const [x0, y0] = at(0, 0), [x1, y1] = at(1, 0), n = wedgesIn(p, Math.hypot(x1 - x0, y1 - y0), d.phone);
    g.save();
    d.trace([ring], true); g.clip();
    g.lineJoin = 'miter'; g.miterLimit = 3;
    d.trace(wedgesOf(n).map((w) => w.map(([s, v]) => at(s, 1 - lerp(INSET, 1 - INSET, v)))));
    g.strokeStyle = tint(ink.light); g.lineWidth = LINE_PX[desk]; g.stroke();
    if (look.line) frontLine(d, at, tint(ink.light, look.line));
    g.restore();
  }
  d.trace([ring], true); g.strokeStyle = tint(ink.edge); g.lineWidth = EDGE_PX[desk]; g.stroke();
  g.restore();
}
