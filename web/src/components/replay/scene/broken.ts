// Where a close body's straight lines break: its companies face about on their own, so the lines end in
// small blocks that turn to face outward. This holds which part has broken, where the blocks stand, and
// which way each has turned, all of it a pure function of scene time. draw-broken.ts draws them.

import { clamp, hash, io, lerp, seg } from './engine.ts';
import type { Piece, RibbonBreak } from './types';

type Pt = [number, number];

/** BLOCK_M is how wide and how deep a block is, in meters, which is ours. */
export const BLOCK_M: Pt = [38, 16];
/** ROOM_M is how much of a body's front each column of blocks takes, and ROWS how many blocks stand in one
 * from front to back. */
const ROOM_M = 88;
export const ROWS = 5;
/** LAG is how much later the middle of a body breaks than its edge, as a share of the whole break, and
 * JITTER how much one block differs from the next. */
const LAG = 0.5;
const JITTER = 0.14;
/** SOFT_END is how far past the end of a broken stretch the last blocks stand, as a share of the front. */
const SOFT_END = 0.14;
/** LEAN is the most a block faces away from straight outward, in radians, and STRAY how far it stands from
 * its place in its line, as a share of the room each has. */
const LEAN = 0.5;
const STRAY = 0.5;

/** Block is one block's place in a body: share s from the body's right end to its left, and share v from
 * its front to its far edge while the body stands in lines. In an oval it stands at share round, or
 * leaves when round is absent. */
export interface Block {
  s: number;
  v: number;
  round?: number;
  /** lean is how far from straight outward it turns, in radians, and late how much later than its
   * neighbors, as a share of the break. */
  lean: number;
  late: number;
  /** own is how much of a break must reach it before it goes, 0 to 1. */
  own: number;
}

/** blocksOf returns the blocks a body breaks into. They are the same at every time. */
export function blocksOf(p: Pick<Piece, 'keys'>, seed: number): Block[] {
  const cols = clamp(Math.round(p.keys[0].len / ROOM_M), 3, 40), out: Block[] = [];
  for (let i = 0; i < cols; i++) {
    const s = (i + 0.5) / cols, stand = Math.max(1, Math.round(ROWS * Math.sqrt(1 - (2 * s - 1) ** 2)));
    for (let j = 0; j < ROWS; j++) {
      const r = (k: number) => hash(seed * 977 + i * 31 + j * 7 + k * 101) - 0.5;
      out.push({
        s: clamp(s + (r(1) * STRAY) / cols, 0.012, 0.988), v: (j + 0.5 + r(2) * STRAY) / ROWS,
        round: j < stand ? clamp((j + 0.5 + r(2) * STRAY) / stand, 0.1, 0.9) : undefined,
        lean: r(3) * 2 * LEAN, late: r(4) * JITTER, own: clamp(r(5) + 0.5, 0.05, 0.95),
      });
    }
  }
  return out;
}

/** depthIn returns how far inside a body the point at shares s and v is, from 0 at its edge to 1 in its
 * middle. round is how far the body has become an oval, 0 to 1. */
export function depthIn(s: number, v: number, round: number): number {
  const x = 2 * s - 1, y = 2 * v - 1, box = Math.max(Math.abs(x), Math.abs(y)), oval = Math.hypot(x, y * Math.sqrt(1 - x * x));
  return clamp(1 - lerp(box, oval, round), 0, 1);
}

/** reachOf returns how much of a break reaches share s of a body's front: all of it inside its stretch, and
 * less and less past an end that is not the body's own. */
function reachOf(b: RibbonBreak, s: number): number {
  const [s0, s1] = b.part;
  return (s0 <= 0 ? 1 : seg(s, s0 - SOFT_END, s0)) * (s1 >= 1 ? 1 : 1 - seg(s, s1, s1 + SOFT_END));
}

/** brokenAt returns how far the lines have broken at share s of a body's front and depth inside it at t:
 * 0 while they are straight, and 1 once the block there has turned. The edge breaks first. Past the end of
 * a stretch the lines fade, and one block goes with it where its neighbor does not. */
export function brokenAt(breaks: RibbonBreak[] | undefined, s: number, depth: number, t: number, block?: Pick<Block, 'late' | 'own'>): number {
  let w = 0;
  for (const b of breaks ?? []) {
    const reach = reachOf(b, s);
    if (reach <= 0 || (block && reach < block.own)) continue;
    const from = clamp(LAG * depth + (block?.late ?? 0), 0, 1 - LAG + JITTER / 2), u = seg(seg(t, b.from, b.to), from, Math.min(1, from + 1 - LAG));
    w = Math.max(w, block ? u : u * reach);
  }
  return w;
}

/** turnAt returns how far a block has turned toward its new facing once its lines have broken as far as
 * w, 0 to 1. It shows before it turns. */
export function turnAt(w: number): number {
  return io(seg(w, 0.2, 1));
}

/** outwardOf returns the angle on the screen that points out of a body at shares s and v, given the unit
 * vectors along its front and back from it there. */
export function outwardOf(s: number, v: number, along: Pt, back: Pt): number {
  const x = 2 * s - 1, y = 2 * v - 1;
  return Math.atan2(along[1] * x + back[1] * y, along[0] * x + back[0] * y);
}

/** turned returns the angle a share u of the way from one to another, the short way round. */
export function turned(from: number, to: number, u: number): number {
  const d = ((((to - from) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
  return from + d * u;
}

/** ROUGH holds the waves a broken edge is made of: how many run round it, how far each reaches as a share
 * of the whole, and how many turns each drifts in a minute. */
const ROUGH: [waves: number, reach: number, drift: number][] = [[13, 0.4, 1.3], [23, 0.35, -1.7], [41, 0.25, 0.9]];

/** roughAt returns how far a broken edge has given at share u round it, 0 to 1. It only ever gives inward,
 * so it never reaches past its line into the enemy's, and it meets itself where it ends. */
export function roughAt(u: number, t: number, seed: number): number {
  let r = 0.5;
  ROUGH.forEach(([n, reach, drift], i) => { r += 0.5 * reach * Math.sin(2 * Math.PI * (u * n + (t / 60000) * drift) + seed * (i + 1.7)); });
  return clamp(r, 0, 1);
}
