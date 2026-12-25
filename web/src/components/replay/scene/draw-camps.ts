// Draws the camps and the ruins of camps.ts, and the camps' names. Nothing here depends on an earlier
// frame but the layout of the names.

import { CAMP_KIND, campAt, campInk, campRing, campScaleAlpha, CITY_KIND, pulseAt, RUIN, RUIN_KIND } from './camps';
import type { Drawer, LabelLayer } from './draw';
import type { RibbonInk } from './draw-ribbon';
import { toXY, windowAlpha } from './engine';
import type { Frame } from './engine';
import { boxSpots, inFrame, ptsBox } from './leads';
import { SAID_RANK, UNIT_RANK } from './lookahead';
import { linePart } from './track';
import type { Chapter } from './types';

type Pt = [number, number];
type Box = [number, number, number, number];

/** Sizes in px, on a desk and on a phone: a camp's dark casing and the dashed line on it, the dash and
 * the room after it, and half a ruin's width and its height. */
const CASING_PX: Pt = [5.4, 4];
const LINE_PX: Pt = [2.8, 2.1];
const DASH_PX: [number[], number[]] = [[7, 3.5], [5, 2.5]];
const RUIN_HALF_PX: Pt = [15, 11];
const RUIN_TALL_PX: Pt = [17, 13];

/** CITY_R_PX is a city's dot, and PULSE_PX how far its ring runs out, on a desk and on a phone. */
const CITY_R_PX: Pt = [5.5, 4.5];
const PULSE_PX: Pt = [30, 22];

/** FILL is how strongly a camp's ground takes its side's color. */
const FILL = 0.26;
/** STONE, STONE_EDGE and STONE_SHADE are the colors of a ruined wall, of its edge, and of its shadow. */
const STONE = '#d8cba9';
const STONE_EDGE = 'rgba(30,24,12,0.9)';
const STONE_SHADE = 'rgba(16,14,6,0.38)';
/** NAME_FADE_MS is how long a camp's name takes to come and go. */
const NAME_FADE_MS = 500;

/** rgba writes a color at a strength. */
const rgba = (c: [number, number, number], a: number): string => `rgba(${c.map(Math.round).join(',')},${a})`;

/** drawCamps draws each camp's outline, from the left end of its front round by the right, and its ground
 * once the outline is nearly closed. ink gives a side's colors. A name on the ground keeps off a camp
 * that stands. */
export function drawCamps(d: Drawer, ch: Chapter, t: number, f: Frame, ink: (side: string) => RibbonInk): void {
  const g = d.g, k = d.phone ? 1 : 0, show = campScaleAlpha(d.ppm);
  if (show <= 0) return;
  for (const fx of ch.fixtures ?? []) {
    if (fx.kind !== CAMP_KIND || !fx.at || !fx.side) continue;
    const { drawn, filled, alpha } = campAt(fx, t), ring = campRing(toXY(f, fx.at), fx);
    if (drawn <= 0 || alpha <= 0) continue;
    const own = ink(fx.side), all = d.ring(ring), runs = d.cut(linePart(ring, drawn));
    g.save(); g.globalAlpha = alpha * show; g.lineJoin = 'miter'; g.lineCap = 'butt';
    if (filled > 0) { g.fillStyle = rgba(own.fill, FILL * filled); d.poly(ring); g.fill(); }
    g.lineWidth = CASING_PX[k]; g.strokeStyle = rgba(own.edge, 0.92); d.trace(runs); g.stroke();
    g.lineWidth = LINE_PX[k]; g.strokeStyle = rgba(campInk(own.fill, own.light), 1); g.setLineDash(DASH_PX[k]); d.trace(runs); g.stroke();
    g.restore();
    if (alpha > 0.3 && drawn >= 1 && all.length) d.outlines.push(all);
  }
}

/** drawRuins draws each town in ruins as a low broken wall standing on its place. The mark keeps its size
 * on the screen. */
export function drawRuins(d: Drawer, ch: Chapter): void {
  const g = d.g, k = d.phone ? 1 : 0, show = campScaleAlpha(d.ppm), w = RUIN_HALF_PX[k], h = RUIN_TALL_PX[k];
  if (show <= 0) return;
  for (const fx of ch.fixtures ?? []) {
    if (fx.kind !== RUIN_KIND || !fx.at) continue;
    const [x, y] = d.PG(fx.at), base = y + h / 2;
    g.save(); g.globalAlpha = show; g.lineJoin = 'round';
    g.fillStyle = STONE_SHADE; g.beginPath(); g.ellipse(x + 2, base, w * 1.18, h * 0.2, 0, 0, 7); g.fill();
    g.beginPath();
    for (const stub of RUIN) { stub.forEach(([u, v], i) => (i ? g.lineTo(x + u * w, base - v * h) : g.moveTo(x + u * w, base - v * h))); g.closePath(); }
    g.lineWidth = 2.4; g.strokeStyle = STONE_EDGE; g.stroke(); g.fillStyle = STONE; g.fill();
    g.restore();
    d.outlines.push([[x - w, base - h], [x + w, base - h], [x + w, base], [x - w, base]]);
  }
}

/** drawCities draws each city as a dot in its side's color inside a light rim, and the ring that runs out
 * from it once in each of its lit windows. The dot keeps its size on the screen. */
export function drawCities(d: Drawer, ch: Chapter, t: number, ink: (side: string) => RibbonInk): void {
  const g = d.g, k = d.phone ? 1 : 0, r = CITY_R_PX[k];
  for (const fx of ch.fixtures ?? []) {
    if (fx.kind !== CITY_KIND || !fx.at || !fx.side) continue;
    const [x, y] = d.PG(fx.at), own = ink(fx.side), u = pulseAt(fx.lit, t);
    const ring = (at: number, width: number, color: string) => { g.beginPath(); g.arc(x, y, at, 0, 7); g.lineWidth = width; g.strokeStyle = color; g.stroke(); };
    g.save();
    if (u !== undefined) {
      const at = r + PULSE_PX[k] * (1 - (1 - u) ** 2), a = 1 - u;
      ring(at, 4.6, rgba(own.edge, 0.55 * a)); ring(at, 2.4, rgba(own.light, a));
    }
    ring(r, 5, rgba(own.edge, 0.9));
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = rgba(own.fill, 1); g.fill();
    ring(r, 1.8, rgba(own.light, 1));
    g.restore();
    d.outlines.push([[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r]]);
  }
}

/** nameCamps queues each camp's name beside its outline while the camp shows. */
export function nameCamps(d: Drawer, L: LabelLayer, ch: Chapter, t: number, f: Frame, said: Set<string> | undefined, panels: Box[]): void {
  const show = campScaleAlpha(d.ppm);
  for (const fx of ch.fixtures ?? []) {
    if (fx.kind !== CAMP_KIND || !fx.at || !fx.label) continue;
    const { drawn, alpha } = campAt(fx, t), a = drawn > 0 ? alpha * show * windowAlpha(fx.labels, t, NAME_FADE_MS, ch.endMs) : 0;
    const ring = a > 0.02 ? d.ring(campRing(toXY(f, fx.at), fx)) : [];
    if (!ring.length) continue;
    const b = ptsBox(ring), mid: Pt = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
    L.add(d, fx.label, mid[0], mid[1], { id: fx.id, alpha: a, avoid: true, gone: !inFrame(mid, d.W, d.H, panels), spots: boxSpots(b) }, said?.has(fx.label) ? SAID_RANK : UNIT_RANK);
  }
}
