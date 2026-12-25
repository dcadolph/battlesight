// Draws a ribbon, a body that fights shoulder to shoulder and whose front bends: its edge, the light
// line on the side it faces, and the companies it stands in. ribbon.ts holds the geometry. Nothing here
// depends on an earlier frame.

import { inView } from './behind';
import type { Outline } from './body';
import type { Drawer } from './draw';
import { noPaint } from './draw-kit';
import { nameBehind } from './draw-mass';
import { brokenAt, depthIn } from './broken';
import { drawBlocks, roughRing } from './draw-broken';
import type { Broken } from './draw-broken';
import { lerp, seg } from './engine';
import type { PieceAt } from './engine';
import { companiesOf, edgesAt, RANKS, type RibbonAt, SLICES, stirAt, trembleAt } from './ribbon';
import type { Piece, RibbonFace, SceneSide } from './types';

type Pt = [number, number];
type Ink = [number, number, number];

/** RibbonInk is a ribbon's colors: its fill, its second tone, its dark edge, and the light line on the
 * side it faces. */
export interface RibbonInk {
  fill: Ink;
  second: Ink;
  edge: Ink;
  light: Ink;
}

/** GAVE_UP is the gray of a body that has surrendered. */
const GAVE_UP: Ink = [196, 190, 182];

/** toward returns a color part of the way to another, both as r, g, b. */
function toward(a: Ink, b: Ink, u: number): Ink {
  return a.map((c, i) => Math.round(lerp(c, b[i], u))) as Ink;
}

/** hexInk reads a color written as #rrggbb. */
function hexInk(c: string | undefined): Ink | undefined {
  return c && /^#[0-9a-f]{6}$/i.test(c) ? ([1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as Ink) : undefined;
}

/** ribbonInk returns a ribbon's colors: the ones its side gives, or shades of the side's own color. */
export function ribbonInk(side: SceneSide | undefined, color: Ink, surrendered: boolean): RibbonInk {
  const fill = surrendered ? GAVE_UP : color, own = (c: string | undefined) => (surrendered ? undefined : hexInk(c));
  return { fill, second: own(side?.second) ?? toward(fill, [255, 255, 255], 0.42), edge: own(side?.edge) ?? toward(fill, [0, 0, 0], 0.78), light: own(side?.light) ?? toward(fill, [255, 255, 255], 0.72) };
}

/** RibbonLook is what a ribbon is drawn with: its colors, its strength on screen, and a seed. */
export interface RibbonLook {
  ink: RibbonInk;
  alpha: number;
  seed: number;
  /** turned reports that the body stands along its long side, so what ran across it runs front to back. */
  turned?: boolean;
  /** closed keeps its companies close, however near the camera comes. */
  closed?: boolean;
  /** line is how strongly a light line runs along the front of a bar of troops, which has none on its own. */
  line?: number;
}

/** OPEN_PPM is where, in pixels per meter, a body's companies start to draw apart and where they stand
 * at their full room. */
const OPEN_PPM: Pt = [0.72, 0.92];
/** PART_ROOM is the ground between a solid body's parts, as a share of a part and its room, and RANK_ROOM
 * the ground between one line of companies and the next. */
const PART_ROOM = 0.035;
const RANK_ROOM = 0.13;

/** FILE_PX is how far apart in px the lines of a close body's grain stand before the next finer ones show,
 * and where those are full. FILE_PPM is where the grain comes up out of a solid block. */
const FILE_PX: Pt = [8.5, 12];
const FILE_PPM: Pt = [0.16, 0.2];
/** FILE_LEVELS is how many times the grain thins by half. */
const FILE_LEVELS = 3;

/** EDGE_PX and LIGHT_PX are how wide the dark edge and the light line draw, on a desk and on a phone. */
export const EDGE_PX: Pt = [2, 1.6];
const LIGHT_PX: Pt = [2.6, 2];
/** GIVE_PX is the most a front gives back as it trembles in a fight. */
const GIVE_PX: Pt = [1.8, 1.2];

/** Grid places a point inside a ribbon on the screen, at share s from its right end to its left and share
 * v from its front to its far edge. */
export type Grid = (s: number, v: number) => Pt;

/** gridOf returns a ribbon's grid, with the side it faces trembling while it fights. */
export function gridOf(d: Drawer, body: Outline, p: Piece, r: Pick<RibbonAt, 'faces'>, seed: number, t: number): Grid {
  const front = body.front.map(([x, y]) => d.P(x, y)), rear = body.rear.map(([x, y]) => d.P(x, y)), stir = stirAt(p, t) * GIVE_PX[d.phone ? 1 : 0];
  const along = (pts: Pt[], s: number): Pt => {
    const k = Math.min(SLICES - 1, Math.max(0, Math.floor(s * SLICES))), u = s * SLICES - k;
    return [lerp(pts[k][0], pts[k + 1][0], u), lerp(pts[k][1], pts[k + 1][1], u)];
  };
  return (s, v) => {
    const a = along(front, s), b = along(rear, s), q: Pt = [lerp(a[0], b[0], v), lerp(a[1], b[1], v)];
    if (stir <= 0) return q;
    const push = (to: Pt, from: Pt, px: number) => {
      const n = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
      q[0] += ((to[0] - from[0]) / n) * px; q[1] += ((to[1] - from[1]) / n) * px;
    };
    push(b, a, stir * r.faces.front * (1 - v) * trembleAt(s, t, seed));
    if (r.faces.left > 0) push(along(front, 0), along(front, 1), stir * r.faces.left * s * trembleAt(v, t, seed));
    if (r.faces.right > 0) push(along(front, 1), along(front, 0), stir * r.faces.right * (1 - s) * trembleAt(v, t, seed));
    return q;
  };
}

/** Cell is a stretch of a ribbon: its shares along the front and back from it. */
export type Cell = [number, number, number, number];
export const WHOLE: Cell = [0, 1, 0, 1];

/** SIDE_STEPS is how many steps the side of a ribbon is drawn in. */
const SIDE_STEPS = 10;

/** acrossOf returns the line across a cell at share v, and sideOf the line down it at share s. */
function acrossOf(at: Grid, [s0, s1]: Cell, v: number): Pt[] {
  const n = Math.max(1, Math.ceil((s1 - s0) * SLICES));
  return Array.from({ length: n + 1 }, (_, i) => at(lerp(s0, s1, i / n), v));
}
function sideOf(at: Grid, [, , v0, v1]: Cell, s: number): Pt[] {
  const n = Math.max(1, Math.ceil((v1 - v0) * SIDE_STEPS));
  return Array.from({ length: n + 1 }, (_, i) => at(s, lerp(v0, v1, i / n)));
}

/** ringOf returns a cell's outline. */
export function ringOf(at: Grid, c: Cell): Pt[] {
  return [...acrossOf(at, c, c[2]), ...sideOf(at, c, c[1]).slice(1), ...acrossOf(at, c, c[3]).reverse().slice(1), ...sideOf(at, c, c[0]).reverse().slice(1)];
}

/** cellsOf returns the companies a ribbon stands in once open of their room is there, 0 to 1. The room
 * side by side is gap. */
function cellsOf(p: Piece, open: number, gap: number): Cell[] {
  if (open <= 0) return [WHOLE];
  const n = companiesOf(p), side = open * gap, rows = p.grain === 'companies' ? 1 : RANKS;
  const back = open * (p.grain === 'parts' ? PART_ROOM * RANKS : RANK_ROOM), out: Cell[] = [];
  // The room lies between the companies, so the body keeps its whole length and depth.
  const cut = (i: number, of: number, room: number): Pt => [(i * (1 + room / of)) / of, (i * (1 + room / of) + 1 - (room * (of - 1)) / of) / of];
  for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) out.push([...cut(i, n, n > 1 ? side : 0), ...cut(j, rows, rows > 1 ? back : 0)] as Cell);
  return out;
}

/** drawRibbon draws one ribbon at scene time t. The caller notes its outline for the labels first. */
export function drawRibbon(d: Drawer, p: Piece, r: RibbonAt, body: Outline, look: RibbonLook, t: number): void {
  if (noPaint.has(d.g)) return;
  const g = d.g, { ink } = look, desk = d.phone ? 1 : 0, tint = (c: Ink, a = 1) => `rgba(${c.join(',')},${a})`;
  const all = [...body.front, ...body.rear.slice().reverse()], whole = all.every(([x, y]) => inView(d.P(x, y), d.H));
  g.save();
  g.globalAlpha = look.alpha; g.lineJoin = 'round';
  g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 6; g.shadowOffsetX = 2; g.shadowOffsetY = 3; g.fillStyle = tint(ink.fill);
  if (!whole) {
    d.trace([d.ring(all)], true); g.fill(); g.shadowColor = 'transparent';
    g.strokeStyle = tint(ink.edge); g.lineWidth = EDGE_PX[desk]; g.stroke();
    g.restore();
    return;
  }
  const at = gridOf(d, body, p, r, look.seed, t), b = p.breaks?.some((q) => t > q.from) ? { p, at, ink, t, seed: look.seed, round: 0 } : undefined;
  // Once its lines break it stays one body, so its companies never part and close again as the camera passes.
  const open = look.closed || b ? 0 : seg(d.ppm, ...OPEN_PPM), cells = cellsOf(p, open, r.gap);
  const rings = b ? [roughRing(d, b)] : cells.map((c) => ringOf(at, c));
  d.trace(rings, true); g.fill(); g.shadowColor = 'transparent';
  if (p.grain === 'companies') drawTones(d, p, at, cells, tint(ink.second));
  g.save();
  d.trace(rings, true); g.clip();
  g.lineCap = 'butt';
  drawGrain(d, p, at, ink, 1 - open, b, look.turned);
  if (b) drawBlocks(d, b);
  // The light line lies inside the edge, on the side each company faces. The ones inside the body come in
  // with the companies' own edges.
  const [own, around] = edgesAt(open);
  for (const face of ['front', 'left', 'right'] as RibbonFace[]) {
    if (r.faces[face] <= 0.01) continue;
    const outer = (c: Cell) => (face === 'front' ? c[2] <= 0 : face === 'left' ? c[1] >= 1 - 1e-6 : c[0] <= 0);
    const line = (c: Cell) => (face === 'front' ? acrossOf(at, c, c[2]) : sideOf(at, c, face === 'left' ? c[1] : c[0]));
    const inner = face === 'front' && p.grain === 'parts' ? [] : cells.filter((c) => !outer(c));
    g.lineWidth = 2 * (LIGHT_PX[desk] + EDGE_PX[desk] / 2);
    for (const [run, a] of (own < 1 ? [[cells.filter(outer), 1], [inner, own]] : [[cells.filter((c) => outer(c) || inner.includes(c)), 1]]) as [Cell[], number][]) {
      if (!run.length || a <= 0) continue;
      d.trace(run.map(line)); g.strokeStyle = tint(ink.light, r.faces[face] * a); g.stroke();
    }
  }
  g.restore();
  g.lineWidth = lerp(EDGE_PX[desk], EDGE_PX[desk] * 0.7, open);
  if (own > 0) { d.trace(rings, true); g.strokeStyle = tint(ink.edge, own); g.stroke(); }
  if (around > 0) { d.trace(open > 0 ? [ringOf(at, WHOLE)] : rings, true); g.strokeStyle = tint(ink.edge, around); g.stroke(); }
  g.restore();
}

/** frontLine draws the light line along a ribbon's whole front, inside its edge. */
export function frontLine(d: Drawer, at: Grid, light: string): void {
  const desk = d.phone ? 1 : 0;
  d.trace([acrossOf(at, WHOLE, 0)]);
  d.g.strokeStyle = light; d.g.lineWidth = 2 * (LIGHT_PX[desk] + EDGE_PX[desk] / 2); d.g.stroke();
}

/** drawTones fills every other company of a body in two tones with the second. */
function drawTones(d: Drawer, p: Piece, at: Grid, cells: Cell[], second: string): void {
  const n = companiesOf(p), odd = cells.length > 1 ? cells.filter((_, i) => i % 2 === 1) : Array.from({ length: n / 2 }, (_, i): Cell => [(2 * i + 1) / n, (2 * i + 2) / n, 0, 1]);
  d.trace(odd.map((c) => ringOf(at, c)), true);
  d.g.fillStyle = second; d.g.fill();
}

/** drawGrain draws what shows inside a ribbon whose companies stand close: the files of a close body
 * front to back and its three lines across, or the two cuts of a solid one, which run front to back once
 * it has turned. Where b says its lines have broken they are gone. */
export function drawGrain(d: Drawer, p: Piece, at: Grid, ink: RibbonInk, a: number, b?: Broken, turned?: boolean): void {
  if (a <= 0 || p.grain === 'companies') return;
  if (b) {
    drawTornGrain(d, p, at, ink, a, b);
    return;
  }
  const g = d.g, across = Array.from({ length: RANKS - 1 }, (_, j) => acrossOf(at, WHOLE, (j + 1) / RANKS));
  if (p.grain === 'parts') {
    d.trace(turned ? across.map((_, j) => [at((j + 1) / RANKS, 0), at((j + 1) / RANKS, 1)]) : across); g.strokeStyle = `rgba(${ink.light.join(',')},${0.6 * a})`; g.lineWidth = d.phone ? 1 : 1.3; g.stroke();
    return;
  }
  const n = companiesOf(p), [x0, y0] = at(0, 0), [x1, y1] = at(1, 0), px = Math.hypot(x1 - x0, y1 - y0) / n, up = seg(d.ppm, ...FILE_PPM);
  for (let level = 0; level <= FILE_LEVELS; level++) {
    const step = 2 ** level, show = up * (level === FILE_LEVELS ? 1 : seg(px * step, ...FILE_PX));
    if (show <= 0.01) continue;
    const lines: Pt[][] = [];
    for (let i = step; i < n; i += step) if (level === FILE_LEVELS || i % (2 * step)) lines.push([at(i / n, 0), at(i / n, 1)]);
    d.trace(lines); g.strokeStyle = `rgba(${ink.edge.join(',')},${0.42 * show * a})`; g.lineWidth = d.phone ? 0.9 : 1.1; g.stroke();
  }
  d.trace(across); g.strokeStyle = `rgba(${ink.edge.join(',')},${0.62 * a})`; g.lineWidth = d.phone ? 1.1 : 1.5; g.stroke();
}

/** TORN_STEPS is how many short strokes each line across a body is drawn in where its lines break, and
 * TORN_TONES how many strengths they fade through. */
const TORN_STEPS = 40;
const TORN_TONES = 5;

/** drawTornGrain draws the straight lines of a close body that is breaking: each short stroke of them as
 * strongly as the lines there still hold. */
function drawTornGrain(d: Drawer, p: Piece, at: Grid, ink: RibbonInk, a: number, b: Broken): void {
  const g = d.g, n = companiesOf(p), [x0, y0] = at(0, 0), [x1, y1] = at(1, 0), px = Math.hypot(x1 - x0, y1 - y0) / n, up = seg(d.ppm, ...FILE_PPM);
  const held = (s: number, v: number): number => {
    const depth = depthIn(s, v, b.round);
    return (1 - seg(brokenAt(p.breaks, s, depth, b.t), 0, 0.5)) * (b.left?.(depth) ?? 1);
  };
  // Strokes of nearly one strength draw together, so a whole body takes a few strokes and not hundreds.
  const lay = (strokes: [Pt[], number][], strength: number, wide: number): void => {
    for (let k = 1; k <= TORN_TONES; k++) {
      const run = strokes.filter(([, w]) => Math.ceil(w * TORN_TONES) === k).map(([q]) => q);
      if (!run.length) continue;
      d.trace(run); g.strokeStyle = `rgba(${ink.edge.join(',')},${(strength * a * k) / TORN_TONES})`; g.lineWidth = wide; g.stroke();
    }
  };
  for (let level = 0; level <= FILE_LEVELS; level++) {
    const step = 2 ** level, show = up * (level === FILE_LEVELS ? 1 : seg(px * step, ...FILE_PX)), strokes: [Pt[], number][] = [];
    if (show <= 0.01) continue;
    for (let i = step; i < n; i += step) {
      if (level < FILE_LEVELS && i % (2 * step) === 0) continue;
      for (let j = 0; j < RANKS; j++) strokes.push([[at(i / n, j / RANKS), at(i / n, (j + 1) / RANKS)], held(i / n, (j + 0.5) / RANKS)]);
    }
    lay(strokes, 0.42 * show, d.phone ? 0.9 : 1.1);
  }
  const across: [Pt[], number][] = [];
  for (let j = 1; j < RANKS; j++) for (let i = 0; i < TORN_STEPS; i++) across.push([[at(i / TORN_STEPS, j / RANKS), at((i + 1) / TORN_STEPS, j / RANKS)], held((i + 0.5) / TORN_STEPS, j / RANKS)]);
  lay(across, 0.62, d.phone ? 1.1 : 1.5);
}

/** nameUnder returns the middle of a name set behind a ribbon, as nameBehind does, and farther back where
 * the body's ends curve back past its middle, so its box clears them. */
export function nameUnder(d: Drawer, body: Outline, st: PieceAt, wide: number, tall: number): Pt {
  const [x, y] = nameBehind(d, st, wide, tall), rear = body.rear.map(([px, py]) => d.P(px, py)), [mx, my] = rear[SLICES / 2];
  const n = Math.hypot(x - mx, y - my) || 1, dx = (x - mx) / n, dy = (y - my) / n, half = (Math.abs(dy) * wide + Math.abs(dx) * tall) / 2;
  let past = 0;
  for (const [px, py] of rear) if (Math.abs((py - my) * dx - (px - mx) * dy) <= half) past = Math.max(past, (px - mx) * dx + (py - my) * dy);
  return [x + dx * past, y + dy * past];
}
