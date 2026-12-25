// A march route at one moment: which of its dated towns the column has reached, where its head
// is, and the path it has drawn behind it. Pure, so the overlay and the checks share it. Between
// two towns the head moves evenly in scene time along a straight leg, which is ours: only the
// towns are sourced, and the stage says so.

import { alphaAt } from './engine.ts';
import type { LatLon, MarchRoute } from './types';

/** NOTE_DRAWN_BY_US is the note a chapter with a march route carries on the stage. */
export const NOTE_DRAWN_BY_US = 'Route between towns drawn by us.';

/** NOTE_BARE is the note a bare route carries, since its ends are not all towns. */
export const NOTE_BARE = 'Route drawn by us.';

/** RouteAt is a march route at one moment. */
export interface RouteAt {
  /** reached is how many towns the head has reached. */
  reached: number;
  /** head is where the ribbon's head is, or null before the first town. */
  head: LatLon | null;
  /** path holds the reached towns in order, then the head when it is between two towns. */
  path: LatLon[];
  /** from is the point the head last left, which sets the way it points, or null when it has
   * not left a town. A column holding at a town keeps pointing the way it came. */
  from: LatLon | null;
}

/** awayFrom returns the last point of path that is not head, or null when there is none. */
function awayFrom(path: LatLon[], head: LatLon): LatLon | null {
  for (let i = path.length - 1; i >= 0; i--) {
    if (path[i][0] !== head[0] || path[i][1] !== head[1]) return path[i];
  }
  return null;
}

/** routeAt returns a march route at scene time t. */
export function routeAt(r: MarchRoute, t: number): RouteAt {
  const towns = r.towns;
  let reached = 0;
  while (reached < towns.length && towns[reached].t <= t) reached++;
  if (reached === 0) return { reached, head: null, path: [], from: null };
  const path = towns.slice(0, reached).map((w) => w.at);
  if (reached === towns.length) {
    const head = towns[reached - 1].at;
    return { reached, head, path, from: awayFrom(path, head) };
  }
  const a = towns[reached - 1], b = towns[reached];
  const u = (t - a.t) / (b.t - a.t);
  const head: LatLon = [a.at[0] + (b.at[0] - a.at[0]) * u, a.at[1] + (b.at[1] - a.at[1]) * u];
  return { reached, head, path: u > 0 ? [...path, head] : path, from: awayFrom(path, head) };
}

/** townVisits groups a route's towns by name and point, in the order first reached, each group
 * the indexes of its visits. A column that holds at a town, or comes back to it, lists the town
 * again with a later row, and the stage names it once. */
export function townVisits(r: MarchRoute): number[][] {
  const groups: number[][] = [];
  r.towns.forEach((w, i) => {
    const g = groups.find((g) => {
      const v = r.towns[g[0]];
      return v.name === w.name && v.at[0] === w.at[0] && v.at[1] === w.at[1];
    });
    if (g) g.push(i);
    else groups.push([i]);
  });
  return groups;
}

/** inWindows reports whether t falls inside any of the windows, each [from, to]. */
export function inWindows(windows: [number, number][] | undefined, t: number): boolean {
  return (windows ?? []).some(([a, b]) => t >= a && t <= b);
}

/** routeShown reports whether a route's ribbon can be seen at t. */
export function routeShown(r: MarchRoute, t: number): boolean {
  return r.towns.length > 0 && t >= r.towns[0].t && alphaAt(r, t) > 0;
}

/** routeNote returns the note a chapter's march routes need on the stage at t, or null with none. A
 * chapter whose routes are all bare has one only while a route shows. */
export function routeNote(routes: MarchRoute[] | undefined, t: number): string | null {
  if (!routes?.length) return null;
  if (routes.some((r) => !r.bare)) return NOTE_DRAWN_BY_US;
  return routes.some((r) => routeShown(r, t)) ? NOTE_BARE : null;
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

/** OPPOSITE is the side across the dot from each side. */
const OPPOSITE: Record<NameSide, NameSide> = { above: 'below', below: 'above', left: 'right', right: 'left' };

/** sideOrder returns the sides a town's name tries, in order: its preferred side, the opposite
 * side, above, below, then any side not yet tried. The name drops only when every side is cut
 * by the screen's edge or taken. */
export function sideOrder(first: NameSide): NameSide[] {
  const out: NameSide[] = [];
  for (const s of [first, OPPOSITE[first], 'above', 'below', 'right', 'left'] as NameSide[]) if (!out.includes(s)) out.push(s);
  return out;
}

/** NAME_NEAR_PX is how much nearer its own town's point a name must be than any other town's. */
const NAME_NEAR_PX = 3;

/** ownsName reports whether a town's name in a box, given as left, top, right, bottom, reads as
 * that town's: off its own point, and nearer it than the point of any other town on the ground. */
export function ownsName(b: [number, number, number, number], own: [number, number], others: [number, number][]): boolean {
  const gap = ([x, y]: [number, number]) => Math.hypot(Math.max(0, b[0] - x, x - b[2]), Math.max(0, b[1] - y, y - b[3])), mine = gap(own);
  return mine > 0 && others.every((p) => gap(p) >= mine + NAME_NEAR_PX);
}

/** RouteTown is one town name on the ground, met by one or more routes, perhaps more than once. */
export interface RouteTown {
  name: string;
  at: LatLon;
  /** legs are the points of the towns before and after it on every route that meets it, apart
   * from the town itself, so its name keeps off every path through it. */
  legs: LatLon[];
  /** stops are where routes meet it, as a route's index and the town's index on that route. */
  stops: [number, number][];
  /** priority holds every visit's windows when the name ranks over route and unit names. */
  priority: [number, number][];
}

/** routeTowns returns each town a chapter's routes name once, keyed by its name and point, in the
 * order they are first met: a town two columns pass through, or one a column holds at or comes
 * back to, is one name on the ground, not one drawn over another. A bare route names none. */
export function routeTowns(routes: MarchRoute[]): RouteTown[] {
  const out: RouteTown[] = [], byKey = new Map<string, RouteTown>();
  const same = (a: LatLon, b: LatLon) => a[0] === b[0] && a[1] === b[1];
  routes.forEach((r, ri) => (r.bare ? [] : townVisits(r)).forEach((visits) => {
    const w = r.towns[visits[0]], key = `${w.name}@${w.at[0]},${w.at[1]}`;
    let town = byKey.get(key);
    if (!town) {
      town = { name: w.name, at: w.at, legs: [], stops: [], priority: [] };
      byKey.set(key, town);
      out.push(town);
    }
    for (const i of visits) {
      town.stops.push([ri, i]);
      town.priority.push(...(r.towns[i].priority ?? []));
      for (const n of [r.towns[i - 1], r.towns[i + 1]]) {
        if (n && !same(n.at, w.at) && !town.legs.some((p) => same(p, n.at))) town.legs.push(n.at);
      }
    }
  }));
  return out;
}
