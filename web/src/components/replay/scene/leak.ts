// Where a ring leaks: a few of the men inside run out through the open seam between two bodies, thinly, and
// fade as they go. This holds where each runner is, a pure function of scene time. ring.ts holds how
// far the seam opens for them, and draw-leak.ts draws them.

import { hash, io, lerp, seg } from './engine.ts';
import { onRing } from './ring.ts';
import type { RingAt } from './ring';
import type { Ring, RingLeak } from './types';

type Pt = [number, number];

/** RUNNERS is how many show in one leak from first to last, on a desk and on a phone, which is ours. */
const RUNNERS: Pt = [60, 34];
/** RUN is the share of a leak that one runner takes from first to last. */
const RUN = 0.5;
/** INSIDE is how far inside the middle a runner starts, as a share of half its height. */
const INSIDE = 0.3;
/** STRAY_PX is how far a runner keeps from the middle of its seam while in it, and once out in the open. */
const STRAY_PX: Pt = [2.4, 15];
/** FADE_AT is how far out in the open a runner is, as a share of the way, when it starts to fade. */
const FADE_AT = 0.4;

/** Runner is one small mark of a leak: its place in frame meters, the way it runs as a unit vector there, and
 * how strongly it shows. */
export interface Runner {
  at: Pt;
  way: Pt;
  alpha: number;
}

/** runnersAt returns the runners of one leak at t. They start inside the middle, go straight out through the
 * seam, and fade over the last of their reach, once they are well clear of the ring. ppm is how many pixels a meter takes. */
export function runnersAt(ring: Ring, r: RingAt, l: RingLeak, t: number, v: { ppm: number; phone: boolean }): Runner[] {
  if (t < l.from || t > l.from + l.ms) return [];
  const a = (ring.arcs[l.seam].from * Math.PI) / 180, ex = r.rx * Math.cos(a), ey = r.ry * Math.sin(a);
  const long = Math.hypot(Math.cos(a) / r.rx, Math.sin(a) / r.ry), nx = Math.cos(a) / r.rx / long, ny = Math.sin(a) / r.ry / long;
  const zero = onRing(r, 0, 0), out = onRing(r, nx, ny), way: Pt = [out[0] - zero[0], out[1] - zero[1]];
  const count = RUNNERS[v.phone ? 1 : 0], first = -INSIDE * r.ry, last = r.deep + l.reach, runners: Runner[] = [];
  for (let j = 0; j < count; j++) {
    const go = ((j + hash(l.seam * 131 + j * 7 + 3) * 0.9) / count) * (1 - RUN), w = seg((t - l.from) / l.ms, go, go + RUN);
    if (w <= 0 || w >= 1) continue;
    const m = lerp(first, last, w), open = seg(m, r.deep, last), side = 2 * hash(l.seam * 131 + j * 13 + 5) - 1, off = (side * lerp(STRAY_PX[0], STRAY_PX[1], open)) / v.ppm;
    runners.push({ at: onRing(r, ex + nx * m - ny * off, ey + ny * m + nx * off), way, alpha: seg(w, 0, 0.1) * (1 - io(seg(open, FADE_AT, 1))) });
  }
  return runners;
}
