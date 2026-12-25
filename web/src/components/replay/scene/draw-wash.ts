// Draws a wash: a side's color laid soft over a region. It lies on the ground, under every body, line, and
// name. wash.ts holds its shape. Nothing here depends on an earlier frame.

import { inView } from './behind';
import type { Drawer } from './draw';
import { noPaint } from './draw-kit';
import type { Chapter, Wash } from './types';
import { fromMap, intoBox, washAt, washField, washShow } from './wash';
import type { Quad, WashField } from './wash';

type Pt = [number, number];

/** WASH_ALPHA is how much of the ground a wash covers where it is whole. */
const WASH_ALPHA = 0.55;
/** CELL_PX is how wide each cell of the wash's picture is on the screen. The picture is smoothed as it is
 * drawn, so no cell shows. */
const CELL_PX = 8;

/** fields holds each wash's shape, worked out once. */
const fields = new WeakMap<Wash, WashField>();

/** sheet is the canvas a wash's picture is made on, kept from frame to frame. */
let sheet: HTMLCanvasElement | undefined;

/** layWashes lays a chapter's washes on the ground at scene time t, each in its side's color, which ink
 * gives. */
export function layWashes(d: Drawer, ch: Chapter, t: number, ink: (side: string) => [number, number, number]): void {
  if (noPaint.has(d.g)) return;
  for (const e of ch.effects ?? []) {
    if (e.kind !== 'wash') continue;
    const show = washShow(e.from, e.ms, t);
    if (show > 0.002) layWash(d, e, ink(e.side), show);
  }
}

/** layWash lays one wash as strongly as it shows. */
function layWash(d: Drawer, e: Wash, ink: [number, number, number], show: number): void {
  let field = fields.get(e);
  if (!field) fields.set(e, (field = washField(e.route)));
  const into = placeOf(d, field);
  if (!into) return;
  const cols = Math.ceil(d.W / CELL_PX), rows = Math.ceil(d.H / CELL_PX);
  sheet ??= document.createElement('canvas');
  sheet.width = cols; sheet.height = rows;
  const p = sheet.getContext('2d');
  if (!p) return;
  const im = p.createImageData(cols, rows);
  for (let i = 0; i < cols * rows; i++) im.data.set([...ink, Math.round(255 * washAt(field, into(((i % cols) + 0.5) * CELL_PX, (Math.floor(i / cols) + 0.5) * CELL_PX)))], 4 * i);
  p.putImageData(im, 0, 0);
  const g = d.g;
  g.save();
  g.globalAlpha = WASH_ALPHA * show; g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(sheet, 0, 0, cols * CELL_PX, rows * CELL_PX);
  g.restore();
}

/** placeOf returns the way from a screen point to its place in a wash's box, or null when none of the box is
 * in front of the camera. A box part behind the camera is placed by the part round its middle. */
function placeOf(d: Drawer, f: WashField): ((x: number, y: number) => Pt) | null {
  const [west, north, east, south] = f.box, x = (west + east) / 2, y = (north + south) / 2;
  for (let k = 1; k > 0.1; k /= 2) {
    const hx = ((east - west) / 2) * k, hy = ((north - south) / 2) * k;
    const q = ([[-1, 1], [1, 1], [1, -1], [-1, -1]] as Pt[]).map(([i, j]) => d.PG(fromMap([x + i * hx, y + j * hy]))) as Quad;
    if (!q.every((p) => inView(p, d.H))) continue;
    const into = intoBox(q);
    return into && ((px, py) => into(px, py).map((v) => 0.5 + (v - 0.5) * k) as Pt);
  }
  return null;
}
