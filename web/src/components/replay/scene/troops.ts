// A bar of troops: how a body of horse draws when its piece asks for it. Wedges run along the bar in a
// zigzag, one to several troops from afar and one to each troop up close. This holds its geometry, all
// of it a pure function of its piece and its size on the screen. draw-troops.ts puts it there.

import type { Outline } from './body';
import { clamp, io, seg } from './engine.ts';
import type { PieceAt } from './engine';
import { SLICES } from './ribbon.ts';
import type { View } from './ribbon';
import type { Piece } from './types';

type Pt = [number, number];

/** LEAST_DEEP_PX and LEAST_WIDE_PX are how thin and how narrow a bar may draw, on a desk and on a phone:
 * deep enough for its wedges to read. */
export const LEAST_DEEP_PX: Pt = [15, 12];
export const LEAST_WIDE_PX: Pt = [26, 22];

/** barOf returns a straight body's front and far edge in frame meters, at equal shares of its front from
 * its right end to its left. One too thin to see is thickened at the back, so its front never leaves its
 * place. */
export function barOf(st: PieceAt, v: View, deep = LEAST_DEEP_PX, wide = LEAST_WIDE_PX): Outline {
  const desk = v.phone ? 1 : 0, a = (st.face * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  const at = (along: number, ahead: number): Pt => [st.x + ahead * ca - along * sa, st.y + ahead * sa + along * ca];
  const px = ([x0, y0]: Pt, [x1, y1]: Pt) => { const p = v.P(x0, y0), q = v.P(x1, y1); return Math.hypot(q[0] - p[0], q[1] - p[1]); };
  const front = st.depth / 2, thick = px(at(0, front), at(0, -front)), across = px(at(-st.len / 2, 0), at(st.len / 2, 0));
  const depth = st.depth * Math.max(1, deep[desk] / Math.max(thick, 1e-6)), len = st.len * Math.max(1, wide[desk] / Math.max(across, 1e-6));
  const line = (ahead: number) => Array.from({ length: SLICES + 1 }, (_, k) => at(len * (k / SLICES - 0.5), ahead));
  return { front: line(front), rear: line(front - depth) };
}

/** TROOP_M is how much of a front one troop takes, in meters, which is ours. WEDGE_PX is how wide a wedge
 * draws while a body is too small on the screen to give each troop one, on a desk and on a phone. */
const TROOP_M = 16;
const WEDGE_PX: Pt = [13, 11];
/** COMING is the share of a wedge's room that must open before the next wedge starts to come in. */
const COMING = 0.5;

/** wedgesIn returns how many wedges a bar px wide shows, at least two and at most one to a troop. It is
 * a whole number most of the time, and passes smoothly from one to the next. */
export function wedgesIn(p: Pick<Piece, 'keys'>, px: number, phone: boolean): number {
  const troops = Math.round(Math.max(...p.keys.map((k) => k.len)) / TROOP_M);
  const n = clamp(px / WEDGE_PX[phone ? 1 : 0], 2, Math.max(2, troops));
  return Math.floor(n) + io(seg(n % 1, COMING, 1));
}

/** GAP is how much of a wedge's room is left open between its foot and the next one's. */
const GAP = 0.2;

/** wedgesOf returns n wedges, each its foot, its point, and its other foot, as shares along the front,
 * 0 to 1, and from the far edge, 0, to the front, 1. The points lie at the front, so they show the way
 * the body rides. The last wedge of a broken count stands partly past the end, for the bar to cut. */
export function wedgesOf(n: number): Pt[][] {
  return Array.from({ length: Math.ceil(n - 1e-6) }, (_, i): Pt[] => [[(i + GAP / 2) / n, 0], [(i + 0.5) / n, 1], [(i + 1 - GAP / 2) / n, 0]]);
}
