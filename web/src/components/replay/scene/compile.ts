// Compiles a phases.json replay into a scene the stage plays, and builds its auto camera. A phase
// is a stretch of scene time as long as the phase clock holds it. A unit that keeps its id, or
// its label and side, across phases is one piece with a key a phase. A movement is that piece's
// wake and intent line, or a headed ribbon at region scale. Terrain becomes names on the ground.
// Replays placed by coordinates keep them. Replays on the 0 to 100 grid are laid on their
// ground by the box the app has always used, and they never tilt. Nothing is authored per
// battle. Pure arithmetic with no browser imports, so the page and the Node checks share it.

import { splitSentences } from '../../../audio/pacing';
import type { Faction, Movement, Phase, Replay, Unit, UnitStatus, UnitType } from '../../../types/replay';
import { factionColorFor } from '../../../types/replay';
import { arrowDuration } from '../beats';
import { blendKeeps, chooseFrame, frameForBox, holdShare, homeBox, insidePadding, phaseBox, projectToScreen, resolvePoint, stagePadding } from '../stage';
import type { LngLat, StageBox, StageCamera, StageFrame, StagePadding } from '../stage';
import { frameOf, toXY } from './engine';
import { moveVerdict, MOVES_AT_ONCE, shortName, spokenUnit } from './names';
import type { Frame } from './engine';
import type { Camera, Chapter, GroundName, Key, LatLon, LineKind, Piece, PieceState, Place, Rig, Scene } from './types';

/** One phase as a stretch of scene time, with the pieces its data holds. */
export interface CompiledPhase {
  /** from and to bound the phase in scene milliseconds. */
  from: number;
  to: number;
  /** pieces are the ids of every piece the phase's data holds. */
  pieces: string[];
  /** active are the pieces that move or fight in the phase, which its work frame always holds. */
  active: string[];
  /** spoken are the pieces whose names the phase's title or narration speaks. */
  spoken: string[];
  /** moveMs is how long into the phase the pieces take to reach their places. */
  moveMs: number;
  /** names are the texts of the place and ground names the phase's terrain lists. A name shows
   * only in the phases that list it, as a unit does, since a label such as "Fort Vaux (fallen)"
   * holds for its phase alone. */
  names: string[];
}

/** A movement drawn as a headed ribbon, or as a wake and an intent line from its piece. */
export interface Ribbon {
  side: string;
  from: LatLon;
  to: LatLon;
  /** t0 and t1 are when the ribbon starts to grow and when it reaches its head. */
  t0: number;
  t1: number;
  /** end is the end of the ribbon's phase, after which it fades. */
  end: number;
  /** piece is the piece the movement belongs to, when one is near its tail. */
  piece?: string;
  kind?: string;
  /** name is the move's label when the stage draws it, as moveVerdict and MOVES_AT_ONCE allow. */
  name?: string;
}

/** A side's area for one phase. */
export interface Region {
  side: string;
  ring: LatLon[];
  from: number;
  to: number;
  /** label names the area on the stage, as today's page does. */
  label?: string;
}

/** What a compiled scene carries beyond a curated one. */
export interface CompiledInfo {
  /** positions says whether the replay places its units by coordinates or on the grid. */
  positions: 'coords' | 'grid';
  /** naval is true when the battle is fought at sea, so its ground takes the sea ramp. */
  naval: boolean;
  /** colors holds each side's color, by side id. */
  colors: Record<string, string>;
  phases: CompiledPhase[];
  ribbons: Ribbon[];
  regions: Region[];
  /** box bounds every piece, ribbon end, and name, as west, south, east, north. */
  box: [number, number, number, number];
  /** lastSentenceAt is when the last sentence of the last phase starts, about. */
  lastSentenceAt: number;
  /** skipped lists what the data holds that could not be placed, so nothing drops in silence. */
  skipped: string[];
}

/** A scene compiled from a phases.json replay. */
export interface CompiledScene extends Scene {
  compiled: CompiledInfo;
}

/** CompileInput is what compiling a replay needs. */
export interface CompileInput {
  replay: Replay;
  battleId: string;
  /** lat and lng are the battle's point, the center of a grid replay. */
  lat: number;
  lng: number;
  /** phaseMs is each phase's length in scene time, as the phase clock holds it. */
  phaseMs: number[];
  naval: boolean;
}

// MOVE_MS_MAX is the longest a piece takes to reach its place in a phase, and MOVE_SHARE the
// most of a phase it may take.
const MOVE_MS_MAX = 3000;
const MOVE_SHARE = 0.5;
// FADE_MS is how long a piece takes to appear or leave.
const FADE_MS = 600;
// ClassKind is a kind a compiled piece may have. No type of unit makes a mass, which needs a strength,
// or a ribbon, which needs the points of its front.
type ClassKind = Exclude<LineKind, 'mass' | 'ribbon'>;
// FRONTAGE_M is each kind's class frontage at strength 3, in meters. No row gives a frontage, so
// every compiled piece is sized by class.
const FRONTAGE_M: Record<ClassKind, number> = { foot: 700, horse: 450, guns: 260, staff: 140 };
// FIGHT, WAVER, and BROKEN sort a unit's status into the stage's states.
const FIGHT: UnitStatus[] = ['pressing', 'pursuing'];
const WAVER: UnitStatus[] = ['pressed', 'encircled', 'isolated', 'thinning', 'exposed', 'gap', 'bait'];
const BROKEN: UnitStatus[] = ['broken', 'routed', 'destroyed'];
// ADVANCING are the movement kinds that carry an attack, for the tilted camera's bearing.
const ADVANCING = new Set(['advance', 'charge', 'flank', 'breakout', 'envelopment', 'pincer', 'pursuit', 'amphibious', 'airdrop', 'siege', 'cavalry-charge']);
// RIBBON_REACH is how far, as a share of the phase's span, a movement's tail may sit from a
// piece and still belong to it.
const RIBBON_REACH = 0.35;

/** kindOf returns the piece kind for a unit type. */
function kindOf(t: UnitType | undefined): ClassKind {
  if (t === 'cavalry' || t === 'recon') return 'horse';
  if (t === 'artillery') return 'guns';
  if (t === 'command') return 'staff';
  return 'foot';
}

/** slug returns a lowercase id made of letters, digits, and dashes. */
function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'unit';
}

/** heading returns the engine's facing, degrees with 0 east and 90 north, from a to b. */
function heading(a: [number, number], b: [number, number]): number {
  return (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
}

/** near returns b moved by whole turns to within half a turn of a, so a lerp takes the short way. */
function near(a: number, b: number): number {
  while (b - a > 180) b -= 360;
  while (b - a < -180) b += 360;
  return b;
}

/** Where a unit stands in one phase, with the piece it belongs to. */
interface Placed {
  id: string;
  unit: Unit;
  xy: [number, number];
  at: LatLon;
}

/** Track is one piece as it is built phase by phase. */
interface Track {
  piece: Piece;
  last: Key | null;
  /** shown is whether the piece was present in the phase before. */
  shown: boolean;
}

/** compileReplay turns a phases.json replay into a one-chapter scene: each phase a stretch of
 * time, each unit a piece with a key a phase, each movement a ribbon, each terrain feature a
 * name. The camera is left empty; autoCamera builds it for a screen. */
export function compileReplay(input: CompileInput): CompiledScene {
  const { replay, lat, lng } = input;
  const coords = replay.phases.some((p) => (p.units ?? []).some((u) => typeof u.lat === 'number' && typeof u.lng === 'number' && (u.lat !== 0 || u.lng !== 0)));
  const extLat = replay.extentLatDeg ?? 3;
  const extLng = (replay.extentLngDeg ?? 3) * (replay.aspectRatio ?? 1.6);
  const resolve = (x: number, y: number, la?: number, lo?: number): LatLon | null => {
    const p = resolvePoint(x, y, la, lo, lat, lng, extLat, extLng);
    return p ? [p[1], p[0]] : null;
  };
  const f: Frame = frameOf({ frame: [lat, lng] });
  const sides: Record<string, { name: string }> = { a: { name: replay.factionA }, b: { name: replay.factionB } };
  if (replay.factionC) sides.c = { name: replay.factionC };
  const colors: Record<string, string> = {};
  for (const s of Object.keys(sides)) colors[s] = factionColorFor(s as Faction, replay);

  const tracks = new Map<string, Track>();
  const phases: CompiledPhase[] = [];
  const ribbons: Ribbon[] = [];
  const regions: Region[] = [];
  const skipped: string[] = [];
  const names = new Map<string, GroundName | Place>();
  const keepWhole = new Set<string>();
  let t = 0;
  replay.phases.forEach((ph, i) => {
    const len = Math.max(1000, input.phaseMs[i] ?? 6000);
    const from = t, to = t + len;
    t = to;
    const moveMs = Math.min(MOVE_MS_MAX, len * MOVE_SHARE);
    const placed = placeUnits(ph, i, resolve, f, skipped);
    const span = spanOf(placed.map((p) => p.xy));
    const active = new Set<string>();
    const here = new Set(placed.map((p) => p.id));
    const said = `${ph.title ?? ''}. ${ph.narration ?? ''}`;
    const spoken = placed.filter((p) => spokenUnit(p.unit.label || '', said)).map((p) => p.id);
    // Two pieces of a side that would show the same short name keep their whole labels.
    const bySide = new Map<string, Set<string>>();
    for (const p of placed) {
      const k = `${p.unit.faction}|${shortName(p.unit.label || '')}`;
      bySide.set(k, (bySide.get(k) ?? new Set()).add(p.id));
    }
    for (const ids of bySide.values()) if (ids.size > 1) ids.forEach((id) => keepWhole.add(id));
    const unitNames = placed.map((p) => shortName(p.unit.label || ''));
    const named: { rb: Ribbon; len: number; k: number }[] = [];

    // Movements first, so a piece that carries one faces along it.
    const moveFace = new Map<string, number>();
    (ph.movements ?? []).forEach((m, k) => {
      const a = resolve(m.fromX, m.fromY, m.fromLat, m.fromLng), b = resolve(m.toX, m.toY, m.toLat, m.toLng);
      if (!a || !b) {
        skipped.push(`phase ${i + 1} movement ${k + 1} "${m.label ?? m.kind ?? ''}": an end has no position`);
        return;
      }
      const owner = ownerOf(m, a, placed, f, span);
      if (owner) {
        active.add(owner.id);
        moveFace.set(owner.id, heading(toXY(f, a), toXY(f, b)));
      }
      const t0 = from + Math.min(300, len * 0.05);
      const rb: Ribbon = { side: m.faction, from: a, to: b, t0, t1: t0 + Math.min(arrowDuration(m.kind), len * 0.7), end: to, piece: owner?.id, kind: m.kind };
      ribbons.push(rb);
      if (moveVerdict(m.label, unitNames, said) === 'drawn') {
        const xa = toXY(f, a), xb = toXY(f, b);
        named.push({ rb, len: Math.hypot(xb[0] - xa[0], xb[1] - xa[1]), k });
      }
    });
    // The longest moves keep their names, data order breaking ties.
    named.sort((x, y) => y.len - x.len || x.k - y.k).slice(0, MOVES_AT_ONCE).forEach(({ rb, k }) => {
      rb.name = (ph.movements ?? [])[k].label!.trim();
    });

    for (const p of placed) {
      const u = p.unit, kind = kindOf(u.unitType);
      let tr = tracks.get(p.id);
      if (!tr) {
        tr = {
          piece: { id: p.id, name: u.label || '', side: u.faction, kind, sized: 'class', keys: [], alpha: [[from, 0]], states: [] },
          last: null,
          shown: false,
        };
        tracks.set(p.id, tr);
      }
      const prev = tr.last;
      const moved = !!prev && Math.hypot(toXY(f, [prev.lat, prev.lon])[0] - p.xy[0], toXY(f, [prev.lat, prev.lon])[1] - p.xy[1]) > Math.max(30, span * 0.01);
      let face = moveFace.get(p.id);
      if (face === undefined && moved && prev) face = heading(toXY(f, [prev.lat, prev.lon]), p.xy);
      if (face === undefined) face = faceEnemy(p, placed) ?? prev?.face ?? defaultFace(u.faction);
      if (prev) face = near(prev.face, face);
      const lenM = FRONTAGE_M[kind] * (0.7 + 0.1 * Math.max(1, Math.min(6, u.strength ?? 3)));
      const key: Key = { t: from + (prev ? moveMs : 0), lat: p.at[0], lon: p.at[1], face, len: lenM, depth: Math.max(40, lenM * 0.2), ruling: 'compiled from phases.json' };
      if (prev) tr.piece.keys.push({ ...prev, t: from, ease: undefined });
      tr.piece.keys.push(key);
      tr.last = key;
      if (!tr.shown) tr.piece.alpha!.push([from, 0], [from + FADE_MS, 1]);
      tr.shown = true;
      if (moved) active.add(p.id);
      const st = stateFor(u.status, from + moveMs, to);
      if (st) {
        tr.piece.states!.push(st);
        if (st.kind !== 'waver') active.add(p.id);
      }
    }
    // A piece the phase does not hold leaves at its start.
    for (const tr of tracks.values()) {
      if (tr.shown && !here.has(tr.piece.id)) {
        tr.piece.alpha!.push([from, 1], [from + FADE_MS, 0]);
        tr.shown = false;
      }
    }
    for (const r of ph.controlRegions ?? []) {
      if (r.ring && r.ring.length >= 3) regions.push({ side: r.controller, ring: r.ring.map(([lo, la]) => [la, lo] as LatLon), from, to, label: r.label || undefined });
    }
    const phaseNames: string[] = [];
    for (const tr of ph.terrain ?? []) {
      if (!tr.label) continue;
      if (!names.has(tr.label)) {
        const n = terrainName(tr.kind, tr.label, tr.points, resolve);
        if (n) names.set(tr.label, n);
      }
      if (names.has(tr.label) && !phaseNames.includes(tr.label)) phaseNames.push(tr.label);
    }
    phases.push({ from, to, pieces: placed.map((p) => p.id), active: [...active], spoken, moveMs, names: phaseNames });
  });

  const pieces = [...tracks.values()].map((tr) => {
    const p = tr.piece;
    if (!keepWhole.has(p.id)) p.name = shortName(p.name);
    p.keys = mergeKeys(p.keys);
    p.alpha = mergeAlpha(p.alpha!);
    return p;
  });
  const places: Place[] = [], ground: GroundName[] = [];
  for (const n of names.values()) ('a' in n ? ground : places).push(n as never);
  const endMs = t;
  const last = replay.phases[replay.phases.length - 1];
  const lastPhase = phases[phases.length - 1];
  const chapter: Chapter = {
    id: 'replay',
    day: '',
    title: replay.title,
    kicker: '',
    endMs,
    sentences: [],
    pieces,
    names: ground,
    places,
    camera: { views: {}, beats: [] },
  };
  const box = boxOf([
    ...pieces.flatMap((p) => p.keys.map((k) => [k.lat, k.lon] as LatLon)),
    ...ribbons.flatMap((r) => [r.from, r.to]),
    ...places.map((p) => p.at),
    ...ground.flatMap((g) => [g.a, g.b]),
  ], [lat, lng]);
  return {
    battleId: input.battleId,
    version: 1,
    frame: [lat, lng],
    ground: { low: 0, high: 200, exaggeration: 1.8, credit: '', modern: true },
    sides,
    chapters: [chapter],
    compiled: {
      positions: coords ? 'coords' : 'grid',
      naval: input.naval,
      colors,
      phases,
      ribbons,
      regions,
      box,
      lastSentenceAt: lastPhase ? lastSentenceStart(last, lastPhase) : 0,
      skipped,
    },
  };
}

/** placeUnits resolves a phase's units and gives each its piece id: the curated id, or the label
 * and side with a count so twin unnamed units stay apart. A unit with no position is listed. */
function placeUnits(ph: Phase, i: number, resolve: (x: number, y: number, la?: number, lo?: number) => LatLon | null, f: Frame, skipped: string[]): Placed[] {
  const seen = new Map<string, number>();
  const out: Placed[] = [];
  (ph.units ?? []).forEach((u, k) => {
    const base = u.id ?? `${u.label || u.unitType || 'unit'}|${u.faction}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    const at = resolve(u.x, u.y, u.lat, u.lng);
    if (!at) {
      skipped.push(`phase ${i + 1} unit ${k + 1} "${u.label}": no position`);
      return;
    }
    out.push({ id: `${slug(base)}-${n}`, unit: u, xy: toXY(f, at), at });
  });
  return out;
}

/** spanOf returns the larger side of the points' box in meters. */
function spanOf(pts: [number, number][]): number {
  if (pts.length < 2) return 0;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
}

/** ownerOf returns the piece of the movement's side nearest its tail, if near enough. */
function ownerOf(m: Movement, a: LatLon, placed: Placed[], f: Frame, span: number): Placed | undefined {
  const ax = toXY(f, a);
  let best: Placed | undefined, bd = Infinity;
  for (const p of placed) {
    if (p.unit.faction !== m.faction) continue;
    const d = Math.hypot(p.xy[0] - ax[0], p.xy[1] - ax[1]);
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  return best && bd <= Math.max(2000, span * RIBBON_REACH) ? best : undefined;
}

/** faceEnemy returns the facing toward the nearest unit of another side, if any. */
function faceEnemy(p: Placed, placed: Placed[]): number | undefined {
  let best: Placed | undefined, bd = Infinity;
  for (const q of placed) {
    if (q.unit.faction === p.unit.faction) continue;
    const d = Math.hypot(q.xy[0] - p.xy[0], q.xy[1] - p.xy[1]);
    if (d < bd && d > 1) {
      bd = d;
      best = q;
    }
  }
  return best ? heading(p.xy, best.xy) : undefined;
}

/** defaultFace returns a side's facing when nothing else gives one: A east, B west, C north. */
function defaultFace(side: Faction): number {
  return side === 'a' ? 0 : side === 'b' ? 180 : 90;
}

/** stateFor returns the stage state a unit's status shows across a phase, if any. */
function stateFor(status: UnitStatus | undefined, from: number, to: number): PieceState | null {
  if (!status) return null;
  if (BROKEN.includes(status)) return { kind: 'broken', from, to };
  if (WAVER.includes(status)) return { kind: 'waver', from, to };
  if (FIGHT.includes(status)) return { kind: 'fight', from, to };
  return null;
}

/** terrainName turns a terrain feature into a place name or a name laid along the ground. Lines
 * (rivers, roads, coasts, ridges) run from their first point to their last. Areas give a name
 * along their long side, and towns and forts a place at their middle. */
function terrainName(kind: string, label: string, pts: number[], resolve: (x: number, y: number) => LatLon | null): GroundName | Place | null {
  if (pts.length < 2) return null;
  const xy: [number, number][] = [];
  for (let i = 0; i + 1 < pts.length; i += 2) xy.push([pts[i], pts[i + 1]]);
  const line = kind === 'river' || kind === 'road' || kind === 'coast' || kind === 'ridge';
  if (xy.length === 1 || ((kind === 'town' || kind === 'fort') && xy.length <= 2)) {
    const c: [number, number] = xy.length === 1 ? xy[0] : [(xy[0][0] + xy[1][0]) / 2, (xy[0][1] + xy[1][1]) / 2];
    const at = resolve(c[0], c[1]);
    return at ? { at, text: label, size: kind === 'town' ? 12 : 11 } : null;
  }
  let a = xy[0], b = xy[xy.length - 1];
  if (!line && xy.length === 2) {
    // An area box: the name runs along its longer side, through its middle.
    const [x0, y0] = xy[0], [x1, y1] = xy[1], cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    if (Math.abs(x1 - x0) >= Math.abs(y1 - y0)) { a = [x0, cy]; b = [x1, cy]; } else { a = [cx, y0]; b = [cx, y1]; }
  }
  const ra = resolve(a[0], a[1]), rb = resolve(b[0], b[1]);
  if (!ra || !rb) return null;
  const mid = xy.length > 2 ? resolve(xy[Math.floor(xy.length / 2)][0], xy[Math.floor(xy.length / 2)][1]) : null;
  return { kind: kind === 'ridge' || kind === 'hill' ? 'ridge' : kind, a: ra, b: rb, ...(mid ? { at: mid } : {}), text: label };
}

/** mergeKeys drops a key that repeats the one before at the same time, keeping the later. */
function mergeKeys(keys: Key[]): Key[] {
  const out: Key[] = [];
  for (const k of keys) {
    if (out.length && out[out.length - 1].t >= k.t) out[out.length - 1] = { ...k, t: Math.max(k.t, out[out.length - 1].t) };
    else out.push(k);
  }
  return out;
}

/** mergeAlpha keeps opacity keys in rising time, the later of two at one time winning. */
function mergeAlpha(a: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const k of a) {
    if (out.length && out[out.length - 1][0] === k[0]) out[out.length - 1] = k;
    else out.push(k);
  }
  return out;
}

/** boxOf returns the box around the points, or a small box at the fallback point. */
function boxOf(pts: LatLon[], fallback: LatLon): [number, number, number, number] {
  if (!pts.length) return [fallback[1] - 0.05, fallback[0] - 0.05, fallback[1] + 0.05, fallback[0] + 0.05];
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const [la, lo] of pts) {
    w = Math.min(w, lo); e = Math.max(e, lo); s = Math.min(s, la); n = Math.max(n, la);
  }
  return [w, s, e, n];
}

/** lastSentenceStart estimates when the last sentence of the last phase starts, by its share
 * of the phase's characters. */
function lastSentenceStart(ph: Phase, cp: CompiledPhase): number {
  const ss = splitSentences(ph.narration);
  if (ss.length < 2) return cp.from + (cp.to - cp.from) * 0.5;
  const total = ss.reduce((a, s) => a + s.length, 0), before = total - ss[ss.length - 1].length;
  return cp.from + (cp.to - cp.from) * (before / total);
}

// ---------- The auto camera ----------

/** AutoOptions holds what the auto camera needs from the page. */
export interface AutoOptions {
  /** width and height are the stage's size in px. */
  width: number;
  height: number;
  /** pad is the clear space the frame keeps, the stage padding grown to clear the stage's own
   * controls. The stage padding alone when absent. */
  pad?: StagePadding;
  /** relief returns the ground's 2nd to 98th height range inside a box, or null before it is
   * read. */
  relief: (box: [number, number, number, number]) => number | null;
  /** reliefFloor is the least relief a frame needs to tilt, 30 m by the rule. */
  reliefFloor?: number;
  /** exaggeration is how many times the terrain mesh stretches heights, 1 when absent. */
  exaggeration?: number;
  /** gridTilts tilts every work frame of a grid replay. Only the checks' failing control sets it. */
  gridTilts?: boolean;
}

/** A frame the auto camera chose, kept for the checks. */
export interface AutoFrame {
  view: string;
  /** widthM is the ground width of the overhead frame in meters. */
  widthM: number;
  relief: number | null;
  tilt: boolean;
}

/** AUTO_PAD is the share of a box added on each side of a tilted frame. */
const AUTO_PAD = 0.15;
/** AUTO_FLOOR_M is the least span a frame shows, so one piece still has ground around it, and
 * AUTO_FLOOR_SHARE the least share of the whole fight's span a tilted frame shows. */
const AUTO_FLOOR_M = 1200;
const AUTO_FLOOR_SHARE = 0.06;
/** TILT_PITCH is the auto camera's tilted pitch, TILT_MAX_M the widest frame that may tilt,
 * and TILT_FLOOR_M the least relief that may. */
const TILT_PITCH = 50;
const TILT_MAX_M = 30000;
const TILT_FLOOR_M = 30;
/** BEARING_STEP snaps the tilted bearing. */
const BEARING_STEP = 15;
/** FOV_HALF_TAN is the tangent of half MapLibre's vertical field of view (36.87 degrees). */
const FOV_HALF_TAN = 1 / 3;
const EARTH_M = 40075016.686;
const ZOOM_MIN = 2;
const ZOOM_MAX = 15.5;

/** metersPerPx returns the ground meters a pixel covers at a zoom and latitude. */
function metersPerPx(z: number, lat: number): number {
  return (EARTH_M * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** z);
}

/** rigOf returns the overhead rig of a flat, north-up stage frame. */
function rigOf(fr: StageFrame): Rig {
  return { c: [fr.center[0], fr.center[1]], z: fr.zoom, p: 0, b: 0 };
}

/** camOf returns a rig as the stage's camera, for the projection the checks share. */
function camOf(r: Rig): StageCamera {
  return { center: [r.c[0], r.c[1]], zoom: r.z, pitch: r.p, bearing: r.b };
}

/** fitTop returns the overhead rig that fits points, given in frame meters, into the padded
 * middle of the screen. Only a replay with no shape to frame falls back to it. */
function fitTop(f: Frame, pts: [number, number][], W: number, H: number, pad: StagePadding): Rig {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const grow = (a: number, b: number): [number, number] => {
    const s = Math.max(b - a, AUTO_FLOOR_M), m = (a + b) / 2, h = (s * (1 + 2 * AUTO_PAD)) / 2;
    return [m - h, m + h];
  };
  [x0, x1] = grow(x0, x1);
  [y0, y1] = grow(y0, y1);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, lat = f.lat0 + cy / f.mlat;
  const innerW = Math.max(40, W - pad.left - pad.right), innerH = Math.max(40, H - pad.top - pad.bottom);
  const m0 = metersPerPx(0, lat);
  const z = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.log2(Math.min(innerW / (x1 - x0), innerH / (y1 - y0)) * m0)));
  const mpp = metersPerPx(z, lat);
  // The box's middle sits in the padded middle, which is off the screen's center when the top and
  // bottom pads differ.
  const ox = (pad.left - pad.right) / 2, oy = (pad.top - pad.bottom) / 2;
  const mx = cx - ox * mpp, my = cy + oy * mpp;
  return { c: [f.lon0 + mx / f.mlon, f.lat0 + my / f.mlat], z, p: 0, b: 0 };
}

/** TiltFit is what fitTilt needs beyond the points: the screen, its padding, the view's
 * overhead rig the story camera blends from, the points as longitude and latitude, and the
 * ground's relief as the mesh draws it, in meters. */
interface TiltFit {
  W: number;
  H: number;
  pad: StagePadding;
  top: Rig;
  lngLat: LngLat[];
  floorM: number;
  liftM: number;
}

/** fitTilt returns the tilted rig at a pitch and bearing that keeps points, in frame meters,
 * inside the padded screen, by a search over zoom and a shift along the line of view. A rig is
 * taken only when the blend from the overhead rig to it keeps the points inside as well, since
 * the story camera passes through that blend as it tilts in and out. The fit treats the ground
 * as flat, and the mesh lifts a piece on high ground up the screen, so the top and bottom pads
 * grow by the most the relief can move a point at the zoom tried. */
function fitTilt(f: Frame, pts: [number, number][], bearing: number, pitch: number, o: TiltFit): Rig {
  const { W, H, pad } = o;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), o.floorM) * (1 + 2 * AUTO_PAD);
  const b = (bearing * Math.PI) / 180, pr = (pitch * Math.PI) / 180, sp = Math.sin(pr), cp = Math.cos(pr);
  const d = H / (2 * FOV_HALF_TAN);
  const lat = f.lat0 + cy / f.mlat;
  // Screen-aligned meters: X to the right, Y away from the viewer.
  const rot = pts.map(([x, y]) => {
    const e = x - cx, n = y - cy;
    return [e * Math.cos(b) - n * Math.sin(b), e * Math.sin(b) + n * Math.cos(b)] as [number, number];
  });
  // The pad grows the points outward from their middle, as the overhead fit does.
  const grownR = rot.map(([X, Y]) => [X * (1 + 2 * AUTO_PAD), Y * (1 + 2 * AUTO_PAD)] as [number, number]);
  // rigAt returns the rig for a zoom and a shift, which runs along the line of view.
  const rigAt = (z: number, shift: number): Rig => {
    const e = shift * Math.sin(b), n = shift * Math.cos(b);
    return { c: [f.lon0 + (cx + e) / f.mlon, f.lat0 + (cy + n) / f.mlat], z, p: pitch, b: bearing };
  };
  const fits = (z: number, shift: number) => {
    const mpp = metersPerPx(z, lat), lift = (o.liftM * sp) / mpp;
    const p2 = { ...pad, top: pad.top + lift, bottom: pad.bottom + lift };
    for (const [X, Y0] of grownR) {
      const Xp = X / mpp, Yp = (Y0 - shift) / mpp, den = d + Yp * sp;
      if (den <= d * 0.05) return false;
      const sx = W / 2 + (d * Xp) / den, sy = H / 2 - (d * Yp * cp) / den;
      if (sx < p2.left || sx > W - p2.right || sy < p2.top || sy > H - p2.bottom) return false;
    }
    return blendKeeps(camOf(o.top), camOf(rigAt(z, shift)), o.lngLat, W, H, p2);
  };
  const zTop = Math.log2(Math.min(W, H) / span * metersPerPx(0, lat));
  for (let z = Math.min(ZOOM_MAX, zTop + 1.5); z >= ZOOM_MIN; z -= 0.05) {
    for (let k = 0; k <= 20; k++) {
      const shift = ((k % 2 ? 1 : -1) * Math.ceil(k / 2) * span) / 40;
      if (fits(z, shift)) return rigAt(z, shift);
    }
  }
  return rigAt(Math.max(ZOOM_MIN, zTop - 1), 0);
}

/** bearingOf returns the compass bearing of the attacker's mean line of advance in a phase,
 * snapped to 15 degrees, or null when no movement carries an attack. */
function bearingOf(f: Frame, ribbons: Ribbon[]): number | null {
  const by = new Map<string, [number, number, number]>();
  for (const r of ribbons) {
    if (r.kind && !ADVANCING.has(r.kind)) continue;
    const a = toXY(f, r.from), b = toXY(f, r.to), v = by.get(r.side) ?? [0, 0, 0];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    by.set(r.side, [v[0] + dx, v[1] + dy, v[2] + Math.hypot(dx, dy)]);
  }
  let best: [number, number, number] | null = null;
  for (const v of by.values()) if (!best || v[2] > best[2]) best = v;
  if (!best || best[2] === 0) return null;
  const compass = (Math.atan2(best[0], best[1]) * 180) / Math.PI;
  return Math.round(compass / BEARING_STEP) * BEARING_STEP;
}

/** boxAround returns the box around one or more points, or null for none. */
function boxAround(pts: LngLat[]): StageBox | null {
  if (!pts.length) return null;
  return phaseBox(pts) ?? [pts[0][0], pts[0][1], pts[0][0], pts[0][1]];
}

/** autoCamera builds a compiled scene's camera for a screen by the rule today's page frames
 * by. The wide frame is the home frame of the whole fight. Each phase frames where every piece
 * it holds ends the phase and the ends of its movements, kept within the home cap, holding on
 * the frame before when the phase fits it, and leaving out one lone far point (stage.ts
 * chooseFrame). The phase holds the frame before only when its action fills the stage's hold
 * share of it (stage.ts holdShare), so a phone reframes in close where a desk keeps the wide
 * view. Every piece that moves or fights then sits inside the padded frame, or the frame is
 * fitted again to hold it. A work frame tilts only when positions are real coordinates, the frame is under
 * 30 km wide, and its ground has 30 m of relief. The bearing then follows the attacker's mean
 * line of advance, the blend from overhead to tilted keeps the frame's pieces in, and the
 * camera is overhead again for the last sentence. Grid replays never tilt. */
export function autoCamera(scene: CompiledScene, o: AutoOptions): { camera: Camera; frames: AutoFrame[] } {
  const ch = scene.chapters[0], info = scene.compiled, f = frameOf(scene);
  const W = Math.max(200, o.width), H = Math.max(200, o.height);
  const pad = o.pad ?? stagePadding(W, H);
  const floor = o.reliefFloor ?? TILT_FLOOR_M;
  const mayTilt = info.positions === 'coords' || !!o.gridTilts;
  const ll = (p: LatLon): LngLat => [p[1], p[0]];
  const xy = (p: LngLat): [number, number] => toXY(f, [p[1], p[0]]);
  const widthOf = (fr: StageFrame) => W * metersPerPx(fr.zoom, fr.center[1]);
  const all = [
    ...ch.pieces.flatMap((p) => p.keys.map((k) => toXY(f, [k.lat, k.lon]))),
    ...(ch.places ?? []).map((p) => toXY(f, p.at)),
    ...(ch.names ?? []).flatMap((n) => [toXY(f, n.a), toXY(f, n.b)]),
  ];
  const floorM = Math.max(AUTO_FLOOR_M, spanOf(all) * AUTO_FLOOR_SHARE);
  const byId = new Map(ch.pieces.map((p) => [p.id, p]));
  // endOf returns where a piece stands once it has reached its place in a phase, as today's page
  // frames each unit where it ends the phase. Where it came from is the frame before.
  const endOf = (ph: CompiledPhase, id: string): LngLat[] => {
    const ks = byId.get(id)?.keys.filter((k) => k.t >= ph.from && k.t <= ph.to) ?? [];
    const k = ks[ks.length - 1];
    return k ? [[k.lon, k.lat]] : [];
  };
  const shapes = info.phases.map((ph) => {
    const units = ph.pieces.flatMap((id) => endOf(ph, id));
    const mine = info.ribbons.filter((r) => r.t0 >= ph.from && r.t0 < ph.to);
    const ends = mine.flatMap((r) => [ll(r.from), ll(r.to)]);
    const must = (ph.active.length ? ph.active : ph.pieces).flatMap((id) => endOf(ph, id));
    return { units, ends, must, mine };
  });
  const home = homeBox(shapes.map((s) => [...s.units, ...s.ends]));
  const homeFrame = home ? frameForBox(home, W, H, pad) : null;
  const wideRig = homeFrame ? rigOf(homeFrame) : fitTop(f, all.length ? all : [[0, 0]], W, H, pad);
  const wideFrame: StageFrame = { center: [wideRig.c[0], wideRig.c[1]], zoom: wideRig.z };
  const views: Camera['views'] = { wide: { top: wideRig, tilt: wideRig } };
  const frames: AutoFrame[] = [{ view: 'wide', widthM: widthOf(wideFrame), relief: null, tilt: false }];
  const beats: Camera['beats'] = [{ view: 'wide', t: 0 }];
  let prevBearing = 0, prevView = 'wide';
  let prior: StageFrame | null = null;
  const share = holdShare(W, pad);
  info.phases.forEach((ph, i) => {
    const { units, ends, must, mine } = shapes[i];
    const name = `p${i}`;
    if (!units.length) {
      views[name] = views[prevView];
    } else {
      const pts = [...units, ...ends];
      const choice = chooseFrame(prior, phaseBox(pts), homeFrame, () => wideFrame, W, H, units, pts, pad, share);
      let fr = choice.frame;
      const shown = (fr2: StageFrame) => (p: LngLat) => insidePadding(projectToScreen(p, fr2, W, H), W, H, pad);
      if (!must.every(shown(fr))) {
        const box = boxAround([...pts.filter(shown(fr)), ...must]);
        if (box) fr = frameForBox(box, W, H, pad);
      }
      prior = fr;
      const top = rigOf(fr);
      const widthM = widthOf(fr);
      // The tilted frame and its relief take the pieces the overhead frame shows. Movement ends
      // stay out, so a long arrow onto hills never tilts a frame over flat ground.
      const kept = [...units.filter(shown(fr)), ...must];
      const kb = boxAround(kept)!;
      // The relief is read over the box the frame fits, its pad included.
      const px = Math.max(kb[2] - kb[0], 0.005) * AUTO_PAD, py = Math.max(kb[3] - kb[1], 0.005) * AUTO_PAD;
      const relief = o.relief([kb[0] - px, kb[1] - py, kb[2] + px, kb[3] + py]);
      // The grid control tilts every work frame of a grid replay, whatever its width or relief.
      const forced = !!o.gridTilts && info.positions === 'grid';
      const tilt = forced || (mayTilt && widthM < TILT_MAX_M && relief !== null && relief >= floor);
      let tiltRig = top;
      if (tilt) {
        const b = near(prevBearing, bearingOf(f, mine) ?? prevBearing);
        prevBearing = b;
        const liftM = (relief ?? 0) * (o.exaggeration ?? 1);
        tiltRig = fitTilt(f, kept.map(xy), b, TILT_PITCH, { W, H, pad, top, lngLat: kept, floorM, liftM });
      }
      views[name] = { top, tilt: tiltRig };
      frames.push({ view: name, widthM, relief, tilt });
    }
    const len = ph.to - ph.from;
    if (i === 0) {
      const from = Math.min(1800, len * 0.25);
      beats.push({ view: name, from, to: Math.min(ph.to - 1, from + 2400) });
    } else {
      beats.push({ view: name, from: ph.from, to: ph.from + Math.min(1400, len * 0.4) });
    }
    prevView = name;
  });
  const camera: Camera = { views, beats };
  if (frames.some((fr) => fr.tilt)) {
    const b0 = beats[1] as { from: number; to: number } | undefined;
    const inn: [number, number] = b0 ? [b0.from, b0.to] : [0, 1];
    const outEnd = Math.max(inn[1] + 1, info.lastSentenceAt);
    camera.tilt = [{ in: inn, out: [Math.max(inn[1], outEnd - 2400), outEnd] }];
  }
  return { camera, frames };
}

/** withCamera returns the scene's chapter with a camera in place, for the engine. */
export function withCamera(scene: CompiledScene, camera: Camera): Chapter {
  return { ...scene.chapters[0], camera };
}
