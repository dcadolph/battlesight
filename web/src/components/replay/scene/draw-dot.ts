// Draws a dot: a mark in its side's color at a cited place, for a town or a person's place on a view too
// wide for a body.

import type { Drawer } from './draw';
import { seg } from './engine';
import { markStands } from './people';
import type { Mark } from './types';

/** DOT_PX is a dot's radius on a desk and on a phone, the size of a reached town's on a march route. */
const DOT_PX: [number, number] = [5.5, 4.5];
/** DOT_IN_MS is how long a dot takes to come in. It does so once and then holds still. */
const DOT_IN_MS = 400;

/** drawDot draws a dot mark at its place on the screen, in ink, from its time on, and keeps names off it. */
export function drawDot(d: Drawer, m: Mark, [x, y]: [number, number], ink: [number, number, number], t: number): void {
  const g = d.g, r = DOT_PX[d.phone ? 1 : 0], show = seg(t, m.t, m.t + DOT_IN_MS) * markStands(m, t);
  if (show <= 0) return;
  g.save(); g.globalAlpha = show;
  g.fillStyle = `rgb(${ink.join(',')})`; g.strokeStyle = '#0a0e1a'; g.lineWidth = 1.6;
  g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.stroke();
  g.restore();
  d.outlines.push([[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r]]);
}
