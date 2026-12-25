// The 1914 kit as pure rules: which pictures each kind draws, when a piece draws at its true
// footprint and when as its fixed mark, and where an air sortie's aircraft fly. No canvas and no
// map. The pictures are the owner's art, cut into masks under web/public/kits/ww2/ and tinted
// by side color when drawn. Vehicles, ships, aircraft, and obstacle belts given a picture draw
// one, and so does each part of a strongpoint, from casemate to shelter: companies, plain belts, and the
// works' trenches, walls, and wire draw as map symbols. No picture is drawn in code.

import type { KitKind, PieceKind } from './types';

type Pt = [number, number];

/** KIT_MIN_PX is the screen size under which a kit piece draws as its fixed mark. */
export const KIT_MIN_PX = 14;

/** KitView says how a picture turns: a hull is a landing craft that draws its picture from above,
 * KIT_PLAN, turned so its bow leads along its travel, a top view rotates to the piece's facing, so
 * a tank points its gun where the scene faces it, and an upright picture never turns. */
export type KitView = 'hull' | 'top' | 'upright';

/** KIT_ART maps each picture to its view. Hulls face right and top views face up as cut. */
export const KIT_ART: Record<string, KitView> = {
  sherman: 'top',
  'sherman-dd': 'top',
  truck: 'top',
  lcvp: 'hull',
  lct: 'hull',
  lci: 'hull',
  hedgehog: 'upright',
  'belgian-gate': 'upright',
  'log-ramp': 'upright',
  'mine-stake': 'upright',
  'mine-ramp': 'upright',
  'mine-post': 'upright',
  destroyer: 'top',
  battleship: 'top',
  p47: 'top',
  b26: 'top',
  casemate: 'top',
  h677: 'top',
  pillbox: 'top',
  'mg-pit': 'top',
  tobruk: 'top',
  'gun-pit': 'top',
  'mortar-pit': 'top',
  shelter: 'top',
};

/** KIT_ART_TURN is how far clockwise of up, in degrees, a top view's front sits as cut, where it
 * is not straight up: the machine-gun pit's gun sticks out of its ring up and to the right. */
export const KIT_ART_TURN: Record<string, number> = {
  'mg-pit': 41,
};

/** artTurn returns the screen rotation, in radians, that turns a top view's front along the
 * screen direction fx, fy. */
export function artTurn(name: string, fx: number, fy: number): number {
  return Math.atan2(fy, fx) + Math.PI / 2 - ((KIT_ART_TURN[name] ?? 0) * Math.PI) / 180;
}

/** KIT_SETS lists the pictures each kit kind may draw. A company draws none: it is a bar. A
 * strongpoint's part draws a casemate, an H677 casemate, or a pillbox, turned so its embrasure or
 * slit faces its field of fire, a machine-gun pit, a Tobruk, an open gun pit, or a mortar pit, its
 * weapon or opening turned the same way, or a shelter; one with no picture is a dark work set into
 * the ground. Every work but the machine-gun pit is cut with its front straight up. An obstacle
 * belt with no picture is a band ticked on its enemy side, and with one is a scatter of that
 * obstacle along its line. */
export const KIT_SETS: Record<KitKind, string[]> = {
  company: [],
  armor: ['sherman', 'sherman-dd', 'truck'],
  craft: ['lcvp', 'lct', 'lci'],
  warship: ['destroyer', 'battleship'],
  strongpoint: ['casemate', 'h677', 'pillbox', 'mg-pit', 'tobruk', 'gun-pit', 'mortar-pit', 'shelter'],
  obstacles: ['hedgehog', 'belgian-gate', 'log-ramp', 'mine-stake', 'mine-ramp', 'mine-post'],
};

/** KIT_PLAN maps each hull picture, a craft seen from the side, to its picture from above, cut
 * bow up, which is what the stage draws: from the tilted camera a craft from above reads as a boat
 * on its heading, where its side view turned on end reads as a sliver. */
export const KIT_PLAN: Record<string, string> = {
  lcvp: 'lcvp-top',
  lct: 'lct-top',
  lci: 'lci-top',
};

/** KIT_TWO_TONE lists the pictures cut in two tones: a dark hull, red 0, around a light deck, red
 * 255. The hull is tinted the side's ink and the deck a lighter tone of it, DECK_LIFT of the way to
 * white. */
export const KIT_TWO_TONE = new Set(['lcvp-top', 'lct-top', 'lci-top']);
export const DECK_LIFT = 0.55;

/** SORTIE_ART lists the pictures an air sortie may fly. */
export const SORTIE_ART = ['p47', 'b26'];

/** KIT_MARK_PX is each kind's fixed mark size in px, on a desk and on a phone: a company's
 * frontage, a vehicle's or ship's length, a work's long side, and an obstacle band's length.
 * Tanks, landing craft, and warships step up in size as the real ones do, from 28 px on a desk
 * and 22 on a phone, so one picture reads as its unit. A work with no picture is a small plain
 * square. */
export const KIT_MARK_PX: Record<KitKind, [number, number]> = {
  company: [26, 22],
  armor: [32, 26],
  craft: [40, 32],
  warship: [48, 40],
  strongpoint: [22, 20],
  obstacles: [30, 24],
};

/** KIT_ART_MARK_PX is a picture's own mark size in px, on a desk and on a phone, where it differs
 * from its kind's: a landing craft for a boat section is a third an LCT's length, so its mark
 * sits between a tank's and an LCT's, and the craft of one company read apart. A casemate and a
 * machine-gun pit mark large enough to show their embrasure and gun on a phone, and so do the other
 * works: a pillbox its slit, a Tobruk its ring, a gun or mortar pit its weapon, a shelter its door. */
export const KIT_ART_MARK_PX: Record<string, [number, number]> = {
  truck: [36, 30],
  lcvp: [34, 28],
  casemate: [26, 24],
  h677: [26, 24],
  pillbox: [22, 20],
  'mg-pit': [20, 18],
  tobruk: [20, 18],
  'gun-pit': [24, 22],
  'mortar-pit': [22, 20],
  shelter: [22, 20],
};

/** KIT_MARK_DEPTH_PX is a company mark's depth in px, on a desk and on a phone. A thinner bar
 * reads as a landing craft seen from the side. */
export const KIT_MARK_DEPTH_PX: [number, number] = [11, 10];

/** COMPANY_BLOCK_PX is a sector company's block on a desk and on a phone: its least frontage and
 * its depth in px. A company is drawn as a filled block no smaller than this, so it reads as a
 * body at the chapter's zoom the way a brigade does; its true frontage takes over when wider. */
export const COMPANY_BLOCK_PX: { front: [number, number]; depth: [number, number] } = { front: [56, 44], depth: [18, 15] };

/** CASE_LIGHT and CASE_DARK are the two rim tones every kit mark stands in, light and dark, so one of
 * them holds it on any ground. */
export const CASE_LIGHT = 'rgb(239,228,200)';
export const CASE_DARK = 'rgb(10,14,26)';

/** BLOCK_CASE_PX and BLOCK_HALO_PX are the rims of a company's block on a desk and on a phone, each
 * side: the dark casing outside its fill, and the light halo outside that. The casing holds the
 * block on smoke and pale sand, and the halo on grass, wet sand, and water. */
export const BLOCK_CASE_PX: [number, number] = [2.5, 2];
export const BLOCK_HALO_PX: [number, number] = [2, 2];

/** blockHalf returns half a sector company's block frontage in meters at ppm px per meter: half
 * its frontage, or half the least frontage, whichever is wider. */
export function blockHalf(len: number, ppm: number, phone: boolean): number {
  return Math.max(len / 2, COMPANY_BLOCK_PX.front[phone ? 1 : 0] / 2 / ppm);
}

/** blockDepthPx returns a sector company's block depth in px at ppm px per meter: its depth on
 * screen, or the least depth, whichever is deeper. */
export function blockDepthPx(depth: number, ppm: number, phone: boolean): number {
  return Math.max(depth * ppm, COMPANY_BLOCK_PX.depth[phone ? 1 : 0]);
}

/** POST_COVER is the share of a mark another of its strongpoint may cover before the strongpoint
 * draws as one mark. */
export const POST_COVER = 1 / 3;

/** POST_LEADS orders the pictures of a strongpoint's parts by which one stands for the rest. */
const POST_LEADS = ['casemate', 'h677', 'gun-pit', 'mortar-pit', 'pillbox', 'mg-pit', 'tobruk', 'shelter'];

/** PostMark is one work's mark on screen: the strongpoint it is a part of, its picture, its middle,
 * and its size in px. */
export interface PostMark {
  id: string;
  post?: string;
  art?: string;
  at: Pt;
  px: number;
}

/** PostGroup is a strongpoint's works drawn as one mark: lead is the work whose picture draws, and at
 * the middle of them all. */
export interface PostGroup {
  lead: string;
  ids: string[];
  at: Pt;
}

/** coverOf returns the share of the smaller of two square marks that the other covers. */
export function coverOf(a: { at: Pt; px: number }, b: { at: Pt; px: number }): number {
  const least = Math.min(a.px, b.px);
  const over = [0, 1].map((i) => Math.min(least, Math.max(0, (a.px + b.px) / 2 - Math.abs(a.at[i] - b.at[i]))));
  return least > 0 ? (over[0] * over[1]) / (least * least) : 0;
}

/** joinPosts returns the strongpoints that draw as one mark: those with any two works that cover each
 * other by more than POST_COVER. The one mark stands in the middle of them all. */
export function joinPosts(marks: PostMark[]): PostGroup[] {
  const rank = (m: PostMark) => { const i = POST_LEADS.indexOf(m.art ?? ''); return i < 0 ? POST_LEADS.length : i; };
  const posts = [...new Set(marks.flatMap((m) => m.post || []))].map((post) => marks.filter((m) => m.post === post));
  return posts.filter((all) => all.some((a, i) => all.slice(i + 1).some((b) => coverOf(a, b) > POST_COVER))).map((all) => {
    const mid = (i: 0 | 1) => all.reduce((s, m) => s + m.at[i], 0) / all.length;
    return { lead: all.reduce((x, y) => (rank(y) < rank(x) ? y : x)).id, ids: all.map((m) => m.id).sort(), at: [mid(0), mid(1)] };
  });
}

/** SORTIE_PX is a flight's picture size in px, on a desk and on a phone. */
export const SORTIE_PX: [number, number] = [30, 24];

/** isKit reports whether a piece kind belongs to the 1914 kit. */
export function isKit(kind: PieceKind | string): kind is KitKind {
  return Object.hasOwn(KIT_SETS, kind);
}

/** usesLength reports whether a kind's footprint is its length along its facing, a vehicle's or
 * a ship's, rather than its frontage across it. */
export function usesLength(kind: KitKind): boolean {
  return kind === 'armor' || kind === 'craft' || kind === 'warship';
}

/** A kit piece's size on screen this frame. */
export interface KitSize {
  /** mark is true when the piece draws as its fixed mark. */
  mark: boolean;
  /** px is the footprint's size on screen: frontage, or length for a vehicle or ship. */
  px: number;
}

/** kitSize applies the draw rule: a kind draws at its true footprint where that is at least
 * KIT_MIN_PX on screen, else as its fixed mark, its picture's own when art has one. A vehicle or
 * ship never draws smaller than its mark, so it draws at its true length only once that outgrows
 * the mark, and a strongpoint's casemate or pit the same. len and depth are meters, ppm pixels a
 * meter. */
export function kitSize(kind: KitKind, len: number, depth: number, ppm: number, phone: boolean, art?: string): KitSize {
  const px = (usesLength(kind) ? depth : len) * ppm, mark = (KIT_ART_MARK_PX[art ?? ''] ?? KIT_MARK_PX[kind])[phone ? 1 : 0];
  const floor = usesLength(kind) || (kind === 'strongpoint' && !!art) ? Math.max(KIT_MIN_PX, mark) : KIT_MIN_PX;
  if (px >= floor) return { mark: false, px };
  return { mark: true, px: mark };
}

/** One aircraft of a sortie at a moment. */
export interface Sprite {
  x: number;
  y: number;
  /** heading is the direction of flight in radians, in the route's own axes. */
  heading: number;
  alpha: number;
}

/** A sortie's shape: its route in some flat frame, and its timing and formation. */
export interface SortiePath {
  /** route runs from the origin through any turn points to the target. */
  route: Pt[];
  from: number;
  ms: number;
  returns: boolean;
  count: number;
  /** spacing is the gap between aircraft in the V, and turn the least radius of the turn for
   * home, both in the route's units. The out and home tracks lie two turns apart. */
  spacing: number;
  turn: number;
}

/** A sortie at a moment. */
export interface SortieAt {
  sprites: Sprite[];
  /** strike is the time the lead reaches the target. */
  strike: number;
  /** trail holds the lead's points over the last TRAIL_MS, oldest first. */
  trail: Pt[];
}

// SORTIE_FADE_MS is how long a flight takes to fade in and out, FORM_SHARE the share of its time
// it takes to open into its V after the start and to close again before the end, TRAIL_MS how
// much of the lead's track trails it, and HOME_EASE the share of the home leg over which the
// home track closes back onto the origin.
const SORTIE_FADE_MS = 400;
const FORM_SHARE = 0.08;
const TRAIL_MS = 1200;
const HOME_EASE = 0.25;
// TURN_STEP is the most a turn for home swings the heading in one frame, in radians.
const TURN_STEP = 0.3;

/** smooth rounds a route's corners by three passes of corner cutting, keeping its ends. */
function smooth(pts: Pt[]): Pt[] {
  let out = pts;
  for (let k = 0; k < 3 && out.length > 2; k++) {
    const next: Pt[] = [out[0]];
    for (let i = 0; i + 1 < out.length; i++) {
      const [ax, ay] = out[i], [bx, by] = out[i + 1];
      if (i > 0) next.push([ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25]);
      if (i + 2 < out.length) next.push([ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75]);
    }
    next.push(out[out.length - 1]);
    out = next;
  }
  return out;
}

/** flightPath returns the whole track a sortie's lead flies, and how far along it the target is.
 * A flight that returns turns about a half circle at the target and comes home on a track two
 * turns to the side of the way out, which closes back onto the origin at the end. */
export function flightPath(s: SortiePath): { pts: Pt[]; outLen: number } {
  const out = smooth(s.route);
  if (!s.returns || out.length < 2) return { pts: out, outLen: pathLength(out) };
  const n = out.length, [ex, ey] = out[n - 1], [px, py] = out[n - 2];
  const hx = (ex - px) / (Math.hypot(ex - px, ey - py) || 1), hy = (ey - py) / (Math.hypot(ex - px, ey - py) || 1);
  // The turn goes to the left of the way in, and the home track sits on that side. It is never
  // so tight that the heading swings more than TURN_STEP between frames at 60 a second.
  const outLen = pathLength(out), step = ((2 * outLen + Math.PI * s.turn) / s.ms) * (1000 / 60);
  const lx = -hy, ly = hx, r = Math.max(s.turn, step / TURN_STEP), cx = ex + lx * r, cy = ey + ly * r;
  const turn: Pt[] = [];
  for (let k = 1; k <= 48; k++) {
    const a = Math.atan2(ey - cy, ex - cx) + (Math.PI * k) / 48;
    turn.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  const back = out.slice().reverse();
  const home: Pt[] = [];
  let run = 0;
  for (let i = 0; i < back.length; i++) {
    if (i > 0) run += Math.hypot(back[i][0] - back[i - 1][0], back[i][1] - back[i - 1][1]);
    const left = outLen - run, w = Math.min(1, left / (outLen * HOME_EASE));
    const [nx, ny] = normalAt(back, i);
    // back runs the other way, so its right hand is the way out's left.
    home.push([back[i][0] - nx * 2 * r * w, back[i][1] - ny * 2 * r * w]);
  }
  return { pts: [...out, ...turn, ...home.slice(1)], outLen };
}

/** normalAt returns the unit left normal of a polyline at its i-th point. */
function normalAt(pts: Pt[], i: number): Pt {
  const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
  const dx = b[0] - a[0], dy = b[1] - a[1], n = Math.hypot(dx, dy) || 1;
  return [-dy / n, dx / n];
}

/** pathLength returns a polyline's length. */
function pathLength(pts: Pt[]): number {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return L;
}

/** pointAt returns the point and heading a distance along a polyline. */
function pointAt(pts: Pt[], dist: number): { p: Pt; heading: number } {
  let run = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i], l = Math.hypot(bx - ax, by - ay);
    if (run + l >= dist || i === pts.length - 1) {
      const u = l > 0 ? Math.max(0, Math.min(1, (dist - run) / l)) : 0;
      return { p: [ax + (bx - ax) * u, ay + (by - ay) * u], heading: Math.atan2(by - ay, bx - ax) };
    }
    run += l;
  }
  return { p: pts[0], heading: 0 };
}

/** sortieAt returns where a sortie's aircraft are at t. The flight keeps one pace, so it
 * strikes when the lead reaches the target. It opens into a V after the start and closes again
 * before the end, so every aircraft leaves from and comes home to the origin. Outside its time
 * it returns no aircraft. */
export function sortieAt(s: SortiePath, t: number): SortieAt {
  const { pts, outLen } = flightPath(s), total = pathLength(pts);
  const strike = s.from + (total > 0 ? (s.ms * outLen) / total : s.ms);
  if (t < s.from || t > s.from + s.ms || pts.length < 2) return { sprites: [], strike, trail: [] };
  const u = (t - s.from) / s.ms;
  const at = pointAt(pts, u * total);
  const spread = Math.min(1, u / FORM_SHARE, (1 - u) / FORM_SHARE);
  const alpha = Math.min(1, (t - s.from) / SORTIE_FADE_MS, (s.from + s.ms - t) / SORTIE_FADE_MS);
  const fx = Math.cos(at.heading), fy = Math.sin(at.heading), lx = -fy, ly = fx;
  const sprites: Sprite[] = [];
  for (let k = 0; k < s.count; k++) {
    const rank = Math.ceil(k / 2), side = k % 2 ? 1 : -1, back = rank * s.spacing * spread, wide = side * rank * s.spacing * spread;
    sprites.push({ x: at.p[0] - fx * back + lx * wide, y: at.p[1] - fy * back + ly * wide, heading: at.heading, alpha });
  }
  const trail: Pt[] = [];
  for (let k = 8; k >= 0; k--) {
    const tt = t - (TRAIL_MS * k) / 8;
    if (tt < s.from) continue;
    trail.push(pointAt(pts, ((tt - s.from) / s.ms) * total).p);
  }
  return { sprites, strike, trail };
}

/** A smoke puff: its center in frame meters, its radius in meters, and its strength 0 to 1. */
export interface Puff {
  x: number;
  y: number;
  r: number;
  a: number;
}

/** SMOKE_PUFFS is how many puffs a smoke line holds, SMOKE_R_M their radius, SMOKE_A their
 * strongest, SMOKE_DRIFT_MPS how fast they drift along the line, and SMOKE_FADE_MS how long the
 * smoke takes to rise and to clear. */
export const SMOKE_PUFFS = 14;
const SMOKE_R_M = 70;
const SMOKE_A = 0.34;
const SMOKE_DRIFT_MPS = 9;
const SMOKE_FADE_MS = 1500;

/** smokeAt returns the puffs of smoke lying along line, in frame meters, at t: risen over the
 * first 1.5 s from from, cleared over the last 1.5 s before from + ms, and drifting along the
 * line in its order. Each puff swells as it drifts and fades at both ends of the line, so the
 * smoke has no hard edge. Outside its time it returns none. */
export function smokeAt(line: Pt[], from: number, ms: number, t: number): Puff[] {
  if (line.length < 2 || t < from || t > from + ms) return [];
  const fade = Math.min(1, (t - from) / SMOKE_FADE_MS, (from + ms - t) / SMOKE_FADE_MS);
  const total = pathLength(line);
  if (total <= 0) return [];
  const drift = (((t - from) / 1000) * SMOKE_DRIFT_MPS) / total;
  const out: Puff[] = [];
  for (let i = 0; i < SMOKE_PUFFS; i++) {
    const u = (i / SMOKE_PUFFS + drift) % 1;
    const at = pointAt(line, u * total);
    // A fixed sideways scatter per puff, so the smoke is not a string of beads.
    const side = (((i * 7919) % 13) / 13 - 0.5) * 60;
    const nx = -Math.sin(at.heading), ny = Math.cos(at.heading);
    out.push({ x: at.p[0] + nx * side, y: at.p[1] + ny * side, r: SMOKE_R_M * (0.7 + 0.6 * u), a: SMOKE_A * fade * Math.sin(Math.PI * u) });
  }
  return out;
}

/** spanRing returns the outline of a company placed by sector: a bar dep px deep along the ground
 * line half meters either side of the piece at x, y facing face degrees, front edge first. P puts a
 * frame point on the screen. The bar's ends are ground points put through P, so the bar keeps to
 * the ground line under a tilted camera, where a bar built square to the facing on screen would
 * cross it. */
export function spanRing(P: (x: number, y: number) => Pt, x: number, y: number, face: number, half: number, dep: number): Pt[] {
  const a = (face * Math.PI) / 180, lx = -Math.sin(a), ly = Math.cos(a);
  const l = P(x + lx * half, y + ly * half), r = P(x - lx * half, y - ly * half);
  const ux = r[0] - l[0], uy = r[1] - l[1], n = Math.hypot(ux, uy) || 1;
  // The screen normal to the bar, turned to the side the piece faces.
  const c = P(x, y), q = P(x + Math.cos(a) * 20, y + Math.sin(a) * 20);
  let nx = -uy / n, ny = ux / n;
  if (nx * (q[0] - c[0]) + ny * (q[1] - c[1]) < 0) { nx = -nx; ny = -ny; }
  const hd = dep / 2;
  return [
    [l[0] + nx * hd, l[1] + ny * hd],
    [r[0] + nx * hd, r[1] + ny * hd],
    [r[0] - nx * hd, r[1] - ny * hd],
    [l[0] - nx * hd, l[1] - ny * hd],
  ];
}

/** LOSS_PARTS is how many parts a company's block splits into once it takes losses. */
export const LOSS_PARTS = 6;

/** lostParts returns how far each of a block's n parts has gone out, from 0 to 1, left end first,
 * when a share losses of the block is lost by progress p, from 0 to 1. A share that loses any
 * part loses at least one. The parts nearest at, from -0.5 at the left end to 0.5 at the right,
 * go first, the left one first between two as near, and each goes out in turn. */
export function lostParts(n: number, losses: number, at: number, p: number): number[] {
  const total = losses > 0 ? Math.max(1, Math.round(losses * n)) : 0;
  const off = (i: number) => Math.abs((i + 0.5) / n - 0.5 - at);
  const order = [...Array(n).keys()].sort((i, j) => off(i) - off(j) || i - j);
  const out: number[] = new Array(n).fill(0);
  order.forEach((i, r) => {
    out[i] = Math.min(1, Math.max(0, total * p - r));
  });
  return out;
}

/** FadeRun is a run of a block's lost parts, from part i up to j, and which end of it the parts
 * still standing are on. */
export interface FadeRun {
  i: number;
  j: number;
  body: 'left' | 'right' | 'both';
}

/** fadeRuns returns the runs of lost parts in a block, last being each part's share gone once the
 * loss is done. A run at an end of the block fades out away from the body, and a run between two
 * standing parts, or a whole block lost, fades evenly. */
export function fadeRuns(last: number[]): FadeRun[] {
  const out: FadeRun[] = [];
  for (let i = 0; i < last.length; i++) {
    if (last[i] <= 0) continue;
    let j = i + 1;
    while (j < last.length && last[j] > 0) j++;
    out.push({ i, j, body: i > 0 === j < last.length ? 'both' : i > 0 ? 'left' : 'right' });
    i = j;
  }
  return out;
}

/** One shot of fire alive at a moment: its number and how long ago it was fired. */
export interface Shot {
  i: number;
  age: number;
}

/** shotsAt returns the shots alive at t of fire that shoots every every ms from from until
 * from + ms, each living life ms. */
export function shotsAt(from: number, ms: number, every: number, life: number, t: number): Shot[] {
  if (every <= 0 || t < from) return [];
  const out: Shot[] = [];
  const last = Math.floor((Math.min(t, from + ms - 1) - from) / every);
  for (let i = Math.max(0, Math.ceil((t - life - from) / every)); i <= last; i++) {
    const age = t - (from + i * every);
    if (age >= 0 && age <= life) out.push({ i, age });
  }
  return out;
}

/** groundShot returns where shot seed of fire on open ground falls, in frame meters: a steady
 * point inside the disk of spread meters about land, spread evenly over the disk's area. */
export function groundShot(land: Pt, spread: number, seed: number): Pt {
  const r = spread * Math.sqrt(noise(seed * 2 + 1)), th = noise(seed * 2 + 2) * Math.PI * 2;
  return [land[0] + Math.cos(th) * r, land[1] + Math.sin(th) * r];
}

/** noise returns a steady pseudo-random number from 0 to 1 for a seed. */
export function noise(seed: number): number {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/** YAW_DEG is the most a craft's bow sits off its travel for the current and the helm, and
 * YAW_SWAY_DEG how far it wanders about that over YAW_PERIOD_MS. */
export const YAW_DEG = 5;
export const YAW_SWAY_DEG = 2;
export const YAW_PERIOD_MS = 2300;

/** craftYaw returns how far a craft's bow sits off its travel at t, in radians: a steady offset
 * set by seed and a slow wander, never past YAW_DEG plus YAW_SWAY_DEG. */
export function craftYaw(seed: number, t: number): number {
  const deg = (noise(seed) * 2 - 1) * YAW_DEG + YAW_SWAY_DEG * Math.sin((2 * Math.PI * t) / YAW_PERIOD_MS + seed);
  return (deg * Math.PI) / 180;
}

/** hullTurn returns the rotation that points a hull's picture from above, cut bow up, along dir
 * on the screen, yaw radians off it. */
export function hullTurn(dir: Pt, yaw: number): number {
  return Math.atan2(dir[1], dir[0]) + yaw + Math.PI / 2;
}

/** One puff of foam: a place, a radius, and an opacity. */
export interface Foam {
  x: number;
  y: number;
  r: number;
  a: number;
}

/** A craft's wake: how long its foam lives in ms, how often the craft drops foam in ms, how fast
 * the bow wave's arms spread in units a second, how wide the arms start, the foam's radius when
 * dropped and when it dies, and its opacity when dropped. */
export interface WakeShape {
  life: number;
  step: number;
  spread: number;
  start: number;
  r0: number;
  r1: number;
  a0: number;
}

/** wakeFoam returns the foam a craft leaves at t, where track gives its place at any time. Foam
 * is dropped on a fixed beat of scene time, so each puff keeps its place as the craft runs on and
 * only grows and fades with age: a trail astern and two arms of a V that widen as they age. A
 * craft that was not moving when a puff was due drops none. Each puff fades in over its first
 * 120 ms and out to nothing at the end of its life, so foam never pops. */
export function wakeFoam(track: (t: number) => Pt, t: number, w: WakeShape): Foam[] {
  const out: Foam[] = [];
  for (let k = Math.floor(t / w.step); k * w.step > t - w.life; k--) {
    const te = k * w.step, age = t - te;
    if (age < 0) continue;
    const p = track(te), q = track(te - w.step), dx = p[0] - q[0], dy = p[1] - q[1], n = Math.hypot(dx, dy);
    if (n < 1e-6) continue;
    const u = age / w.life, nx = -dy / n, ny = dx / n, fade = Math.min(1, age / 120) * Math.pow(1 - u, 1.6);
    const r = w.r0 + (w.r1 - w.r0) * u, side = w.start + (w.spread * age) / 1000;
    const j = (noise(k) - 0.5) * r, jb = (noise(k + 0.5) - 0.5) * r;
    out.push({ x: p[0] + nx * j * 0.6, y: p[1] + ny * j * 0.6, r: r * 1.3, a: w.a0 * fade });
    for (const s of [-1, 1]) {
      const off = side + (s < 0 ? j : jb) * 0.5;
      out.push({ x: p[0] + nx * s * off, y: p[1] + ny * s * off, r, a: w.a0 * 0.8 * fade });
    }
  }
  return out;
}

/** GRAZE_REACH is how far past a target's ends grazing fire sweeps, as a share of its half
 * frontage, and GRAZE_DEPTH how far either side of its depth it strikes, in depths. */
export const GRAZE_REACH = 1.3;
export const GRAZE_DEPTH = 4;

/** grazeAt returns where round r of a burst of n strikes, for a burst numbered seed fired at
 * t: along the target's front from -GRAZE_REACH to GRAZE_REACH half frontages, and across it from
 * -GRAZE_DEPTH to GRAZE_DEPTH depths. A gun traverses slowly back and forth across the target,
 * and each burst walks a short way along its sweep. */
export function grazeAt(seed: number, t: number, r: number, n: number): { along: number; across: number } {
  const sweep = Math.sin(t / 1700 + noise(seed) * 6.283);
  const walk = n > 1 ? (r / (n - 1) - 0.5) * 0.5 : 0;
  const along = Math.max(-GRAZE_REACH, Math.min(GRAZE_REACH, sweep * (GRAZE_REACH - 0.25) + walk));
  const across = (noise(seed * 3 + r) * 2 - 1) * GRAZE_DEPTH * (0.3 + 0.7 * noise(seed + r * 7));
  return { along, across };
}

/** zigzag returns a screen line drawn as a trench is on a map: teeth step px long standing amp px
 * either side of the line in turn, from its first point to its last. A line shorter than one
 * tooth comes back as it is. */
export function zigzag(pts: Pt[], step: number, amp: number): Pt[] {
  const lens = pts.slice(1).map((q, i) => Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]));
  const total = lens.reduce((a, b) => a + b, 0);
  if (pts.length < 2 || total < step) return pts.slice();
  const n = Math.max(1, Math.round(total / step)), out: Pt[] = [pts[0]];
  let seg = 0, done = 0;
  for (let i = 1; i < n; i++) {
    const at = (total * i) / n;
    while (seg < lens.length - 1 && done + lens[seg] < at) done += lens[seg++];
    const [ax, ay] = pts[seg], [bx, by] = pts[seg + 1], l = lens[seg] || 1, u = (at - done) / l;
    const side = i % 2 ? amp : -amp;
    out.push([ax + (bx - ax) * u - ((by - ay) / l) * side, ay + (by - ay) * u + ((bx - ax) / l) * side]);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** tideEdge returns a rising tide's water's edge at time t: route until from, then moving evenly
 * point for point through each risen edge at its time, and holding at the last. */
export function tideEdge(route: Pt[], from: number, rise: { t: number; route: Pt[] }[], t: number): Pt[] {
  let at = from, edge = route;
  for (const r of rise) {
    if (t <= at) return edge;
    if (t < r.t) {
      const u = (t - at) / (r.t - at);
      return edge.map((p, i) => [p[0] + (r.route[i][0] - p[0]) * u, p[1] + (r.route[i][1] - p[1]) * u]);
    }
    at = r.t;
    edge = r.route;
  }
  return edge;
}

/** BURN_IN_MS is how long a fire takes to catch once a burning state begins, and to die down
 * before one that ends inside the chapter. */
export const BURN_IN_MS = 700;

/** burnAt returns how strongly a piece burns at t, 0 to 1: rising over BURN_IN_MS from the
 * state's start and, when the state ends before endMs, falling over the same before its end. */
export function burnAt(s: { from: number; to: number }, t: number, endMs: number): number {
  if (t < s.from || t > s.to) return 0;
  const up = Math.min(1, (t - s.from) / BURN_IN_MS);
  const down = s.to >= endMs ? 1 : Math.min(1, (s.to - t) / BURN_IN_MS);
  return Math.max(0, Math.min(up, down));
}

/** Tongue is one flame of a fire, in units of the fire's height: x is where its foot stands
 * across the base from the middle, h its height, and lean how far its tip sways to the side. */
export interface Tongue {
  x: number;
  h: number;
  lean: number;
}

/** FLAME_FEET holds where each flame of a fire stands across its base and its resting height,
 * the tallest in the middle. */
const FLAME_FEET: [number, number][] = [[-0.34, 0.5], [-0.17, 0.78], [0, 1], [0.16, 0.74], [0.32, 0.46]];

/** flameTongues returns a fire's flames at t, seeded by seed so two fires flicker out of step.
 * Each flame's height and sway follow time alone, so the fire flickers as the scene plays and
 * holds still when it is paused or scrubbed to the same moment. */
export function flameTongues(seed: number, t: number): Tongue[] {
  return FLAME_FEET.map(([x, h], i) => {
    const a = t / 97 + seed * 1.7 + i * 2.3, b = t / 151 + seed * 0.9 + i * 1.1;
    return { x, h: h * (0.8 + 0.14 * Math.sin(a) + 0.06 * Math.sin(b * 2.7)), lean: 0.09 * Math.sin(b) + 0.04 * Math.sin(a * 1.9) };
  });
}

/** tankUnder reports whether a tank is painted below a company, so the men the story names are not
 * hidden behind it. Both boxes are on screen, and at and other are the two pieces' places in the
 * scene's list. A wreck always goes below a company it touches, and a working tank goes below one
 * listed after it, so a tank listed with its own infantry stays in view. */
export function tankUnder(at: number, other: number, wrecked: boolean, tank: [number, number, number, number], company: [number, number, number, number]): boolean {
  const touch = tank[0] < company[2] && tank[2] > company[0] && tank[1] < company[3] && tank[3] > company[1];
  return touch && (wrecked || other > at);
}

/** looseAlpha returns how strongly a shot from no placed gun shows a share u of the way to its
 * target. It comes up from nothing over the first half, so it reads as coming from that side and
 * not from that spot. */
export function looseAlpha(u: number): number {
  return Math.max(0, Math.min(1, u / 0.5));
}
