// The ground between two masses that touch. draw-mass.ts clears it before it fills the later one.

import type { Drawer } from './draw';
import { clamp, hash, lerp } from './engine.ts';
import { inPoly, ptsBox } from './leads.ts';

type Pt = [number, number];
type Box = [number, number, number, number];

/** SEAM_PX is the least and the most ground left showing between two masses that touch. */
const SEAM_PX: [number, number] = [3.4, 6];
/** SEAM_EDGE_PX is the dark edge drawn along that ground on the earlier mass. */
const SEAM_EDGE_PX = 1.7;
/** SEAM_FADE is how an earlier mass with a soft edge fades out along that ground instead: how far
 * past it each step reaches, in px, and how much of the mass each takes away. */
const SEAM_FADE: [number, number][] = [[4, 0.25], [2, 0.35], [0, 0.45]];
/** SEAM_NEAR_PX is how near a mass must come to another for the ground between them to be cleared. */
const SEAM_NEAR_PX = 8;

/** CLEAR is the ink that takes a drawing away. Only its strength counts, not its color. */
const CLEAR = '#000';

/** LaidMass is a mass already drawn: its outline on screen, and whether its edge is soft. */
export interface LaidMass {
  ring: Pt[];
  soft: boolean;
}

/** boxesTouch reports whether two boxes come within r px of each other. */
const boxesTouch = (a: Box, b: Box, r: number): boolean => a[0] - r < b[2] && b[0] - r < a[2] && a[1] - r < b[3] && b[1] - r < a[3];

/** nearRing reports whether a point lies inside an outline or within r px of it. */
function nearRing(p: Pt, ring: Pt[], r: number): boolean {
  return inPoly(p, ring) || ring.some((a, i) => {
    const b = ring[(i + 1) % ring.length], dx = b[0] - a[0], dy = b[1] - a[1];
    const u = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1));
    return Math.hypot(p[0] - a[0] - u * dx, p[1] - a[1] - u * dy) < r;
  });
}

/** cutSeam clears an uneven channel where a mass meets ones already drawn, so ground shows between
 * them and they read as two. The earlier one keeps the edge it has everywhere else along it: a dark
 * line of the color edge gives, or a soft one that fades out. */
export function cutSeam(g: CanvasRenderingContext2D, d: Pick<Drawer, 'trace'>, ring: Pt[], look: { over: LaidMass[]; seed: number; alpha: number }, edge: string): void {
  const box = ptsBox(ring);
  for (const { ring: o, soft } of look.over) {
    if (!boxesTouch(box, ptsBox(o), SEAM_NEAR_PX)) continue;
    const near = ring.map((p) => nearRing(p, o, SEAM_NEAR_PX));
    if (!near.some(Boolean)) continue;
    // One stroke for each step of the outline that is near, each its own width.
    const channel = (more: number) => ring.forEach((a, i) => {
      const j = (i + 1) % ring.length;
      if (!near[i] && !near[j]) return;
      g.lineWidth = 2 * (lerp(SEAM_PX[0], SEAM_PX[1], hash(Math.floor(i / 3) + look.seed * 7)) + more);
      g.beginPath(); g.moveTo(...a); g.lineTo(...ring[j]); g.stroke();
    });
    g.save();
    g.lineCap = 'round'; g.globalAlpha = look.alpha;
    // What clears the ground has to be solid. The glow round a soft body leaves its own faint ink set.
    g.fillStyle = CLEAR; g.strokeStyle = CLEAR;
    g.save(); d.trace([o], true); g.clip();
    if (soft) {
      // In one path, so no step of the outline fades the one beside it twice.
      g.globalCompositeOperation = 'destination-out'; g.lineJoin = 'round';
      g.beginPath();
      ring.forEach((a, i) => { const j = (i + 1) % ring.length; if (near[i] || near[j]) { if (!i || !(near[i - 1] || near[i])) g.moveTo(...a); g.lineTo(...ring[j]); } });
      for (const [more, a] of SEAM_FADE) { g.globalAlpha = look.alpha * a; g.lineWidth = 2 * (SEAM_PX[1] + more); g.stroke(); }
      g.globalAlpha = look.alpha;
    } else {
      g.strokeStyle = edge; channel(SEAM_EDGE_PX);
    }
    g.restore();
    g.globalCompositeOperation = 'destination-out';
    channel(0);
    d.trace([o], true); g.clip(); d.trace([ring], true); g.fill();
    g.restore();
  }
}
