// A held line at one moment: the stretches drawn, the pressed stretch that takes the seam, and
// the frayed ends at a gap, all in frame meters, and how the line thins in a close shot. Pure, so
// the overlay and the checks share it. The Go checker in internal/battles/validate_held.go draws
// the same stretches to find a body that crosses the line.

import { io, lerp, seg, toXY } from './engine.ts';
import type { Frame } from './engine.ts';
import type { Chapter, Fixture } from './types.ts';

type Pt = [number, number];

/** SEAM_FADE_MS is how long a bend's seam takes to die out after the bend ends. */
export const SEAM_FADE_MS = 1500;
/** MOVED_M is the least a point must move in a bend, in meters, for its stretch to be pressed. */
export const MOVED_M = 1;
/** FIELD_PPM and CLOSE_PPM bound the shot by its pixels per meter: at or under FIELD_PPM the
 * line is drawn at its field width, at or over CLOSE_PPM at its close width, eased between. At
 * Gettysburg's latitude they fall near map zoom 14.4 and 15.2. */
export const FIELD_PPM = 0.35;
export const CLOSE_PPM = 0.6;
/** The line and its dark casing in px, and its strength, in the field shot and the close shot. */
export const FIELD_LINE_PX = 3;
export const FIELD_CASING_PX = 6;
export const CLOSE_LINE_PX = 2.5;
export const CLOSE_CASING_PX = 5;
export const CLOSE_ALPHA = 0.7;

/** A stretch's end at an open gap: edge is where the gap starts, base is where the solid line
 * stops, short of the edge by the fray, and into points along the line into the gap. */
export interface HeldEnd {
  edge: Pt;
  base: Pt;
  into: Pt;
  /** open is how far the gap has opened, 0 to 1. */
  open: number;
  /** alpha is how strongly the line beside the gap shows, 0 to 1. */
  alpha: number;
}

/** A held line at one moment, in frame meters. */
export interface HeldAt {
  /** stretches are the solid runs of line drawn. */
  stretches: Pt[][];
  /** alphas are how strongly each stretch shows, 0 to 1. */
  alphas: number[];
  /** seams are the pressed runs of a bend, each with its strength from 0 to 1 and the unit
   * direction the press came from, which is the face the seam lies on. */
  seams: { line: Pt[]; a: number; toward: Pt }[];
  /** ends are the frayed ends at every open gap. */
  ends: HeldEnd[];
}

/** HeldView is the camera's view at one moment, as held lines matter to it: which view of the chapter
 * it is, whether the camera is moving, and every held line drawn at some time while the view lasts,
 * in frame meters, with the side that holds it. */
export interface HeldView {
  i: number;
  moving: boolean;
  lines: HeldRun[];
}

/** HeldRun is one run of a held line and the side that holds it. */
export interface HeldRun {
  side: string;
  pts: Pt[];
}

/** HELD_LOOKS are the shares of a view's time its held lines are read at, so one that forms, bends,
 * or fades in it counts from the start of the view. */
const HELD_LOOKS = [0, 0.5, 1];
/** heldLines keeps the held lines of each view of a chapter, which do not change. */
const heldLines = new WeakMap<Chapter, Map<number, HeldRun[]>>();

/** heldView returns the view at t and its held lines, or null in a chapter with none. A view starts
 * as the camera leaves the one before it. */
export function heldView(f: Frame, ch: Chapter, t: number): HeldView | null {
  const held = (ch.fixtures ?? []).filter(isHeld);
  if (!held.length) return null;
  const moves = ch.camera.beats.map((b): [number, number] => ('t' in b ? [b.t, b.t] : [b.from, b.to])).sort((a, b) => a[0] - b[0]);
  const i = moves.reduce((n, m, k) => (t >= m[0] ? k : n), 0), from = moves[i][0], to = moves[i + 1]?.[0] ?? ch.endMs;
  const tilts = (ch.camera.tilt ?? []).flatMap((w) => [w.in, w.out]);
  let kept = heldLines.get(ch);
  if (!kept) heldLines.set(ch, (kept = new Map()));
  let lines = kept.get(i);
  if (!lines) {
    const all = HELD_LOOKS.flatMap((u) => held.flatMap((fx) => heldAt(f, fx, lerp(from, to, u)).stretches.map((pts) => ({ side: fx.side ?? '', pts }))));
    kept.set(i, (lines = [...new Map(all.map((s) => [JSON.stringify(s), s])).values()]));
  }
  return { i, moving: [...moves, ...tilts].some(([a, b]) => t >= a && t < b), lines };
}

/** isHeld reports whether a fixture is a held line that can be drawn. */
export function isHeld(fx: Fixture): boolean {
  return fx.role === 'held' && (fx.line?.length ?? 0) > 1;
}

/** heldShape returns a held line's points at t, and the bend whose seam shows, if any: each bend
 * moves the points from the shape before it to its own, eased in and out across its window, and
 * the shape it leaves lasts. A pressed segment has a point that the bend moves. The press comes
 * from the side the points move away from. */
export function heldShape(f: Frame, fx: Fixture, t: number): { shape: Pt[]; pressed: number[]; seam: number; toward: Pt } {
  let shape = (fx.line ?? []).map((p) => toXY(f, p));
  let pressed: number[] = [], seam = 0, toward: Pt = [0, 0];
  for (const s of fx.states ?? []) {
    if (s.kind !== 'bent' || s.line?.length !== shape.length || t <= s.from) continue;
    const to = s.line.map((p) => toXY(f, p)), u = io(seg(t, s.from, s.to));
    const moved = to.map((q, i) => Math.hypot(q[0] - shape[i][0], q[1] - shape[i][1]) >= MOVED_M);
    if (t < s.to + SEAM_FADE_MS) {
      pressed = moved.slice(1).flatMap((m, i) => (m || moved[i] ? [i] : []));
      seam = t <= s.to ? 1 : 1 - (t - s.to) / SEAM_FADE_MS;
      const back = to.reduce<Pt>((m, q, i) => (moved[i] ? [m[0] + shape[i][0] - q[0], m[1] + shape[i][1] - q[1]] : m), [0, 0]);
      const n = Math.hypot(back[0], back[1]) || 1;
      toward = [back[0] / n, back[1] / n];
    }
    shape = shape.map((p, i) => [lerp(p[0], to[i][0], u), lerp(p[1], to[i][1], u)]);
  }
  return { shape, pressed, seam, toward };
}

/** heldFade returns how strongly a held line is drawn at t, from 1 to 0: full until a fade
 * starts, eased out across its window, and gone after. */
export function heldFade(fx: Fixture, t: number): number {
  const s = (fx.states ?? []).find((x) => x.kind === 'fading' && !x.gap);
  return s ? 1 - io(seg(t, s.from, s.to)) : 1;
}

/** partFade returns how strongly the part of a held line at a share of its length shows at t, from
 * 1 to 0, by the fades that take only a part of the line. */
export function partFade(fx: Fixture, share: number, t: number): number {
  return (fx.states ?? []).reduce((m, s) => (s.kind === 'fading' && s.gap && share >= s.gap[0] && share <= s.gap[1] ? Math.min(m, 1 - io(seg(t, s.from, s.to))) : m), 1);
}

/** heldKeep returns the shares of a held line's length drawn at t, as rising intervals from 0 to
 * 1, and each gap open at t with how far it has opened. A line that forms is drawn from its
 * first point to the share formed, eased across the window, and not at all before it. A gap
 * opens from its middle outward, eased across its window. A line that fades is drawn until its
 * fade ends, and not at all after, and so is a part of it that fades by itself. */
export function heldKeep(fx: Fixture, t: number): { keep: [number, number][]; gaps: { a: number; b: number; open: number }[] } {
  let formed = 1;
  for (const s of fx.states ?? []) {
    if (s.kind === 'forming') formed = io(seg(t, s.from, s.to));
    else if (s.kind === 'fading' && !s.gap && t >= s.to) formed = 0;
  }
  if (formed <= 0) return { keep: [], gaps: [] };
  let keep: [number, number][] = [[0, formed]];
  const gaps: { a: number; b: number; open: number }[] = [];
  for (const s of fx.states ?? []) {
    if (s.kind === 'fading' && s.gap && t >= s.to) keep = cutInterval(keep, s.gap[0], s.gap[1]);
    if (s.kind !== 'broken' || !s.gap || t <= s.from) continue;
    const open = io(seg(t, s.from, s.to)), mid = (s.gap[0] + s.gap[1]) / 2, half = ((s.gap[1] - s.gap[0]) / 2) * open;
    if (half <= 0) continue;
    keep = cutInterval(keep, mid - half, mid + half);
    gaps.push({ a: mid - half, b: mid + half, open });
  }
  return { keep, gaps };
}

/** heldAt returns a held line at t. fray is how far short of a gap's edge the solid line stops,
 * in meters, at a gap fully open. */
export function heldAt(f: Frame, fx: Fixture, t: number, fray = 0): HeldAt {
  const { shape, pressed, seam, toward } = heldShape(f, fx, t);
  const { keep, gaps } = heldKeep(fx, t);
  const cum = cumulative(shape), total = cum[cum.length - 1];
  if (!total || !keep.length) return { stretches: [], alphas: [], seams: [], ends: [] };
  let formed = 1;
  for (const s of fx.states ?? []) if (s.kind === 'forming') formed = io(seg(t, s.from, s.to));
  // The solid line stops short of each open gap's edges by the fray, which grows as the gap opens.
  let solid = keep;
  const ends: HeldEnd[] = [];
  for (const g of gaps) {
    const trim = (fray * g.open) / total;
    const before = partFade(fx, g.a - EDGE, t), after = partFade(fx, g.b + EDGE, t);
    if (g.a > 0 && g.a < formed && before > 0) {
      const base = Math.max(0, g.a - trim);
      solid = cutInterval(solid, base, g.a);
      ends.push({ edge: pointAt(shape, cum, g.a * total), base: pointAt(shape, cum, base * total), into: dirAt(shape, cum, g.a * total, 1), open: g.open, alpha: before });
    }
    if (g.b < formed && after > 0) {
      const base = Math.min(formed, g.b + trim);
      solid = cutInterval(solid, g.b, base);
      ends.push({ edge: pointAt(shape, cum, g.b * total), base: pointAt(shape, cum, base * total), into: dirAt(shape, cum, g.b * total, -1), open: g.open, alpha: after });
    }
  }
  const seams: { line: Pt[]; a: number; toward: Pt }[] = [];
  if (seam > 0) {
    for (const [a, b] of runs(pressed)) {
      for (const k of keep) {
        const lo = Math.max(k[0], cum[a] / total), hi = Math.min(k[1], cum[b + 1] / total);
        if (hi > lo) seams.push({ line: cutShares(shape, cum, lo, hi), a: seam, toward });
      }
    }
  }
  // A part on its way out is its own stretch, so it can show fainter than the line beside it.
  for (const s of fx.states ?? []) if (s.kind === 'fading' && s.gap && t > s.from && t < s.to) solid = s.gap.reduce(splitAt, solid);
  return { stretches: solid.map(([a, b]) => cutShares(shape, cum, a, b)), alphas: solid.map(([a, b]) => partFade(fx, (a + b) / 2, t)), seams, ends };
}

/** HeldInk is how a held line is drawn: its width and its casing's width in px, and its
 * strength from 0 to 1. */
export interface HeldInk {
  line: number;
  casing: number;
  alpha: number;
}

/** heldInk returns the line's ink for a shot drawn at ppm pixels per meter: full in the field
 * shot, a little thinner and lighter in the close shot, where the bars carry the frame. */
export function heldInk(ppm: number): HeldInk {
  const c = io(seg(ppm, FIELD_PPM, CLOSE_PPM));
  return { line: lerp(FIELD_LINE_PX, CLOSE_LINE_PX, c), casing: lerp(FIELD_CASING_PX, CLOSE_CASING_PX, c), alpha: lerp(1, CLOSE_ALPHA, c) };
}

/** FRAY_INK is the ink a gap's frayed ends are drawn in at every shot: the field shot's, at full
 * strength, so a break reads at any zoom. */
export const FRAY_INK: Readonly<HeldInk> = { line: FIELD_LINE_PX, casing: FIELD_CASING_PX, alpha: 1 };

/** EDGE is how far past a gap's edge the line beside it is read, as a share of its length. */
const EDGE = 1e-6;

/** splitAt cuts the interval that holds a share into two at it. */
function splitAt(keep: [number, number][], at: number): [number, number][] {
  return keep.flatMap(([a, b]): [number, number][] => (at > a && at < b ? [[a, at], [at, b]] : [[a, b]]));
}

/** cutInterval removes the open stretch from a to b from rising intervals. */
export function cutInterval(keep: [number, number][], a: number, b: number): [number, number][] {
  if (b <= a) return keep;
  const out: [number, number][] = [];
  for (const [k0, k1] of keep) {
    if (b <= k0 || a >= k1) {
      out.push([k0, k1]);
      continue;
    }
    if (a > k0) out.push([k0, a]);
    if (b < k1) out.push([b, k1]);
  }
  return out;
}

/** cumulative returns the length along a polyline to each of its points. */
function cumulative(shape: Pt[]): number[] {
  const cum = [0];
  for (let i = 1; i < shape.length; i++) cum.push(cum[i - 1] + Math.hypot(shape[i][0] - shape[i - 1][0], shape[i][1] - shape[i - 1][1]));
  return cum;
}

/** pointAt returns the point d meters along a polyline. */
function pointAt(shape: Pt[], cum: number[], d: number): Pt {
  for (let i = 1; i < shape.length; i++) {
    if (d <= cum[i] || i === shape.length - 1) {
      const l = cum[i] - cum[i - 1], u = l > 0 ? Math.max(0, Math.min(1, (d - cum[i - 1]) / l)) : 0;
      return [lerp(shape[i - 1][0], shape[i][0], u), lerp(shape[i - 1][1], shape[i][1], u)];
    }
  }
  return shape[shape.length - 1];
}

/** dirAt returns the unit direction of a polyline d meters along it, forward for 1 and backward
 * for -1. */
function dirAt(shape: Pt[], cum: number[], d: number, way: 1 | -1): Pt {
  let i = 1;
  while (i < shape.length - 1 && d > cum[i]) i++;
  const dx = shape[i][0] - shape[i - 1][0], dy = shape[i][1] - shape[i - 1][1], n = Math.hypot(dx, dy) || 1;
  return [(way * dx) / n, (way * dy) / n];
}

/** cutShares returns the stretch of a polyline from share a to share b of its length: the point
 * at a, the corners inside, and the point at b. */
function cutShares(shape: Pt[], cum: number[], a: number, b: number): Pt[] {
  const total = cum[cum.length - 1], out: Pt[] = [pointAt(shape, cum, a * total)];
  for (let i = 1; i < shape.length - 1; i++) if (cum[i] > a * total && cum[i] < b * total) out.push(shape[i]);
  out.push(pointAt(shape, cum, b * total));
  return out;
}

/** runs groups rising segment indexes into runs of neighbors, each as its first and last. */
function runs(idx: number[]): [number, number][] {
  const out: [number, number][] = [];
  for (const i of idx) {
    const last = out[out.length - 1];
    if (last && last[1] === i - 1) last[1] = i;
    else out.push([i, i]);
  }
  return out;
}
