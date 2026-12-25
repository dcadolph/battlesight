// A mass that has come apart: people spread over the ground with no shared edge, each making its own
// way, closing round whoever still holds out among them. A key's loose share says how far a mass has
// come apart. draw-loose.ts puts the people on the screen.

import type { Outline } from './body';
import { clamp, hash, io, lerp, seg } from './engine.ts';
import type { PieceAt } from './engine';
import { flecksOf, stepAt } from './mass.ts';
import type { MassAt } from './mass';
import type { Piece } from './types';

type Pt = [number, number];

/** looseAt returns how far a mass has come apart at t: 0 is one close body and 1 is people spread over
 * the ground. It eases between the keys. */
export function looseAt(p: Pick<Piece, 'keys'>, t: number): number {
  const ks = p.keys;
  let i = 0;
  while (i < ks.length && ks[i].t < t) i++;
  if (i === 0) return ks[0]?.loose ?? 0;
  if (i === ks.length) return ks[i - 1].loose ?? 0;
  const a = ks[i - 1], b = ks[i], u = seg(t, a.t, b.t);
  return lerp(a.loose ?? 0, b.loose ?? 0, b.ease === 'linear' ? u : io(u));
}

/** Foe is a body of the other side that people go round and turn on. */
export interface Foe extends Pick<PieceAt, 'x' | 'y' | 'face' | 'len' | 'depth'> {
  /** hold is how much ground it still holds, 0 to 1. It falls as the body goes, and people close in. */
  hold: number;
}

/** Figure is one person of a mass that has come apart, in frame meters. */
export interface Figure {
  x: number;
  y: number;
  /** size is how big it draws, about 1. */
  size: number;
  /** way is the unit vector it goes or faces along. */
  way: Pt;
  /** nth is its place in the count of the mass, which never changes. */
  nth: number;
  /** out is how much of it shows, 0 to 1: it grows as it leaves the close body. */
  out: number;
}

/** WIDER is how much more ground the loose people reach over than their body did, along and across. */
const WIDER = 1.1;

/** KNOTS is how many clumps the people of a mass gather in, and KNOT_PULL how far each stands in
 * toward its own, so there is open ground between them. */
const KNOTS = 15;
const KNOT_PULL: [number, number] = [0.05, 0.55];

/** GATHER draws everyone in toward the middle, so a crowd thins to its edge. 1 is an even crowd. */
const GATHER = 1.3;

/** STRAY is the share of people who stray past the rest, and STRAY_OUT how far out they go. */
const STRAY = 0.14;
const STRAY_OUT: [number, number] = [1.05, 1.3];

/** MILL_M is how far a person moves about where it stands, and MILL_MS how long one turn takes. */
const MILL_M = 7;
const MILL_MS: [number, number] = [2600, 5200];

/** FOE_ROOM_M is the ground left between a foe and the nearest people, and FOE_REACH how far out, in
 * foe widths, the people move aside for it. FOE_PRESS above 1 packs them against it. */
const FOE_ROOM_M = 12;
const FOE_REACH = 2.6;
const FOE_PRESS = 1.45;

const knots = new Map<number, Pt[]>();

/** knotsOf returns the middles of a mass's clumps as shares across and deep, made once for each seed. */
function knotsOf(k: number): Pt[] {
  let out = knots.get(k);
  if (out) return out;
  out = Array.from({ length: KNOTS }, (_, i): Pt => [((i + 1) * 0.7548776662 + hash(k * 41 + 3)) % 1 - 0.5, ((i + 1) * 0.569840291 + hash(k * 43 + 5)) % 1 - 0.5]);
  knots.set(k, out);
  return out;
}

const homes = new Map<number, Pt[]>();

/** homesOf returns where each person stands once a mass has come apart, as shares across and deep from
 * its middle. It is fixed for each seed, so no one jumps from clump to clump. */
function homesOf(k: number): Pt[] {
  let out = homes.get(k);
  if (out) return out;
  const clumps = knotsOf(k);
  out = flecksOf(k).map((x, i): Pt => {
    // A square of people has corners, so each is drawn in to a round.
    const su = x.u * 1.05, sv = (x.v - 0.5) * 1.1;
    let u = su * Math.sqrt(1 - 2 * sv * sv), v = sv * Math.sqrt(1 - 2 * su * su);
    const drawn = Math.pow(Math.min(1, 2 * Math.hypot(u, v)), GATHER - 1);
    u *= drawn; v *= drawn;
    const near = clumps.reduce((a, b) => (Math.hypot(a[0] - u, a[1] - v) <= Math.hypot(b[0] - u, b[1] - v) ? a : b));
    const pull = lerp(KNOT_PULL[0], KNOT_PULL[1], hash(i * 17 + k * 7));
    u = lerp(u, near[0], pull); v = lerp(v, near[1], pull);
    const out1 = hash(i * 31 + k * 3) < STRAY ? lerp(STRAY_OUT[0], STRAY_OUT[1], hash(i * 37 + k)) : 1;
    return [u * WIDER * out1, v * WIDER * out1];
  });
  homes.set(k, out);
  return out;
}

/** SWING is how near a foe's very middle, in foe widths, a person's way must lead for it to shrink from
 * sight, from gone to whole. It would otherwise swing round the foe in one frame. */
const SWING: [number, number] = [0.1, 0.45];

/** roundFoe moves a point out of the ground a foe holds, packing the people just outside it. It returns
 * it with how near the foe it stands, 1 against it and more farther off, and how much of the person
 * shows. */
export function roundFoe([x, y]: Pt, foe: Foe, seed: number): [Pt, number, number] {
  const r = (foe.face * Math.PI) / 180, ca = Math.cos(r), sa = Math.sin(r), dx = x - foe.x, dy = y - foe.y;
  const deep = foe.depth * 0.6 + FOE_ROOM_M, wide = foe.len * 0.6 + FOE_ROOM_M;
  const a = (dx * ca + dy * sa) / deep, b = (-dx * sa + dy * ca) / wide, n = Math.hypot(a, b);
  if (n >= FOE_REACH) return [[x, y], n, 1];
  const full = Math.sqrt(1 + (FOE_REACH * FOE_REACH - 1) * Math.pow(n / FOE_REACH, 2 * FOE_PRESS)), to = lerp(n, full, foe.hold);
  // Someone on the very middle has no way out, so the seed gives one.
  const turn = seed * 2 * Math.PI, [ua, ub] = n > 1e-6 ? [a / n, b / n] : [Math.cos(turn), Math.sin(turn)];
  const f = ua * to * deep, l = ub * to * wide;
  return [[foe.x + f * ca - l * sa, foe.y + f * sa + l * ca], to, lerp(1, io(seg(n, SWING[0], SWING[1])), foe.hold)];
}

/** inBody returns the point at share u across a body's outline and v from its rear, 0, to its front. */
function inBody(o: Outline, u: number, v: number): Pt {
  const s = Math.min(o.front.length - 1 - 1e-6, stepAt(u)), j = Math.floor(s), q = s - j;
  return [0, 1].map((c) => lerp(lerp(o.rear[j][c], o.rear[j + 1][c], q), lerp(o.front[j][c], o.front[j + 1][c], q), v)) as Pt;
}

/** FRAYED is how far a mass has come apart when nothing of its one body is left. */
export const FRAYED = 0.6;

/** FRAY_LOBES is how many tongues the fraying edge has, and FRAY_DEEP how far the last of them lags, as
 * a share of the way back through the body. */
const FRAY_LOBES = 11;
const FRAY_DEEP = 0.45;

/** FRAY_ENDS is the share of the front, in from each end, where the edge lags less and less, so no
 * sliver of the body is left standing at its tips. */
const FRAY_ENDS = 0.32;

/** ENDS_FIRST and ENDS_ROUND are how much sooner a body frays the nearer its ends. It closes in from
 * them as it goes back, so what is left stays a small body and never a ribbon along its rear. */
const ENDS_FIRST = 0.85;
const ENDS_ROUND = 1.5;

/** AWAY is how much further a mass comes apart while one person goes from its body to its own ground. */
const AWAY = 0.4;

/** lagAt returns how far the fraying edge lags at share s along the front, 0 to 1. */
function lagAt(s: number, k: number): number {
  const at = clamp(s) * (FRAY_LOBES - 1), i = Math.min(FRAY_LOBES - 2, Math.floor(at));
  return lerp(hash(i * 13 + k * 29 + 3), hash((i + 1) * 13 + k * 29 + 3), io(at - i)) * io(seg(Math.min(s, 1 - s), 0, FRAY_ENDS));
}

/** paceAt returns how fast the edge goes back at share s along the front, 1 at the middle and more
 * toward the ends. */
const paceAt = (s: number): number => 1 / (1 - ENDS_FIRST * Math.pow(Math.abs(Math.sin((clamp(s) - 0.5) * Math.PI)), ENDS_ROUND));

/** lasts holds, for each body's seed, how far the edge must run to reach the rear at its slowest place. */
const lasts = new Map<number, number>();

/** lastOf returns that run, so the last of a body goes at FRAYED and never sooner. */
function lastOf(k: number): number {
  let most = lasts.get(k);
  if (most === undefined) {
    most = 0;
    for (let i = 0; i <= LAST_STEPS; i++) most = Math.max(most, 1 / paceAt(i / LAST_STEPS) + FRAY_DEEP * lagAt(i / LAST_STEPS, k));
    // A hair more, so rounding leaves no sliver at the end.
    lasts.set(k, most += 1e-3);
  }
  return most;
}

/** LAST_STEPS is how many steps of a front lastOf looks at. */
const LAST_STEPS = 200;

/** reachAt is frayAt with no stop at the rear, so the place where the edge crosses it can be found. */
const reachAt = (loose: number, s: number, k: number): number => Math.max(0, (loose / FRAYED) * lastOf(k) - FRAY_DEEP * lagAt(s, k)) * paceAt(s);

/** frayAt returns how far back a body has frayed at share s along its front when it has come apart by
 * loose: 0 is its own front and 1 is its rear. The side it faces goes first, in uneven tongues, and
 * its ends before its middle. */
export function frayAt(loose: number, s: number, k: number): number {
  return Math.min(1, reachAt(loose, s, k));
}

/** goneAt returns the loose share at which the fraying edge reaches a person at share s along the front
 * and depth v, and so when it leaves the body. */
export function goneAt(s: number, v: number, k: number): number {
  return (FRAYED * ((1 - v) / paceAt(s) + FRAY_DEEP * lagAt(s, k))) / lastOf(k);
}

/** EVEN_STEPS is how many steps of a rear to each side go into its even line, and EVEN_MOST how far
 * the rear goes toward that line. */
const EVEN_STEPS = 5;
const EVEN_MOST = 0.85;

/** evened returns a rear with its ups and downs taken out. */
const evened = (rear: Pt[]): Pt[] => rear.map((_, i) => {
  const w = Math.min(EVEN_STEPS, i, rear.length - 1 - i), near = rear.slice(i - w, i + w + 1);
  return [0, 1].map((c) => near.reduce((a, p) => a + p[c], 0) / near.length) as Pt;
});

/** leftOf returns what is left of a body that has come apart by loose: one outline for each piece of
 * it, and none where the edge has reached the rear. Its rear grows even as it goes, since a thin piece
 * along an uneven one reads as a zigzag. */
export function leftOf(o: Outline, loose: number, k: number): Outline[] {
  if (loose <= 0) return [o];
  const last = o.front.length - 1, at = o.front.map((_, i) => reachAt(loose, i / last, k)), out: Outline[] = [];
  const mix = (a: Pt, b: Pt, u: number): Pt => [lerp(a[0], b[0], u), lerp(a[1], b[1], u)];
  const flat = evened(o.rear), rear = o.rear.map((p, i) => mix(p, flat[i], EVEN_MOST * io(seg(loose, 0, FRAYED / 2))));
  // Where the edge crosses the rear between step i and the next, the piece comes to a point.
  const tip = (i: number): Pt => mix(rear[i], rear[i + 1], (1 - at[i]) / (at[i + 1] - at[i]));
  let one: Outline | undefined;
  for (let i = 0; i <= last; i++) {
    if (at[i] >= 1) { one = undefined; continue; }
    if (!one) {
      out.push(one = { front: [], rear: [] });
      if (i > 0) { const p = tip(i - 1); one.front.push(p); one.rear.push(p); }
    }
    one.front.push(mix(o.front[i], rear[i], at[i])); one.rear.push(rear[i]);
    if (i < last && at[i + 1] >= 1) { const p = tip(i); one.front.push(p); one.rear.push(p); }
  }
  return out;
}

/** crowdOf returns the people of a mass at t who have left its close body, of its first n, each on its
 * way to its own ground, moving about there, and going round the foes among them. */
export function crowdOf(o: Outline, st: PieceAt, m: MassAt, loose: number, t: number, k: number, n: number, foes: Foe[]): Figure[] {
  const r = (st.face * Math.PI) / 180, ca = Math.cos(r), sa = Math.sin(r), all = flecksOf(k), home = homesOf(k), out: Figure[] = [];
  // Only the foes this mass can reach are worth a look.
  const reach = 0.8 * Math.hypot(st.len, st.depth), near = foes.filter((f) => f.hold > 0.01 && Math.hypot(f.x - st.x, f.y - st.y) < reach + FOE_REACH * f.len);
  for (let i = 0; i < Math.min(n, all.length); i++) {
    const f = all[i], from = goneAt(stepAt(f.u) / (o.front.length - 1), f.v, k);
    if (loose <= from) continue;
    let grown = seg(loose, from, from + 0.04);
    const free = io(seg(loose, from, from + AWAY)), [hu, hv] = home[i], held = inBody(o, f.u, f.v);
    const lat = hu * st.len, fwd = hv * st.depth;
    const spin = (2 * Math.PI * t) / lerp(MILL_MS[0], MILL_MS[1], hash(i * 7 + k * 13)), phase = 2 * Math.PI * hash(i * 11 + k * 5), mill = MILL_M * free;
    let at: Pt = [
      lerp(held[0], st.x + fwd * ca - lat * sa, free) + mill * Math.sin(spin + phase),
      lerp(held[1], st.y + fwd * sa + lat * ca, free) + mill * Math.sin(spin * 0.8 + phase * 2),
    ];
    const off = f.turn * lerp(0.4, 1.5, free * (1 - 0.6 * m.go)), c = Math.cos(off), z = Math.sin(off);
    let way: Pt = [m.way[0] * c - m.way[1] * z, m.way[0] * z + m.way[1] * c];
    for (const foe of near) {
      const [to, by, shows] = roundFoe(at, foe, hash(i * 3 + k));
      at = to; grown *= shows;
      // Those nearest a foe turn on it.
      const turn = clamp(1.6 * seg(by, FOE_REACH, 1)) * foe.hold, dx = foe.x - at[0], dy = foe.y - at[1], far = Math.hypot(dx, dy) || 1;
      way = [lerp(way[0], dx / far, turn), lerp(way[1], dy / far, turn)];
    }
    const long = Math.hypot(way[0], way[1]);
    out.push({ x: at[0], y: at[1], size: f.size, way: long > 1e-6 ? [way[0] / long, way[1] / long] : m.way, nth: i, out: grown });
  }
  return out;
}
