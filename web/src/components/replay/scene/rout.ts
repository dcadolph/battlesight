// The rout and the rally for line-era bodies of either side: the colors a broken body and its
// wake take, how far a wavering body frays, and the flash a body shows when it re-forms after
// breaking. Pure, so the stage and the checks share them.

import type { Piece } from './types';

/** RALLY_MS is how long a rallied body's front flashes after its broken window ends. */
export const RALLY_MS = 900;

/** RoutColors holds the colors a side's routed body draws in. */
export interface RoutColors {
  /** broken fills a broken body and its shards. */
  broken: string;
  /** wake is the r,g,b of the wake a body trails, without its alpha. */
  wake: string;
}

/** ROUT maps a side to its rout colors. A side not listed takes the Confederate colors. */
const ROUT: Record<string, RoutColors> = {
  u: { broken: 'rgb(84,112,170)', wake: '63,125,232' },
  c: { broken: 'rgb(168,90,80)', wake: '196,70,56' },
};

/** routColors returns the colors a side's broken body and wake draw in. */
export function routColors(side: string): RoutColors {
  return ROUT[side] ?? ROUT.c;
}

/** frayReach returns how far a wavering body's rear frays, at most, in meters: a little over half
 * its depth, but never over a quarter of its frontage. A line, wide and shallow, frays by its
 * depth. A column, narrow and deep, frays a few meters, so a column streaming back down a street
 * keeps its shape and does not grow a comb of spikes. */
export function frayReach(st: { waver: number; depth: number; len: number }): number {
  return st.waver * Math.min(st.depth, st.len / 4) * 0.55;
}

/** rallyAt returns how bright a body's rally flash is at t, 0 to 1. A body rallies when one of
 * its broken windows ends before the chapter does: its front flashes at the window's end and
 * fades over RALLY_MS. A break that hands straight to a waver, the men streaming back still
 * shaken, rallies where that waver ends instead. A break, or the waver after it, that runs to the
 * chapter's end never rallies. */
export function rallyAt(p: Pick<Piece, 'states'>, endMs: number, t: number): number {
  let best = 0;
  for (const s of p.states ?? []) {
    if (s.kind !== 'broken') continue;
    const next = p.states!.find((w) => w.kind === 'waver' && w.from <= s.to && w.to > s.to);
    const at = next ? next.to : s.to;
    if (at >= endMs) continue;
    const age = t - at;
    if (age < 0 || age > RALLY_MS) continue;
    best = Math.max(best, 1 - age / RALLY_MS);
  }
  return best;
}
