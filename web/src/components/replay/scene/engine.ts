// Pure functions of scene time: each piece's state, the camera, and the current sentence. No map
// and no canvas. Ported from the two Gettysburg studies, which stay the reference, and checked
// against their golden traces.

import type { Chapter, Effect, Gun, Key, LatLon, Piece, PieceState, Rig, Scene, SceneGround, Sentence } from './types';

/** Meters to a degree of latitude, the studies' frame. */
export const M_PER_DEG_LAT = 111132;
/** Meters to a degree of longitude at the equator. */
export const M_PER_DEG_LON_EQ = 111320;
/** How long a march takes to reach full pace, and the share of pace it steps off at. */
const MARCH_START_MS = 800;
const MARCH_START_SHARE = 0.4;
/** A stop squashes its front over 100 ms and springs back by 520 ms. */
const STOP_SQUASH_MS = 100;
const STOP_SPRING_MS = 520;
const STOP_SQUASH = 0.84;
/** A salvo bites over 130 to 860 ms after it lands, taking these shares of frontage and depth. */
const SALVO_FROM_MS = 130;
const SALVO_TO_MS = 860;
const SALVO_LEN_LOSS = 0.04;
const SALVO_DEPTH_LOSS = 0.05;
/** A broken body without shards fades its fray out over its last 2 s. */
const BROKEN_FADE_MS = 2000;
/** The wavering sway's period: sin(3πt / 1000). */
const SWAY_RATE = (3 * Math.PI) / 1000;
/** Below this width the camera narrows by its rig's narrow pull, or the chapter's, and frames its
 * rig's narrow center where it has one. */
const NARROW_BELOW_PX = 520;
const NARROW_REF_PX = 900;
/** From there up to this width, a desk's stage, the camera pulls out by its rig's middle pull, which
 * is 0 where the rig has none. */
const MIDDLE_REF_PX = 1120;

export const clamp = (x: number, a = 0, b = 1): number => Math.max(a, Math.min(b, x));
export const lerp = (a: number, b: number, u: number): number => a + (b - a) * u;
/** The studies' quadratic ease in and out. */
export const io = (u: number): number => (u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u));
/** Share of the way from a to b at t, clamped to 0 to 1. */
export const seg = (t: number, a: number, b: number): number => clamp((t - a) / (b - a));
/** A damped spring from 0 to 1. */
export const spring = (u: number): number => 1 - Math.exp(-6 * u) * Math.cos(9 * u);
/** The studies' hash, used to seed frays and scatter. */
export const hash = (i: number): number => {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/** The local meter frame: x east and y north of the scene's frame point. */
export interface Frame {
  lat0: number;
  lon0: number;
  mlat: number;
  mlon: number;
}

/** frameOf returns the meter frame a chapter is drawn in, centered on its own frame point, or the
 * scene's when the chapter has none or none is given. A region chapter has its own, so the flat
 * frame's drift at its edges stays small. */
export function frameOf(scene: Pick<Scene, 'frame'>, ch?: Pick<Chapter, 'frame'> | null): Frame {
  const [lat0, lon0] = ch?.frame ?? scene.frame;
  return { lat0, lon0, mlat: M_PER_DEG_LAT, mlon: M_PER_DEG_LON_EQ * Math.cos((lat0 * Math.PI) / 180) };
}

/** groundOf returns the ground a chapter is drawn on: its own, or the scene's. */
export function groundOf(scene: Pick<Scene, 'ground'>, ch?: Pick<Chapter, 'ground'> | null): SceneGround {
  return ch?.ground ?? scene.ground;
}

/** toXY converts a point to meters in the frame. */
export function toXY(f: Frame, p: LatLon): [number, number] {
  return [(p[1] - f.lon0) * f.mlon, (p[0] - f.lat0) * f.mlat];
}

/** toLatLon converts frame meters to a point. */
export function toLatLon(f: Frame, x: number, y: number): LatLon {
  return [f.lat0 + y / f.mlat, f.lon0 + x / f.mlon];
}

/** A piece's state at one moment. Face is degrees, 0 east and 90 north. */
export interface PieceAt {
  x: number;
  y: number;
  lat: number;
  lon: number;
  face: number;
  len: number;
  depth: number;
  alpha: number;
  /** How frayed the body is, 0 to 1: the waver's weight, full while broken. */
  waver: number;
  fight: boolean;
  broken: boolean;
  surrendered: boolean;
  /** How many shards a broken body splits into, or 0. */
  shards: number;
}

/** stateAt returns the piece's state of the kind holding at t, if any. */
export function stateAt(p: Piece, kind: PieceState['kind'], t: number): PieceState | undefined {
  return p.states?.find((s) => s.kind === kind && t >= s.from && t <= s.to);
}

/** keepsName reports whether a piece may show its name at t: a broken body hides it, unless its
 * broken state keeps the name. */
export function keepsName(p: Piece, t: number): boolean {
  const broken = stateAt(p, 'broken', t);
  return !broken || !!broken.named;
}

/** alphaAt returns the opacity of a piece or a route at t, linear between its alpha keys, or 1
 * without any. */
export function alphaAt(p: Pick<Piece, 'alpha'>, t: number): number {
  const a = p.alpha;
  if (!a || a.length === 0) return 1;
  if (t <= a[0][0]) return a[0][1];
  for (let i = 1; i < a.length; i++) {
    if (t <= a[i][0]) return a[i][0] === a[i - 1][0] ? a[i][1] : lerp(a[i - 1][1], a[i][1], (t - a[i - 1][0]) / (a[i][0] - a[i - 1][0]));
  }
  return a[a.length - 1][1];
}

/** Where a piece sits along its keys at t, in frame meters, before squash, losses, and sway. */
interface Placed {
  x: number;
  y: number;
  face: number;
  len: number;
  depth: number;
}

/** legAt returns the keys around t and how far a piece has gone from a to b, eased as b asks. Before the
 * first key and after the last, a and b are that one key. */
export function legAt(keys: Key[], t: number): { a: Key; b: Key; u: number } {
  const last = keys[keys.length - 1];
  if (t <= keys[0].t) return { a: keys[0], b: keys[0], u: 0 };
  if (t >= last.t) return { a: last, b: last, u: 0 };
  let i = 1;
  while (keys[i].t < t) i++;
  const a = keys[i - 1], b = keys[i];
  let u = (t - a.t) / (b.t - a.t);
  switch (b.ease ?? 'inout') {
    case 'inout':
      u = io(u);
      break;
    case 'march':
      u = Math.min(1, u * (MARCH_START_SHARE + (1 - MARCH_START_SHARE) * Math.min(1, (t - a.t) / MARCH_START_MS)));
      break;
  }
  return { a, b, u };
}

/** placeAt eases the piece between the keys around t. */
export function placeAt(f: Frame, keys: Key[], t: number): Placed {
  const { a, b, u } = legAt(keys, t);
  if (a === b) {
    const [x, y] = toXY(f, [a.lat, a.lon]);
    return { x, y, face: a.face, len: a.len, depth: a.depth };
  }
  const [ax, ay] = toXY(f, [a.lat, a.lon]), [bx, by] = toXY(f, [b.lat, b.lon]);
  let x = lerp(ax, bx, u), y = lerp(ay, by, u), face = lerp(a.face, b.face, u);
  if (b.pivot) {
    const [px, py] = toXY(f, b.pivot), th = ((b.face - a.face) * u * Math.PI) / 180;
    const rx = ax - px, ry = ay - py;
    x = px + rx * Math.cos(th) - ry * Math.sin(th);
    y = py + rx * Math.sin(th) + ry * Math.cos(th);
  } else if (b.via) {
    const [vx, vy] = toXY(f, b.via), q = 1 - u;
    x = q * q * ax + 2 * q * u * vx + u * u * bx;
    y = q * q * ay + 2 * q * u * vy + u * u * by;
    const tx = 2 * q * (vx - ax) + 2 * u * (bx - vx), ty = 2 * q * (vy - ay) + 2 * u * (by - vy);
    if (tx !== 0 || ty !== 0) face = (Math.atan2(ty, tx) * 180) / Math.PI;
  }
  return { x, y, face, len: lerp(a.len, b.len, u), depth: lerp(a.depth, b.depth, u) };
}

/** salvoLoss returns how many salvos have bitten the piece by t, each counted 0 to 1. */
function salvoLoss(effects: Effect[] | undefined, id: string, t: number): number {
  let lost = 0;
  for (const e of effects ?? []) {
    if (e.kind === 'salvo' && e.piece === id) lost += seg(t, e.t + SALVO_FROM_MS, e.t + SALVO_TO_MS);
  }
  return lost;
}

/** squashAt returns how far a stop has squashed the front at t, 1 when it has not, or null
 * outside a stop leg. */
function squashAt(keys: Key[], t: number): number | null {
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1], b = keys[i];
    if (b.ease !== 'stop' || t < a.t || t > b.t) continue;
    const dt = t - a.t;
    return dt < STOP_SQUASH_MS ? lerp(1, STOP_SQUASH, dt / STOP_SQUASH_MS) : lerp(STOP_SQUASH, 1, spring(seg(dt, STOP_SQUASH_MS, STOP_SPRING_MS)));
  }
  return null;
}

/** waverWeight returns a waver's weight at t: it ramps in after from and out after to. */
function waverWeight(w: PieceState, t: number): number {
  const ramp = w.ramp ?? 0;
  const inW = ramp > 0 ? seg(t, w.from, w.from + ramp) : t >= w.from ? 1 : 0;
  const outW = ramp > 0 ? 1 - seg(t, w.to, w.to + ramp) : t <= w.to ? 1 : 0;
  return inW * outW;
}

/** swayAt returns the waver's rocking in degrees at t. */
function swayAt(p: Piece, t: number): number {
  let deg = 0;
  for (const w of p.states ?? []) {
    if (w.kind === 'waver' && w.sway) deg += waverWeight(w, t) * Math.sin(t * SWAY_RATE) * w.sway;
  }
  return deg;
}

/** pieceAt returns a piece's state at t. States combine in one order: fight adds, broken
 * overrides waver (the fray goes full and the sway freezes at the break), and surrendered
 * overrides all. */
export function pieceAt(f: Frame, ch: Chapter, p: Piece, t: number): PieceAt {
  const at = placeAt(f, p.keys, t);
  const lost = salvoLoss(ch.effects, p.id, t);
  const len = at.len * (1 - SALVO_LEN_LOSS * lost);
  let depth = at.depth * (1 - SALVO_DEPTH_LOSS * lost);
  let { x, y } = at;
  const sq = squashAt(p.keys, t);
  if (sq !== null) {
    const r = (at.face * Math.PI) / 180;
    x -= Math.cos(r) * (1 - sq) * depth * 0.5;
    y -= Math.sin(r) * (1 - sq) * depth * 0.5;
    depth *= sq;
  }
  const broken = stateAt(p, 'broken', t);
  let waver = 0;
  for (const w of p.states ?? []) if (w.kind === 'waver') waver = Math.max(waver, waverWeight(w, t));
  let face = at.face + swayAt(p, t);
  if (broken) {
    face = at.face + swayAt(p, broken.from);
    waver = broken.shards ? 1 : 1 - seg(t, broken.to - BROKEN_FADE_MS, broken.to);
  }
  const [lat, lon] = toLatLon(f, x, y);
  return {
    x, y, lat, lon, face, len, depth,
    alpha: alphaAt(p, t),
    waver,
    fight: !!stateAt(p, 'fight', t),
    broken: !!broken,
    surrendered: !!stateAt(p, 'surrendered', t),
    shards: broken?.shards ?? 0,
  };
}

/** Camera mode: the authored story, always overhead, or always tilted. */
export type CamMode = 'story' | 'top' | 'tilt';

/** tiltWeight returns how far the story camera has tilted at t, 0 overhead and 1 tilted. A window
 * whose move in or out takes no time holds the tilt right up to it, so one from the chapter's start
 * to its end is tilted on the first frame and the last. */
export function tiltWeight(ch: Chapter, t: number, mode: CamMode): number {
  if (mode === 'top') return 0;
  if (mode === 'tilt') return 1;
  let w = 0;
  for (const win of ch.camera.tilt ?? []) {
    const up = t >= win.in[1] ? 1 : io(seg(t, win.in[0], win.in[1])), down = t <= win.out[0] ? 0 : io(seg(t, win.out[0], win.out[1]));
    w = Math.max(w, up * (1 - down));
  }
  return w;
}

/** mixRig blends rig a toward rig b by u, the narrow and middle pulls and the narrow center with the rest. */
function mixRig(a: Rig, b: Rig, u: number): Rig {
  const anc = a.nc ?? a.c, bnc = b.nc ?? b.c;
  return {
    c: [lerp(a.c[0], b.c[0], u), lerp(a.c[1], b.c[1], u)], z: lerp(a.z, b.z, u), p: lerp(a.p, b.p, u), b: lerp(a.b, b.b, u),
    n: lerp(a.n ?? 0, b.n ?? 0, u), nc: [lerp(anc[0], bnc[0], u), lerp(anc[1], bnc[1], u)], m: lerp(a.m ?? 0, b.m ?? 0, u),
  };
}

/** glide returns a value at t on the smooth curve through vs at times ts. It rests at both ends,
 * never passes a value it was not asked for, and turns gently where the values turn, so a move
 * made of parts runs through its middle without a stop. */
export function glide(ts: number[], vs: number[], t: number): number {
  const n = ts.length - 1;
  if (t <= ts[0]) return vs[0];
  if (t >= ts[n]) return vs[n];
  const slope = (i: number) => (vs[i + 1] - vs[i]) / (ts[i + 1] - ts[i]);
  // The speed at a middle point is the harmonic mean of the speeds either side, or 0 at a turn.
  const speed = (i: number) => {
    if (i === 0 || i === n) return 0;
    const a = slope(i - 1), b = slope(i);
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  };
  let i = 0;
  while (t > ts[i + 1]) i++;
  const h = ts[i + 1] - ts[i], u = (t - ts[i]) / h, u2 = u * u, u3 = u2 * u;
  return vs[i] * (2 * u3 - 3 * u2 + 1) + speed(i) * h * (u3 - 2 * u2 + u) + vs[i + 1] * (3 * u2 - 2 * u3) + speed(i + 1) * h * (u3 - u2);
}

/** glideRig returns the camera at t on one glide through rigs at times ts. */
function glideRig(ts: number[], rigs: Rig[], t: number): Rig {
  const g = (f: (r: Rig) => number) => glide(ts, rigs.map(f), t);
  return {
    c: [g((r) => r.c[0]), g((r) => r.c[1])], z: g((r) => r.z), p: g((r) => r.p), b: g((r) => r.b),
    n: g((r) => r.n ?? 0), nc: [g((r) => (r.nc ?? r.c)[0]), g((r) => (r.nc ?? r.c)[1])], m: g((r) => r.m ?? 0),
  };
}

/** rigFor walks the chapter's beats and drifts in time order for one family of views. Moves that
 * follow each other with no rest between are one glide. */
function rigFor(ch: Chapter, family: 'top' | 'tilt', t: number): Rig {
  // Each view's rig carries its narrow pull, its own or the chapter's, so a move blends it.
  const views = Object.fromEntries(Object.entries(ch.camera.views).map(([k, v]) => [k, {
    top: { ...v.top, n: v.top.n ?? ch.camera.narrow ?? 0 },
    tilt: { ...v.tilt, n: v.tilt.n ?? ch.camera.narrow ?? 0 },
  }]));
  type Step = { from: number; apply: (v: Rig) => Rig };
  const steps: Step[] = [];
  let v: Rig | undefined;
  let run: { ts: number[]; rigs: Rig[] } | undefined;
  for (const beat of ch.camera.beats) {
    const target = views[beat.view][family];
    if ('t' in beat) {
      if (v === undefined && beat.t === 0) v = { ...target, c: [...target.c] };
      else steps.push({ from: beat.t, apply: (r) => (t >= beat.t ? { ...target, c: [...target.c] } : r) });
    } else if (run && run.ts[run.ts.length - 1] === beat.from) {
      run.ts.push(beat.to);
      run.rigs.push(target);
    } else {
      const own = (run = { ts: [beat.from, beat.to], rigs: [target] });
      steps.push({ from: beat.from, apply: (r) => (own.rigs.length > 1 ? (t <= beat.from ? r : glideRig(own.ts, [r, ...own.rigs], t)) : mixRig(r, target, io(seg(t, beat.from, beat.to)))) });
    }
  }
  for (const d of ch.camera.drift ?? []) {
    steps.push({ from: d.from, apply: (r) => ({ ...r, z: r.z + d.dz * seg(t, d.from, d.to) }) });
  }
  steps.sort((a, b) => a.from - b.from);
  let rig = v ?? { ...views[ch.camera.beats[0].view][family] };
  for (const s of steps) rig = s.apply(rig);
  return rig;
}

/** camAt returns the camera at t for a mode and a screen width. */
export function camAt(ch: Chapter, t: number, mode: CamMode, widthPx: number): Rig {
  const w = tiltWeight(ch, t, mode);
  const rig = mixRig(rigFor(ch, 'top', t), rigFor(ch, 'tilt', t), w);
  if (widthPx < NARROW_BELOW_PX) {
    if (rig.n) rig.z += Math.log2(widthPx / NARROW_REF_PX) * rig.n;
    if (rig.nc) rig.c = [...rig.nc];
  } else if (rig.m && widthPx < MIDDLE_REF_PX) rig.z += Math.log2(widthPx / MIDDLE_REF_PX) * rig.m;
  return rig;
}

/** openingBearing returns the bearing a chapter's story camera opens on, in whole degrees. */
export function openingBearing(ch: Chapter): number {
  return Math.round(camAt(ch, 0, 'story', NARROW_REF_PX).b);
}

/** stageFit returns the zoom to add to a view framed for a stage lostPx taller, so what showed from
 * that stage's top down to its caption still shows on one stagePx tall. captionPx is the height the
 * caption keeps at the stage's foot. It is never above 0. */
export function stageFit(stagePx: number, lostPx: number, captionPx: number): number {
  if (stagePx <= 0 || lostPx <= 0) return 0;
  const half = stagePx / 2, was = (stagePx + lostPx) / 2;
  // The top half must shrink by half over was, and the space from the center to the caption by
  // more. A stage too short to hold the caption below its center fits the top alone.
  const top = half / was, foot = half > captionPx ? (half - captionPx) / (was - captionPx) : top;
  return Math.log2(Math.min(top, foot));
}

/** sentenceAt returns the index of the sentence speaking at t, or -1 before the first. */
export function sentenceAt(sentences: Sentence[], t: number): number {
  let i = -1;
  for (let k = 0; k < sentences.length; k++) if (sentences[k].at <= t) i = k;
  return i;
}

/** ROLL_SHOW_MS is how long a battery that rolls in takes to appear where it sets out. */
const ROLL_SHOW_MS = 400;

/** ROLL_HIDE_MS is how long a battery that rolls out takes to fade at the end of its way. */
const ROLL_HIDE_MS = 1000;

/** gunNow returns where a battery stands at t and how strongly it shows. One with a from rolls in
 * from there across its come window, and one with a to rolls out to there across its gone window and
 * fades at the end of it. One with only the window fades where it stands. */
export function gunNow(gun: Gun, t: number): { at: LatLon; alpha: number } {
  const [a, b] = gun.come ?? [0, 0], [y, z] = gun.gone ?? [0, 0];
  const shown = !gun.come ? 1 : seg(t, a, gun.from ? a + ROLL_SHOW_MS : b), left = !gun.gone ? 1 : 1 - seg(t, gun.to ? z - ROLL_HIDE_MS : y, z);
  const off = gun.gone && gun.to && t > y, u = off ? io(seg(t, y, z)) : gun.come && gun.from ? io(seg(t, a, b)) : 1;
  const p = off ? gun.at : gun.from ?? gun.at, q = off ? gun.to! : gun.at;
  return { at: [lerp(p[0], q[0], u), lerp(p[1], q[1], u)], alpha: shown * left };
}

/** gunsAt returns how strongly each of a battery's four guns shows at t, across its facing from its
 * right. The last fades across the lost window, when the source has fewer taken than were posted. */
export function gunsAt(gun: Gun, t: number): [number, number, number, number] {
  return [1, 1, 1, gun.lost ? 1 - seg(t, gun.lost.from, gun.lost.to) : 1];
}

/** LIT_MS is how long a trench or a body takes to brighten while a sentence speaks of it, and to
 * settle back. */
const LIT_MS = 1000;

/** litAt returns 0 to 1 for how bright a trench or a body with lit windows stands at t. */
export function litAt(lit: number[][] | undefined, t: number, end: number): number {
  return lit ? io(windowAlpha(lit, t, LIT_MS, end)) : 0;
}

/** windowAlpha returns 0 to 1 for a label shown inside any of its windows, fading over ms unless a
 * window gives its own fades. A window that runs to the chapter's end holds on the last frame. */
export function windowAlpha(windows: number[][] | undefined, t: number, ms: number, end: number): number {
  if (!windows) return 1;
  let a = 0;
  for (const [from, to, fin = ms, fout = ms] of windows) a = Math.max(a, seg(t, from, from + fin) * (to >= end ? 1 : 1 - seg(t, to - fout, to)));
  return a;
}
