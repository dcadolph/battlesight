// Draws a close body where its straight lines have broken: the small blocks that turn outward, and an edge
// that has gone rough. broken.ts holds where they are. Nothing here depends on an earlier frame.

import { blocksOf, BLOCK_M, brokenAt, depthIn, outwardOf, roughAt, turnAt, turned } from './broken';
import type { Drawer } from './draw';
import type { Cell, Grid, RibbonInk } from './draw-ribbon';
import { clamp, hash, lerp, seg } from './engine';
import type { Piece } from './types';

type Pt = [number, number];

/** LEAST_PX is how small a block may draw, on a desk and on a phone, and LINE_PX how wide its outline and
 * the light line on the side it faces are. */
const LEAST_PX: [Pt, Pt] = [[16, 7], [10, 4.6]];
const LINE_PX: Pt = [1.3, 1];
const LIGHT_PX: Pt = [1.8, 1.4];
/** SHARE is how short a step along a body its lines are read over, as a share of it. */
const SHARE = 0.01;
/** ROUGH_PX is how far a broken edge gives inward at most, on a desk and on a phone, and ROUGH_STEPS how
 * many steps its front and its far edge are each drawn in, and its ends. */
const ROUGH_PX: Pt = [7, 4.4];
const ROUGH_STEPS: Pt = [120, 14];

/** Broken is what one body's broken lines are drawn from. */
export interface Broken {
  p: Piece;
  at: Grid;
  ink: RibbonInk;
  t: number;
  seed: number;
  /** round is how far the body has become an oval, 0 to 1. */
  round: number;
  /** left returns how strongly the body still shows at a depth inside it. */
  left?: (depth: number) => number;
}

/** axesAt returns the unit vectors on the screen along a body's front and back from it at shares s and v. */
function axesAt(at: Grid, s: number, v: number): [Pt, Pt] {
  const unit = ([x0, y0]: Pt, [x1, y1]: Pt): Pt => { const n = Math.hypot(x1 - x0, y1 - y0) || 1; return [(x1 - x0) / n, (y1 - y0) / n]; };
  const cap = (u: number) => clamp(u, 0, 1);
  return [unit(at(cap(s - SHARE), v), at(cap(s + SHARE), v)), unit(at(s, cap(v - 0.1)), at(s, cap(v + 0.1)))];
}

/** blockAt returns the four corners of a block wide by deep px at a point, its front edge first, with its
 * front turned to face along the angle a. */
function blockAt([x, y]: Pt, wide: number, deep: number, a: number): Pt[] {
  const fx = (Math.cos(a) * deep) / 2, fy = (Math.sin(a) * deep) / 2, sx = (-Math.sin(a) * wide) / 2, sy = (Math.cos(a) * wide) / 2;
  return [[x + fx - sx, y + fy - sy], [x + fx + sx, y + fy + sy], [x - fx + sx, y - fy + sy], [x - fx - sx, y - fy - sy]];
}

/** facingAt returns the way a block faces on the screen once its lines have broken as far as w: the way
 * its body faces, turning to face outward. */
function facingAt(at: Grid, s: number, v: number, lean: number, w: number): number {
  const [along, back] = axesAt(at, s, v);
  return turned(Math.atan2(-back[1], -back[0]), outwardOf(s, v, along, back) + lean, turnAt(w));
}

/** drawBlocks draws the small blocks of a body seen from too far off to show its companies, at the strength
 * a. Its lines give way to them as they break. */
export function drawBlocks(d: Drawer, b: Broken, a: number): void {
  const g = d.g, desk = d.phone ? 1 : 0, wide = Math.max(BLOCK_M[0] * d.ppm, LEAST_PX[desk][0]), deep = Math.max(BLOCK_M[1] * d.ppm, LEAST_PX[desk][1]);
  g.save();
  g.lineJoin = 'miter'; g.lineCap = 'butt';
  for (const q of blocksOf(b.p, b.seed)) {
    const v = q.round === undefined ? q.v : lerp(q.v, q.round, b.round), depth = depthIn(q.s, v, b.round), w = brokenAt(b.p.breaks, q.s, depth, b.t, q);
    const show = a * seg(w, 0, 0.25) * (q.round === undefined ? 1 - b.round : 1) * (b.left?.(depth) ?? 1);
    if (show <= 0.02) continue;
    const c = blockAt(b.at(q.s, v), wide, deep, facingAt(b.at, q.s, v, q.lean, w));
    d.trace([c], true); g.strokeStyle = `rgba(${b.ink.edge.join(',')},${0.62 * show})`; g.lineWidth = LINE_PX[desk]; g.stroke();
    d.trace([[c[0], c[1]]]); g.strokeStyle = `rgba(${b.ink.light.join(',')},${show})`; g.lineWidth = LIGHT_PX[desk]; g.stroke();
  }
  g.restore();
}

/** SPLIT is how many blocks one company breaks into from front to back, and SPLIT_ROOM how much of each
 * one's room is ground once they stand apart. */
const SPLIT = 3;
const SPLIT_ROOM = 0.24;

/** splitCells parts a body's companies, up close, into those that still stand in their lines and the blocks
 * the rest have broken into. open is how far its companies have drawn apart, 0 to 1. */
export function splitCells(b: Broken, cells: Cell[], open: number): { whole: Cell[]; blocks: Pt[][] } {
  const whole: Cell[] = [], blocks: Pt[][] = [];
  cells.forEach((c, i) => {
    const [s0, s1, v0, v1] = c, s = (s0 + s1) / 2, r = (k: number) => hash(b.seed * 611 + i * 17 + k * 53) - 0.5;
    const w = brokenAt(b.p.breaks, s, depthIn(s, (v0 + v1) / 2, b.round), b.t, { late: r(9) * 0.14, own: r(12) + 0.5 });
    if (w <= 0) { whole.push(c); return; }
    const [x0, y0] = b.at(s0, (v0 + v1) / 2), [x1, y1] = b.at(s1, (v0 + v1) / 2), [x2, y2] = b.at(s, v0), [x3, y3] = b.at(s, v1);
    const room = Math.hypot(x3 - x2, y3 - y2) / SPLIT, wide = Math.hypot(x1 - x0, y1 - y0), go = turnAt(w), apart = seg(w, 0, 0.4) * open;
    for (let j = 0; j < SPLIT; j++) {
      const v = lerp(v0, v1, (j + 0.5) / SPLIT), [x, y] = b.at(s, v), q: Pt = [x + r(j) * wide * 0.3 * go, y + r(j + 4) * room * 0.3 * go];
      blocks.push(blockAt(q, wide, room * (1 - SPLIT_ROOM * apart), facingAt(b.at, s, v, r(j + 20) * 0.8, w)));
    }
  });
  return { whole, blocks };
}

/** FRONT_IN is how far inside a block's front edge its light line lies, as a share of its depth. */
const FRONT_IN = 0.14;

/** drawFronts draws the light line on the side each block of a body faces. */
export function drawFronts(d: Drawer, blocks: Pt[][], light: string, px: number): void {
  if (!blocks.length) return;
  const g = d.g, inside = (a: Pt, b: Pt): Pt => [lerp(a[0], b[0], FRONT_IN), lerp(a[1], b[1], FRONT_IN)];
  d.trace(blocks.map(([a, b, c, e]) => [inside(a, e), inside(b, c)]));
  g.strokeStyle = light; g.lineWidth = px; g.stroke();
}

/** roughRing returns the outline of a body on the screen, rough where its lines have broken. */
export function roughRing(d: Drawer, b: Broken): Pt[] {
  const [long, short] = ROUGH_STEPS, px = ROUGH_PX[d.phone ? 1 : 0], mid = b.at(0.5, 0.5), spots: Pt[] = [];
  for (let i = 0; i < long; i++) spots.push([i / long, 0]);
  for (let i = 0; i < short; i++) spots.push([1, i / short]);
  for (let i = 0; i < long; i++) spots.push([1 - i / long, 1]);
  for (let i = 0; i < short; i++) spots.push([0, 1 - i / short]);
  return spots.map(([s, v], i): Pt => {
    const q = b.at(s, v), w = brokenAt(b.p.breaks, s, 0, b.t);
    if (w <= 0) return q;
    const give = w * px * roughAt(i / spots.length, b.t, b.seed), far = Math.hypot(mid[0] - q[0], mid[1] - q[1]) || 1;
    return [q[0] + ((mid[0] - q[0]) / far) * give, q[1] + ((mid[1] - q[1]) / far) * give];
  });
}
