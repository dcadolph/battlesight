// Body geometry shared by the curated stage, the compiled stage, and the era kits: a body's
// outline in frame meters as Gettysburg draws it, its front, and the fixed mark a body too small
// to read draws as. Ported from the two Gettysburg studies.

import { hash, lerp } from './engine.ts';
import { frayReach } from './rout.ts';
import type { PieceAt } from './engine.ts';
import type { Drawer } from './draw';
import type { Chapter, Piece, PieceState } from './types.ts';

type Pt = [number, number];
/** Placer is the part of a Drawer that places a mark: the projection and its scale. */
type Placer = Pick<Drawer, 'P' | 'ppm'>;

/** A body's outline as front and rear lines in frame meters. */
export interface Outline {
  front: Pt[];
  rear: Pt[];
}

/** biteAt returns how deep in meters salvos have bitten into a body's front at share u. */
export function biteAt(ch: Chapter, p: Piece, st: PieceAt, t: number, u: number): number {
  let bite = 0;
  for (const e of ch.effects ?? []) {
    if (e.kind !== 'salvo' || e.piece !== p.id) continue;
    const age = t - (e.t + 130);
    if (age < 0 || age > 730) continue;
    const open = age < 130 ? age / 130 : 1 - (age - 130) / 600, d = Math.abs(u - (e.u - 0.5));
    if (d < 0.09) bite = Math.max(bite, open * 0.75 * st.depth * (1 - d / 0.09));
  }
  return bite;
}

/** bodyPoints returns a body's outline: frayed at the rear as it wavers, up to frayReach, bitten at
 * the front by salvos, between shares u0 and u1 of its line. back moves the front and rear
 * backward. */
export function bodyPoints(ch: Chapter, p: Piece, st: PieceAt, t: number, k: number, u0 = -0.5, u1 = 0.5, back?: (u: number) => [number, number]): Outline {
  const N = 28, front: Pt[] = [], rear: Pt[] = [], a = (st.face * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  for (let i = 0; i <= N; i++) {
    const u = lerp(u0, u1, i / N), bite = biteAt(ch, p, st, t, u);
    const fray = frayReach(st) * hash(i * 7 + k * 31) * (i % 2 ? 1 : 0.35);
    const [bf, br] = back ? back(u) : [0, 0];
    const lat = u * st.len, f = st.depth / 2 - bite - bf, r = -st.depth / 2 + fray - br;
    front.push([st.x + f * ca - lat * sa, st.y + f * sa + lat * ca]);
    rear.push([st.x + r * ca - lat * sa, st.y + r * sa + lat * ca]);
  }
  return { front, rear };
}

/** frontPoint returns a point on a body's front at share u, out meters ahead of it. */
export function frontPoint(st: PieceAt, u: number, out: number): Pt {
  const a = (st.face * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a), f = st.depth / 2 + out;
  return [st.x + f * ca - u * st.len * sa, st.y + f * sa + u * st.len * ca];
}

/** firingAt returns where along its front a fighting line's nth puff of smoke rises, for h from 0 to
 * 1. A line that fires from part of its front keeps its smoke to that part. */
export function firingAt(s: PieceState, h: number): number {
  const [a, b] = s.firing ?? [-0.5, 0.5];
  return (a + b) / 2 + (h - 0.5) * 0.9 * (b - a);
}

/** firesBack reports whether a fighting body's nth puff leaves its rear: every other one does when it
 * fires both ways. */
export function firesBack(s: PieceState, n: number): boolean {
  return !!s.both && n % 2 === 1;
}

/** firingGap returns the time between a fighting line's puffs, longer as less of its front fires. */
export function firingGap(s: PieceState, gap: number): number {
  const [a, b] = s.firing ?? [-0.5, 0.5];
  return Math.round(gap / (b - a));
}

/** faceVector returns the unit screen vector a piece faces along. */
export function faceVector(d: Placer, st: PieceAt, at: Pt): Pt {
  const a = (st.face * Math.PI) / 180, step = 20 / Math.max(d.ppm, 1e-9);
  const q = d.P(st.x + Math.cos(a) * step, st.y + Math.sin(a) * step);
  const dx = q[0] - at[0], dy = q[1] - at[1], n = Math.hypot(dx, dy) || 1;
  return [dx / n, dy / n];
}

/** markRing returns a fixed mark's outline on screen, front edge first, facing as the piece does. */
export function markRing(d: Placer, st: PieceAt, at: Pt, w: number, dep: number): Pt[] {
  const [fx, fy] = faceVector(d, st, at), lx = -fy, ly = fx;
  const hw = w / 2, hd = dep / 2;
  // Front left, front right, rear right, rear left.
  return [
    [at[0] + fx * hd + lx * hw, at[1] + fy * hd + ly * hw],
    [at[0] + fx * hd - lx * hw, at[1] + fy * hd - ly * hw],
    [at[0] - fx * hd - lx * hw, at[1] - fy * hd - ly * hw],
    [at[0] - fx * hd + lx * hw, at[1] - fy * hd + ly * hw],
  ];
}

/** bodyRing returns a piece's outline at its class frontage, front edge first. */
export function bodyRing(d: Drawer, st: PieceAt): Pt[] {
  const a = (st.face * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a), hl = st.len / 2, hd = st.depth / 2;
  const at = (fwd: number, lat: number) => d.P(st.x + fwd * ca - lat * sa, st.y + fwd * sa + lat * ca);
  return [at(hd, hl), at(hd, -hl), at(-hd, -hl), at(-hd, hl)];
}
