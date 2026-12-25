// A mass: an army that fights as one loose body with no ranks. This holds its geometry, all of it a
// pure function of scene time: how far it has gone, how much its front stirs, its uneven outline,
// and the grain of people inside it. draw-mass.ts puts it on the screen.

import { biteAt } from './body.ts';
import type { Outline } from './body';
import { hash, io, lerp, pieceAt, seg, toXY } from './engine.ts';
import type { Frame, PieceAt } from './engine';
import type { Chapter, Piece } from './types';

type Pt = [number, number];

/** PERSON_M2 is the ground each person in a mass covers, in square meters. The scene's rules hold
 * every mass to it, so two can be compared by eye. */
export const PERSON_M2 = 25;

/** PIN_RAMP_MS is how long a mass takes to stall under fire when its state gives no ramp. */
export const PIN_RAMP_MS = 1200;

/** STIR_MS is how long a mass takes to start or stop stirring as it closes hand to hand. */
const STIR_MS = 500;

/** PACE_STEP_MS is half the time a mass's pace is read over. */
const PACE_STEP_MS = 150;

/** STILL_M and RUN_M are the meters a scene second under which a mass stands, and over which it is
 * fully on the move. */
const STILL_M = 3;
const RUN_M = 30;

/** MassAt is how a mass moves at one time. */
export interface MassAt {
  /** gone is how many meters it has come since its first key. */
  gone: number;
  /** go is how much it is on the move, 0 standing to 1 at full pace. */
  go: number;
  /** pin is how much fire holds it, 0 to 1. */
  pin: number;
  /** stir is how much it fights hand to hand, 0 to 1. */
  stir: number;
  /** way is the unit vector it travels along, or faces along when it stands. */
  way: Pt;
}

/** pinnedAt returns how much fire holds a mass at t: it ramps in after from and out after to. */
export function pinnedAt(p: Piece, t: number): number {
  let w = 0;
  for (const s of p.states ?? []) {
    if (s.kind !== 'pinned') continue;
    const ramp = s.ramp || PIN_RAMP_MS;
    w = Math.max(w, io(seg(t, s.from, s.from + ramp)) * (1 - io(seg(t, s.to, s.to + ramp))));
  }
  return w;
}

/** goneAt returns how many meters a mass has come by t, leg by leg. */
export function goneAt(f: Frame, p: Piece, st: PieceAt, t: number): number {
  let sum = 0, last = toXY(f, [p.keys[0].lat, p.keys[0].lon]);
  for (const k of p.keys.slice(1)) {
    if (k.t > t) break;
    const at = toXY(f, [k.lat, k.lon]);
    sum += Math.hypot(at[0] - last[0], at[1] - last[1]);
    last = at;
  }
  return sum + Math.hypot(st.x - last[0], st.y - last[1]);
}

/** massAt returns how a mass moves at t. */
export function massAt(f: Frame, ch: Chapter, p: Piece, st: PieceAt, t: number): MassAt {
  const a = pieceAt(f, ch, p, t - PACE_STEP_MS), b = pieceAt(f, ch, p, t + PACE_STEP_MS);
  const dx = b.x - a.x, dy = b.y - a.y, m = Math.hypot(dx, dy), pin = pinnedAt(p, t);
  const go = io(seg((m * 500) / PACE_STEP_MS, STILL_M, RUN_M)) * (1 - 0.7 * pin);
  const r = (st.face * Math.PI) / 180, w = m > 0 ? go : 0;
  const x = lerp(Math.cos(r), m > 0 ? dx / m : 0, w), y = lerp(Math.sin(r), m > 0 ? dy / m : 0, w), n = Math.hypot(x, y);
  let stir = 0;
  for (const s of p.states ?? []) if (s.kind === 'fight') stir = Math.max(stir, seg(t, s.from, s.from + STIR_MS) * (1 - seg(t, s.to - STIR_MS, s.to)));
  return { gone: goneAt(f, p, st, t), go, pin, stir, way: n > 1e-6 ? [x / n, y / n] : [Math.cos(r), Math.sin(r)] };
}

/** SIDES is how many steps a mass's outline takes from one end to the other. */
const SIDES = 44;

/** ROUND is how square a mass's ends are: 2 is an oval, and more is squarer. FULL is what each half
 * side grows by so the rounded outline still covers its length times its depth. */
export const ROUND = 2.4;
const FULL = 1 / Math.sqrt(0.8353);

/** shareAt returns the share across a mass, -0.5 to 0.5, at step i of its outline. The steps crowd
 * at the ends, where the outline turns. */
const shareAt = (i: number): number => 0.5 * Math.sin((i / SIDES - 0.5) * Math.PI);

/** stepAt is the inverse of shareAt: the step, with its fraction, at share u. */
export const stepAt = (u: number): number => SIDES * (Math.asin(Math.max(-1, Math.min(1, 2 * u))) / Math.PI + 0.5);

/** thickAt returns how deep a mass is at share u, as a share of its depth at the middle. */
export const thickAt = (u: number): number => Math.pow(Math.max(0, 1 - Math.pow(Math.abs(2 * u), ROUND)), 1 / ROUND);

/** wave returns a sum of uneven waves at x meters, from about -1 to 1, its own for each seed. go
 * shifts each wave along in meters, each at its own pace, so the front never slides as one shape. */
function wave(x: number, seed: number, go = 0): number {
  let v = 0;
  for (let j = 0; j < WAVES.length; j++) {
    const [long, tall, pace] = WAVES[j];
    v += tall * Math.sin((2 * Math.PI * (x + go * pace)) / long + 6.283 * hash(seed * 17 + j * 5 + 3));
  }
  return v;
}

/** WAVES holds each wave's length in meters, its share of the height, and its pace along the front
 * for each meter gone. */
const WAVES: [number, number, number][] = [[147, 0.42, 0.55], [83, 0.33, -0.8], [41, 0.25, 0.95]];

/** massPoints returns a mass's outline in frame meters. Its front is uneven and runs in tongues that
 * ripple with the ground it covers. Held by fire, it draws back and settles. Its rear trails out on
 * the move and as it wavers. k is the piece's order in the chapter, which gives it its own shape. */
export function massPoints(ch: Chapter, p: Piece, st: PieceAt, m: MassAt, t: number, k: number): Outline {
  const r = (st.face * Math.PI) / 180, ca = Math.cos(r), sa = Math.sin(r), hd = (st.depth / 2) * FULL, hl = st.len * FULL;
  const front: Pt[] = [], rear: Pt[] = [], loose = Math.max(st.waver, st.broken ? 1 : 0), run = m.gone + m.stir * (t / 1000) * 22;
  const rough = Math.min(st.depth, st.len / 2);
  for (let i = 0; i <= SIDES; i++) {
    const u = shareAt(i), x = u * hl, thick = thickAt(u), body = hd * thick, ends = 1 - Math.pow(Math.abs(2 * u), 4);
    const still = wave(x, k * 2 + 1), run1 = wave(x, k * 2 + 9, run);
    // On the move the middle runs out ahead and the ends hang back, so the shape itself points the way.
    const point = m.go * (0.2 * Math.cos(Math.PI * u) - 0.06), hang = m.go * 0.3 * Math.pow(Math.abs(2 * u), 3);
    const lead = 0.13 * still * (1 - 0.25 * m.pin) + 0.13 * run1 * Math.max(m.go, 0.7 * m.stir) + point - 0.1 * m.pin;
    const tail = 0.1 * wave(x, k * 2 + 23) + (0.13 * m.go + 0.12 * loose) * wave(x * 1.7, k * 2 + 31, run * 0.4) - 0.04 * m.go + 0.06 * loose;
    const fwd = body + lead * rough * ends - hang * rough * thick - biteAt(ch, p, st, t, u), back = -body - tail * rough * ends - hang * rough * thick;
    front.push([st.x + fwd * ca - x * sa, st.y + fwd * sa + x * ca]);
    rear.push([st.x + back * ca - x * sa, st.y + back * sa + x * ca]);
  }
  return { front, rear };
}

/** Fleck is one of the marks that make up a mass's grain, fixed in the body so it moves with it. */
export interface Fleck {
  /** u is its share across the mass, -0.5 to 0.5, and v how far it stands from rear to front, 0 to 1. */
  u: number;
  v: number;
  /** size is how big it draws, about 1. */
  size: number;
  /** gap is how soon it goes as fire thins the front, 0 first to 1 last. */
  gap: number;
  /** turn is how far it faces off the body's way, -1 to 1, so no two stand quite alike. */
  turn: number;
}

/** FLECKS_MOST is how many flecks a mass can have, however near the camera. */
export const FLECKS_MOST = 340;

const grains = new Map<number, Fleck[]>();

/** flecksOf returns a mass's grain, spread evenly with no rows. Any first part of the list is spread
 * evenly too, so a body far off draws fewer. It is made once for each seed and kept. */
export function flecksOf(k: number): Fleck[] {
  let out = grains.get(k);
  if (out) return out;
  out = [];
  // The steps of a sequence that fills a square evenly and never lines up, plus a little scatter.
  for (let i = 1; out.length < FLECKS_MOST; i++) {
    const a = (i * 0.7548776662 + hash(k * 7 + 1)) % 1, b = (i * 0.5698402910 + hash(k * 7 + 2)) % 1;
    const u = 0.95 * (a - 0.5) + 0.03 * (hash(i * 3 + k) - 0.5), v = 0.05 + 0.88 * b + 0.04 * hash(i * 23 + k);
    // The body is thinner at its ends, so fewer stand there.
    if (hash(i * 5 + k * 11) > thickAt(u)) continue;
    out.push({ u, v, size: 0.65 + 0.6 * hash(i * 13 + k), gap: hash(i * 19 + k * 3), turn: 2 * hash(i * 29 + k * 5) - 1 });
  }
  grains.set(k, out);
  return out;
}

/** thinned returns how strongly a fleck shows as fire holds the mass by pin: some of those near the
 * front go down, and none at the rear. */
export function thinned(f: Fleck, pin: number): number {
  const near = seg(f.v, 0.4, 0.85);
  return 1 - pin * near * (f.gap < 0.6 ? 1 : 0.1);
}

/** Runner is one person out ahead of a mass or trailing it. */
export interface Runner {
  /** u is the share across the mass, and off how far out it runs, 0 to 1. */
  u: number;
  off: number;
}

/** runnersOf returns n people off a mass's front, or off its rear when seed differs. They bunch as
 * a crowd does, and most keep near the body. */
export function runnersOf(n: number, seed: number): Runner[] {
  return Array.from({ length: n }, (_, i) => ({ u: 0.84 * (hash(seed * 5 + i * 11) - 0.5), off: Math.pow(hash(seed * 3 + i * 7), 1.8) }));
}
