// Draws the men who run out through the open seams of a ring, as thin files of small marks in their side's
// color. leak.ts holds where they are. Nothing here depends on an earlier frame.

import { inView } from './behind';
import type { Drawer } from './draw';
import type { RibbonInk } from './draw-ribbon';
import { runnersAt } from './leak';
import type { RingAt } from './ring';
import type { Ring } from './types';

/** MARK_PX is how long and how wide one runner's mark is, on a desk and on a phone, and EDGE_PX how wide its
 * dark edge is. */
const MARK_PX = [[5.6, 3.4], [4.4, 2.8]];
const EDGE_PX = 0.8;

/** drawLeaks draws every leak of a ring at scene time t, in the ink of the body in its middle. */
export function drawLeaks(d: Drawer, ring: Ring, r: RingAt, ink: RibbonInk, t: number): void {
  const g = d.g, [long, wide] = MARK_PX[d.phone ? 1 : 0];
  for (const l of ring.leaks ?? []) {
    for (const { at: [x, y], way: [wx, wy], alpha } of runnersAt(ring, r, l, t, d)) {
      const a = d.P(x, y), b = d.P(x + wx, y + wy);
      if (!inView(a, d.H)) continue;
      g.save();
      g.globalAlpha = alpha;
      g.translate(a[0], a[1]); g.rotate(Math.atan2(b[1] - a[1], b[0] - a[0]));
      g.beginPath(); g.rect(-long / 2, -wide / 2, long, wide);
      g.fillStyle = `rgb(${ink.fill.join(',')})`; g.fill();
      g.strokeStyle = `rgb(${ink.edge.join(',')})`; g.lineWidth = EDGE_PX; g.stroke();
      g.restore();
    }
  }
}
