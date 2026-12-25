// Leader lines: when a key unit's name finds no room touching its piece, it may sit further out
// with a thin line back to the piece. The order a label tries its spots in lives here too. The
// geometry here is pure so the checks can test it.

import type { GroupName, LatLon } from './types.ts';

export type Pt = [number, number];
export type Box = [number, number, number, number];

/** LEAD_RINGS are the distances past a piece's reach, in px, that a leader's label is tried at. */
export const LEAD_RINGS = [34, 62];
/** LEAD_GAP is the room left between a leader line's ends and the piece and the label, in px. */
export const LEAD_GAP = 3;

/** leadSpots lists the far spots a key name tries, nearest ring first: below, above, the sides,
 * then the corners. Each is a shift from the piece and an alignment, as label spots are. */
export function leadSpots(reach: number): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (const ring of LEAD_RINGS) {
    const r = reach + ring;
    for (const deg of [90, 270, 0, 180, 45, 135, 315, 225]) {
      const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
      out.push([Math.round(r * c) || 0, Math.round(r * s) || 0, Math.abs(c) > 0.3 ? Math.sign(c) : 0]);
    }
  }
  return out;
}

/** markSpots returns where the words of a mark at x may stand about it, the first choice first:
 * right while the words fit inside the width, left, above by up, and below. With over they try
 * above first. */
export function markSpots(x: number, wide: number, width: number, up: number, over: boolean): [number, number, number][] {
  const out: [number, number, number][] = [[-12, 0, -1], [0, -up, 0], [0, 26, 0]];
  if (x + 26 + wide <= width - 4) out.unshift([26, 0, 1]);
  return over ? out.sort((a, b) => a[1] - b[1]) : out;
}

/** leadLine returns the line from a piece at p, starting from px out, to the nearest edge of the
 * label box b, with LEAD_GAP left at both ends. It is null when the box is too close for a line. */
export function leadLine(p: Pt, b: Box, from: number): [Pt, Pt] | null {
  const q: Pt = [Math.max(b[0], Math.min(b[2], p[0])), Math.max(b[1], Math.min(b[3], p[1]))];
  const dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy);
  const a = from + LEAD_GAP, z = len - LEAD_GAP;
  if (z - a < 6) return null;
  const ux = dx / len, uy = dy / len;
  return [[p[0] + ux * a, p[1] + uy * a], [p[0] + ux * z, p[1] + uy * z]];
}

/** nearestOn returns the point of a polyline nearest to p. */
export function nearestOn(p: Pt, line: Pt[]): Pt {
  let best: Pt = line[0], least = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1], dx = line[i][0] - ax, dy = line[i][1] - ay;
    const u = Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / (dx * dx + dy * dy || 1)));
    const q: Pt = [ax + u * dx, ay + u * dy], off = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (off < least) { least = off; best = q; }
  }
  return best;
}

/** inFrame reports whether a screen point is in a frame w by h and under no chrome. A piece out of
 * frame gets no name, so no label stands at the edge for a piece nobody can see. */
export function inFrame([x, y]: Pt, w: number, h: number, chrome: Box[]): boolean {
  if (x < 0 || y < 0 || x > w || y > h) return false;
  return !chrome.some((c) => x >= c[0] && x <= c[2] && y >= c[1] && y <= c[3]);
}

/** inPoly reports whether a point lies inside an outline. */
export function inPoly(pt: Pt, pts: Pt[]): boolean {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** segsCross reports whether two line segments cross or touch. */
export function segsCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const o = (p: Pt, q: Pt, r: Pt) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  const on = (p: Pt, q: Pt, r: Pt) => Math.min(p[0], q[0]) <= r[0] && r[0] <= Math.max(p[0], q[0]) && Math.min(p[1], q[1]) <= r[1] && r[1] <= Math.max(p[1], q[1]);
  const o1 = o(a, b, c), o2 = o(a, b, d), o3 = o(c, d, a), o4 = o(c, d, b);
  if (o1 !== o2 && o3 !== o4) return true;
  return (o1 === 0 && on(a, b, c)) || (o2 === 0 && on(a, b, d)) || (o3 === 0 && on(c, d, a)) || (o4 === 0 && on(c, d, b));
}

/** segHitsBox reports whether a line segment touches a box. */
export function segHitsBox(a: Pt, b: Pt, x: Box): boolean {
  const inside = (p: Pt) => p[0] >= x[0] && p[0] <= x[2] && p[1] >= x[1] && p[1] <= x[3];
  if (inside(a) || inside(b)) return true;
  const c: Pt[] = [[x[0], x[1]], [x[2], x[1]], [x[2], x[3]], [x[0], x[3]]];
  return c.some((p, i) => segsCross(a, b, p, c[(i + 1) % 4]));
}

/** pathHitsBox reports whether a line drawn in runs touches a box. */
export function pathHitsBox(runs: Pt[][], x: Box): boolean {
  return runs.some((run) => run.some((p, i) => i > 0 && segHitsBox(run[i - 1], p, x)));
}

/** segHitsPoly reports whether a line segment touches an outline. */
export function segHitsPoly(a: Pt, b: Pt, pts: Pt[]): boolean {
  if (inPoly(a, pts) || inPoly(b, pts)) return true;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) if (segsCross(a, b, pts[j], pts[i])) return true;
  return false;
}

/** LabelTry is one vertical offset a label tries, strict when the spot must also keep off the
 * label's own body. */
export type LabelTry = { dy: number; strict: boolean };

/** labelTries returns the vertical offsets a label tries, in order. Its own spot and each authored
 * alternative go first as they are, then one line up and down. An owned label, a unit's name, also
 * tries two lines up and down, and walks the whole list twice: first keeping off its own body, so
 * it never sits on its own bar when the ground beside the bar is free, then allowing it. */
export function labelTries(alts: number[], lh: number, owned: boolean): LabelTry[] {
  const steps = owned ? [-1, 1, -2, 2] : [-1, 1];
  const dys = [0, ...alts].flatMap((a) => [a, ...steps.map((k) => a + k * lh)]);
  return (owned ? [true, false] : [false]).flatMap((strict) => dys.map((dy) => ({ dy, strict })));
}

/** PLACE_SPOTS is how many of placeSpots' spots are a place name's usual ones. The rest are a last
 * resort. */
export const PLACE_SPOTS = 3;
/** PLACE_SIDES_PX are how far from its point a place name stands when it has to stand beside it. */
const PLACE_SIDES_PX = [8, 32];

/** BESIDE_PX is how far right of its point a name kept beside it starts, on a phone and on a desk, which
 * clears the tail of a route's head that leaves to the left. */
const BESIDE_PX = { phone: 18, desk: 22 };

/** besideShift returns how far right of its point a name's middle moves to stand beside it, for its
 * box. */
export const besideShift = (b: Box, phone: boolean): number => (b[2] - b[0]) / 2 + BESIDE_PX[phone ? 'phone' : 'desk'];

/** wideOr returns the point a name stands at: its own on a phone, and its wide one, when it has one,
 * on a wider screen. */
export const wideOr = (p: { at: LatLon; wideAt?: LatLon }, phone: boolean): LatLon => (phone ? p.at : p.wideAt ?? p.at);

/** placeSpots returns the spots of a place name the sentence says: its own, whose middle is mid under
 * its point, one line up and one down, then beside the point, right before left, near before far, then
 * at its corners, low before high, and last two lines down and two up. Men and markers around a hill
 * can fill the nearer ones, and the name must still show. */
export function placeSpots(mid: number, lh: number): [number, number, number][] {
  const sides = (x: number, y: number): [number, number, number][] => [[x, y, 1], [-x, y, -1]];
  return [
    [0, mid, 0], [0, mid - lh, 0], [0, mid + lh, 0],
    ...PLACE_SIDES_PX.flatMap((x) => sides(x, mid)),
    ...[mid + lh, mid - lh].flatMap((y) => sides(PLACE_SIDES_PX[0], y)),
    [0, mid + 2 * lh, 0], [0, mid - 2 * lh, 0],
  ];
}

/** STRUCK_LEAST is the least struck returns for a line that touches a name at all. */
const STRUCK_LEAST = 0.05;
/** ON_LINE_PX is how near a line a place may lie and still count as on it, so its name may stand on
 * either side. */
const ON_LINE_PX = 10;

/** struck returns how much of a name's box a held line runs through, from 0 for a box clear of every
 * line by gap to 1 for one lined from end to end. A box with a line between it and the name's own
 * spot is wholly struck, since the name would stand on the line's far side from its place, unless
 * the place lies on the line. */
export function struck(own: Box, b: Box, lines: Pt[][], gap: number): number {
  const wide: Box = [b[0] - gap, b[1] - gap, b[2] + gap, b[3] + gap], mid = (x: Box): Pt => [(x[0] + x[2]) / 2, (x[1] + x[3]) / 2];
  const from = mid(own), to = mid(b);
  let through = 0, hit = false;
  for (const l of lines) {
    const apart = lineGap([...from, ...from], l) > ON_LINE_PX;
    for (let i = 1; i < l.length; i++) {
      if (apart && segsCross(from, to, l[i - 1], l[i])) return 1;
      if (!segHitsBox(l[i - 1], l[i], wide)) continue;
      hit = true;
      through += runIn(l[i - 1], l[i], wide);
    }
  }
  return hit ? Math.max(STRUCK_LEAST, Math.min(1, through / (wide[2] - wide[0]))) : 0;
}

/** runIn returns how many px of a segment lie inside a box. */
function runIn(a: Pt, b: Pt, x: Box): number {
  let t0 = 0, t1 = 1;
  for (const [p, q] of [[a[0] - b[0], a[0] - x[0]], [b[0] - a[0], x[2] - a[0]], [a[1] - b[1], a[1] - x[1]], [b[1] - a[1], x[3] - a[1]]]) {
    if (p === 0) { if (q < 0) return 0; } else if (p < 0) t0 = Math.max(t0, q / p); else t1 = Math.min(t1, q / p);
  }
  return Math.max(0, t1 - t0) * Math.hypot(b[0] - a[0], b[1] - a[1]);
}

/** lineGap returns how far a box stands from a line, 0 when the line runs through it. */
export function lineGap(b: Box, l: Pt[]): number {
  let least = Infinity;
  for (let i = 1; i < l.length; i++) {
    if (segHitsBox(l[i - 1], l[i], b)) return 0;
    for (const [x, y] of [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]]) {
      const [px, py] = nearestOn([x, y], [l[i - 1], l[i]]);
      least = Math.min(least, Math.hypot(px - x, py - y));
    }
    for (const [x, y] of [l[i - 1], l[i]]) least = Math.min(least, Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - y, 0, y - b[3])));
  }
  return least;
}

/** HOLD_PX is how far a name's spot may shift in one frame and still count as the same spot. */
export const HOLD_PX = 8;
/** LEAD_HOLD_MS is how long a name keeps its leader line before it may go back beside its piece. */
export const LEAD_HOLD_MS = 1200;
/** GLIDE_MS is how long a name takes to slide to a new spot. */
export const GLIDE_MS = 200;
/** RETURN_MS is how long a place name that gave way needs clear room before it comes back. */
export const RETURN_MS = 400;

/** NameSpot is where a name last stood: its shift from its own point, when it took that spot, and
 * how far from the spot it was at that moment, which it slides off over GLIDE_MS. */
export type NameSpot = { dx: number; dy: number; at: number; gx: number; gy: number };

/** sameSpot reports whether a shift is the spot a name already holds. */
export function sameSpot(s: { dx: number; dy: number }, dx: number, dy: number): boolean {
  return Math.hypot(dx - s.dx, dy - s.dy) <= HOLD_PX;
}

/** shownShift returns the shift a name is drawn at now, part way to its spot while it slides. */
export function shownShift(s: NameSpot, now: number): Pt {
  const u = Math.max(0, Math.min(1, (now - s.at) / GLIDE_MS)), k = 1 - u * u * (3 - 2 * u);
  return [s.dx + s.gx * k, s.dy + s.gy * k];
}

/** takeSpot moves a name to a shift. The same spot is followed as it is. A new one is slid to from
 * where the name shows now, or taken at once when the name was not showing. */
export function takeSpot(s: NameSpot, dx: number, dy: number, now: number, showing: boolean): void {
  if (!sameSpot(s, dx, dy)) {
    const [x, y] = showing ? shownShift(s, now) : [dx, dy];
    s.gx = x - dx;
    s.gy = y - dy;
    s.at = now;
  }
  s.dx = dx;
  s.dy = dy;
}

/** wholeNames returns whether each label shows, given which found room. The lines of one name share
 * a group, and one line without room holds back the rest, so half a name never shows. */
export function wholeNames(labels: { ok: boolean; group?: string }[]): boolean[] {
  const cut = new Set(labels.filter((l) => !l.ok && l.group !== undefined).map((l) => l.group));
  return labels.map((l) => l.ok && !(l.group !== undefined && cut.has(l.group)));
}

/** UnitMark is what one unit draws: its body's outline, or its march's line when open. name lets two
 * pieces of one unit, such as a company and its craft, count as one. faint marks one still fading in
 * or out, and thing one that is no unit, such as an obstacle belt: neither can claim another's name. */
export interface UnitMark {
  id: string;
  name?: string;
  side: string;
  pts: Pt[];
  box: Box;
  open?: boolean;
  faint?: boolean;
  thing?: boolean;
}

/** ptsBox returns the box around some points. */
export function ptsBox(pts: Pt[]): Box {
  const b: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of pts) {
    b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y);
  }
  return b;
}

const boxPoint = (b: Box, [x, y]: Pt): Pt => [Math.max(b[0], Math.min(b[2], x)), Math.max(b[1], Math.min(b[3], y))];

/** segPoint returns the point of a segment nearest to p. */
function segPoint(a: Pt, b: Pt, p: Pt): Pt {
  const dx = b[0] - a[0], dy = b[1] - a[1], n = dx * dx + dy * dy;
  const u = n ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / n)) : 0;
  return [a[0] + dx * u, a[1] + dy * u];
}

/** markGap returns the shortest way from a mark to a label's box: its length, 0 when they touch, and
 * its ends on the mark and on the box. */
export function markGap(b: Box, m: Pick<UnitMark, 'pts' | 'open'>): { d: number; line: [Pt, Pt] } {
  const { pts, open } = m, corners: Pt[] = [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]];
  let d = Infinity, line: [Pt, Pt] = [corners[0], corners[0]];
  const take = (p: Pt, q: Pt) => { const n = Math.hypot(p[0] - q[0], p[1] - q[1]); if (n < d) { d = n; line = [p, q]; } };
  if (!open && pts.length > 2 && inPoly(corners[0], pts)) return { d: 0, line };
  for (let i = open && pts.length > 1 ? 1 : 0; i < pts.length; i++) {
    const p = pts[(i || pts.length) - 1], q = pts[i];
    if (segHitsBox(p, q, b)) return { d: 0, line: [q, boxPoint(b, q)] };
    take(q, boxPoint(b, q));
    take(p, boxPoint(b, p));
    for (const c of corners) take(segPoint(p, q, c), c);
  }
  return { d, line };
}

/** OWN_SHARE is the most of its own unit a name may cover, and OWN_SHARE_LIVE the same for a name
 * already standing, so one does not leave its spot for a hair between two planned steps. */
export const OWN_SHARE = 0.25;
export const OWN_SHARE_LIVE = 0.3;

/** coveredShare returns how much of some outlines, by area, lies under a box. */
export function coveredShare(b: Box, polys: Pt[][]): number {
  let under = 0, all = 0;
  for (const p of polys) {
    all += areaOf(p);
    under += areaOf(cutToBox(p, b));
  }
  return all > 0 ? under / all : 0;
}

/** areaOf returns the area inside an outline. */
function areaOf(pts: Pt[]): number {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
  return Math.abs(a) / 2;
}

/** cutToBox returns the part of an outline inside a box, cut at one edge of the box after another. */
function cutToBox(pts: Pt[], b: Box): Pt[] {
  let out = pts;
  for (const [k, edge, sign] of [[0, b[0], 1], [0, b[2], -1], [1, b[1], 1], [1, b[3], -1]] as const) {
    const from = out;
    out = [];
    for (let i = 0, j = from.length - 1; i < from.length; j = i++) {
      const p = from[j], q = from[i], pIn = sign * (p[k] - edge) >= 0, qIn = sign * (q[k] - edge) >= 0;
      if (pIn !== qIn) {
        const u = (edge - p[k]) / (q[k] - p[k]);
        out.push([p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u]);
      }
      if (qIn) out.push(q);
    }
  }
  return out;
}

/** Stand is how a label's box stands to the units: how far its own mark and the nearest other unit's
 * are, how far the other side's nearest is, whether it lies on that one, and the way from its own mark
 * to it. */
export interface Stand {
  own: number;
  other: number;
  foe: number;
  onEnemy: boolean;
  gap: [Pt, Pt];
}

/** FOE_NEAR_PX is how near the other side's mark may be to a name before it counts, however near the
 * name's own unit is. */
const FOE_NEAR_PX = 14;

/** standOf reads a box that names unit id against every mark, or returns null when the unit draws no
 * mark. Another unit is measured only as far out as the box's own unit, and one of the other side
 * to FOE_NEAR_PX at least, so other and foe are Infinity when none is nearer than that. */
export function standOf(b: Box, id: string, marks: UnitMark[]): Stand | null {
  let own = Infinity, gap: [Pt, Pt] | null = null, name: string | undefined, side = '';
  for (const m of marks) {
    if (m.id !== id) continue;
    const g = markGap(b, m);
    if (g.d < own) { own = g.d; gap = g.line; }
    name = m.name;
    side = m.side;
  }
  if (!gap) return null;
  let other = Infinity, foe = Infinity, onEnemy = false;
  for (const m of marks) {
    if (m.id === id || m.faint || m.thing || (name !== undefined && m.name === name)) continue;
    const far = Math.hypot(Math.max(0, m.box[0] - b[2], b[0] - m.box[2]), Math.max(0, m.box[1] - b[3], b[1] - m.box[3]));
    // A mark the box may lie on is always read, since a friend's under it does not hide a foe's.
    if (far > (m.side === side ? own : Math.max(own, FOE_NEAR_PX)) || (far > 0 && far >= (m.side === side ? other : foe))) continue;
    const { d } = markGap(b, m);
    if (d <= own) other = Math.min(other, d);
    if (m.side !== side && d <= Math.max(own, FOE_NEAR_PX)) foe = Math.min(foe, d);
    if (d === 0 && m.side !== side) onEnemy = true;
  }
  return { own, other, foe, onEnemy, gap };
}

/** STAND_PX is how much nearer another unit may be before a name reads as that unit's, so two
 * columns on one road do not trade names over a hair. */
export const STAND_PX = 0.5;

/** readsOwn reports whether a name standing so, with no line, reads as its own unit's: its own mark is
 * the nearest and it is off the other side's. */
export function readsOwn(s: Stand | null, slack = STAND_PX): boolean {
  return !s || (!s.onEnemy && s.own <= s.other + slack);
}

/** HAND_MS is the most two groups' windows may share where one hands its name to the other. */
const HAND_MS = 1;

/** handedFrom returns the group whose label a group's name takes over at t. A group whose window opens
 * as the window of another group of the same pieces closes has only changed the words, so its name
 * keeps the first one's place. Any other group is its own. */
export function handedFrom(groups: GroupName[], gr: GroupName, t: number): GroupName {
  const who = (g: GroupName) => [g.pieces, g.guns].map((ids) => [...(ids ?? [])].sort().join()).join('|');
  const from = gr.named.find(([a, z]) => a <= t && t <= z)?.[0];
  if (from === undefined) return gr;
  const was = groups.find((g) => g !== gr && who(g) === who(gr) && g.named.some(([a, z]) => a < from && z >= from && z - from <= HAND_MS));
  return was ? handedFrom(groups, was, from) : gr;
}

/** BOX_ROOM_PX is the room from a box around several bodies to the middle line of their name, above
 * or below, and to its near end at the sides. */
const BOX_ROOM_PX = 18;

/** boxSpots lists the spots of a name round a box, out px farther than beside it: under and over the
 * middle, past each side, then under and over each end. Each is a shift from the box's middle and an
 * alignment, as leadSpots gives. */
export function boxSpots(b: Box, out = 0): [number, number, number][] {
  const w = (b[2] - b[0]) / 2, h = (b[3] - b[1]) / 2 + BOX_ROOM_PX + out, side = w + BOX_ROOM_PX / 2 + out;
  return [[0, h, 0], [0, -h, 0], [side, 0, 1], [-side, 0, -1], [w, h, 0], [-w, h, 0], [w, -h, 0], [-w, -h, 0]];
}

/** namedOn reports whether a group's name shows at this screen size. */
export const namedOn = (gr: GroupName, phone: boolean): boolean => (phone ? !gr.wideLabel : !gr.phoneLabel);

/** GROUP_FAR_PX is how much farther out a group's name stands on a line than beside its pieces. */
const GROUP_FAR_PX = 34;

/** groupLead returns the spots a group's name takes at the end of a line to the box around its pieces,
 * and none for a name that shows only right beside them. */
export function groupLead(b: Box, near?: boolean): { spots: [number, number, number][]; from: number; body: true } | undefined {
  return near ? undefined : { spots: boxSpots(b, GROUP_FAR_PX), from: 0, body: true };
}

/** CORNER_DROP_PX is how far past a box's top or bottom the middle line of a name off its corner is. */
const CORNER_DROP_PX = 12;

/** cornerSpots lists the spots of a name off each corner of a box, close in: past its sides under it and
 * then over it. They serve where units fill the room straight under, over, and beside it. */
export function cornerSpots(b: Box): [number, number, number][] {
  const w = (b[2] - b[0]) / 2 + BOX_ROOM_PX / 2, h = (b[3] - b[1]) / 2 + CORNER_DROP_PX;
  return [[-w, h, -1], [w, h, 1], [-w, -h, -1], [w, -h, 1]];
}

/** BAND_AT are the places along a body that its name's far spots stand off from, as parts of its
 * length from the middle. */
const BAND_AT = [0, -0.35, 0.35];

/** bandSpots lists the far spots of a long body's name, nearest ring first: behind the body and then
 * before it, off its middle and toward each end, then past its ends, straight and at a slant. a and b are the ends of its middle line, back a
 * point behind its middle, and half its half depth, all on the screen. Each spot is a shift from
 * at, and an alignment, as leadSpots gives. */
export function bandSpots(a: Pt, b: Pt, back: Pt, half: number, at: Pt): [number, number, number][] {
  const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let nx = back[0] - mx, ny = back[1] - my;
  if (len > 1) {
    const ux = -(b[1] - a[1]) / len, uy = (b[0] - a[0]) / len, k = ux * nx + uy * ny < 0 ? -1 : 1;
    nx = ux * k; ny = uy * k;
  }
  const n = Math.hypot(nx, ny) || 1, out: [number, number, number][] = [];
  nx /= n; ny /= n;
  // Along the body, from a to b. It is across the way back, so a body seen end on has one too.
  const s = (b[0] - a[0]) * ny - (b[1] - a[1]) * nx < 0 ? -1 : 1, ax = ny * s, ay = -nx * s;
  const put = (x: number, y: number, dx: number) => out.push([x - at[0], y - at[1], Math.abs(dx) > 0.3 ? Math.sign(dx) : 0]);
  for (const ring of LEAD_RINGS) {
    for (const k of [1, -1]) for (const u of BAND_AT) put(mx + (b[0] - a[0]) * u + nx * k * (half + ring), my + (b[1] - a[1]) * u + ny * k * (half + ring), nx * k);
    for (const e of [1, -1]) for (const k of [0, 1, -1]) {
      const c = k ? Math.SQRT1_2 : 1, dx = ax * e * c + nx * k * c, dy = ay * e * c + ny * k * c;
      put(mx + ax * e * (len / 2) + dx * ring, my + ay * e * (len / 2) + dy * ring, dx);
    }
  }
  return out;
}

/** BEHIND_RINGS are how far in px behind a bent body its name's far spots stand. */
const BEHIND_RINGS = [34, 62, 90];

/** behindSpots lists the far spots of a bent body's name straight behind the middle of its far edge, and
 * slid along to stay on a screen of the given width. mid is the middle of its front, rear of its far edge,
 * and wide the name's box. Each is a shift from at, as leadSpots gives. */
export function behindSpots(mid: Pt, rear: Pt, wide: number, width: number, at: Pt): [number, number, number][] {
  const dx = rear[0] - mid[0], dy = rear[1] - mid[1], n = Math.hypot(dx, dy) || 1, edge = wide / 2 + 5;
  return BEHIND_RINGS.map((ring) => [Math.max(edge, Math.min(width - edge, rear[0] + (dx / n) * ring)) - at[0], rear[1] + (dy / n) * ring - at[1], 0]);
}

/** TIP_MORE_PX is how much longer than the nearest way a name's line may run to end at the middle of its
 * body. */
const TIP_MORE_PX = 60;

/** tipLine returns the line from the nearest of a bent body's tips, the middles of its two long sides, to
 * its name's box. near is the line from the body's nearest point, which leans toward an end where the body
 * curves round the name, and stays where the name stands too far from the middle. */
export function tipLine(tips: Pt[], b: Box, near: [Pt, Pt]): [Pt, Pt] {
  const long = ([p, q]: [Pt, Pt]) => Math.hypot(q[0] - p[0], q[1] - p[1]);
  const lines = tips.map((p) => leadLine(p, b, 0)).filter((l) => l !== null).sort((x, y) => long(x) - long(y));
  return lines.length && long(lines[0]) <= long(near) + TIP_MORE_PX ? lines[0] : near;
}

/** trimLine returns a line with LEAD_GAP left at both ends, or null when it is too short to draw. */
export function trimLine([p, q]: [Pt, Pt]): [Pt, Pt] | null {
  return leadLine(p, [q[0], q[1], q[0], q[1]], 0);
}
