// Draws the band a body leaves along the way it walked. trail.ts holds where it runs and how much is left.

import type { Drawer } from './draw';
import type { TrailPoint } from './trail';

type Pt = [number, number];

/** FULL is how strong a trail is at the body, and STEPS how many steps it fades in along its way. */
const FULL = 0.5;
const STEPS = 24;

/** edges returns the outline of a trail from point i to its end, in frame meters. */
function edges(line: TrailPoint[], i: number): Pt[] {
  const left: Pt[] = [], right: Pt[] = [];
  for (let k = i; k < line.length; k++) {
    const a = line[Math.max(0, k - 1)].at, b = line[Math.min(line.length - 1, k + 1)].at, { at: [x, y], half } = line[k];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (-(b[1] - a[1]) / len) * half, ny = ((b[0] - a[0]) / len) * half;
    left.push([x + nx, y + ny]); right.unshift([x - nx, y - ny]);
  }
  return [...left, ...right];
}

/** drawTrail draws a trail in one color. Each step lays the rest of the way to the body once more, so the band
 * grows stronger toward it with no lines across. */
export function drawTrail(d: Drawer, line: TrailPoint[], color: readonly number[]): void {
  if (line.length < 2) return;
  let laid = 0;
  for (let s = 0; s < STEPS; s++) {
    const i = Math.floor((s * (line.length - 1)) / STEPS), want = FULL * line[i].left;
    if (want - laid < 0.002) continue;
    d.g.fillStyle = `rgba(${color.join(',')},${(want - laid) / (1 - laid)})`;
    d.poly(edges(line, i)); d.g.fill();
    laid = want;
  }
}
