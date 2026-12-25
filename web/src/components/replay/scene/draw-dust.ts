// Draws dust. It lies on the ground, under every body, line, and name, and a thinner veil of the same dust
// goes over the solid bodies, so no more than the design's share of either is ever covered. dust.ts holds
// where it is. Nothing here depends on an earlier frame.

import { inView } from './behind';
import type { Drawer } from './draw';
import { noPaint } from './draw-kit';
import { BODY_ALPHA, hazeOf, OPEN_ALPHA, patchesAt } from './dust';
import type { Spot } from './dust';
import { toXY } from './engine';
import type { Frame, PieceAt } from './engine';
import type { Chapter, Dust, Piece } from './types';

type Pt = [number, number];

/** DUST is the color of dust, a pale warm tan. */
const DUST: [number, number, number] = [250, 229, 184];
/** CELL_PX is how wide each cell of the dust's picture is on the screen. The picture is smoothed as it is
 * drawn, so no cell shows. */
const CELL_PX = 12;
/** LEAST_PX is how small a patch may draw, on a desk and on a phone, so dust seen from far off is a haze
 * and not specks. */
const LEAST_PX: Pt = [52, 40];

/** sheet is the canvas the dust's picture is made on, kept from frame to frame. */
let sheet: HTMLCanvasElement | undefined;

/** dustOver makes the picture of a chapter's dust over the whole screen at scene time t, or null when
 * there is none. */
export function dustOver(d: Drawer, ch: Chapter, f: Frame, t: number): HTMLCanvasElement | null {
  const runs = (ch.effects ?? []).filter((e): e is Dust => e.kind === 'dust' && t >= e.from && t <= e.from + e.ms);
  if (!runs.length || noPaint.has(d.g)) return null;
  const spots = runs.flatMap((e) => spotsOf(d, e, ch, f, t));
  if (!spots.length) return null;
  const cols = Math.ceil(d.W / CELL_PX), rows = Math.ceil(d.H / CELL_PX);
  sheet ??= document.createElement('canvas');
  sheet.width = cols; sheet.height = rows;
  const g = sheet.getContext('2d');
  if (!g) return null;
  const im = g.createImageData(cols, rows);
  hazeOf(spots, cols, rows, CELL_PX).forEach((v, i) => im.data.set([...DUST, Math.round(255 * v)], 4 * i));
  g.putImageData(im, 0, 0);
  return sheet;
}

/** spotsOf returns one stretch of dust's patches on the screen. */
function spotsOf(d: Drawer, e: Dust, ch: Chapter, f: Frame, t: number): Spot[] {
  const line = e.route.map((q) => toXY(f, q) as Pt), to = toXY(f, e.at), mid = line.length >> 1;
  const half: Pt = line.length % 2 ? line[mid] : [(line[mid - 1][0] + line[mid][0]) / 2, (line[mid - 1][1] + line[mid][1]) / 2];
  const drift: Pt = [to[0] - half[0], to[1] - half[1]], way = Math.hypot(...drift), ux = drift[0] / way, uy = drift[1] / way;
  const out: Spot[] = [];
  for (const q of patchesAt({ line, drift, from: e.from, ms: e.ms, end: ch.endMs }, t)) {
    if (q.thick <= 0) continue;
    // One too small to see on its own is drawn larger and as much thinner.
    const grow = Math.max(1, LEAST_PX[d.phone ? 1 : 0] / (q.wide * d.ppm)), at = d.P(q.x, q.y);
    const wide = d.P(q.x - uy * q.wide * grow, q.y + ux * q.wide * grow), long = d.P(q.x + ux * q.long * grow, q.y + uy * q.long * grow);
    if (![at, wide, long].every((p) => inView(p, d.H))) continue;
    out.push({ at, wide: [wide[0] - at[0], wide[1] - at[1]], long: [long[0] - at[0], long[1] - at[1]], thick: q.thick / (grow * grow) });
  }
  return out;
}

/** layDust lays the dust on the ground. */
export function layDust(d: Drawer, dust: HTMLCanvasElement): void {
  paint(d, dust, OPEN_ALPHA);
}

/** veilDust draws the thinner dust over the bodies that hide the ground, each as strongly as it shows. A
 * loose body is marks on open ground, so the dust stays under it. */
export function veilDust(d: Drawer, dust: HTMLCanvasElement, pieces: Piece[], states: Map<string, PieceAt>): void {
  const g = d.g, solid = new Map(pieces.filter((p) => p.kind !== 'mass' && !p.figures && p.look !== 'riders' && p.look !== 'skirmishers').map((p) => [p.id, states.get(p.id)!.alpha]));
  const groups = new Map<number, Pt[][]>();
  for (const o of d.outlines) {
    const alpha = solid.get(d.ownerOf.get(o) ?? '');
    if (alpha !== undefined) groups.set(alpha, [...(groups.get(alpha) ?? []), o]);
  }
  // Bodies that show alike take one coat together, so two that touch are never covered twice.
  for (const [alpha, rings] of groups) {
    g.save(); g.beginPath();
    for (const o of rings) (areaOf(o) < 0 ? o.slice().reverse() : o).forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.clip();
    paint(d, dust, BODY_ALPHA * alpha);
    g.restore();
  }
}

/** areaOf returns twice an outline's area, under 0 when it runs the other way round. */
function areaOf(o: Pt[]): number {
  return o.reduce((a, [x, y], i) => { const [u, v] = o[(i + 1) % o.length]; return a + x * v - u * y; }, 0);
}

/** paint draws the dust's picture over the whole screen. */
function paint(d: Drawer, dust: HTMLCanvasElement, alpha: number): void {
  const g = d.g;
  g.save();
  g.globalAlpha = alpha; g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(dust, 0, 0, dust.width * CELL_PX, dust.height * CELL_PX);
  g.restore();
}
