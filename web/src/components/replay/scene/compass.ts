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

/** edgeToward returns the screen edge a point off a w by h screen lies past, or null for a point in
 * view. */
export function edgeToward([x, y]: Pt, w: number, h: number): Edge | null {
  if (x >= 0 && x <= w && y >= 0 && y <= h) return null;
  return edgeOf([(x - w / 2) / w, (y - h / 2) / h]);
}

/** EdgeName is a place an edge word names, the edge it lies past, and how strongly the word shows. */
export interface EdgeName {
  name: string;
  edge: Edge;
  a: number;
}

/** shareEdges joins places past the same edge into one word, in the order given, so two that lie
 * close together do not stand one over the other. */
export function shareEdges(names: EdgeName[]): EdgeName[] {
  const out: EdgeName[] = [];
  for (const n of names) {
    const held = out.find((o) => o.edge === n.edge);
    if (held) Object.assign(held, { name: `${held.name}, ${n.name}`, a: Math.max(held.a, n.a) });
    else out.push({ ...n });
  }
  return out;
}

/** edgeWordAlpha returns how strongly an edge word shows at scene time t: in over EDGE_IN_MS as a
 * sentence that says it starts, and out over EDGE_OUT_MS once the next one starts. says picks those
 * sentences, by default the ones that name east or west. */
export function edgeWordAlpha(sentences: Sentence[], t: number, says: (i: number) => boolean = (i) => namesDirection(sentences[i].text)): number {
  let a = 0;
  sentences.forEach((s, i) => {
    if (t < s.at || !says(i)) return;
    const next = sentences[i + 1]?.at ?? Infinity;
    const inA = Math.min(1, (t - s.at) / EDGE_IN_MS), outA = t < next ? 1 : 1 - (t - next) / EDGE_OUT_MS;
    a = Math.max(a, Math.max(0, Math.min(inA, outA)));
  });
  return a;
}

/** edgeSteps returns the rows an edge word tries, counted from its first spot, nearest first. One at a side
 * tries two more further down, since the names of the units fill a phone's side. */
export function edgeSteps(edge: Edge): number[] {
  const near = [0, -1, 1, -2, 2, -3, 3];
  return edge === 'left' || edge === 'right' ? [...near, 4, 5] : near;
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
