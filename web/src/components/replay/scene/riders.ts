// Loose riders: how a body of horse that keeps no order draws when its piece asks for it. Each rider
// drifts about its own place, changes places with a neighbor, and in a fight rides out ahead and back.
// This holds where they are, all of it a pure function of scene time. draw-riders.ts puts them there.

import { clamp, hash, io, lerp, seg } from './engine.ts';

type Pt = [number, number];

/** RIDERS is how many riders a body shows, on a desk and on a phone. How many rode is the scene's to say. */
export const RIDERS: Pt = [36, 30];
/** RIDERS_DEEP_PX and RIDERS_WIDE_PX are how shallow and how narrow the ground they ride over may draw, on
 * a desk and on a phone: with room for them not to stand on each other. */
export const RIDERS_DEEP_PX: Pt = [36, 28];
export const RIDERS_WIDE_PX: Pt = [96, 76];

/** Rider is one rider at one time. */
export interface Rider {
  /** along is how far toward the body's left it is from the body's middle, and ahead how far toward its
   * front, in meters. */
  along: number;
  ahead: number;
  /** way is where its head points, along and ahead. It is not of unit length. */
  way: Pt;
}

/** Ground is what a body covers: its front and its depth in meters, and how many pixels a meter takes. */
export interface Ground {
  len: number;
  deep: number;
  ppm: number;
}

/** ACROSS and BACK step a place along the front and one from front to rear, so a run of places spreads
 * over a body without lining up. SCATTER is how far each is moved from there, and ROUND how much the
 * corners are drawn in. */
const ACROSS = 0.7548776662;
const BACK = 0.569840291;
const SCATTER = 0.07;
const ROUND = 0.3;

/** homesOf returns the places of n riders, each from -0.5 to 0.5 along the front and from the rear to the
 * front. */
export function homesOf(n: number, seed: number): Pt[] {
  return Array.from({ length: n }, (_, k): Pt => {
    const at = (step: number, salt: number) => 2 * (((hash(seed + salt) + k * step) % 1) + SCATTER * (hash(seed * 31 + k * 7 + salt) - 0.5)) - 1;
    const x = clamp(at(ACROSS, 3), -1, 1), y = clamp(at(BACK, 5), -1, 1);
    return [(x * Math.sqrt(1 - ROUND * y * y)) / 2, (y * Math.sqrt(1 - ROUND * x * x)) / 2];
  });
}

/** WIDE_AS is how many times wider than deep a body is taken to be when riders look for a neighbor, and
 * NEIGHBOR how far off one may stand, as a share of the depth. */
const WIDE_AS = 4;
const NEIGHBOR = 0.75;

/** matesOf pairs each place with one near it, so two riders can change places. A place with none near is
 * its own mate. */
export function matesOf(homes: Pt[]): number[] {
  const mates = homes.map(() => -1);
  homes.forEach(([x, y], i) => {
    if (mates[i] >= 0) return;
    let best = i, least = NEIGHBOR;
    homes.forEach(([u, v], j) => {
      const far = Math.hypot((u - x) * WIDE_AS, v - y);
      if (j !== i && mates[j] < 0 && far < least) { best = j; least = far; }
    });
    mates[i] = best; mates[best] = i;
  });
  return mates;
}

/** DRIFT_PX is how far a rider drifts from its place, with the camera far and near, and DRIFT_SHARE the
 * most of the body's depth that may be. DRIFT_MS is the shortest and the longest time one drift takes. */
const DRIFT_PX: Pt = [5, 11];
const DRIFT_SHARE = 0.16;
const DRIFT_MS: Pt = [5200, 9400];
/** SWAP_EVERY_MS is the shortest and the longest time from one change of places to the next, SWAP_MS how
 * long a change takes, and BOW how far to the side two riders pass each other, as a share of the way. */
const SWAP_EVERY_MS: Pt = [7000, 12500];
const SWAP_MS = 3000;
const BOW = 0.5;
/** DART_EVERY_MS is the time from one ride out to the next, DART_MS how long one lasts, DART_PX and DART_M
 * how far out it goes at most, and DART_WIDE how wide its loop is as a share of that. Riders farther back
 * than DART_FROM stay. */
const DART_EVERY_MS: Pt = [4600, 7600];
const DART_MS = 2600;
const DART_PX = 34;
const DART_M = 60;
const DART_WIDE = 0.3;
const DART_FROM = -0.08;
/** STEADY_PX is how strongly a rider's head keeps to the way the body faces, in pixels a second, against
 * how fast it goes itself. LEAN is the most of that its own way may be while it only drifts. */
const STEADY_PX = 16;
const LEAN = 0.75;
/** STEP_MS is the time over which a rider's way is measured. */
const STEP_MS = 40;

/** spanOf returns a time between two for rider i, one of its own for each salt. */
const spanOf = ([a, b]: Pt, i: number, seed: number, salt: number): number => lerp(a, b, hash(seed * 17 + i * 5 + salt));

/** near is how close the camera is, 0 far to 1 near. */
const near = (ppm: number): number => io(seg(ppm, 0.2, 0.9));

/** Herd is a body's places and their pairs, worked out once. */
interface Herd {
  homes: Pt[];
  mates: number[];
}

const herds = new Map<string, Herd>();

/** herdOf returns a body's places and pairs. They never change, so each is kept once worked out. */
function herdOf(n: number, seed: number): Herd {
  const key = `${n}/${seed}`;
  let h = herds.get(key);
  if (!h) { const homes = homesOf(n, seed); h = { homes, mates: matesOf(homes) }; herds.set(key, h); }
  return h;
}

/** placeAt returns where rider i is at t, along and ahead in meters, and how much of it is riding out. */
function placeAt({ homes, mates }: Herd, i: number, t: number, seed: number, on: Ground, stir: number): [number, number, number] {
  const j = mates[i], pair = Math.min(i, j), [x0, y0] = homes[i], [x1, y1] = homes[j];
  // Two riders change places by half a turn about the point between them, passing on one side.
  const every = spanOf(SWAP_EVERY_MS, pair, seed, 1), n = t / every + hash(seed + pair * 11), turn = Math.PI * (Math.floor(n) + io(seg((n % 1) * every, 0, SWAP_MS)));
  const hx = ((x0 - x1) / 2) * on.len, hy = ((y0 - y1) / 2) * on.deep, side = (hash(seed + pair * 23) < 0.5 ? -BOW : BOW) * Math.sin(turn);
  let along = ((x0 + x1) / 2) * on.len + hx * Math.cos(turn) - hy * side, ahead = ((y0 + y1) / 2) * on.deep + hy * Math.cos(turn) + hx * side * Math.min(1, on.deep / on.len * 2);
  const drift = Math.min(lerp(...DRIFT_PX, near(on.ppm)) / on.ppm, on.deep * DRIFT_SHARE);
  const wave = (salt: number) => Math.sin(2 * Math.PI * (t / spanOf(DRIFT_MS, i, seed, salt) + hash(seed + i * 13 + salt)));
  along += drift * (0.75 * wave(2) + 0.35 * wave(4)); ahead += drift * (0.6 * wave(6) + 0.3 * wave(8));
  if (stir <= 0 || homes[i][1] < DART_FROM) return [along, ahead, 0];
  // It rides out and back around a long loop, so it comes about at the far end and never backs up.
  const gap = spanOf(DART_EVERY_MS, i, seed, 10), u = seg((((t / gap + hash(seed + i * 19)) % 1) + 1) % 1 * gap, 0, DART_MS), a = 2 * Math.PI * u;
  const out = Math.min(DART_PX / on.ppm, DART_M) * stir * lerp(0.6, 1, hash(seed + i * 29)), left = hash(seed + i * 37) < 0.5 ? -1 : 1;
  return [along + left * out * DART_WIDE * Math.sin(a) * (1 - Math.cos(a)) / 1.3, ahead + (out * (1 - Math.cos(a))) / 2, stir * Math.sin(Math.PI * u) ** 0.5];
}

/** ridersAt returns every rider of a body at t. Stir is how hard the body fights, 0 to 1. */
export function ridersAt(n: number, seed: number, t: number, on: Ground, stir: number): Rider[] {
  const h = herdOf(n, seed);
  return h.homes.map((_, i) => {
    const [along, ahead, out] = placeAt(h, i, t, seed, on, stir), was = placeAt(h, i, t - STEP_MS, seed, on, stir);
    const k = (on.ppm * 1000) / STEP_MS, vx = (along - was[0]) * k, vy = (ahead - was[1]) * k;
    // A drifting rider leans the way it goes and still faces with its body. One riding out goes all in.
    const slow = lerp(Math.min(1, (LEAN * STEADY_PX) / Math.max(1e-6, Math.hypot(vx, vy))), 1, out);
    return { along, ahead, way: [vx * slow, vy * slow + STEADY_PX * (1 - out)] };
  });
}
