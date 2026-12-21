// A burial plot at one moment: how far its marker has drawn on, how much of it is filled, and how
// large it is. Pure, so the overlay and the tests share it. The Go checker's S20 holds a plot's
// windows in order, so a plot never empties and never fills before it is laid.

import { clamp, io, seg } from './engine.ts';
import type { Fixture } from './types.ts';

/** PLOT_M_PER_ROOT is the marker's radius in meters per square root of the plot's graves, so a
 * plot's area follows its count. New York's 866 graves at Gettysburg come to 7.4 m, which keeps
 * it clear of its neighbors on Saunders's plan. */
export const PLOT_M_PER_ROOT = 0.25;
/** PLOT_MIN_PX is the least marker radius in px, so a plot of a few graves still shows. */
export const PLOT_MIN_PX = 3;
/** PLOT_FADE_PPM bounds the scale, in px per meter at the plot, over which plots fade in: gone
 * at or under the first, whole at or over the second. Saunders's lots lie about 10 m apart, so
 * under 0.4 px per meter they would merge into one blot. */
export const PLOT_FADE_PPM: [number, number] = [0.4, 0.8];

/** A plot at one moment: laid is how much of its outline has drawn on, share how much of it is
 * filled, both 0 to 1. */
export interface PlotState {
  laid: number;
  share: number;
}

/** isPlot reports whether a fixture is a burial plot with a place to draw it. */
export function isPlot(fx: Fixture): boolean {
  return fx.kind === 'plot' && !!fx.at;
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

/** plotRadiusPx returns a plot's marker radius in px at ppm pixels per meter. */
export function plotRadiusPx(fx: Fixture, ppm: number): number {
  return Math.max(PLOT_MIN_PX, PLOT_M_PER_ROOT * Math.sqrt(Math.max(0, fx.graves ?? 0)) * ppm);
}

/** plotScaleAlpha returns how strongly plots show at ppm px per meter, 0 to 1. */
export function plotScaleAlpha(ppm: number): number {
  return seg(ppm, PLOT_FADE_PPM[0], PLOT_FADE_PPM[1]);
}
