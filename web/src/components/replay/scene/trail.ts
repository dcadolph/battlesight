// The way a body has walked for a while, as a band behind it that fades. A wake runs straight from where a body
// started; a trail follows every turn it took. It is worked out from the body's own keys, so it shows the way
// the body went and no other. draw-trail.ts draws it. It holds only pure math, and nothing here depends on an
// earlier frame.

import type { Frame } from './engine';
import { placeAt, seg } from './engine.ts';
import type { Key, Trail } from './types';

type Pt = [number, number];

/** STEP_MS is the time between two points of a trail, and TURN_MS how far to either side of a point its place
 * is averaged, which rounds a sharp turn. */
const STEP_MS = 150;
const TURN_MS = 1100;
/** OUT_MS is how long after a body stops leaving a trail the last of it takes to go. */
export const OUT_MS = 4000;
/** TAIL is how wide the old end of a trail is, as a share of its width at the body. */
const TAIL = 0.7;

/** TrailPoint is one place along a trail: where, half its width there, and how much of it is left. */
export interface TrailPoint {
  at: Pt;
  half: number;
  left: number;
}

/** smoothAt returns where a body was at time s, averaged over the time round it but never past from or to. */
function smoothAt(f: Frame, keys: Key[], s: number, from: number, to: number): Pt {
  const w = Math.min(TURN_MS, s - from, to - s);
  let x = 0, y = 0;
  for (let i = -3; i <= 3; i++) {
    const p = placeAt(f, keys, s + (w * i) / 3);
    x += p.x / 7; y += p.y / 7;
  }
  return [x, y];
}

/** trailAt returns a trail at scene time t from its old end to the body, or none when there is nothing left. It
 * is as wide as the body is on its shorter side. */
export function trailAt(f: Frame, keys: Key[], tr: Trail, t: number): TrailPoint[] {
  const to = Math.min(t, tr.to), from = Math.max(tr.from, t - tr.ms), all = 1 - seg(t, tr.to, tr.to + OUT_MS);
  if (to - from < STEP_MS || all <= 0) return [];
  const n = Math.ceil((to - from) / STEP_MS), out: TrailPoint[] = [];
  for (let i = 0; i <= n; i++) {
    const s = from + ((to - from) * i) / n, p = placeAt(f, keys, s), left = 1 - (t - s) / tr.ms;
    out.push({ at: smoothAt(f, keys, s, tr.from, to), half: (Math.min(p.len, p.depth) / 2) * (TAIL + (1 - TAIL) * left), left: left * all });
  }
  return out;
}
