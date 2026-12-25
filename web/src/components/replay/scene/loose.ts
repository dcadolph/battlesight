// A mass that has come apart: people spread over the ground with no shared edge, each making its own
// way, closing round whoever still holds out among them. A key's loose share says how far a mass has
// come apart. draw-loose.ts puts the people on the screen.

import type { Outline } from './body';
import { clamp, hash, io, lerp, seg } from './engine.ts';
import type { PieceAt } from './engine';
import { flecksOf, shareAt, stepAt, thickAt } from './mass.ts';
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

/** FRAY_COLS and FRAY_ROWS are how many steps a body's fray is worked out in, along it and from its
 * rear to its front. */
const FRAY_COLS = 120;
const FRAY_ROWS = 24;

/** CORE_BACK is how far behind a body's middle the place that frays last lies, as a share of its depth,
 * and ENDS_NEAR how far its ends stand from that place next to how far its front does. The nearer they
 * are, the longer the ends last. */
const CORE_BACK = 0.36;
const ENDS_NEAR = 0.95;

/** CLUMPS is how many clumps of people stand in a body's depth, coarse and then fine, and each one's
 * part in how well a place holds. CLUMP_TURN is how far their rows lie off the body's own, in radians,
 * so no side of it breaks along a line. CLUMP_HOLD is how much longer those that hold best stay. */
const CLUMPS: [number, number][] = [[5, 0.7], [10, 0.3]];
const CLUMP_TURN = 0.6;
const CLUMP_HOLD = 0.55;

/** LONG is how many depths long a body counts as when it frays. */
const LONG = 2.7;

/** NEXT_HOLD is how much longer a place holds than the one beside it that went first, at the least, for
 * each depth of the body between them. */
const NEXT_HOLD = 0.4;

/** AWAY is how much further a mass comes apart while one person goes from its body to its own ground. */
const AWAY = 0.4;

const frays = new Map<number, Float64Array>();

/** clumpAt returns how well the people at a place in a body hold together, 0 to 1. The place is in depths
 * of the body from its middle. */
function clumpAt([a, b]: Pt, k: number): number {
  const c = Math.cos(CLUMP_TURN), s = Math.sin(CLUMP_TURN);
  return CLUMPS.reduce((sum, [many, part], n) => {
    const x = (a * c - b * s) * many, y = (a * s + b * c) * many, i = Math.floor(x), j = Math.floor(y), p = io(x - i), q = io(y - j);
    const h = (di: number, dj: number) => hash((i + di) * 13 + (j + dj) * 101 + n * 57 + k * 29 + 3);
    return sum + part * lerp(lerp(h(0, 0), h(1, 0), p), lerp(h(0, 1), h(1, 1), p), q);
  }, 0);
}

/** fraysOf returns the loose share at which each place in a body goes, a row at a time from its rear,
 * made once for each seed. The side it faces goes first and its rear middle last, clump by clump, and
 * each step of the fray takes as much ground as the last. */
function fraysOf(k: number): Float64Array {
  let out = frays.get(k);
  if (out) return out;
  const wide = FRAY_COLS + 1, n = wide * (FRAY_ROWS + 1), hold = new Float64Array(n), room = new Float64Array(n), place: Pt[] = [];
  for (let i = 0; i < n; i++) {
    // The body is thinner at its ends, so clumps there are the same size and there are fewer.
    const s = (i % wide) / FRAY_COLS, u = shareAt(s), y = (Math.floor(i / wide) / FRAY_ROWS - 0.5) * thickAt(u);
    place.push([u * LONG, y]);
    hold[i] = CLUMP_HOLD * clumpAt(place[i], k) - Math.hypot(2 * u * ENDS_NEAR, (y + CORE_BACK) / (0.5 + CORE_BACK));
    room[i] = thickAt(u) * Math.sin(s * Math.PI);
  }
  // A place goes only once one beside it has, in from the edge, so no hole opens inside.
  const beside = (i: number) => [i % wide ? i - 1 : -1, i % wide < FRAY_COLS ? i + 1 : -1, i - wide, i + wide < n ? i + wide : -1];
  const at = hold.map((h, i) => (beside(i).some((j) => j < 0) ? h : Infinity));
  for (let moved = true; moved;) {
    moved = false;
    for (let j = 0; j < 2 * n; j++) {
      const i = j < n ? j : 2 * n - 1 - j, [x, y] = place[i];
      let by = Infinity;
      for (const q of beside(i)) if (q >= 0) by = Math.min(by, at[q] + NEXT_HOLD * Math.hypot(place[q][0] - x, place[q][1] - y));
      const v = Math.max(hold[i], by);
      if (v < at[i]) { at[i] = v; moved = true; }
    }
  }
  const order = Array.from(at.keys()).sort((a, b) => at[a] - at[b]), ground = room.reduce((a, x) => a + x, 0) - room[order[n - 1]];
  let gone = 0;
  out = new Float64Array(n);
  for (const i of order) { out[i] = FRAYED * Math.min(1, gone / ground); gone += room[i]; }
  frays.set(k, out);
  return out;
}

/** goneAt returns the loose share at which the fraying edge reaches a person at share s along the front
 * and depth v, and so when it leaves the body. */
export function goneAt(s: number, v: number, k: number): number {
  const all = fraysOf(k), x = clamp(s) * FRAY_COLS, y = clamp(v) * FRAY_ROWS, i = Math.min(FRAY_COLS - 1, Math.floor(x)), j = Math.min(FRAY_ROWS - 1, Math.floor(y));
  const at = (di: number, dj: number) => all[(j + dj) * (FRAY_COLS + 1) + i + di];
  return lerp(lerp(at(0, 0), at(1, 0), x - i), lerp(at(0, 1), at(1, 1), x - i), y - j);
}

/** Left is one piece left of a body that frays, in frame meters. */
export interface Left {
  ring: Pt[];
  /** front and rear are the runs of the ring that people leave from, and that lie on the body's rear. */
  front: Pt[][];
  rear: Pt[][];
}

/** leftOf returns what is left of a body that has come apart by loose, one ring for each piece. */
export function leftOf(o: Outline, loose: number, k: number): Left[] {
  if (loose <= 0) return [{ ring: [...o.front, ...o.rear.slice().reverse()], front: [o.front], rear: [o.rear] }];
  if (loose >= FRAYED) return [];
  const all = fraysOf(k), last = o.front.length - 1, W = FRAY_COLS + 3, H = FRAY_ROWS + 3;
  // A row past each side stands where the side does and is always gone, so a piece ends on the outline.
  const col = (c: number) => clamp(c - 1, 0, FRAY_COLS), row = (r: number) => clamp(r - 1, 0, FRAY_ROWS);
  const stays = (c: number, r: number) => (c < 1 || r < 1 || c > FRAY_COLS + 1 || r > FRAY_ROWS + 1 ? -1 : all[row(r) * (FRAY_COLS + 1) + col(c)] - loose);
  // Each crossing is known by the grid point it follows and whether it lies along a row or up a column.
  const next = new Map<number, number>();
  for (let r = 0; r < H - 1; r++) for (let c = 0; c < W - 1; c++) {
    const v = [stays(c, r), stays(c + 1, r), stays(c + 1, r + 1), stays(c, r + 1)], up = v.map((x) => x > 0), n = up.filter(Boolean).length;
    if (n === 0 || n === 4) continue;
    const id = r * W + c, side = [id * 2, (id + 1) * 2 + 1, (id + W) * 2, id * 2 + 1];
    // Walking round the cell, an edge that goes out of a piece leads to one that comes back into it.
    const outs = [0, 1, 2, 3].filter((e) => up[e] && !up[(e + 1) % 4]), ins = [0, 1, 2, 3].filter((e) => !up[e] && up[(e + 1) % 4]);
    const joined = v[0] + v[1] + v[2] + v[3] > 0;
    for (const e of outs) next.set(side[e], side[ins.length === 1 ? ins[0] : joined ? (e + 1) % 4 : (e + 3) % 4]);
  }
  const place = (x: number): [Pt, number] => {
    const id = x >> 1, c = id % W, r = (id - c) / W, [dc, dr] = x & 1 ? [0, 1] : [1, 0], a = stays(c, r), b = stays(c + dc, r + dr), q = a / (a - b);
    const s = (lerp(col(c), col(c + dc), q) / FRAY_COLS) * last, v = lerp(row(r), row(r + dr), q) / FRAY_ROWS;
    const j = Math.min(last - 1, Math.floor(s)), at = (e: Pt[]): Pt => [lerp(e[j][0], e[j + 1][0], s - j), lerp(e[j][1], e[j + 1][1], s - j)];
    const [rx, ry] = at(o.rear), [fx, fy] = at(o.front);
    return [[lerp(rx, fx, v), lerp(ry, fy, v)], v];
  };
  const out: Left[] = [], done = new Set<number>();
  for (const from of next.keys()) {
    if (done.has(from)) continue;
    const ring: Pt[] = [], deep: number[] = [];
    for (let at = from; !done.has(at); at = next.get(at)!) {
      done.add(at);
      const [p, v] = place(at);
      ring.push(p); deep.push(v);
    }
    out.push({ ring, front: runsOf(ring, deep.map((v) => v > 0)), rear: runsOf(ring, deep.map((v) => v === 0)) });
  }
  return out;
}

/** runsOf returns the runs of a ring's points that are on. */
function runsOf(ring: Pt[], on: boolean[]): Pt[][] {
  const n = ring.length, from = on.findIndex((x, i) => x && !on[(i + n - 1) % n]), out: Pt[][] = [];
  if (from < 0) return on[0] ? [[...ring, ring[0]]] : [];
  for (let i = 0, was = false; i < n; i++) {
    const j = (from + i) % n;
    if (on[j] && !was) out.push([]);
    if (on[j]) out[out.length - 1].push(ring[j]);
    was = on[j];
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
