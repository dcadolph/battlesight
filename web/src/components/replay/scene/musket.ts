// Musket fire between two engaged bodies: small dots crossing both ways, or one way when only one
// body fires, each body's in its side's color, at one fixed light rate. A dot leaves a point along
// its body's front and lands on a point along the other's. Pure, so the stage and the checks share
// it.

import { noise } from './kit.ts';

/** MUSKET_EVERY_MS is how often each body of an engagement sends a dot at the other: about one a
 * second each way it fires, never scaled by strength, since no source gives a rate. */
export const MUSKET_EVERY_MS = 1000;

/** MUSKET_FLIGHT_MS is how long a dot takes to cross from one front to the other. */
export const MUSKET_FLIGHT_MS = 600;

/** MUSKET_JITTER_MS is the most a dot's start strays either way from its beat, so the fire never
 * ticks like a clock. */
export const MUSKET_JITTER_MS = 200;

/** MUSKET_SPAN is the share of a front a dot leaves or lands on, centered on the body. */
export const MUSKET_SPAN = 0.9;

/** MusketDot is one dot in flight. */
export interface MusketDot {
  /** back is true for a dot from the target to the piece, false for one from the piece. */
  back: boolean;
  /** i numbers the dot within its way. */
  i: number;
  /** u is how far across the dot is, from 0 at its own front to 1 at the other's. */
  u: number;
  /** out is where along its own front the dot leaves, from -0.5 to 0.5 of the frontage. */
  out: number;
  /** land is where along the other's front it lands, from -0.5 to 0.5 of the frontage. */
  land: number;
}

/** musketStart returns when dot i of a way starts, ms from the fire's start. The way back runs
 * half a beat behind the way out, so the two sides never fire in step. */
export function musketStart(i: number, back: boolean, seed: number): number {
  const beat = i * MUSKET_EVERY_MS + (back ? MUSKET_EVERY_MS / 2 : 0);
  return beat + (noise(seed * 977 + i * 3 + (back ? 1 : 0)) - 0.5) * 2 * MUSKET_JITTER_MS;
}

/** musketDots returns the dots in flight at t of musket fire from from for ms, numbered by seed.
 * With oneWay no dot comes back from the target. A dot starts only inside the window, and only one
 * that lands by its end is sent. */
export function musketDots(from: number, ms: number, seed: number, oneWay: boolean, t: number): MusketDot[] {
  const out: MusketDot[] = [];
  if (ms <= 0 || t < from || t > from + ms) return out;
  const at = t - from, lo = Math.floor((at - MUSKET_FLIGHT_MS - MUSKET_JITTER_MS - MUSKET_EVERY_MS) / MUSKET_EVERY_MS);
  for (const back of oneWay ? [false] : [false, true]) {
    for (let i = Math.max(0, lo); i * MUSKET_EVERY_MS <= at + MUSKET_JITTER_MS; i++) {
      const s = musketStart(i, back, seed);
      if (s < 0 || s + MUSKET_FLIGHT_MS > ms) continue;
      const age = at - s;
      if (age < 0 || age > MUSKET_FLIGHT_MS) continue;
      const k = seed * 131 + i * 7 + (back ? 3 : 0);
      out.push({ back, i, u: age / MUSKET_FLIGHT_MS, out: (noise(k + 1) - 0.5) * MUSKET_SPAN, land: (noise(k + 2) - 0.5) * MUSKET_SPAN });
    }
  }
  return out;
}
