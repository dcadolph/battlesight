// Draws the body in the middle of a ring: its lines breaking into small blocks that turn outward, its edge
// going rough, and what is left of it thinning from its edge inward. ring.ts holds the geometry, and the
// bodies round it draw as they always do. Nothing here depends on an earlier frame.

import { inView } from './behind';
import type { Outline } from './body';
import type { Drawer } from './draw';
import { drawBlocks, roughRing } from './draw-broken';
import type { Broken } from './draw-broken';
import { noPaint } from './draw-kit';
import { drawGrain, EDGE_PX, frontLine, gridOf } from './draw-ribbon';
import type { Grid, RibbonLook } from './draw-ribbon';
import { leftAt, onRing, sharesAt, stepAt } from './ring';
import type { RingAt } from './ring';
import type { Piece } from './types';

type Pt = [number, number];

/** STOPS is how many steps the thinning of the middle is shaded in. */
const STOPS = 10;

/** drawMiddle draws the body in the middle of a ring at scene time t. The caller notes its outline for the
 * labels first. */
export function drawMiddle(d: Drawer, p: Piece, r: RingAt, body: Outline, look: RibbonLook, t: number): void {
  if (noPaint.has(d.g) || r.thin >= 1) return;
  const g = d.g, { ink } = look, desk = d.phone ? 1 : 0, tint = (c: number[], a = 1) => `rgba(${c.join(',')},${a})`;
  if (![...body.front, ...body.rear].every(([x, y]) => inView(d.P(x, y), d.H))) return;
  const steps = gridOf(d, body, p, { faces: { front: 1 - r.come, left: 0, right: 0 } }, look.seed, t), shares = sharesAt(r.come);
  const at: Grid = (s, v) => steps(stepAt(shares, s), v);
  const b: Broken = { p, at, ink, t, seed: look.seed, round: r.come, left: r.thin > 0 ? (depth) => leftAt(r.thin, depth) : undefined };
  // The edge is walked by its own even steps, which stand close where the oval bends most.
  const ring = roughRing(d, { ...b, at: steps });
  g.save();
  g.globalAlpha = look.alpha; g.lineJoin = 'round';
  g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 6; g.shadowOffsetX = 2; g.shadowOffsetY = 3;
  d.trace([ring], true);
  g.save();
  if (r.thin > 0) {
    g.shadowColor = 'transparent';
    shadeOval(d, r);
    const fade = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    for (let i = 0; i <= STOPS; i++) fade.addColorStop(i / STOPS, tint(ink.fill, leftAt(r.thin, 1 - i / STOPS)));
    g.fillStyle = fade;
  } else g.fillStyle = tint(ink.fill);
  g.fill();
  g.restore();
  g.shadowColor = 'transparent';
  g.save();
  d.trace([ring], true); g.clip();
  g.lineCap = 'butt';
  drawGrain(d, p, at, ink, 1, b);
  if (r.come < 1) frontLine(d, at, tint(ink.light, 1 - r.come));
  drawBlocks(d, b, 1);
  g.restore();
  d.trace([ring], true); g.strokeStyle = tint(ink.edge, leftAt(r.thin, 0)); g.lineWidth = EDGE_PX[desk]; g.stroke();
  g.restore();
}

/** shadeOval sets the canvas so a circle of size one lies over a ring's oval on the screen. */
function shadeOval(d: Drawer, r: RingAt): void {
  const [cx, cy] = d.P(r.x, r.y), a: Pt = d.P(...onRing(r, r.rx, 0)), b: Pt = d.P(...onRing(r, 0, r.ry));
  d.g.transform(a[0] - cx, a[1] - cy, b[0] - cx, b[1] - cy, cx, cy);
}
