// A mass: an army that fights as one loose body with no ranks. This holds its geometry, all of it a
// pure function of scene time: how it moves, how much fire holds it, its uneven outline, and the
// grain of people inside it. draw-mass.ts puts it on the screen.

import { biteAt } from './body.ts';
import type { Outline } from './body';
import { clamp, hash, io, lerp, placeAt, seg } from './engine.ts';
import type { Frame, PieceAt } from './engine';
import type { Chapter, Piece } from './types';

type Pt = [number, number];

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

/** massAt returns how a mass moves at t. */
export function massAt(f: Frame, p: Piece, st: PieceAt, t: number): MassAt {
  const a = placeAt(f, p.keys, t - PACE_STEP_MS), b = placeAt(f, p.keys, t + PACE_STEP_MS);
  const dx = b.x - a.x, dy = b.y - a.y, m = Math.hypot(dx, dy), pin = pinnedAt(p, t);
  const go = io(seg((m * 500) / PACE_STEP_MS, STILL_M, RUN_M)) * (1 - 0.7 * pin);
  const r = (st.face * Math.PI) / 180, w = m > 0 ? go : 0;
  const x = lerp(Math.cos(r), m > 0 ? dx / m : 0, w), y = lerp(Math.sin(r), m > 0 ? dy / m : 0, w), n = Math.hypot(x, y);
  let stir = 0;
  for (const s of p.states ?? []) if (s.kind === 'fight') stir = Math.max(stir, seg(t, s.from, s.from + STIR_MS) * (1 - seg(t, s.to - STIR_MS, s.to)));
  return { go, pin, stir, way: n > 1e-6 ? [x / n, y / n] : [Math.cos(r), Math.sin(r)] };
}

/** SIDES is how many steps a mass's outline takes from one end to the other. */
const SIDES = 60;

/** ROUND is how square a mass's ends are: 2 is an oval, and more is squarer. FULL is what each half
 * side grows by so the rounded outline still covers its length times its depth. */
export const ROUND = 2.4;
const FULL = 1 / Math.sqrt(0.8353);

/** shareAt returns the share across a mass, -0.5 to 0.5, at share s of its outline's steps. The steps
 * crowd at the ends, where the outline turns. */
export const shareAt = (s: number): number => 0.5 * Math.sin((s - 0.5) * Math.PI);

/** stepAt returns the step of a mass's outline, with its fraction, at share u across it. */
export const stepAt = (u: number): number => SIDES * (Math.asin(Math.max(-1, Math.min(1, 2 * u))) / Math.PI + 0.5);

/** thickAt returns how deep a mass is at share u, as a share of its depth at the middle. */
export const thickAt = (u: number): number => Math.pow(Math.max(0, 1 - Math.pow(Math.abs(2 * u), ROUND)), 1 / ROUND);

/** WAVES holds each wave's length as a share of the front, its share of the height, and how long it
 * takes to pass, in ms: seconds, so the outline changes slowly however fast the body comes. */
const WAVES: [number, number, number][] = [[0.41, 0.42, 5600], [0.23, 0.33, -4700], [0.115, 0.25, 3900]];

/** wave returns a sum of uneven waves at share u, from about -1 to 1, its own for each seed. They run
 * along with t, each at its own pace, so the front never slides as one shape. */
function wave(u: number, seed: number, t = 0): number {
  let v = 0;
  for (let j = 0; j < WAVES.length; j++) {
    const [long, tall, pass] = WAVES[j];
    v += tall * Math.sin(2 * Math.PI * (u / long + t / pass) + 6.283 * hash(seed * 17 + j * 5 + 3));
  }
  return v;
}

/** HELD_V is how far from a mass's rear, 0, to its front, 1, the part that fire changes begins. */
export const HELD_V = 0.67;

/** LIFT_MS is how often one lobe of a held front lifts and sinks again, one lobe at a time. */
const LIFT_MS = 2600;

/** Lobe is one of the uneven lobes a front breaks into under fire. */
interface Lobe {
  /** from and to are the shares across the mass it lies between. */
  from: number;
  to: number;
  /** tall is how far it reaches, about 1. */
  tall: number;
}

const lobes = new Map<number, Lobe[]>();

/** lobesOf returns the four to six lobes a mass's front breaks into, made once for each seed. */
export function lobesOf(k: number): Lobe[] {
  let out = lobes.get(k);
  if (out) return out;
  const n = 4 + Math.floor(3 * hash(k * 19 + 7)), wide = Array.from({ length: n }, (_, i) => 0.65 + 0.7 * hash(k * 23 + i * 11));
  const all = wide.reduce((a, b) => a + b, 0);
  let at = -0.5;
  out = wide.map((w, i) => ({ from: at, to: (at += w / all), tall: 0.7 + 0.6 * hash(k * 29 + i * 7) }));
  lobes.set(k, out);
  return out;
}

/** Lift is the lobe of a held front that is rising or sinking, and how far up it is, 0 to 1. */
export interface Lift extends Lobe {
  up: number;
}

/** liftAt returns the lobe that lifts at t, as its people rise, and how far up they are. */
export function liftAt(k: number, t: number): Lift {
  const all = lobesOf(k), beat = t / LIFT_MS + hash(k * 31 + 5), n = Math.floor(beat), at = beat - n;
  const up = io(seg(at, 0.08, 0.42)) * (1 - io(seg(at, 0.55, 0.92)));
  return { ...all[Math.floor(all.length * hash(n * 7 + k * 13))], up };
}

/** lobeLead returns how far a held front reaches at share u, as a share of the lobes' height: 0 in the
 * gap between two lobes, and more where one lifts. */
function lobeLead(all: Lobe[], lift: Lift, u: number): number {
  const x = all.find((l) => u <= l.to) ?? all[all.length - 1], s = clamp((u - x.from) / (x.to - x.from));
  return Math.pow(Math.sin(Math.PI * s), 0.7) * (x.tall + (x.from === lift.from ? 0.55 * lift.up : 0));
}

/** HELD_REACH is how tall a lobe of a held front is and HELD_BACK how far the gaps between them lie
 * back, as shares of the mass's depth. */
const HELD_REACH = 0.36;
const HELD_BACK = 0.27;

/** massPoints returns a mass's outline in frame meters. Its front is uneven and runs in tongues that
 * ripple slowly. Held by fire, it breaks into lobes that lift and sink in turn, and the rest stays as
 * it was. Its rear trails out on the move and as it wavers. k is the piece's order in the chapter, which
 * gives it its own shape. With lifts off no lobe rises, which is where the front lies between its lifts. */
export function massPoints(ch: Chapter, p: Piece, st: PieceAt, m: MassAt, t: number, k: number, lifts = true): Outline {
  const r = (st.face * Math.PI) / 180, ca = Math.cos(r), sa = Math.sin(r), hd = (st.depth / 2) * FULL, hl = st.len * FULL;
  const front: Pt[] = [], rear: Pt[] = [], loose = Math.max(st.waver, st.broken ? 1 : 0);
  const rough = Math.min(st.depth, st.len / 2), all = lobesOf(k), now = liftAt(k, t), lift = lifts ? now : { ...now, up: 0 };
  for (let i = 0; i <= SIDES; i++) {
    const u = shareAt(i / SIDES), x = u * hl, thick = thickAt(u), body = hd * thick, ends = 1 - Math.pow(Math.abs(2 * u), 4);
    const still = wave(u, k * 2 + 1), run = wave(u, k * 2 + 9, t);
    // On the move the middle runs out ahead and the ends hang back, so the shape itself points the way.
    const point = m.go * (0.2 * Math.cos(Math.PI * u) - 0.06), hang = m.go * 0.3 * Math.pow(Math.abs(2 * u), 3);
    const held = m.pin > 0 ? m.pin * (HELD_REACH * lobeLead(all, lift, u) - HELD_BACK) * (1 - Math.pow(Math.abs(2 * u), 8)) : 0;
    const lead = 0.13 * still * (1 - 0.5 * m.pin) + 0.13 * run * Math.max(m.go, 0.7 * m.stir) + point;
    const tail = 0.1 * wave(u, k * 2 + 23) + (0.13 * m.go + 0.12 * loose) * wave(u * 1.7, k * 2 + 31, t) - 0.04 * m.go + 0.06 * loose;
    const fwd = body + (lead * ends + held) * rough - hang * rough * thick - biteAt(ch, p, st, t, u), back = -body - tail * rough * ends - hang * rough * thick;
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
  /** gap is whether fire takes it from the front, which it does under 0.5. */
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

/** heldAt returns how much fire has changed the grain at a fleck, 0 to 1: only in the front third, and
 * less where a lobe has lifted. */
export function heldAt(x: Fleck, pin: number, lift: Lift): number {
  return pin * seg(x.v, HELD_V - 0.04, HELD_V + 0.04) * (x.u > lift.from && x.u <= lift.to ? 1 - lift.up : 1);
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

/** FIGURES_WIDE_PX is the least width on screen of a group drawn one by one, however far off it is. */
export const FIGURES_WIDE_PX = 44;

/** figuresOf returns where n people of a loose group stand: the share across it, -0.5 to 0.5, and the
 * share from its rear, 0, to its front, 1. The outer two stand at its ends, so it is as wide as it
 * says, and the rest are uneven and in no rank. */
export function figuresOf(n: number, seed: number): Pt[] {
  return Array.from({ length: n }, (_, i) => {
    const off = i === 0 || i === n - 1 ? 0 : (0.7 * (hash(seed * 5 + i * 11) - 0.5)) / (n - 1);
    return [i / Math.max(1, n - 1) - 0.5 + off, clamp((i * 0.618034 + 0.3 * hash(seed * 3 + i * 7)) % 1)] as Pt;
  });
}

/** figuresGrow returns how much larger a group wide px across draws, so it never gets under its least
 * width. */
export const figuresGrow = (wide: number): number => Math.max(1, FIGURES_WIDE_PX / Math.max(wide, 1e-6));
