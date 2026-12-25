// Wash: a side's color laid soft over a region, as when a country changes hands. This holds how strong it is
// at each spot of the region and where that spot falls on the screen, all of it plain math. draw-wash.ts
// paints it.

import { io, seg } from './engine.ts';

type Pt = [number, number];

/** WASH_IN_MS is how long a wash takes to come up, and WASH_OUT_MS how long one that ends takes to go. */
export const WASH_IN_MS = 1800;
const WASH_OUT_MS = 1200;

/** GRID is how many cells the longer side of a region has, and EDGE how deep the soft edge is, as a share of
 * the square root of the region's area. PASSES is how many times the edge is evened out. */
const GRID = 120;
const EDGE = 0.08;
const PASSES = 3;

/** WashField is how strong a region's wash is, from 0 to 1, in cells over the region's box. The box is west,
 * north, east, and south on the flat map, as mapPt gives them, and the first row is the north one. */
export interface WashField {
  box: [number, number, number, number];
  cols: number;
  rows: number;
  ink: Float32Array;
}

/** mapPt returns a point, [lat, lon], on the flat map the ground is drawn on: degrees east, and degrees north
 * stretched as that map stretches them. */
export function mapPt([lat, lon]: Pt): Pt {
  return [lon, (Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * 180) / Math.PI];
}

/** fromMap returns the point, [lat, lon], at a spot on the flat map. */
export function fromMap([x, y]: Pt): Pt {
  return [(Math.atan(Math.exp((y * Math.PI) / 180)) * 360) / Math.PI - 90, x];
}

/** washShow returns how strongly a wash shows at t, from 0 to 1. One with no length stays to the chapter's
 * end. */
export function washShow(from: number, ms: number | undefined, t: number): number {
  const up = io(seg(t, from, from + WASH_IN_MS));
  return ms === undefined ? up : up * io(seg(t, from + ms, from + ms - WASH_OUT_MS));
}

/** insideOutline reports whether a point lies inside a closed outline. */
function insideOutline([x, y]: Pt, o: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = o.length - 1; i < o.length; j = i++) {
    if (o[i][1] > y !== o[j][1] > y && x < ((o[j][0] - o[i][0]) * (y - o[i][1])) / (o[j][1] - o[i][1]) + o[i][0]) inside = !inside;
  }
  return inside;
}

/** evened returns a grid with each cell the mean of the cells within reach of it along each row, and then
 * along each column. Past the grid there is nothing. */
function evened(v: Float32Array, cols: number, rows: number, reach: number): Float32Array {
  const run = (from: Float32Array, n: number, lines: number, step: number, next: number) => {
    const to = new Float32Array(from.length);
    for (let l = 0; l < lines; l++) {
      let sum = 0;
      for (let i = -reach; i < n; i++) {
        if (i + reach < n) sum += from[l * next + (i + reach) * step];
        if (i - reach - 1 >= 0) sum -= from[l * next + (i - reach - 1) * step];
        if (i >= 0) to[l * next + i * step] = sum / (2 * reach + 1);
      }
    }
    return to;
  };
  return run(run(v, cols, rows, 1, cols), rows, cols, cols, 1);
}

/** washField returns how strong the wash is over a region, given its outline as [lat, lon] points. It is
 * nothing at the outline and comes up slowly inside it, so the region has no edge to see and none of it
 * spills past the outline. */
export function washField(outline: Pt[]): WashField {
  const o = outline.map(mapPt), xs = o.map((p) => p[0]), ys = o.map((p) => p[1]);
  const west = Math.min(...xs), east = Math.max(...xs), south = Math.min(...ys), north = Math.max(...ys);
  const cell = Math.max(east - west, north - south) / GRID, cols = Math.max(1, Math.ceil((east - west) / cell)), rows = Math.max(1, Math.ceil((north - south) / cell));
  const area = Math.abs(o.reduce((a, [x, y], i) => { const [u, v] = o[(i + 1) % o.length]; return a + x * v - u * y; }, 0)) / 2;
  const reach = Math.max(1, Math.round((EDGE * Math.sqrt(area)) / cell));
  let v: Float32Array = Float32Array.from({ length: cols * rows }, (_, i) => (insideOutline([west + ((i % cols) + 0.5) * cell, north - (Math.floor(i / cols) + 0.5) * cell], o) ? 1 : 0));
  for (let k = 0; k < PASSES; k++) v = evened(v, cols, rows, reach);
  // Half of what is left at the outline came from past it, so the wash starts from there.
  return { box: [west, north, west + cols * cell, north - rows * cell], cols, rows, ink: v.map((k) => io(Math.max(0, 2 * k - 1))) };
}

/** Quad is four screen points: where the northwest, northeast, southeast, and southwest corners of a box
 * fall. */
export type Quad = [Pt, Pt, Pt, Pt];

/** intoBox returns a function from a screen point to its place in the box whose corners fall at q, from 0 to
 * 1 east and south, or null when the box has no area on the screen. A tilted view is allowed for. */
export function intoBox(q: Quad): ((x: number, y: number) => Pt) | null {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q, dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3;
  const den = dx1 * dy2 - dx2 * dy1;
  if (Math.abs(den) < 1) return null;
  const g = (sx * dy2 - dx2 * sy) / den, h = (dx1 * sy - sx * dy1) / den;
  const a = x1 - x0 + g * x1, b = x3 - x0 + h * x3, d = y1 - y0 + g * y1, e = y3 - y0 + h * y3;
  // The way from the box to the screen, turned round.
  const A = e - y0 * h, B = x0 * h - b, C = b * y0 - x0 * e, D = y0 * g - d, E = a - x0 * g, F = x0 * d - a * y0, G = d * h - e * g, H = b * g - a * h, I = a * e - b * d;
  return (x, y) => {
    const w = G * x + H * y + I;
    return [(A * x + B * y + C) / w, (D * x + E * y + F) / w];
  };
}

/** washAt returns how strong the wash is at a place in its box, from 0 to 1 east and south, read smoothly
 * between the cells. */
export function washAt(f: WashField, [u, v]: Pt): number {
  const x = u * f.cols - 0.5, y = v * f.rows - 0.5, c = Math.floor(x), r = Math.floor(y), p = x - c, q = y - r;
  const at = (i: number, j: number) => (i < 0 || j < 0 || i >= f.cols || j >= f.rows ? 0 : f.ink[j * f.cols + i]);
  return (at(c, r) * (1 - p) + at(c + 1, r) * p) * (1 - q) + (at(c, r + 1) * (1 - p) + at(c + 1, r + 1) * p) * q;
}
