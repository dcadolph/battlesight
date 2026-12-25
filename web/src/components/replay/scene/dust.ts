// Dust: pale patches that rise along a line behind one side and drift slowly on the wind. This holds where
// each patch is and how thick the dust lies over the screen, all of it a pure function of scene time.
// draw-dust.ts paints it.

import { hash, io, lerp, seg } from './engine.ts';

type Pt = [number, number];

/** OPEN_ALPHA and BODY_ALPHA are the most that dust ever covers of open ground and of a body. */
export const OPEN_ALPHA = 0.25;
export const BODY_ALPHA = 0.1;

/** DustRun is one stretch of dust: the line it rises along and how far it drifts, in frame meters, when it
 * starts, how long it lasts, and when the chapter ends. */
export interface DustRun {
  line: Pt[];
  drift: Pt;
  from: number;
  ms: number;
  end: number;
}

/** Patch is one patch of dust at one time: its middle, how far it reaches across the drift and along it, in
 * frame meters, and how thick it is, from 0 to 1. */
export interface Patch {
  x: number;
  y: number;
  wide: number;
  long: number;
  thick: number;
}

/** LANE_M and ROW_M are the room each patch has along the line and along the drift, and LANES and ROWS the
 * fewest and the most there are. */
const LANE_M = 170;
const ROW_M = 210;
const LANES: Pt = [3, 16];
const ROWS: Pt = [2, 9];
/** PATCH_M is how far a patch reaches from its middle, the least and the most, SWELL how much of that it has
 * as it rises, and LONG how much farther it reaches along the drift. */
const PATCH_M: Pt = [85, 165];
const SWELL = 0.55;
const LONG = 2;
/** DRIFT_MPS is how fast a patch goes on the wind, and SPREAD_MPS how fast the first dust opens the ground
 * ahead of it. SPREAD_EDGE_M is how deep that first edge is. */
const DRIFT_MPS = 13;
const SPREAD_MPS = 360;
const SPREAD_EDGE_M = 620;
/** RISE and THIN are the shares of its way over which a patch comes up and is lost, and FAR_THICK how thick
 * one is at the end of its way beside its start. */
const RISE = 0.07;
const THIN = 0.72;
const FAR_THICK = 0.65;
/** SETTLE_MS is how long the last of the dust takes to settle. */
const SETTLE_MS = 3500;

/** alongAt returns the point a share u of the way along a line. */
function alongAt(line: Pt[], u: number): Pt {
  const runs = line.slice(1).map((q, i) => Math.hypot(q[0] - line[i][0], q[1] - line[i][1]));
  let left = u * runs.reduce((a, b) => a + b, 0);
  for (const [i, run] of runs.entries()) {
    if (left <= run || i === runs.length - 1) return [lerp(line[i][0], line[i + 1][0], run ? left / run : 0), lerp(line[i][1], line[i + 1][1], run ? left / run : 0)];
    left -= run;
  }
  return line[0];
}

/** clampRound returns v as a whole number inside a range. */
const clampRound = (v: number, [lo, hi]: Pt) => Math.min(hi, Math.max(lo, Math.round(v)));

/** patchesAt returns the patches of one stretch of dust at t, none outside its time. Dust up from the
 * chapter's first frame has been up a while, and dust that lasts to the chapter's end does not settle. */
export function patchesAt(run: DustRun, t: number): Patch[] {
  const { line, drift, from, ms, end } = run, way = Math.hypot(...drift);
  if (line.length < 2 || way <= 0 || t < from || t > from + ms) return [];
  const length = line.slice(1).reduce((a, q, i) => a + Math.hypot(q[0] - line[i][0], q[1] - line[i][1]), 0);
  const lanes = clampRound(length / LANE_M, LANES), rows = clampRound(way / ROW_M, ROWS), age = (t - from) / 1000;
  const front = from <= 0 ? Infinity : age * SPREAD_MPS, left = from + ms >= end ? 1 : io(seg(t, from + ms, from + ms - SETTLE_MS));
  return Array.from({ length: lanes * rows }, (_, i): Patch => {
    const go = (Math.floor(i / lanes) + hash(i * 5 + 1)) / rows + (age * DRIFT_MPS) / way, trip = Math.floor(go), s = go - trip;
    // Each trip starts somewhere new, while the patch has no dust in it.
    const own = (salt: number) => hash(i * 17 + trip * 131 + salt), u = ((i % lanes) + own(2)) / lanes, at = alongAt(line, u);
    const reach = lerp(...PATCH_M, own(3)) * lerp(SWELL, 1, io(s));
    const thick = lerp(0.65, 1, own(4)) * io(seg(s, 0, RISE)) * io(seg(s, 1, THIN)) * lerp(1, FAR_THICK, s) * io(seg(front - s * way, 0, SPREAD_EDGE_M)) * left;
    return { x: at[0] + drift[0] * s, y: at[1] + drift[1] * s, wide: reach, long: reach * LONG, thick };
  });
}

/** Spot is a patch on the screen: its middle, the way from there to its edge across the drift and along it,
 * in px, and how thick it is. */
export interface Spot {
  at: Pt;
  wide: Pt;
  long: Pt;
  thick: number;
}

/** GATHER is how fast patches that lie over each other add up. */
const GATHER = 2.6;

/** hazeOf returns how thick the dust is at the middle of each cell of a grid of cols by rows cells, each
 * cell px wide, from 0 to 1 and never more, however many patches lie there. */
export function hazeOf(spots: Spot[], cols: number, rows: number, cell: number): Float32Array {
  const sum = new Float32Array(cols * rows);
  for (const { at, wide, long, thick } of spots) {
    const det = wide[0] * long[1] - wide[1] * long[0];
    if (thick <= 0.002 || Math.abs(det) < 1) continue;
    const hx = Math.hypot(wide[0], long[0]), hy = Math.hypot(wide[1], long[1]);
    const c0 = Math.max(0, Math.floor((at[0] - hx) / cell)), c1 = Math.min(cols - 1, Math.ceil((at[0] + hx) / cell));
    const r0 = Math.max(0, Math.floor((at[1] - hy) / cell)), r1 = Math.min(rows - 1, Math.ceil((at[1] + hy) / cell));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const x = (c + 0.5) * cell - at[0], y = (r + 0.5) * cell - at[1];
        const a = (x * long[1] - y * long[0]) / det, b = (y * wide[0] - x * wide[1]) / det, k = 1 - a * a - b * b;
        if (k > 0) sum[r * cols + c] += thick * k * k;
      }
    }
  }
  return sum.map((v) => 1 - Math.exp(-GATHER * v));
}
