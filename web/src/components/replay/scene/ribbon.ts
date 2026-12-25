// A ribbon: a body that fights shoulder to shoulder and whose front bends. This holds its geometry,
// all of it a pure function of scene time: its front through seven points, its far edge behind that,
// the side it faces, and the companies it stands in. draw-ribbon.ts puts it on the screen, and
// validate_ribbon.go draws the same curve to check that no two enemy fronts cross.

import type { Outline } from './body';
import type { Drawer } from './draw';
import { clamp, io, legAt, lerp, placeAt, seg, toLatLon } from './engine.ts';
import type { Frame, PieceAt } from './engine';
import type { Chapter, Key, Piece, RibbonFace, RibbonGrain } from './types';

type Pt = [number, number];

/** RIBBON_POINTS is how many points a ribbon's front is given by, and as many depths. */
export const RIBBON_POINTS = 7;

/** SPAN_STEPS is how many steps the curve takes from one point to the next, and STEPS from one end of
 * the front to the other. */
const SPAN_STEPS = 8;
const STEPS = (RIBBON_POINTS - 1) * SPAN_STEPS;

/** TURN_MS is how long the light line takes to go from one side of a body to another. It ends at the
 * key that gives the new side, before the body steps off. */
export const TURN_MS = 1500;

/** RibbonAt is a ribbon at one time. Along runs in meters from the body's place toward its left as it
 * faces, and ahead the way it faces. */
export interface RibbonAt {
  /** x, y, ca and sa are the body's place in frame meters and the unit vector it faces along. */
  x: number;
  y: number;
  ca: number;
  sa: number;
  /** along, ahead and deep hold the curve's steps: how far along and ahead the front is, and how far
   * back from it the far edge. */
  along: number[];
  ahead: number[];
  deep: number[];
  /** faces is how strongly the light line shows on each side, 0 to 1. */
  faces: Record<RibbonFace, number>;
  /** gap is the ground open between its companies side by side, as a share of a company and its room. */
  gap: number;
}

/** ROOM is the ground between a body's companies side by side for each grain, as a share of a company and
 * its room, where a key gives no gap. */
const ROOM: Record<RibbonGrain, number> = { files: 0.3, companies: 0.13, parts: 0 };

/** gapOf returns how open a ribbon's companies stand at a key. */
const gapOf = (p: Pick<Piece, 'grain'>, k: Key): number => k.gap ?? ROOM[p.grain ?? 'files'];

/** slopesOf returns the curve's slope at each point: the slope there of the parabola through it and
 * its neighbors, and at an end the slope that leaves the end straight. */
function slopesOf(xs: number[], ys: number[]): number[] {
  const n = xs.length - 1, rise = (i: number) => (ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]);
  const mid = xs.map((_, i) => {
    if (i === 0 || i === n) return 0;
    const a = xs[i] - xs[i - 1], b = xs[i + 1] - xs[i];
    return (b * rise(i - 1) + a * rise(i)) / (a + b);
  });
  mid[0] = (3 * rise(0) - mid[1]) / 2;
  mid[n] = (3 * rise(n - 1) - mid[n - 1]) / 2;
  return mid;
}

/** curveOf returns the smooth curve through the points at each of its steps. */
export function curveOf(xs: number[], ys: number[]): number[] {
  const m = slopesOf(xs, ys), out: number[] = [];
  for (let k = 0; k <= STEPS; k++) {
    const i = Math.min(xs.length - 2, Math.floor(k / SPAN_STEPS)), u = k / SPAN_STEPS - i, h = xs[i + 1] - xs[i], u2 = u * u, u3 = u2 * u;
    out.push(ys[i] * (2 * u3 - 3 * u2 + 1) + m[i] * h * (u3 - 2 * u2 + u) + ys[i + 1] * (3 * u2 - 2 * u3) + m[i + 1] * h * (u3 - u2));
  }
  return out;
}

/** facesAt returns how strongly the light line shows on each side of a ribbon at t. It goes out on the
 * old side as it comes up on the new. */
export function facesAt(keys: Key[], t: number): Record<RibbonFace, number> {
  const out: Record<RibbonFace, number> = { front: 0, left: 0, right: 0 };
  let was: RibbonFace = keys[0].faces ?? 'front', u = 1, now = was;
  for (const k of keys) {
    const next = k.faces ?? 'front';
    if (next === now || t < k.t - TURN_MS) continue;
    was = now;
    now = next;
    u = seg(t, k.t - TURN_MS, k.t);
  }
  if (now === was) return { ...out, [now]: 1 };
  return { ...out, [was]: 1 - io(seg(u, 0, 0.6)), [now]: io(seg(u, 0.4, 1)) };
}

/** ribbonAt returns a ribbon at t. Its points and depths ease between keys as its place does. */
export function ribbonAt(f: Frame, p: Pick<Piece, 'keys' | 'grain'>, t: number): RibbonAt {
  const at = placeAt(f, p.keys, t), r = (at.face * Math.PI) / 180, { a, b, u } = legAt(p.keys, t);
  const mix = (g: (k: Key) => number[]): number[] => g(a).map((v, i) => lerp(v, g(b)[i], u));
  const xs = mix((k) => k.front!.map((q) => q[0])), ys = mix((k) => k.front!.map((q) => q[1])), zs = mix((k) => k.depths!);
  return {
    x: at.x, y: at.y, ca: Math.cos(r), sa: Math.sin(r),
    along: Array.from({ length: STEPS + 1 }, (_, k) => {
      const i = Math.min(xs.length - 2, Math.floor(k / SPAN_STEPS));
      return lerp(xs[i], xs[i + 1], k / SPAN_STEPS - i);
    }),
    ahead: curveOf(xs, ys), deep: curveOf(xs, zs), faces: facesAt(p.keys, t), gap: lerp(gapOf(p, a), gapOf(p, b), u),
  };
}

/** SLICES is how many equal stretches a ribbon's front is drawn in. */
export const SLICES = 72;

/** View is what a ribbon's size on the screen is read from. */
export type View = Pick<Drawer, 'P' | 'ppm' | 'phone'>;

/** LEAST_PX is how thin a ribbon of each grain may draw at its ends and where it is deepest, on a desk
 * and on a phone. A body of companies stays thinner than one of files at every size, so the two never
 * look the same. LEAST_WIDE_PX is how narrow one may draw. */
const LEAST_PX: Record<RibbonGrain, [Pt, Pt]> = {
  files: [[18, 18], [13.5, 13.5]],
  companies: [[9, 12.5], [7, 9.5]],
  parts: [[9, 9], [7, 7]],
};
const LEAST_WIDE_PX: Pt = [9, 7];
/** STEEP is the most a thin body deepens straight back, as a multiple of its least size, where its front
 * runs steeply. */
const STEEP = 2.2;

/** outlineOf returns a ribbon's front and far edge in frame meters, at equal shares of its front from its
 * right end to its left. Its far edge stands straight back from its front, since all its men face one
 * way, so it bends as the front does. A body too thin to see is thickened at the back, so its front never
 * leaves its place. */
export function outlineOf(p: Pick<Piece, 'grain'>, r: RibbonAt, v: View): Outline {
  const desk = v.phone ? 1 : 0, mid = (r.along[0] + r.along[STEPS]) / 2, wide = (r.along[STEPS] - r.along[0]) * v.ppm;
  const spread = Math.max(1, LEAST_WIDE_PX[desk] / Math.max(wide, 1e-6)), most = Math.max(...r.deep), least = Math.min(...r.deep), ends = LEAST_PX[p.grain ?? 'files'][desk];
  const at = (x: number, y: number): Pt => [r.x + y * r.ca - x * r.sa, r.y + y * r.sa + x * r.ca];
  const xs: number[] = [], ys: number[] = [], zs: number[] = [];
  for (let k = 0, i = 0; k <= SLICES; k++) {
    const x = lerp(r.along[0], r.along[STEPS], k / SLICES);
    while (i < STEPS - 1 && r.along[i + 1] < x) i++;
    const u = clamp((x - r.along[i]) / (r.along[i + 1] - r.along[i]), 0, 1);
    xs.push(mid + (x - mid) * spread); ys.push(lerp(r.ahead[i], r.ahead[i + 1], u)); zs.push(lerp(r.deep[i], r.deep[i + 1], u));
  }
  const front = xs.map((x, k) => at(x, ys[k])), seen = front.map((q) => v.P(q[0], q[1]));
  const rear = xs.map((x, k): Pt => {
    const back = v.P(...at(x, ys[k] - zs[k])), a = seen[Math.max(0, k - 1)], b = seen[Math.min(SLICES, k + 1)];
    const tx = b[0] - a[0], ty = b[1] - a[1], bx = back[0] - seen[k][0], by = back[1] - seen[k][1];
    const thick = Math.abs(bx * ty - by * tx) / (Math.hypot(tx, ty) || 1), want = lerp(ends[0], ends[1], most > least ? (zs[k] - least) / (most - least) : 1);
    const deep = thick < want ? Math.min((zs[k] * want) / Math.max(thick, 1e-6), Math.max(zs[k], (STEEP * want) / v.ppm)) : zs[k];
    return at(x, ys[k] - deep);
  });
  return { front, rear };
}

/** middleOf returns a ribbon's piece as the rest of the stage reads it: in the middle of the body its
 * outline makes, and as long and as deep as that is, since its own place may be far from its front. */
export function middleOf(f: Frame, o: Outline, st: PieceAt): PieceAt {
  const m = SLICES / 2, last = SLICES, x = (o.front[m][0] + o.rear[m][0]) / 2, y = (o.front[m][1] + o.rear[m][1]) / 2, [lat, lon] = toLatLon(f, x, y);
  const r = (st.face * Math.PI) / 180, across = (o.front[last][1] - o.front[0][1]) * Math.cos(r) - (o.front[last][0] - o.front[0][0]) * Math.sin(r);
  return { ...st, x, y, lat, lon, len: across, depth: Math.hypot(o.front[m][0] - o.rear[m][0], o.front[m][1] - o.rear[m][1]) };
}

/** COMPANY_WIDE is how wide a company in two tones is, as a share of the body's greatest depth, and
 * COMPANIES the fewest and most a body stands in. */
const COMPANY_WIDE = 0.91;
const COMPANIES: Pt = [4, 40];

/** RANKS is how many lines of companies a close body stands in, one behind the other. */
export const RANKS = 3;
/** FILE_WIDE is how wide a close body's company and the slit beside it are, as a share of the body's
 * depth, so each company is four to five times as deep as it is wide. FILES are the fewest and most. */
const FILE_WIDE = 0.0885;
const FILES: Pt = [8, 160];

/** companiesOf returns how many companies stand along a ribbon's front. It is read from the key where
 * they stand longest for the body's depth, so it never changes while the body opens out, bends or narrows.
 * A body with room between its companies counts the companies and not the room, so it keeps its number as
 * it closes up. A close body's is a multiple of eight, so its grain can thin by halves. */
export function companiesOf(p: Pick<Piece, 'keys' | 'grain' | 'companies'>): number {
  if (p.companies) return p.companies;
  const own = (k: Key) => (k.len * (1 - gapOf(p, k))) / (1 - ROOM[p.grain ?? 'files']);
  const k = p.keys.reduce((a, b) => (own(b) * a.depth > own(a) * b.depth ? b : a)), len = own(k), { depth } = k;
  if (p.grain === 'companies') return clamp(2 * Math.round(len / (COMPANY_WIDE * depth) / 2), ...COMPANIES);
  if (p.grain === 'parts') return 1;
  return clamp(8 * Math.round(len / (FILE_WIDE * depth) / 8), ...FILES);
}

/** keepCompanies gives each ribbon the most companies it stands in over all the chapters, so a body that is
 * narrower in the next one does not lose any at the cut. */
export function keepCompanies(chapters: Pick<Chapter, 'pieces'>[]): void {
  const ribbons = chapters.flatMap((c) => c.pieces.filter((p) => p.kind === 'ribbon')), most = new Map<string, number>();
  for (const p of ribbons) most.set(p.id, Math.max(most.get(p.id) ?? 0, companiesOf(p)));
  for (const p of ribbons) p.companies = most.get(p.id);
}

/** STIR_MS is how long the tremble of a fight takes to come up or die down. */
const STIR_MS = 500;

/** stirAt returns how much a ribbon's front trembles in a fight at t, 0 to 1. */
export function stirAt(p: Pick<Piece, 'states'>, t: number): number {
  let w = 0;
  for (const s of p.states ?? []) if (s.kind === 'fight') w = Math.max(w, seg(t, s.from, s.from + STIR_MS) * (1 - seg(t, s.to - STIR_MS, s.to)));
  return w;
}

/** trembleAt returns how far the faced side has given at share s of it, 0 to 1, in two slow waves. It
 * only ever gives back from its line, so it never reaches past it into the enemy's. */
export function trembleAt(s: number, t: number, seed: number): number {
  const a = Math.sin(2 * Math.PI * (s * 5 + t / 1900) + seed), b = Math.sin(2 * Math.PI * (s * 9 - t / 1300) + seed * 2);
  return 0.5 + 0.3 * a + 0.2 * b;
}

/** edgesAt returns how strongly each company's own edge draws once open of its room is there, and the edge
 * around the whole body. The companies' edges come in as they part, and the body's own goes once they are
 * full, so the bricks never turn dark in one frame as the camera passes. */
export function edgesAt(open: number): Pt {
  return [seg(open, 0, 0.5), 1 - seg(open, 0.5, 1)];
}
