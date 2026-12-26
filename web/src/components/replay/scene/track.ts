// Lines on the ground: the outline of a dirt track's bed, which grows along its line as it is cut,
// and where a fence's posts stand. The maths here is pure so the checks can test it.

import { hash } from './engine.ts';

type Pt = [number, number];

/** TRACK_STEP_M is how far apart the points of a track's edges stand, TRACK_ROUGH how far an edge
 * wanders from its mean, as a share of the half width, and TRACK_HEAD_M how long the end being cut
 * tapers. */
const TRACK_STEP_M = 14;
const TRACK_ROUGH = 0.4;
const TRACK_HEAD_M = 26;

/** alongLine returns the point at a distance along a line and the unit way it runs there. */
function alongLine(line: Pt[], dist: number): { at: Pt; way: Pt } {
  let left = dist;
  for (let i = 1; ; i++) {
    const [ax, ay] = line[i - 1], dx = line[i][0] - ax, dy = line[i][1] - ay, len = Math.hypot(dx, dy) || 1;
    if (left <= len || i === line.length - 1) return { at: [ax + (dx / len) * Math.min(left, len), ay + (dy / len) * Math.min(left, len)], way: [dx / len, dy / len] };
    left -= len;
  }
}

/** postsAlong returns points along a line, gap meters apart and centered on it, for a fence's posts. */
export function postsAlong(line: Pt[], gap: number): Pt[] {
  const whole = line.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - line[i][0], p[1] - line[i][1]), 0);
  if (line.length < 2 || whole <= 0) return [];
  const n = Math.floor(whole / gap), start = (whole - n * gap) / 2;
  return Array.from({ length: n + 1 }, (_, k) => alongLine(line, start + k * gap).at);
}

/** linePart returns the first share of a line, from its first point. */
export function linePart(line: Pt[], share: number): Pt[] {
  const whole = line.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - line[i][0], p[1] - line[i][1]), 0), end = whole * Math.min(1, share);
  if (line.length < 2 || end <= 0) return [];
  const out: Pt[] = [line[0]];
  for (let i = 1, gone = 0; i < line.length; i++) {
    gone += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
    if (gone >= end) break;
    out.push(line[i]);
  }
  return [...out, alongLine(line, end).at];
}

/** trackRing returns the outline of the first share of a track, half meters to each side of its
 * line, or no points before it is begun. Its edges are uneven, and each point of them stays where
 * it was cut, so the track grows and never shimmers. */
export function trackRing(line: Pt[], share: number, half: number): Pt[] {
  const whole = line.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - line[i][0], p[1] - line[i][1]), 0), end = whole * Math.min(1, share);
  if (line.length < 2 || end <= 0) return [];
  const left: Pt[] = [], right: Pt[] = [];
  const put = (m: number, k: number) => {
    const { at: [x, y], way: [dx, dy] } = alongLine(line, m), taper = Math.min(1, 0.25 + (end - m) / TRACK_HEAD_M);
    const wide = (salt: number) => half * taper * (1 + TRACK_ROUGH * (2 * hash(k + salt) - 1));
    const l = wide(3), r = wide(71);
    left.push([x - dy * l, y + dx * l]);
    right.push([x + dy * r, y - dx * r]);
  };
  const n = Math.ceil(end / TRACK_STEP_M);
  for (let k = 0; k < n; k++) put(k * TRACK_STEP_M, k);
  put(end, n);
  return [...left, ...right.reverse()];
}
