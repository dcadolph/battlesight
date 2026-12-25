// A ring: the shape the bodies of two sides take once one has closed round the other. One body stands in
// the middle as an oval, and the rest bend round it as arcs, each still its own body. This holds the
// geometry, all of it a pure function of scene time. draw-ring.ts draws the middle, and the arcs draw as
// the bodies they are.

import type { Outline } from './body';
import { clamp, io, lerp, placeAt, seg } from './engine.ts';
import type { Frame } from './engine';
import { SLICES } from './ribbon.ts';
import type { View } from './ribbon';
import type { Piece, Ring } from './types';

type Pt = [number, number];

/** SEAM_PX is the ground that shows between one arc and the next, and GAP_PX between the arcs and the
 * middle. EDGE_ROOM_PX is what the dark edges on both sides of a gap take from it. */
export const SEAM_PX = 3;
export const GAP_PX = 2;
const EDGE_ROOM_PX = 2;
/** OPEN_PX is how much wider a seam stands while men run through it, and OPEN_MS how long it takes to open
 * and to close. */
export const OPEN_PX = 5;
const OPEN_MS = 700;
/** LEAST_PX is how thin an arc may draw, on a desk and on a phone. */
const LEAST_PX: Pt = [9, 7];

/** RingAt is a ring at one time. */
export interface RingAt {
  /** x and y are its middle in frame meters, and ca and sa the unit vector its height runs along. */
  x: number;
  y: number;
  ca: number;
  sa: number;
  /** rx and ry are half its middle's width and height, in meters. */
  rx: number;
  ry: number;
  /** deep is how deep the bodies round the middle stand, in meters. */
  deep: number;
  /** come is how far its bodies have bent into it, 0 to 1, and thin how far its middle has thinned. */
  come: number;
  thin: number;
}

/** ringAt returns a ring at t, or undefined before its bodies start to bend into it. */
export function ringAt(f: Frame, r: Ring | undefined, pieces: Piece[], t: number): RingAt | undefined {
  if (!r || t <= r.come[0]) return undefined;
  const at = placeAt(f, r.keys, t), a = (at.face * Math.PI) / 180, thins = r.middle.thins;
  return { x: at.x, y: at.y, ca: Math.cos(a), sa: Math.sin(a), rx: at.len / 2, ry: at.depth / 2, deep: deepOf(r, pieces), come: io(seg(t, ...r.come)), thin: thins ? seg(t, ...thins) : 0 };
}

/** onRing returns the frame point across and up from a ring's middle, in meters. */
export function onRing(r: RingAt, across: number, up: number): Pt {
  return [r.x + across * r.sa + up * r.ca, r.y - across * r.ca + up * r.sa];
}

/** blend returns an outline part of the way to another, point by point. */
function blend(a: Outline, b: Outline, u: number): Outline {
  const mix = (p: Pt[], q: Pt[]) => p.map(([x, y], i): Pt => [lerp(x, q[i][0], u), lerp(y, q[i][1], u)]);
  return { front: mix(a.front, b.front), rear: mix(a.rear, b.rear) };
}

/** along returns the point at share s of a line of equal stretches. */
function along(pts: Pt[], s: number): Pt {
  const n = pts.length - 1, k = clamp(Math.floor(s * n), 0, n - 1), u = s * n - k;
  return [lerp(pts[k][0], pts[k + 1][0], u), lerp(pts[k][1], pts[k + 1][1], u)];
}

/** sharesAt returns how far along the middle's front each of its steps stands, 0 to 1. A straight body
 * steps evenly, and an oval closer together toward its ends, so its ends stay round. */
export function sharesAt(come: number): number[] {
  return Array.from({ length: SLICES + 1 }, (_, k) => lerp(k / SLICES, (1 - Math.cos((Math.PI * k) / SLICES)) / 2, come));
}

/** stepAt returns the share of the steps at which the middle's front has come share q of its way. */
export function stepAt(shares: number[], q: number): number {
  let k = 0;
  while (k < SLICES - 1 && shares[k + 1] < q) k++;
  return (k + clamp((q - shares[k]) / (shares[k + 1] - shares[k]), 0, 1)) / SLICES;
}

/** middleOutline returns the front and far edge of the body in a ring's middle: its own outline, bent into
 * the ring's oval. Its front takes the half of the oval it faces. */
export function middleOutline(own: Outline, r: RingAt): Outline {
  const w = sharesAt(r.come), last = SLICES, wide = (own.front[last][0] - own.front[0][0]) * r.sa - (own.front[last][1] - own.front[0][1]) * r.ca;
  // Its right end stands on the ring's left when it faces down the ring's height.
  const side = wide >= 0 ? 1 : -1;
  const oval = (up: number) => w.map((q): Pt => { const x = 2 * q - 1; return onRing(r, side * x * r.rx, up * side * Math.sqrt(1 - x * x) * r.ry); });
  const straight = { front: w.map((q) => along(own.front, q)), rear: w.map((q) => along(own.rear, q)) };
  return blend(straight, { front: oval(-1), rear: oval(1) }, r.come);
}

/** ARC_STEPS is how many short steps an arc is measured in. */
const ARC_STEPS = 144;

/** arcOutline returns the front and far edge of a body that stands on a ring from one angle to another, in
 * degrees counterclockwise from the ring's right end. It faces the middle, so its front is the inner edge
 * and its right end lies at the larger angle. seams are how wide the seams at its right and its left end
 * stand, and they, gap and deep are in meters. */
export function arcOutline(r: RingAt, from: number, to: number, seams: Pt, gap: number, deep: number): Outline {
  const spots = Array.from({ length: ARC_STEPS + 1 }, (_, i) => {
    const a = (lerp(to, from, i / ARC_STEPS) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), nx = c / r.rx, ny = s / r.ry, n = Math.hypot(nx, ny);
    return { x: r.rx * c + (gap * nx) / n, y: r.ry * s + (gap * ny) / n, nx: nx / n, ny: ny / n };
  });
  const run = [0];
  for (let i = 1; i <= ARC_STEPS; i++) run.push(run[i - 1] + Math.hypot(spots[i].x - spots[i - 1].x, spots[i].y - spots[i - 1].y));
  const long = run[ARC_STEPS], [right, left] = seams.map((s) => Math.min(s / 2, long / 3)), front: Pt[] = [], rear: Pt[] = [];
  for (let k = 0, i = 0; k <= SLICES; k++) {
    const m = lerp(right, long - left, k / SLICES);
    while (i < ARC_STEPS - 1 && run[i + 1] < m) i++;
    const u = clamp((m - run[i]) / (run[i + 1] - run[i]), 0, 1), a = spots[i], b = spots[i + 1], g = (j: 'x' | 'y' | 'nx' | 'ny') => lerp(a[j], b[j], u);
    front.push(onRing(r, g('x'), g('y')));
    rear.push(onRing(r, g('x') + g('nx') * deep, g('y') + g('ny') * deep));
  }
  return { front, rear };
}

/** facingOf returns the side a body in a ring turns to the middle: the side its last key faces. */
function facingOf(p: Piece) {
  return p.keys[p.keys.length - 1].faces ?? 'front';
}

/** isTurned reports whether a body stands in a ring along its long side, so what ran across it runs front
 * to back. */
export function isTurned(p: Piece): boolean {
  return facingOf(p) !== 'front';
}

/** turnedOutline returns a body's outline read from the side it faces: that side as its front, and the
 * side across from it as its far edge. */
export function turnedOutline(p: Piece, o: Outline): Outline {
  const face = facingOf(p), last = SLICES;
  if (face === 'front') return o;
  const line = (k: number, flip: boolean) => Array.from({ length: SLICES + 1 }, (_, i): Pt => { const u = flip ? 1 - i / SLICES : i / SLICES; return [lerp(o.front[k][0], o.rear[k][0], u), lerp(o.front[k][1], o.rear[k][1], u)]; });
  return face === 'right' ? { front: line(0, true), rear: line(last, true) } : { front: line(last, false), rear: line(0, false) };
}

/** deepOf returns how deep the bodies of a ring stand in it, in meters, all alike so its outer edge runs
 * on from one to the next: the mean of how deep each last stood on its own, back from the side it faces. */
export function deepOf(ring: Ring, pieces: Piece[]): number {
  const deep = ring.arcs.flatMap((a) => pieces.filter((p) => p.id === a.piece)).map((p) => { const k = p.keys[p.keys.length - 1]; return isTurned(p) ? k.len : k.depth; });
  return deep.reduce((a, b) => a + b, 0) / Math.max(1, deep.length);
}

/** openAt returns how far seam i of a ring stands open for its leak at t, 0 to 1. */
export function openAt(ring: Ring, i: number, t: number): number {
  const l = ring.leaks?.find((q) => q.seam === i);
  return l ? Math.min(seg(t, l.from - OPEN_MS, l.from), 1 - seg(t, l.from + l.ms, l.from + l.ms + OPEN_MS)) : 0;
}

/** seated returns the outline of a body of a ring at t: its own, bent into its arc. */
function seated(p: Piece, own: Outline, ring: Ring, r: RingAt, v: View, t: number): Outline {
  const i = ring.arcs.findIndex((a) => a.piece === p.id), next = (i + 1) % ring.arcs.length, from = ring.arcs[i].from, to = ring.arcs[next].from + (next ? 0 : 360);
  const m = (px: number) => px / v.ppm, seam = (k: number) => m(SEAM_PX + EDGE_ROOM_PX + OPEN_PX * openAt(ring, k, t)), deep = Math.max(r.deep, m(LEAST_PX[v.phone ? 1 : 0]));
  return blend(turnedOutline(p, own), arcOutline(r, from, to, [seam(next), seam(i)], m(GAP_PX + EDGE_ROOM_PX), deep), r.come);
}

/** Seat is a body's place in a ring. */
export interface Seat {
  body: Outline;
  /** middle reports that it is the body the others stand round. */
  middle: boolean;
  /** turned reports that it stands along its long side. */
  turned: boolean;
}

/** seatOf returns the place of a body in a ring at t, or undefined when the ring does not hold it. */
export function seatOf(p: Piece, own: Outline, ring: Ring, r: RingAt, v: View, t: number): Seat | undefined {
  if (ring.middle.piece === p.id) return { body: middleOutline(own, r), middle: true, turned: false };
  return ring.arcs.some((a) => a.piece === p.id) ? { body: seated(p, own, ring, r, v, t), middle: false, turned: isTurned(p) } : undefined;
}

/** faceOf returns the way a body faces, in degrees, from the middle of its far edge to the middle of its
 * front. */
export function faceOf(o: Outline): number {
  const m = SLICES / 2;
  return (Math.atan2(o.front[m][1] - o.rear[m][1], o.front[m][0] - o.rear[m][0]) * 180) / Math.PI;
}

/** SOFT is how wide the band is over which a thinning middle fades, as a share of the way from its edge to
 * its middle. */
const SOFT = 0.45;

/** leftAt returns how strongly the middle still shows at a depth inside it, 0 at its edge to 1 in its
 * middle, once it has thinned as far as thin. It goes from the edge inward. */
export function leftAt(thin: number, depth: number): number {
  return 1 - clamp((thin * (1 + SOFT) - depth) / SOFT, 0, 1);
}
