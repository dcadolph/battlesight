// Draws a mass, an army that fights as one loose body with no ranks: its fill, its uneven dark edge,
// the grain of people running the way it goes, and the few out ahead and behind. mass.ts holds the
// geometry. Nothing here depends on an earlier frame.

import { inView } from './behind';
import type { Outline } from './body';
import type { Drawer } from './draw';
import { noPaint } from './draw-kit';
import { clamp, lerp } from './engine';
import type { PieceAt } from './engine';
import { inPoly, ptsBox } from './leads';
import { FLECKS_MOST, flecksOf, type MassAt, ROUND, runnersOf, stepAt, thinned } from './mass';

type Pt = [number, number];
type Box = [number, number, number, number];
type Ink = [number, number, number];

/** MASS_EDGE is the dark warm edge every mass has, whatever its side's color, as r, g, b. Its grain
 * and its name share it. */
const MASS_EDGE = '38,28,18';

/** MASS_NAME_INK is the color of a name set inside a mass. */
export const MASS_NAME_INK = `rgb(${MASS_EDGE})`;

/** SEAM_PX is the ground left showing between two masses that touch. */
const SEAM_PX = 3;

/** FLECK_AREA_PX is how many square px of a mass each fleck stands for, on a desk and on a phone. */
const FLECK_AREA_PX: [number, number] = [30, 20];
/** FLECKS_LEAST is the fewest flecks a mass draws. */
const FLECKS_LEAST = 16;
/** FLECK_PX and FLECK_HALF_PX are a fleck's length on the move and half its width. */
const FLECK_PX: [number, number] = [8, 5.6];
const FLECK_HALF_PX: [number, number] = [1.6, 1.15];

/** RUN_OUT_PX is how far ahead the first people of a mass run, and TRAIL_PX how far back the last
 * ones trail. RUNNER_EVERY_PX is how much of its front each one stands for. */
const RUN_OUT_PX: [number, number] = [12, 7];
const TRAIL_PX: [number, number] = [26, 13];
const RUNNER_EVERY_PX: [number, number] = [14, 11];

/** tear adds a person on the move to a path: a round head at the leading end and a tail to a point. */
function tear(g: CanvasPath, x: number, y: number, [dx, dy]: Pt, long: number, half: number): void {
  const hx = x + dx * long * 0.4, hy = y + dy * long * 0.4, nx = -dy * half, ny = dx * half, ex = dx * half * 1.3, ey = dy * half * 1.3;
  g.moveTo(x - dx * long * 0.6, y - dy * long * 0.6);
  g.lineTo(hx + nx, hy + ny);
  g.quadraticCurveTo(hx + nx + ex, hy + ny + ey, hx + ex, hy + ey);
  g.quadraticCurveTo(hx - nx + ex, hy - ny + ey, hx - nx, hy - ny);
  g.closePath();
}

/** areaOf returns the area of a screen outline in square px. */
function areaOf(o: Pt[]): number {
  let a = 0;
  for (let i = 0, j = o.length - 1; i < o.length; j = i++) a += o[j][0] * o[i][1] - o[i][0] * o[j][1];
  return Math.abs(a) / 2;
}

/** boxesTouch reports whether two boxes come within r px of each other. */
const boxesTouch = (a: Box, b: Box, r: number): boolean => a[0] - r < b[2] && b[0] - r < a[2] && a[1] - r < b[3] && b[1] - r < a[3];

/** cutSeam clears a thin channel where a mass laps over ones already drawn, so ground shows between
 * them and they read as two. */
function cutSeam(g: CanvasRenderingContext2D, d: Drawer, ring: Pt[], over: Pt[][], alpha: number): void {
  const box = ptsBox(ring);
  for (const o of over) {
    if (!boxesTouch(box, ptsBox(o), SEAM_PX)) continue;
    g.save();
    g.globalCompositeOperation = 'destination-out';
    // The earlier edge is drawn half outside its outline, so the cut takes in that half too.
    d.trace([o], true); g.clip();
    d.trace([ring], true);
    g.globalAlpha = alpha; g.lineJoin = 'round'; g.lineWidth = 2 * (SEAM_PX + 1.2); g.stroke(); g.fill();
    g.restore();
  }
}

/** MassLook is what a mass is drawn with: its color, its strength on screen, whether its place comes
 * from words alone, its seed, and the masses already drawn, which its own outline joins. */
export interface MassLook {
  ink: Ink;
  alpha: number;
  soft: boolean;
  seed: number;
  over: Pt[][];
}

/** drawMass draws one mass. The caller notes its outline for the labels first. */
export function drawMass(d: Drawer, body: Outline, st: PieceAt, m: MassAt, look: MassLook): void {
  const g = d.g, { ink, alpha, seed } = look, desk = d.phone ? 1 : 0;
  if (noPaint.has(g)) return;
  const front = body.front.map(([x, y]) => d.P(x, y)), rear = body.rear.map(([x, y]) => d.P(x, y));
  const whole = [...front, ...rear].every((p) => inView(p, d.H));
  const ring = whole ? [...front, ...rear.slice().reverse()] : d.ring([...body.front, ...body.rear.slice().reverse()]);
  if (ring.length < 3) return;
  cutSeam(g, d, ring, look.over, alpha);
  look.over.push(ring);

  const tint = (k: number, a: number) => `rgba(${ink.map((c) => Math.round(c * k)).join(',')},${a})`;
  const mid = front.length >> 1, [fx, fy] = front[mid], [rx, ry] = rear[mid];
  let fill: string | CanvasGradient = tint(0.97, 0.92);
  if (whole) {
    // Thick at the front and thin behind. Fire thins the front.
    fill = g.createLinearGradient(rx, ry, fx, fy);
    fill.addColorStop(0, tint(0.84, lerp(0.86, 0.5, m.go)));
    fill.addColorStop(0.45, tint(0.95, 0.95 - 0.1 * m.pin));
    fill.addColorStop(1, tint(1, 1 - 0.62 * m.pin));
  }
  g.save();
  g.globalAlpha = alpha; g.lineJoin = 'round'; g.lineCap = 'round';
  if (look.soft) {
    // A place known from words alone has no hard edge: the body fades out over a few px.
    d.trace([ring], true);
    for (const [w, a] of [[15, 0.13], [10, 0.17], [5, 0.24]]) { g.lineWidth = w * (d.phone ? 0.65 : 1); g.strokeStyle = tint(0.94, a); g.stroke(); }
    g.fillStyle = fill; g.fill();
  } else {
    d.trace([ring], true);
    g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 7; g.shadowOffsetX = 3; g.shadowOffsetY = 3.5;
    g.fillStyle = fill; g.fill(); g.shadowColor = 'transparent';
  }
  if (whole) {
    drawGrain(d, front, rear, areaOf(ring), st, m, seed);
    if (!look.soft) {
      d.trace([rear]); g.lineWidth = 1.3; g.strokeStyle = `rgba(${MASS_EDGE},${lerp(0.85, 0.5, m.go)})`; g.stroke();
      d.trace([front]); g.lineWidth = lerp(2, 1.4, m.pin); g.strokeStyle = `rgba(${MASS_EDGE},${0.95 - 0.35 * m.pin})`; g.stroke();
    } else {
      d.trace([front]); g.setLineDash([2.5, 5]); g.lineWidth = 1.5; g.strokeStyle = `rgba(${MASS_EDGE},0.6)`; g.stroke(); g.setLineDash([]);
    }
    drawRunners(d, front, rear, st, m, look, desk);
  } else if (!look.soft) {
    d.trace([ring], true); g.lineWidth = 2.2; g.strokeStyle = `rgb(${MASS_EDGE})`; g.stroke();
  }
  g.restore();
}

/** wayOf returns the unit screen vector a mass travels along. */
function wayOf(d: Drawer, st: PieceAt, m: MassAt): Pt {
  const step = 20 / Math.max(d.ppm, 1e-9), a = d.P(st.x, st.y), b = d.P(st.x + m.way[0] * step, st.y + m.way[1] * step);
  const dx = b[0] - a[0], dy = b[1] - a[1], n = Math.hypot(dx, dy) || 1;
  return [dx / n, dy / n];
}

/** drawGrain fills a mass with its people, in one dark path and one pale. Each stands at a fixed
 * share of the body, so they move as it does, and each draws longer the faster it goes. */
function drawGrain(d: Drawer, front: Pt[], rear: Pt[], area: number, st: PieceAt, m: MassAt, seed: number): void {
  const g = d.g, i = d.phone ? 1 : 0, n = clamp(area / FLECK_AREA_PX[i], FLECKS_LEAST, FLECKS_MOST), way = wayOf(d, st, m);
  const flecks = flecksOf(seed), long = FLECK_PX[i] * lerp(0.5, 1, m.go), last = front.length - 1;
  const turn = lerp(0.6, 0.22, m.go), dark = new Path2D(), pale = new Path2D();
  for (let k = 0; k < Math.min(Math.ceil(n), flecks.length); k++) {
    // The last one grows in, so none pops as the camera nears.
    const f = flecks[k], show = Math.min(1, n - k) * thinned(f, m.pin);
    if (show < 0.05) continue;
    const s = Math.min(last - 1e-6, stepAt(f.u)), j = Math.floor(s), q = s - j;
    const v = f.v + 0.025 * m.go * Math.sin(m.gone / 11 + k * 2.4);
    const ax = lerp(rear[j][0], rear[j + 1][0], q), ay = lerp(rear[j][1], rear[j + 1][1], q);
    const bx = lerp(front[j][0], front[j + 1][0], q), by = lerp(front[j][1], front[j + 1][1], q);
    const c = Math.cos(f.turn * turn), z = Math.sin(f.turn * turn), to: Pt = [way[0] * c - way[1] * z, way[0] * z + way[1] * c];
    tear(k % 3 ? dark : pale, lerp(ax, bx, v), lerp(ay, by, v), to, long * f.size * show, FLECK_HALF_PX[i] * f.size * show);
  }
  g.fillStyle = `rgba(${MASS_EDGE},0.36)`; g.fill(pale);
  g.fillStyle = `rgba(${MASS_EDGE},0.7)`; g.fill(dark);
}

/** drawRunners draws the few people out ahead of a mass on the move and the few who trail it, in its
 * color on a dark casing. None shows while it stands. */
function drawRunners(d: Drawer, front: Pt[], rear: Pt[], st: PieceAt, m: MassAt, look: MassLook, i: number): void {
  const out = m.go * (1 - m.pin), trail = Math.max(m.go, st.broken ? 1 : st.waver);
  if (Math.max(out, trail) < 0.05) return;
  const g = d.g, last = front.length - 1, wide = Math.hypot(front[last][0] - front[0][0], front[last][1] - front[0][1]);
  const n = Math.round(clamp(wide / RUNNER_EVERY_PX[i], 3, 16)), way = wayOf(d, st, m), at: [Pt, number][] = [];
  for (const [line, from, far, show, seed] of [[front, rear, RUN_OUT_PX[i], out, 5], [rear, front, TRAIL_PX[i], trail, 8]] as const) {
    if (show < 0.05) continue;
    for (const r of runnersOf(n, look.seed * 4 + seed)) {
      const j = Math.round(stepAt(r.u)), [x, y] = line[j], dx = x - from[j][0], dy = y - from[j][1], len = Math.hypot(dx, dy) || 1, far1 = 3 + r.off * far * show;
      at.push([[x + (dx / len) * far1, y + (dy / len) * far1], show]);
    }
  }
  const long = FLECK_PX[i] * 0.85, half = FLECK_HALF_PX[i] * 1.1;
  for (const [grow, style] of [[1.1, `rgba(${MASS_EDGE},0.85)`], [0, `rgb(${look.ink.join(',')})`]] as const) {
    g.beginPath();
    at.forEach(([[x, y], show], k) => tear(g, x, y, way, ((k % 3 ? 1 : 0.75) * long + grow * 2) * show, (half + grow) * show));
    g.fillStyle = style; g.fill();
  }
}

/** NAME_ROOM_PX is the room a name keeps from the edge of the mass it is set in. */
const NAME_ROOM_PX = 3;

/** holdsName reports whether a name's box fits inside a mass around its middle. It is measured
 * against a plain outline that does not ripple, so a name never flickers in and out. */
export function holdsName(d: Drawer, st: PieceAt, b: Box): boolean {
  const r = (st.face * Math.PI) / 180, ca = Math.cos(r), sa = Math.sin(r), ring: Pt[] = [];
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a);
    // An oval drawn out toward its corners, as the mass's own outline is.
    const f = 0.5 * st.depth * Math.sign(c) * Math.pow(Math.abs(c), 2 / ROUND) * 0.94, x = 0.5 * st.len * Math.sign(s) * Math.pow(Math.abs(s), 2 / ROUND);
    const p = d.P(st.x + f * ca - x * sa, st.y + f * sa + x * ca);
    if (!inView(p, d.H)) return false;
    ring.push(p);
  }
  const [x0, y0, x1, y1] = [b[0] - NAME_ROOM_PX, b[1], b[2] + NAME_ROOM_PX, b[3]];
  return ([[x0, y0], [x1, y0], [x1, y1], [x0, y1], [(x0 + x1) / 2, y0], [(x0 + x1) / 2, y1]] as Pt[]).every((p) => inPoly(p, ring));
}

/** NAME_GAP_PX is the room between a mass's rear and a name set behind it. */
const NAME_GAP_PX = 9;

/** nameBehind returns the middle of a name set behind a mass, away from what it faces, with its box
 * clear of the body. wide and tall are the box's size. */
export function nameBehind(d: Drawer, st: PieceAt, wide: number, tall: number): Pt {
  const r = (st.face * Math.PI) / 180, back = st.depth * 0.56, [ax, ay] = d.P(st.x, st.y);
  const [bx, by] = d.P(st.x - Math.cos(r) * back, st.y - Math.sin(r) * back), n = Math.hypot(bx - ax, by - ay) || 1;
  const dx = (bx - ax) / n, dy = (by - ay) / n, out = Math.min(wide / 2 / Math.max(Math.abs(dx), 1e-6), tall / 2 / Math.max(Math.abs(dy), 1e-6));
  // A wide body seen at a slant reaches past its middle, so the box also clears its rear corners.
  const [cx, cy] = d.P(st.x - Math.cos(r) * back - Math.sin(r) * st.len * 0.35, st.y - Math.sin(r) * back + Math.cos(r) * st.len * 0.35);
  const slope = Math.abs((cx - bx) * dy - (cy - by) * dx) < 1e-6 ? 0 : Math.abs(((cx - bx) * dx + (cy - by) * dy) / ((cx - bx) * dy - (cy - by) * dx));
  const span = slope * Math.min(Math.abs(dy) * (wide / 2) + Math.abs(dx) * (tall / 2), Math.hypot(cx - bx, cy - by));
  return [bx + dx * (out + NAME_GAP_PX + span), by + dy * (out + NAME_GAP_PX + span)];
}
