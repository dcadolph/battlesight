// Draws a mass, an army that fights as one loose body with no ranks: its fill, its uneven dark edge,
// the grain of people running the way it goes, and the few out ahead and behind. mass.ts holds the
// geometry. Nothing here depends on an earlier frame.

import { inView } from './behind';
import type { Outline } from './body';
import type { Drawer } from './draw';
import { noPaint } from './draw-kit';
import { drawLoose, person } from './draw-loose';
import { clamp, hash, lerp, seg } from './engine';
import type { PieceAt } from './engine';
import { inPoly, ptsBox } from './leads';
import { crowdOf, type Foe, FRAYED, frayAt } from './loose';
import { figuresGrow, figuresOf, FLECKS_MOST, flecksOf, heldAt, liftAt, type MassAt, ROUND, runnersOf, stepAt } from './mass';

type Pt = [number, number];
type Box = [number, number, number, number];
type Ink = [number, number, number];

/** MASS_EDGE is the dark warm edge every mass has, whatever its side's color, as r, g, b. Its grain,
 * its name, and a single figure share it. */
export const MASS_EDGE = '38,28,18';

/** MASS_NAME_INK is the color of a name set inside a mass. */
export const MASS_NAME_INK = `rgb(${MASS_EDGE})`;

/** SEAM_PX is the least and the most ground left showing between two masses that touch. */
const SEAM_PX: [number, number] = [3.4, 6];
/** SEAM_EDGE_PX is the dark edge drawn along that ground on the earlier mass. */
const SEAM_EDGE_PX = 1.7;
/** SEAM_NEAR_PX is how near a mass must come to another for the ground between them to be cleared. */
const SEAM_NEAR_PX = 8;

/** FLECK_AREA_PX is how many square px of a mass each fleck stands for, on a desk and on a phone. At
 * these the grain covers about a fifth of the body, so its color reads. */
const FLECK_AREA_PX: [number, number] = [53, 29];
/** FLECKS_LEAST is the fewest flecks a mass draws. */
const FLECKS_LEAST = 16;
/** FLECK_PX and FLECK_HALF_PX are a fleck's length on the move and half its width. */
const FLECK_PX: [number, number] = [7, 5];
const FLECK_HALF_PX: [number, number] = [1.25, 0.95];

/** RUN_OUT_PX is how far ahead the first people of a mass run, and TRAIL_PX how far back the last
 * ones trail. RUNNER_EVERY_PX is how much of its front each one stands for. */
const RUN_OUT_PX: [number, number] = [12, 7];
const TRAIL_PX: [number, number] = [26, 13];
const RUNNER_EVERY_PX: [number, number] = [14, 11];

/** areaOf returns the area of a screen outline in square px. */
function areaOf(o: Pt[]): number {
  let a = 0;
  for (let i = 0, j = o.length - 1; i < o.length; j = i++) a += o[j][0] * o[i][1] - o[i][0] * o[j][1];
  return Math.abs(a) / 2;
}

/** boxesTouch reports whether two boxes come within r px of each other. */
const boxesTouch = (a: Box, b: Box, r: number): boolean => a[0] - r < b[2] && b[0] - r < a[2] && a[1] - r < b[3] && b[1] - r < a[3];

/** nearRing reports whether a point lies inside an outline or within r px of it. */
function nearRing(p: Pt, ring: Pt[], r: number): boolean {
  return inPoly(p, ring) || ring.some((a, i) => {
    const b = ring[(i + 1) % ring.length], dx = b[0] - a[0], dy = b[1] - a[1];
    const u = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1));
    return Math.hypot(p[0] - a[0] - u * dx, p[1] - a[1] - u * dy) < r;
  });
}

/** cutSeam clears an uneven channel where a mass meets ones already drawn, and gives the earlier one
 * its dark edge along it, so ground shows between them and they read as two. */
function cutSeam(g: CanvasRenderingContext2D, d: Drawer, ring: Pt[], look: MassLook): void {
  const box = ptsBox(ring);
  for (const o of look.over) {
    if (!boxesTouch(box, ptsBox(o), SEAM_NEAR_PX)) continue;
    const near = ring.map((p) => nearRing(p, o, SEAM_NEAR_PX));
    if (!near.some(Boolean)) continue;
    // One stroke for each step of the outline that is near, each its own width.
    const channel = (more: number) => ring.forEach((a, i) => {
      const j = (i + 1) % ring.length;
      if (!near[i] && !near[j]) return;
      g.lineWidth = 2 * (lerp(SEAM_PX[0], SEAM_PX[1], hash(Math.floor(i / 3) + look.seed * 7)) + more);
      g.beginPath(); g.moveTo(...a); g.lineTo(...ring[j]); g.stroke();
    });
    g.save();
    g.lineCap = 'round'; g.globalAlpha = look.alpha;
    g.save(); d.trace([o], true); g.clip(); g.strokeStyle = `rgb(${MASS_EDGE})`; channel(SEAM_EDGE_PX); g.restore();
    g.globalCompositeOperation = 'destination-out';
    channel(0);
    d.trace([o], true); g.clip(); d.trace([ring], true); g.fill();
    g.restore();
  }
}

/** MassLook is what a mass is drawn with: its color, its strength on screen, whether its place comes
 * from words alone, its seed, the masses already drawn, which its own outline joins, how far it has
 * come apart, and the bodies of the other side its people go round. */
export interface MassLook {
  ink: Ink;
  alpha: number;
  soft: boolean;
  seed: number;
  over: Pt[][];
  loose: number;
  foes: Foe[];
}

/** LOOSE_SHARE is the share of its figures a mass still draws once it has come apart, so the ground
 * shows between them. */
const LOOSE_SHARE = 0.62;

/** drawMass draws one mass at scene time t. The caller notes its outline for the labels first. As it
 * comes apart its one body frays from the side it faces and its people show as the edge passes them,
 * and when a loose mass goes they thin out rather than fade. */
export function drawMass(d: Drawer, body: Outline, st: PieceAt, m: MassAt, look: MassLook, t: number): void {
  if (noPaint.has(d.g)) return;
  if (look.loose < FRAYED) drawClose(d, body, st, m, look, t);
  if (look.loose <= 0) return;
  const most = clamp((st.len * st.depth * d.ppm * d.ppm) / FLECK_AREA_PX[d.phone ? 1 : 0], FLECKS_LEAST, FLECKS_MOST), count = most * lerp(1, LOOSE_SHARE, look.loose) * lerp(1, look.alpha, seg(look.loose, 0, 0.3));
  drawLoose(d, crowdOf(body, st, m, look.loose, t, look.seed, Math.ceil(count), look.foes), { ink: look.ink, edge: MASS_EDGE, alpha: lerp(look.alpha, Math.min(1, look.alpha * 6), look.loose), count });
}

/** THIN is how much of a fraying body is left, 0 to 1, when the last of it starts to fade. */
const THIN = 0.3;

/** drawClose draws a mass as one close body, or what is left of it as it frays. */
function drawClose(d: Drawer, body: Outline, st: PieceAt, m: MassAt, look: MassLook, t: number): void {
  const g = d.g, { ink, seed } = look, desk = d.phone ? 1 : 0, last = body.front.length - 1;
  const alpha = look.alpha * (1 - seg(look.loose / FRAYED, 1 - THIN, 1));
  // The front as it was, and where it has frayed back to.
  const back = (s: number) => (look.loose > 0 ? frayAt(look.loose, s, seed) : 0);
  const frayed = body.front.map((p, i): Pt => { const u = back(i / last), q = body.rear[i]; return [lerp(p[0], q[0], u), lerp(p[1], q[1], u)]; });
  const first = body.front.map(([x, y]) => d.P(x, y)), front = frayed.map(([x, y]) => d.P(x, y)), rear = body.rear.map(([x, y]) => d.P(x, y));
  const whole = [...first, ...rear].every((p) => inView(p, d.H));
  const ring = whole ? [...front, ...rear.slice().reverse()] : d.ring([...frayed, ...body.rear.slice().reverse()]);
  if (ring.length < 3) return;
  const tint = (k: number, a: number) => `rgba(${ink.map((c) => Math.round(c * k)).join(',')},${a})`;
  const mid = first.length >> 1, [fx, fy] = first[mid], [rx, ry] = rear[mid];
  let fill: string | CanvasGradient = tint(0.98, 0.95);
  if (whole) {
    // Thick at the front and thin behind.
    fill = g.createLinearGradient(rx, ry, fx, fy);
    fill.addColorStop(0, tint(0.88, lerp(0.92, 0.6, m.go)));
    fill.addColorStop(0.45, tint(0.98, 0.97));
    fill.addColorStop(1, tint(1, 1));
  }
  g.save();
  g.globalAlpha = alpha; g.lineJoin = 'round'; g.lineCap = 'round';
  if (look.soft) {
    // A place known from words alone has no hard edge: the body fades out over a few px.
    d.trace([ring], true);
    for (const [w, a] of [[15, 0.13], [10, 0.17], [5, 0.24]]) { g.lineWidth = w * (d.phone ? 0.65 : 1); g.strokeStyle = tint(0.94, a); g.stroke(); }
  } else {
    d.trace([ring], true);
    g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 7; g.shadowOffsetX = 3; g.shadowOffsetY = 3.5;
    g.fillStyle = fill; g.fill(); g.shadowColor = 'transparent';
  }
  // The soft edge and the shadow go down first, so the seam is cut through them as well.
  cutSeam(g, d, ring, look);
  look.over.push(ring);
  d.trace([ring], true); g.fillStyle = fill; g.fill();
  if (whole) {
    const way = wayOf(d, st, m);
    drawGrain(d, first, rear, back, way, m, seed, t);
    if (!look.soft) {
      d.trace([rear]); g.lineWidth = 1.3; g.strokeStyle = `rgba(${MASS_EDGE},${lerp(0.85, 0.5, m.go)})`; g.stroke();
      d.trace([front]); g.lineWidth = 2; g.strokeStyle = `rgba(${MASS_EDGE},0.95)`; g.stroke();
    } else {
      d.trace([front]); g.setLineDash([2.5, 5]); g.lineWidth = 1.5; g.strokeStyle = `rgba(${MASS_EDGE},0.6)`; g.stroke(); g.setLineDash([]);
    }
    drawRunners(d, front, rear, st, way, m, look, desk);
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

/** within returns the screen point at share u across a mass and v from its rear, 0, to its front, 1. */
function within(front: Pt[], rear: Pt[], u: number, v: number): Pt {
  const s = Math.min(front.length - 1 - 1e-6, stepAt(u)), j = Math.floor(s), q = s - j;
  return [0, 1].map((c) => lerp(lerp(rear[j][c], rear[j + 1][c], q), lerp(front[j][c], front[j + 1][c], q), v)) as Pt;
}

/** drawGrain fills a mass with its people, in one dark path and one pale. Each stands at a fixed
 * share of the body, so they move as it does, and each draws longer the faster it goes. At a held front
 * half of them go down out of sight and the rest lie every way. back is how far the front has frayed
 * at a share along it, and those it has passed are out of the body. */
function drawGrain(d: Drawer, front: Pt[], rear: Pt[], back: (s: number) => number, way: Pt, m: MassAt, seed: number, t: number): void {
  const g = d.g, i = d.phone ? 1 : 0, last = front.length - 1;
  const n = clamp(areaOf([...front, ...rear.slice().reverse()]) / FLECK_AREA_PX[i], FLECKS_LEAST, FLECKS_MOST);
  const lift = liftAt(seed, t), flecks = flecksOf(seed), long = FLECK_PX[i] * lerp(0.5, 1, m.go);
  const turn = lerp(0.6, 0.22, m.go), dark = new Path2D(), pale = new Path2D();
  for (let k = 0; k < Math.min(Math.ceil(n), flecks.length); k++) {
    // The last one grows in, so none pops as the camera nears.
    const f = flecks[k], held = heldAt(f, m.pin, lift), show = Math.min(1, n - k) * (f.gap < 0.5 ? 1 - held : 1) * (f.v < 1 - back(stepAt(f.u) / last) ? 1 : 0);
    if (show < 0.05) continue;
    const [x, y] = within(front, rear, f.u, f.v), off = f.turn * lerp(turn, Math.PI, held);
    const c = Math.cos(off), z = Math.sin(off), to: Pt = [way[0] * c - way[1] * z, way[0] * z + way[1] * c];
    person(k % 3 ? dark : pale, x, y, to, long * f.size * show, FLECK_HALF_PX[i] * f.size * show);
  }
  g.fillStyle = `rgba(${MASS_EDGE},0.36)`; g.fill(pale);
  g.fillStyle = `rgba(${MASS_EDGE},0.7)`; g.fill(dark);
}

/** drawRunners draws the few people out ahead of a mass on the move and the few who trail it, in its
 * color on a dark casing. None shows while it stands, held by fire the ones in front stay there, and
 * once it frays they are part of the crowd. */
function drawRunners(d: Drawer, front: Pt[], rear: Pt[], st: PieceAt, way: Pt, m: MassAt, look: MassLook, i: number): void {
  const out = Math.max(m.go, m.pin) * (1 - seg(look.loose, 0, 0.15)), trail = Math.max(m.go, st.broken ? 1 : st.waver);
  if (Math.max(out, trail) < 0.05) return;
  const g = d.g, last = front.length - 1, wide = Math.hypot(front[last][0] - front[0][0], front[last][1] - front[0][1]);
  const n = Math.round(clamp(wide / RUNNER_EVERY_PX[i], 3, 16)), at: [Pt, number][] = [];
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
    at.forEach(([[x, y], show], k) => person(g, x, y, way, ((k % 3 ? 1 : 0.75) * long + grow * 2) * show, (half + grow) * show));
    g.fillStyle = style; g.fill();
  }
}

/** FIGURE_PX and FIGURE_HALF_PX are the length and half the width of one person of a loose group, on a
 * desk and on a phone. FIGURE_CASE_PX is the dark casing round each. */
const FIGURE_PX: [number, number] = [11, 9];
const FIGURE_HALF_PX: [number, number] = [2.1, 1.8];
const FIGURE_CASE_PX = 1.2;
/** FIGURE_TURN is the most a person of a loose group faces off the group's way, in radians. */
const FIGURE_TURN = 0.5;

/** figuresAt returns where a loose group stands, grown to its least width on screen when it is far
 * off, and as deep as it is loose. */
export function figuresAt(d: Drawer, st: PieceAt): PieceAt {
  const r = (st.face * Math.PI) / 180, hx = (Math.sin(r) * st.len) / 2, hy = (Math.cos(r) * st.len) / 2;
  const a = d.P(st.x + hx, st.y - hy), b = d.P(st.x - hx, st.y + hy), k = figuresGrow(Math.hypot(b[0] - a[0], b[1] - a[1]));
  return { ...st, len: st.len * k, depth: st.depth * k };
}

/** drawFigures draws a loose group one person at a time, in its color on a dark casing. st is where
 * figuresAt puts it. */
export function drawFigures(d: Drawer, st: PieceAt, m: MassAt, n: number, look: MassLook): void {
  const g = d.g, i = d.phone ? 1 : 0, r = (st.face * Math.PI) / 180, ca = Math.cos(r), sa = Math.sin(r);
  if (noPaint.has(g)) return;
  const way = wayOf(d, st, m), long = FIGURE_PX[i], half = FIGURE_HALF_PX[i];
  const at = figuresOf(n, look.seed).map(([u, v]) => d.P(st.x + (v - 0.5) * st.depth * ca - u * st.len * sa, st.y + (v - 0.5) * st.depth * sa + u * st.len * ca));
  g.save();
  for (const [grow, style] of [[FIGURE_CASE_PX, `rgba(${MASS_EDGE},0.95)`], [0, `rgb(${look.ink.join(',')})`]] as const) {
    // The casing goes first as the group fades, so no dark outlines are left behind.
    g.globalAlpha = grow ? look.alpha ** 3 : look.alpha;
    g.beginPath();
    at.forEach((p, k) => {
      if (!inView(p, d.H)) return;
      const a = FIGURE_TURN * (2 * hash(look.seed * 7 + k * 13) - 1), c = Math.cos(a), s = Math.sin(a);
      person(g, p[0], p[1], [way[0] * c - way[1] * s, way[0] * s + way[1] * c], long + grow * 2.4, half + grow);
    });
    g.fillStyle = style; g.fill();
  }
  g.restore();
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
