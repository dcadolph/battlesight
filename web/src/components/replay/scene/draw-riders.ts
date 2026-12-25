// Draws loose riders: small pointed marks in their side's color with a light edge, over a soft pale patch
// of ground that shows they are one body. riders.ts holds where each is. Nothing here depends on an
// earlier frame.

import { inView } from './behind';
import type { Outline } from './body';
import type { Drawer } from './draw';
import { noPaint } from './draw-kit';
import type { RibbonLook } from './draw-ribbon';
import { clamp, io, lerp, seg } from './engine';
import { SLICES, stirAt } from './ribbon';
import { RIDERS, ridersAt } from './riders';
import type { Piece } from './types';

type Pt = [number, number];

/** LONG_PX and WIDE_PX are how long and how wide a rider's mark is, on a desk and on a phone, NEAR_GROW how
 * much larger it is up close, and RIM_PX how wide its light edge is. Where they crowd, a mark takes no more
 * than 1 in ROOM of its share of the ground, down to LEAST of its size. */
const LONG_PX: Pt = [10.5, 8.4];
const WIDE_PX: Pt = [8, 6.4];
const NEAR_GROW = 1.2;
const ROOM = 2;
const LEAST = 0.72;
const RIM_PX: Pt = [1.15, 1];
/** PATCH_ALPHA is how strongly the patch covers the ground at its middle, PATCH_LAYERS how many layers it
 * fades out over, PATCH_CORE how much of the body the last covers, and PATCH_PX how far the first reaches
 * past the body. PATCH_POINTS is how many points each has, and SQUARE how square its corners are. */
const PATCH_ALPHA = 0.21;
const PATCH_LAYERS = 14;
const PATCH_CORE = 0.45;
const PATCH_PX = 13;
const PATCH_POINTS = 48;
const SQUARE = 0.55;

/** Spot returns the screen point s of the way along a body's front, 0 at its right end, and v of the way
 * back from it. Both may run past the body. */
type Spot = (s: number, v: number) => Pt;

/** spotOf returns a straight body's screen points. */
export function spotOf(d: Drawer, body: Outline): Spot {
  const [r, l, b] = [body.front[0], body.front[SLICES], body.rear[0]];
  return (s, v) => d.P(r[0] + (l[0] - r[0]) * s + (b[0] - r[0]) * v, r[1] + (l[1] - r[1]) * s + (b[1] - r[1]) * v);
}

/** drawPatch lays a soft patch of color over the ground a body covers, len by deep px, and past px beyond it,
 * strongest at its middle. */
export function drawPatch(d: Drawer, at: Spot, len: number, deep: number, color: number[], alpha: number, past = PATCH_PX): void {
  const g = d.g, bend = (x: number) => Math.sign(x) * Math.abs(x) ** SQUARE;
  g.fillStyle = `rgb(${color.join(',')})`; g.globalAlpha = 1 - (1 - alpha) ** (1 / PATCH_LAYERS);
  for (let i = 0; i < PATCH_LAYERS; i++) {
    const u = i / (PATCH_LAYERS - 1), sx = lerp(1 + (2 * past) / len, PATCH_CORE + 0.15, u), sy = lerp(1 + (2 * past) / deep, PATCH_CORE, u);
    d.trace([Array.from({ length: PATCH_POINTS }, (_, k) => { const a = (2 * Math.PI * k) / PATCH_POINTS; return at(0.5 + (bend(Math.cos(a)) * sx) / 2, 0.5 + (bend(Math.sin(a)) * sy) / 2); })], true);
    g.fill();
  }
}

/** drawRiders draws one body of loose riders at scene time t, its marks' edges lit by lit, 0 to 1. The
 * caller notes its outline for the labels first. */
export function drawRiders(d: Drawer, p: Piece, body: Outline, look: RibbonLook, t: number, lit: number): void {
  if (noPaint.has(d.g)) return;
  const g = d.g, { ink } = look, desk = d.phone ? 1 : 0, at = spotOf(d, body), px = (a: Pt, b: Pt) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [r, l, b] = [body.front[0], body.front[SLICES], body.rear[0]], len = px(r, l), deep = px(r, b);
  const o = at(0.5, 0.5), left = at(1, 0.5), front = at(0.5, 0);
  if (![o, left, front, at(0, 0.5), at(0.5, 1)].every((q) => inView(q, d.H))) return;
  g.save();
  g.lineJoin = 'round';
  drawPatch(d, at, 2 * px(o, left), 2 * px(o, front), ink.light.map((c, i) => (c + ink.second[i]) / 2), look.alpha * PATCH_ALPHA);
  // The screen's way for a meter along the body's front and for one ahead of it.
  const toLeft: Pt = [((left[0] - o[0]) * 2) / len, ((left[1] - o[1]) * 2) / len], toFront: Pt = [((front[0] - o[0]) * 2) / deep, ((front[1] - o[1]) * 2) / deep];
  const room = Math.sqrt((4 * px(o, left) * px(o, front)) / (RIDERS[desk] * ROOM * LONG_PX[desk] * WIDE_PX[desk]));
  const grow = clamp(room, LEAST, 1) * lerp(1, NEAR_GROW, io(seg(d.ppm, 0.4, 1))), long = LONG_PX[desk] * grow, half = (WIDE_PX[desk] * grow) / 2;
  const marks = ridersAt(RIDERS[desk], look.seed, t, { len, deep, ppm: d.ppm }, stirAt(p, t)).map((q) => {
    const [x, y] = at(0.5 + q.along / len, 0.5 - q.ahead / deep), wx = q.way[0] * toLeft[0] + q.way[1] * toFront[0], wy = q.way[0] * toLeft[1] + q.way[1] * toFront[1], n = Math.hypot(wx, wy) || 1, c = wx / n, s = wy / n;
    return { y, ring: [[x + c * long * 0.6, y + s * long * 0.6], [x - c * long * 0.4 - s * half, y - s * long * 0.4 + c * half], [x - c * long * 0.4 + s * half, y - s * long * 0.4 - c * half]] as Pt[] };
  }).sort((a, c) => a.y - c.y);
  g.globalAlpha = look.alpha; g.fillStyle = `rgb(${ink.fill.join(',')})`; g.strokeStyle = `rgb(${ink.light.join(',')})`; g.lineWidth = RIM_PX[desk];
  for (const m of marks) { d.trace([m.ring], true); g.fill(); g.stroke(); }
  g.restore();
  d.glow(marks.map((m) => m.ring), look.alpha * lit);
}
