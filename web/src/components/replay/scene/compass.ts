// Direction on the stage: which way north points for the compass, and where east and west lie on
// the screen for the faint edge words shown while a sentence names them. Pure rules, no canvas.

import type { Sentence } from './types';

type Pt = [number, number];

/** An edge of the screen. */
export type Edge = 'left' | 'right' | 'top' | 'bottom';

/** DIRECTION_WORDS matches a sentence that names east or west, whole words only. */
const DIRECTION_WORDS = /\b(west|western|east|eastern)\b/i;

/** EDGE_IN_MS is how long the edge words take to come in when their sentence starts, and
 * EDGE_OUT_MS how long they take to go once the next sentence starts. */
export const EDGE_IN_MS = 600;
export const EDGE_OUT_MS = 800;

/** eastOf returns the screen direction east points in, as a unit vector with y down, for a camera
 * whose bearing, the compass heading the top of the screen faces, is bearing degrees. */
export function eastOf(bearing: number): Pt {
  const b = (bearing * Math.PI) / 180;
  return [Math.cos(b), -Math.sin(b)];
}

/** edgeOf returns the screen edge a direction points to most. */
export function edgeOf([x, y]: Pt): Edge {
  if (Math.abs(x) >= Math.abs(y)) return x >= 0 ? 'right' : 'left';
  return y >= 0 ? 'bottom' : 'top';
}

/** edgesFor returns the screen edges east and west lie toward for a camera at bearing degrees. */
export function edgesFor(bearing: number): { east: Edge; west: Edge } {
  const [x, y] = eastOf(bearing);
  return { east: edgeOf([x, y]), west: edgeOf([-x, -y]) };
}

/** namesDirection reports whether a sentence names east or west. */
export function namesDirection(text: string): boolean {
  return DIRECTION_WORDS.test(text);
}

/** edgeWordAlpha returns how strongly the edge words show at scene time t: in over EDGE_IN_MS as a
 * sentence that names east or west starts, and out over EDGE_OUT_MS once the next one starts. */
export function edgeWordAlpha(sentences: Sentence[], t: number): number {
  let a = 0;
  sentences.forEach((s, i) => {
    if (!namesDirection(s.text) || t < s.at) return;
    const next = sentences[i + 1]?.at ?? Infinity;
    const inA = Math.min(1, (t - s.at) / EDGE_IN_MS), outA = t < next ? 1 : 1 - (t - next) / EDGE_OUT_MS;
    a = Math.max(a, Math.max(0, Math.min(inA, outA)));
  });
  return a;
}

/** EDGE_COVER_MS is how long an edge word takes to go once something covers its spot, and to come
 * back once a spot is clear. */
export const EDGE_COVER_MS = 120;

/** EdgeSpot is where an edge word stands: its place in the list of spots it may take, or -1 for
 * none yet, and how strongly it shows there, 0 to 1. */
export interface EdgeSpot {
  spot: number;
  show: number;
}

/** nextEdgeSpot moves an edge word on by step, a share of EDGE_COVER_MS gone by. The word holds its
 * spot while that is clear, goes whole once anything covers part of it, and only then takes the
 * first clear spot, so it never jumps while a viewer reads it. */
export function nextEdgeSpot(was: EdgeSpot, clear: boolean[], step: number): EdgeSpot {
  if (was.spot >= 0 && clear[was.spot]) return { spot: was.spot, show: Math.min(1, was.show + step) };
  const show = Math.max(0, was.show - step);
  if (was.spot >= 0 && show > 0) return { spot: was.spot, show };
  const spot = clear.indexOf(true);
  return { spot, show: spot < 0 ? 0 : Math.min(1, step) };
}
