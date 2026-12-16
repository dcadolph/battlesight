// A march route at one moment: which of its dated towns the column has reached, where its head
// is, and the path it has drawn behind it. Pure, so the overlay and the checks share it. Between
// two towns the head moves evenly in scene time along a straight leg, which is ours: only the
// towns are sourced, and the stage says so.

import type { LatLon, MarchRoute } from './types';

/** NOTE_DRAWN_BY_US is the note a chapter with a march route carries on the stage. */
export const NOTE_DRAWN_BY_US = 'Route between towns drawn by us.';

/** RouteAt is a march route at one moment. */
export interface RouteAt {
  /** reached is how many towns the head has reached. */
  reached: number;
  /** head is where the ribbon's head is, or null before the first town. */
  head: LatLon | null;
  /** path holds the reached towns in order, then the head when it is between two towns. */
  path: LatLon[];
  /** from is the point the head last left, which sets the way it points, or null when it has
   * not left a town. */
  from: LatLon | null;
}

/** routeAt returns a march route at scene time t. */
export function routeAt(r: MarchRoute, t: number): RouteAt {
  const towns = r.towns;
  let reached = 0;
  while (reached < towns.length && towns[reached].t <= t) reached++;
  if (reached === 0) return { reached, head: null, path: [], from: null };
  const path = towns.slice(0, reached).map((w) => w.at);
  if (reached === towns.length) {
    return { reached, head: towns[reached - 1].at, path, from: reached > 1 ? towns[reached - 2].at : null };
  }
  const a = towns[reached - 1], b = towns[reached];
  const u = (t - a.t) / (b.t - a.t);
  const head: LatLon = [a.at[0] + (b.at[0] - a.at[0]) * u, a.at[1] + (b.at[1] - a.at[1]) * u];
  return { reached, head, path: u > 0 ? [...path, head] : path, from: u > 0 ? a.at : reached > 1 ? towns[reached - 2].at : null };
}

/** routeNote returns the note a chapter's march routes need on the stage, or null with none. */
export function routeNote(routes: MarchRoute[] | undefined): string | null {
  return routes?.length ? NOTE_DRAWN_BY_US : null;
}

/** NameSide is where a route town's name lies from its dot. */
export type NameSide = 'above' | 'right' | 'left' | 'below';

/** NAME_SIDES are the sides a town's name may take, in the order a tie goes. */
const NAME_SIDES: [NameSide, number, number][] = [['above', 0, -1], ['right', 1, 0], ['left', -1, 0], ['below', 0, 1]];

/** nameSide returns the side of a town's dot its name takes: the one that leans least toward
 * either leg, so the dashed path never runs through the name. at is the dot and legs the
 * screen points of the towns before and after it, y down. When the column's head rests on the
 * town, its route's name lies below the dot, so that side counts as a leg too. */
export function nameSide(at: [number, number], legs: [number, number][], headRests = false): NameSide {
  if (headRests) legs = [...legs, [at[0], at[1] + 1]];
  const ways = legs.map(([x, y]) => [x - at[0], y - at[1]]).map(([x, y]) => {
    const n = Math.hypot(x, y);
    return n > 0 ? [x / n, y / n] : [0, 0];
  });
  let best = NAME_SIDES[0], cost = Infinity;
  for (const s of NAME_SIDES) {
    const c = Math.max(-1, ...ways.map(([x, y]) => x * s[1] + y * s[2]));
    if (c < cost - 1e-6) {
      best = s;
      cost = c;
    }
  }
  return best[0];
}
