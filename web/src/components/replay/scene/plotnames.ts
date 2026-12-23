// Where a cemetery's section names go: the inner ring's in the open middle and the outer ring's
// outside the half circle, each by its own section or joined to it by a thin line that crosses no
// other. Where the middle cannot hold the inner names, all of them go outside. When a screen cannot
// hold them all at once they take turns around the arc, so each shows once. Pure, so the overlay
// and the tests share it.

import type { Project } from './project.ts';
import { wedgeMid, wedgeOutline, wedgePoint } from './plots.ts';
import type { Fixture, PlotWedge } from './types.ts';

type Pt = [number, number];
type Box = [number, number, number, number];
type Plot = Fixture & { wedge: PlotWedge };

/** A name's place: the middle of its text, the turn it shows in, and its line to its section. */
export interface PlotName {
  id: string;
  at: Pt;
  turn: number;
  lead?: [Pt, Pt];
}

/** The names' places and how many turns they take. missing holds the ids no turn had room for, and
 * split tells that the inner ring is named from the open middle, not from outside. */
export interface PlotNames {
  split: boolean;
  names: PlotName[];
  turns: number;
  missing: string[];
}

/** MAX_TURNS is the most turns the names take. More would leave each too short to read. */
const MAX_TURNS = 5;
/** REPAIRS is how many times the open middle's layout is repaired before it is given up, and
 * LIFTED how many names each repair takes up to lay again. */
const REPAIRS = 2000;
const LIFTED = 4;
/** STRAY_PX is what a spot nearer another section than its own costs, as px of distance. */
const STRAY_PX = 40;
/** INNER_FULL is how much of the ground inside its ring the inner names may add up to. Past it a
 * layout is rare and slow to find, so none is looked for. */
const INNER_FULL = 0.68;
/** OUTSIDE_M is how far past the outer edge a name starts, in meters. */
const OUTSIDE_M = 1.5;
/** TIERS_PX are the further steps out a name may take, in px. */
const TIERS_PX = [4, 20, 36, 52];
/** INNER_STEP_PX is the grid a name in the open middle is tried on, and INNER_REACH_PX the farthest
 * it may stand from its section. */
const INNER_STEP_PX = 7;
const INNER_REACH_PX = 180;
/** SHIFT_DEG and SHIFT_MOST_DEG set how a name slides around the arc to find room. */
const SHIFT_DEG = 2;
const SHIFT_MOST_DEG = 40;
/** GAP_PX is the clear room between two names, and EDGE_PX that beside the screen's edge. */
const GAP_PX = 2;
const EDGE_PX = 5;
/** LEAD_LEAST_PX is the shortest line drawn: a nearer name needs none, unless
 * it lies nearer still to another section. */
const LEAD_LEAST_PX = 14;

/** meets reports whether two boxes overlap or come within pad px. */
function meets(a: Box, b: Box, pad: number): boolean {
  return a[0] < b[2] + pad && b[0] < a[2] + pad && a[1] < b[3] + pad && b[1] < a[3] + pad;
}

/** apart reports whether two boxes share no point. */
function apart(a: Box, b: Box): boolean {
  return a[0] > b[2] || b[0] > a[2] || a[1] > b[3] || b[1] > a[3];
}

/** between returns the distance between two boxes, 0 where they meet. */
function between(a: Box, b: Box): number {
  return Math.hypot(Math.max(0, a[0] - b[2], b[0] - a[2]), Math.max(0, a[1] - b[3], b[1] - a[3]));
}

/** crosses reports whether two segments cross. */
function crosses(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const side = (p: Pt, q: Pt, r: Pt) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

/** misses reports whether a segment lies wholly past one side of a box. */
function misses(a: Pt, b: Pt, x: Box): boolean {
  return (a[0] < x[0] && b[0] < x[0]) || (a[0] > x[2] && b[0] > x[2]) || (a[1] < x[1] && b[1] < x[1]) || (a[1] > x[3] && b[1] > x[3]);
}

/** cuts reports whether a segment touches a box. */
function cuts(a: Pt, b: Pt, x: Box): boolean {
  if (misses(a, b, x)) return false;
  const inside = (p: Pt) => p[0] >= x[0] && p[0] <= x[2] && p[1] >= x[1] && p[1] <= x[3];
  return inside(a) || inside(b) || crosses(a, b, [x[0], x[1]], [x[2], x[3]]) || crosses(a, b, [x[2], x[1]], [x[0], x[3]]);
}

/** boundsOf returns the box around a polygon. The slow tests below are skipped where it rules them out. */
function boundsOf(poly: Pt[]): Box {
  const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** covers reports whether a box touches a polygon. */
function covers(x: Box, poly: Pt[]): boolean {
  if (poly.some((p) => p[0] >= x[0] && p[0] <= x[2] && p[1] >= x[1] && p[1] <= x[3])) return true;
  return poly.some((p, i) => cuts(p, poly[(i + 1) % poly.length], x));
}

/** crossedPlots returns the ids of the sections a name's line runs over, its own left out. */
export function crossedPlots(name: PlotName, plots: Plot[], project: Project): string[] {
  const lead = name.lead;
  if (!lead) return [];
  return plots.filter((p) => p.id !== name.id && crossesPoly(lead, outline(p, project))).map((p) => p.id);
}

/** outline returns a section's ring of ground on the screen. */
function outline(p: Plot, project: Project): Pt[] {
  return wedgeOutline(p.wedge).map(([lat, lon]) => project(lon, lat) as Pt);
}

/** crossesPoly reports whether a segment crosses a polygon's edge. */
function crossesPoly([a, b]: [Pt, Pt], poly: Pt[]): boolean {
  return poly.some((p, i) => crosses(a, b, p, poly[(i + 1) % poly.length]));
}

/** gapTo returns how far a box lies from a polygon's nearest corner or side's middle, in px. */
function gapTo(x: Box, poly: Pt[]): number {
  const far = ([a, b]: Pt) => Math.hypot(Math.max(0, x[0] - a, a - x[2]), Math.max(0, x[1] - b, b - x[3]));
  return Math.min(...poly.map((p, i) => { const q = poly[(i + 1) % poly.length]; return Math.min(far(p), far([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2])); }));
}

/** placePlotNames lays out the names of plots that share one center. size gives a name's width and
 * height in px, and blocked the boxes names keep off. */
export function placePlotNames(
  plots: Plot[], project: Project, screen: [number, number], blocked: Box[], size: (fx: Fixture) => [number, number],
): PlotNames {
  if (!plots.length) return { split: false, names: [], turns: 1, missing: [] };
  const w0 = plots[0].wedge, outer = Math.max(...plots.map((p) => p.wedge.r[1]));
  const at = (r: number, bearing: number): Pt => { const [lat, lon] = wedgePoint(w0, r, bearing); return project(lon, lat); };
  const polys = plots.map((p) => outline(p, project)), bounds = polys.map(boundsOf);
  const rim = new Map<number, { p: Pt; u: Pt }>();
  const rimAt = (bearing: number) => {
    let v = rim.get(bearing);
    if (!v) {
      const p = at(outer + OUTSIDE_M, bearing), q = at(outer + OUTSIDE_M + 5, bearing), l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      v = { p, u: [(q[0] - p[0]) / l, (q[1] - p[1]) / l] };
      rim.set(bearing, v);
    }
    return v;
  };
  const tries = TIERS_PX.flatMap((tier) => {
    const out = [{ tier, shift: 0 }];
    for (let s = SHIFT_DEG; s <= SHIFT_MOST_DEG; s += SHIFT_DEG) out.push({ tier, shift: s }, { tier, shift: -s });
    return out;
  }).sort((a, b) => a.tier + Math.abs(a.shift) * 1.5 - b.tier - Math.abs(b.shift) * 1.5);
  const clear = (box: Box) => box[0] >= EDGE_PX && box[1] >= EDGE_PX && box[2] <= screen[0] - EDGE_PX && box[3] <= screen[1] - EDGE_PX
    && !blocked.some((b) => meets(b, box, GAP_PX)) && !polys.some((q, i) => !apart(box, bounds[i]) && covers(box, q));
  // strays reports whether a name's box lies nearer another section than its own.
  const strays = (p: Plot, box: Box) => {
    const own = gapTo(box, polys[plots.indexOf(p)]);
    return polys.some((q, i) => plots[i] !== p && between(box, bounds[i]) < own && gapTo(box, q) < own);
  };
  type Laid = { p: Plot; c: Pt; box: Box; lead?: [Pt, Pt] };
  // spotsOf returns the spots a name may take whatever the others do, the best first, each with its
  // line. Alone, a line may cross no section but its own.
  const known = new Map<string, Laid[]>();
  const spotsOf = (p: Plot, inward: boolean, alone: boolean): Laid[] => {
    const key = `${p.id},${inward},${alone}`, had = known.get(key);
    if (had) return had;
    const [w, h] = size(p), mid = wedgeMid(p.wedge), out: Pt[] = [];
    const boxAt = (c: Pt): Box => [c[0] - w / 2, c[1] - h / 2, c[0] + w / 2, c[1] + h / 2];
    if (!inward) {
      for (const { tier, shift } of tries) {
        const { p: e, u } = rimAt(Math.round(mid) + shift), far = tier + (Math.abs(u[0]) * w + Math.abs(u[1]) * h) / 2;
        out.push([e[0] + u[0] * far, e[1] + u[1] * far]);
      }
    } else {
      const edge = at(p.wedge.r[0], mid), hub = at(0, mid), l = Math.hypot(hub[0] - edge[0], hub[1] - edge[1]) || 1;
      const far: { c: Pt; cost: number }[] = [];
      for (let x = -INNER_REACH_PX - w / 2; x <= INNER_REACH_PX + w / 2; x += INNER_STEP_PX) {
        for (let y = -INNER_REACH_PX - h / 2; y <= INNER_REACH_PX + h / 2; y += INNER_STEP_PX) {
          const gap = Math.hypot(Math.max(0, Math.abs(x) - w / 2), Math.max(0, Math.abs(y) - h / 2));
          // Straight in toward the center beats a spot as near but off to one side.
          const off = Math.abs(x * (hub[1] - edge[1]) - y * (hub[0] - edge[0])) / l;
          if (gap > INNER_REACH_PX || x * (hub[0] - edge[0]) + y * (hub[1] - edge[1]) <= 0) continue;
          const c: Pt = [edge[0] + x, edge[1] + y], box = boxAt(c);
          if (clear(box)) far.push({ c, cost: gap + off * 0.3 + (strays(p, box) ? STRAY_PX : 0) });
        }
      }
      out.push(...far.sort((a, b) => a.cost - b.cost).map((f) => f.c));
    }
    const edge = at(p.wedge.r[inward ? 0 : 1], mid), from = at((p.wedge.r[0] + p.wedge.r[1]) / 2, mid);
    const good = out.flatMap((c): Laid[] => {
      const box = boxAt(c);
      if (!inward && !clear(box)) return [];
      const near: Pt = [Math.min(box[2], Math.max(box[0], edge[0])), Math.min(box[3], Math.max(box[1], edge[1]))];
      if (Math.hypot(near[0] - edge[0], near[1] - edge[1]) < LEAD_LEAST_PX && !(alone && strays(p, box))) return [{ p, c, box }];
      const lead: [Pt, Pt] = [from, near];
      return alone && plots.some((q, i) => q !== p && !misses(lead[0], lead[1], bounds[i]) && crossesPoly(lead, polys[i])) ? [] : [{ p, c, box, lead }];
    });
    known.set(key, good);
    return good;
  };
  const around = plots.slice().sort((a, b) => wedgeMid(b.wedge) - wedgeMid(a.wedge));
  // fits reports whether a spot keeps clear of the names laid and their lines.
  const fits = ({ box, lead }: Laid, others: Laid[]) => !others.some((o) => meets(o.box, box, GAP_PX) || (o.lead && cuts(o.lead[0], o.lead[1], box))
    || (lead && (cuts(lead[0], lead[1], o.box) || (o.lead && crosses(o.lead[0], o.lead[1], lead[0], lead[1])))));
  // layTurn places names outside the half circle in the order given, each at the nearest spot free.
  const layTurn = (order: Plot[], alone: boolean): { laid: Laid[]; missing: Plot[] } => {
    const laid: Laid[] = [], missing: Plot[] = [];
    for (const p of order) {
      const got = spotsOf(p, false, alone).find((spot) => fits(spot, laid));
      if (got) laid.push(got);
      else missing.push(p);
    }
    return { laid, missing };
  };
  // A crowded turn may fit in one order and not in another: around the arc either way, or the
  // inner ring's names first, whose lines need the gaps.
  const bestTurn = (list: Plot[], alone: boolean) => {
    const inner = list.filter((p) => p.wedge.r[1] < outer), rest = list.filter((p) => p.wedge.r[1] >= outer);
    let pick: ReturnType<typeof layTurn> | undefined;
    for (const order of [list, list.slice().reverse(), [...inner, ...rest], [...rest, ...inner]]) {
      const got = layTurn(order, alone);
      if (!pick || got.missing.length < pick.missing.length) pick = got;
      if (!got.missing.length) break;
    }
    return pick!;
  };
  // laySplit names the inner ring from the open middle and the outer from outside, all at once, or
  // returns nothing where they do not fit. Names in the middle are laid nearest first, then those
  // with no room are worked in: a few laid names are lifted, and all are laid again another way.
  const laySplit = (): Laid[] | undefined => {
    const inner = around.filter((p) => p.wedge.r[1] < outer), ring = bestTurn(around.filter((p) => p.wedge.r[1] >= outer), true);
    if (!inner.length || ring.missing.length) return undefined;
    const edge = inner.map((p) => at(p.wedge.r[0], wedgeMid(p.wedge)));
    const room = Math.abs(edge.reduce((sum, a, i) => { const b = edge[(i + 1) % edge.length]; return sum + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;
    if (inner.reduce((sum, p) => { const [w, h] = size(p); return sum + w * h; }, 0) > room * INNER_FULL) return undefined;
    // The draws are seeded, so one view always gives one layout.
    let seed = 1;
    const draw = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    // The outer ring's names stay put, so spots that meet them are dropped once, up front.
    const free = new Map(inner.map((p) => [p, spotsOf(p, true, true).filter((spot) => fits(spot, ring.laid))]));
    const put = (list: Plot[], held: Laid[], loose: boolean) => {
      const out: Plot[] = [], now = held.slice();
      for (const p of list) {
        let got: Laid | undefined, skip = loose ? draw(40) : 0;
        for (const spot of free.get(p)!) {
          if (!fits(spot, now)) continue;
          got = spot;
          if (skip-- <= 0) break;
        }
        if (got) now.push(got);
        else out.push(p);
      }
      return { now, out };
    };
    let { now: laid, out: missing } = put(inner, [], false);
    for (let i = 0; i < REPAIRS && missing.length; i++) {
      const by = inner.indexOf(missing[draw(missing.length)]), up = new Set<Plot>();
      for (let k = 0; k < LIFTED; k++) up.add(inner[Math.max(0, Math.min(inner.length - 1, by + draw(9) - 4))]);
      const list = [...missing, ...laid.filter((l) => up.has(l.p)).map((l) => l.p)];
      const got = put(list, laid.filter((l) => !up.has(l.p)), true);
      if (got.out.length <= missing.length) { laid = got.now; missing = got.out; }
    }
    if (missing.length) return undefined;
    // Each name then moves to the nearest spot the others leave it.
    for (let pass = 0; pass < 3; pass++) for (const p of inner) laid = put([p], laid.filter((l) => l.p !== p), false).now;
    return [...ring.laid, ...laid];
  };
  const named = (laid: Laid[], turn: number): PlotName[] => laid.map((l) => ({ id: l.p.id, at: l.c, turn, lead: l.lead }));
  const split = laySplit();
  if (split) return { split: true, names: named(split, 0), turns: 1, missing: [] };
  let best: PlotNames | undefined;
  for (let turns = 1; turns <= MAX_TURNS; turns++) {
    const all: PlotNames = { split: false, names: [], turns, missing: [] };
    for (let turn = 0; turn < turns; turn++) {
      const got = bestTurn(around.filter((_, k) => k % turns === turn), false);
      all.names.push(...named(got.laid, turn));
      all.missing.push(...got.missing.map((p) => p.id));
    }
    if (!best || all.missing.length < best.missing.length) best = all;
    if (!all.missing.length) break;
  }
  return best!;
}

/** turnAlpha returns how strongly the names of one turn show at t, when turns share the window
 * from from to to in order, each fading over ms. */
export function turnAlpha(turn: number, turns: number, from: number, to: number, t: number, ms: number): number {
  const step = (to - from) / turns, a = from + turn * step, b = a + step;
  return Math.max(0, Math.min(1, (t - a) / ms, (b - t) / ms));
}
