// Draws a mass that has come apart: a thin wash of its color where its people stand close, and each
// of them as a figure of their own. loose.ts holds where they stand. Nothing here depends on an
// earlier frame.

import type { Drawer } from './draw';
import { clamp } from './engine';
import type { PieceAt } from './engine';
import type { Figure } from './loose';

type Pt = [number, number];

/** LOOSE_FIG_PX is how long a figure is and half how wide, on a desk and on a phone. */
const LOOSE_FIG_PX: [Pt, Pt] = [[7.4, 1.7], [5.4, 1.25]];
/** LOOSE_CASE_PX is the dark edge round each figure, so it shows on any ground. */
const LOOSE_CASE_PX: Pt = [1, 0.8];
/** LOOSE_WASH_M is how far around each person the wash reaches, in meters, from its widest layer to its
 * closest, and LOOSE_WASH how strong each layer is. It is faint, so no one stands on a disk of their
 * own, and the dark edge round each figure does the work. */
const LOOSE_WASH_M = [34, 24, 15];
const LOOSE_WASH = 0.022;

/** LooseLook is what a loose mass is drawn with: its color and its dark edge as r, g, b, its strength
 * on screen, and how many of its people show, whose last one grows in. */
export interface LooseLook {
  ink: [number, number, number];
  edge: string;
  alpha: number;
  count: number;
}

/** drawLoose draws the people of a mass that has come apart. */
export function drawLoose(d: Drawer, figures: Figure[], look: LooseLook): void {
  const g = d.g, i = d.phone ? 1 : 0, [long, half] = LOOSE_FIG_PX[i], step = 20 / Math.max(d.ppm, 1e-9);
  const washes = LOOSE_WASH_M.map(() => new Path2D()), cased = new Path2D(), plain = new Path2D();
  figures.forEach((f) => {
    const show = clamp(look.count - f.nth) * f.out;
    if (show < 0.05) return;
    const [x, y] = d.P(f.x, f.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const [ax, ay] = d.P(f.x + f.way[0] * step, f.y + f.way[1] * step), n = Math.hypot(ax - x, ay - y) || 1, to: Pt = [(ax - x) / n, (ay - y) / n];
    const big = f.size * show;
    washes.forEach((w, j) => { const r = LOOSE_WASH_M[j] * d.ppm * show; w.moveTo(x + r, y); w.ellipse(x, y, r, r * 0.8, 0, 0, 7); });
    person(cased, x, y, to, long * big + 2 * LOOSE_CASE_PX[i], half * big + LOOSE_CASE_PX[i]);
    person(plain, x, y, to, long * big, half * big);
  });
  g.save();
  g.globalAlpha = look.alpha;
  g.fillStyle = `rgba(${look.ink.join(',')},${LOOSE_WASH})`; washes.forEach((w) => g.fill(w));
  g.fillStyle = `rgba(${look.edge},0.85)`; g.fill(cased);
  g.fillStyle = `rgb(${look.ink.join(',')})`; g.fill(plain);
  g.restore();
}

/** FIGURE_BIG is how many times the size of a person in a loose mass one figure of its own draws at, so
 * the eye finds it among them. */
const FIGURE_BIG = 2;

/** drawFigure draws a piece that is one person as one figure going the way it faces, in its side's
 * color with a dark edge, and notes the room it takes so no name covers it. */
export function drawFigure(d: Drawer, st: PieceAt, side: string, look: Pick<LooseLook, 'ink' | 'edge' | 'alpha'>): void {
  const g = d.g, i = d.phone ? 1 : 0, [long, half] = LOOSE_FIG_PX[i].map((v) => v * FIGURE_BIG), edge = LOOSE_CASE_PX[i] * 1.3;
  const [x, y] = d.P(st.x, st.y), step = 20 / Math.max(d.ppm, 1e-9), a = (st.face * Math.PI) / 180, r = (long / 2 / 20) * step;
  d.note([[st.x - r, st.y - r], [st.x + r, st.y - r], [st.x + r, st.y + r], [st.x - r, st.y + r]], side, look.alpha);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  const [ax, ay] = d.P(st.x + Math.cos(a) * step, st.y + Math.sin(a) * step), n = Math.hypot(ax - x, ay - y) || 1, to: Pt = [(ax - x) / n, (ay - y) / n];
  g.save();
  g.globalAlpha = look.alpha;
  for (const [more, fill] of [[edge, `rgba(${look.edge},0.9)`], [0, `rgb(${look.ink.join(',')})`]] as [number, string][]) {
    g.beginPath(); person(g, x, y, to, long + 2 * more, half + more); g.fillStyle = fill; g.fill();
  }
  g.restore();
}

/** person adds one figure to a path: a round head at the leading end and a tail to a point. */
export function person(g: CanvasPath, x: number, y: number, [dx, dy]: Pt, long: number, half: number): void {
  const hx = x + dx * long * 0.4, hy = y + dy * long * 0.4, nx = -dy * half, ny = dx * half, ex = dx * half * 1.3, ey = dy * half * 1.3;
  g.moveTo(x - dx * long * 0.6, y - dy * long * 0.6);
  g.lineTo(hx + nx, hy + ny);
  g.quadraticCurveTo(hx + nx + ex, hy + ny + ey, hx + ex, hy + ey);
  g.quadraticCurveTo(hx - nx + ex, hy - ny + ey, hx - nx, hy - ny);
  g.closePath();
}
