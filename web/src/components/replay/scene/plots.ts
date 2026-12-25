// A burial plot at one moment: the ground it covers on the cemetery's plan, the headstones that
// stand in its rows, and how many of them are raised. Pure, so the overlay and the tests share it.
// The Go checker's S20 holds a plot's windows in order, so a plot never empties and never fills
// before it is laid.

import { clamp, io, lerp, seg } from './engine.ts';
import type { Fixture, LatLon, PlotWedge } from './types.ts';

/** PLOT_FADE_PPM bounds the scale, in px per meter at the plot, over which the stones and the section
 * names fade in: gone at or under the first, whole at or over the second. Under it the rows would
 * merge into a blot, so each section draws as one pale shape instead. */
export const PLOT_FADE_PPM: [number, number] = [0.4, 0.8];
/** PLOT_LEAST_PX is the least radius on screen the sections draw at, so the half circles still read
 * from far off. */
export const PLOT_LEAST_PX = 13;
/** SINGLE_STONE_PPM is the least scale, in px per meter, at which each grave has its own stone. */
export const SINGLE_STONE_PPM = 3;
/** GRAVES_PER_STONE is how many graves one stone stands for under SINGLE_STONE_PPM. The chapter's
 * note says so. */
export const GRAVES_PER_STONE = 4;
/** ARC_STEP_DEG is the widest turn drawn as one straight piece along a plot's curve. */
const ARC_STEP_DEG = 4;
/** M_PER_DEG is the ground's meters per degree of latitude. */
const M_PER_DEG = 111320;

/** A plot at one moment: laid is how much of its outline has drawn on, share how much of it is
 * filled, both 0 to 1. */
export interface PlotState {
  laid: number;
  share: number;
}

/** One curved row of headstones: the line it follows, how many stones stand on it, and the place
 * of its first stone in the plot's order. */
export interface StoneRow {
  line: LatLon[];
  stones: number;
  first: number;
}

/** isPlot reports whether a fixture is a burial plot with ground to draw. */
export function isPlot(fx: Fixture): fx is Fixture & { wedge: PlotWedge } {
  return fx.kind === 'plot' && !!fx.wedge;
}

/** plotAt returns a plot's state at t. Each fill eases from the share before it to its own. */
export function plotAt(fx: Fixture, t: number): PlotState {
  const laid = fx.laid ? io(seg(t, fx.laid[0], fx.laid[1])) : 1;
  let share = 0;
  for (const f of fx.fills ?? []) {
    if (t < f.from) break;
    share += (f.share - share) * io(seg(t, f.from, f.to));
  }
  return { laid, share: clamp(share) };
}

/** plotScaleAlpha returns how strongly the stones and section names show at ppm px per meter, 0 to 1. */
export function plotScaleAlpha(ppm: number): number {
  return seg(ppm, PLOT_FADE_PPM[0], PLOT_FADE_PPM[1]);
}

/** plotFarAlpha returns how strongly the pale shapes that stand for the sections show at ppm px per
 * meter, 0 to 1. They are whole until the stones are half in, so the graves never dim between. */
export function plotFarAlpha(ppm: number): number {
  return Math.min(1, 2 * (1 - plotScaleAlpha(ppm)));
}

/** plotGrowth returns how many times their true size sections reaching reach meters from their center
 * draw at ppm px per meter, so they are never smaller than PLOT_LEAST_PX. */
export function plotGrowth(reach: number, ppm: number): number {
  return Math.max(1, PLOT_LEAST_PX / (reach * ppm));
}

/** gravesPerStone returns how many graves one stone stands for at ppm px per meter. */
export function gravesPerStone(ppm: number): number {
  return ppm >= SINGLE_STONE_PPM ? 1 : GRAVES_PER_STONE;
}

/** wedgePoint returns the ground r meters from the wedge's center at a bearing in degrees. */
export function wedgePoint(w: PlotWedge, r: number, bearing: number): LatLon {
  const a = (bearing * Math.PI) / 180;
  return [
    w.center[0] + (r * Math.cos(a)) / M_PER_DEG,
    w.center[1] + (r * Math.sin(a)) / (M_PER_DEG * Math.cos((w.center[0] * Math.PI) / 180)),
  ];
}

/** wedgeMid returns the bearing down the middle of a wedge. */
export function wedgeMid(w: PlotWedge): number {
  return (w.from[0] + w.from[1] + w.to[0] + w.to[1]) / 4;
}

/** arc returns points along a wedge's curve at u, 0 on its inner edge and 1 on its outer, kept
 * inset meters clear of its two sides. */
function arc(w: PlotWedge, u: number, inset: number): LatLon[] {
  const r = lerp(w.r[0], w.r[1], u), pad = (inset / r) * (180 / Math.PI);
  const a = lerp(w.from[0], w.from[1], u), b = lerp(w.to[0], w.to[1], u), way = Math.sign(b - a);
  const from = a + way * pad, to = b - way * pad, n = Math.max(1, Math.ceil(Math.abs(to - from) / ARC_STEP_DEG));
  return Array.from({ length: n + 1 }, (_, i) => wedgePoint(w, r, lerp(from, to, i / n)));
}

/** wedgeOutline returns the ring of ground points around a wedge, or around its inner rows alone, up
 * to the share of its depth in upTo. */
export function wedgeOutline(w: PlotWedge, upTo = 1): LatLon[] {
  return [...arc(w, 0, 0), ...arc(w, upTo, 0).reverse()];
}

/** SIDE_CLEAR_M keeps a row's end stones off the section's edge, in meters. */
const SIDE_CLEAR_M = 0.6;

/** stoneRows returns a plot's rows from the inner one out, with its graves spread over them by
 * each row's length, one stone for every per graves. */
export function stoneRows(fx: Fixture & { wedge: PlotWedge }, per: number): StoneRow[] {
  const w = fx.wedge, total = Math.ceil((fx.graves ?? 0) / per), out: StoneRow[] = [];
  const span = (u: number) => lerp(w.r[0], w.r[1], u) * Math.abs(lerp(w.to[0], w.to[1], u) - lerp(w.from[0], w.from[1], u));
  const us = Array.from({ length: w.rows }, (_, i) => (i + 0.5) / w.rows), whole = us.reduce((s, u) => s + span(u), 0);
  let run = 0, first = 0;
  for (const u of us) {
    run += span(u);
    const upTo = Math.round((total * run) / whole);
    out.push({ line: arc(w, u, SIDE_CLEAR_M), stones: upTo - first, first });
    first = upTo;
  }
  return out;
}

/** raisedStones returns how many of a plot's stones stand at a filled share, one stone for every
 * per graves. They rise in the order of its rows. */
export function raisedStones(fx: Fixture, share: number, per: number): number {
  return Math.round(Math.ceil((fx.graves ?? 0) / per) * share);
}
