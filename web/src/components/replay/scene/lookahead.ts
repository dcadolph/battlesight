// Look ahead: where every unit name should stand over a whole chapter, worked out before it plays.
// The stage rehearses the chapter at set steps and lists the spots open to each name at each step.
// planNames then picks each name's spots so it shows as long as it can and moves as little as it
// can. The maths here is pure so the checks can test it.

import { segHitsBox, segsCross } from './leads.ts';
import type { Box, Pt } from './leads.ts';

/** Cand is a spot open to a name at one step: which spot it is, how far it shifts the name, the box
 * and leader line it fills, and what standing there costs for each second. */
export interface Cand {
  id: number;
  dx: number;
  dy: number;
  box: Box;
  line?: [Pt, Pt];
  /** gap is the way from the unit to a name with no line, which no other name may stand in. */
  gap?: [Pt, Pt];
  /** room is the box an ordinary name keeps out of, where it is wider than the name's own. */
  room?: Box;
  cost: number;
}

/** PlanItem is one name at one step, with its rank, its place in the queue, and its open spots. */
export interface PlanItem {
  rank: number;
  i: number;
  cands: Cand[];
}

/** PLAN_STEP_MS is the scene time between two steps of a rehearsal. */
export const PLAN_STEP_MS = 200;
/** HIDDEN is a planned step with no spot. */
export const HIDDEN = -1;
/** MOVE_COST is what a move costs, as seconds of the name not showing. */
const MOVE_COST = 1;
/** BACK_COST is what coming back after a gap costs, over a move's, so a name slides sooner than it
 * blinks. */
const BACK_COST = 1.5;
/** MOVE_PX is how far a name may shift against its unit in one step before it counts as a move. */
const MOVE_PX = 12;
/** UNIT_RANK is a unit name's rank, and SAID_RANK its rank while the sentence says it. Events rank
 * over both. */
export const UNIT_RANK = 2;
export const SAID_RANK = 2.5;
/** WORKS_RANK is the rank of a work's name set apart from it, over a unit's name and under one the
 * sentence says. */
export const WORKS_RANK = 2.45;
/** SAID_TOWN_RANK is a town's rank while the sentence says it. A town's name has one place to be and a
 * column's can move, so the town goes first. */
export const SAID_TOWN_RANK = 2.6;
/** SAID_PLACE_RANK is a place name's rank while the sentence says it, over the units said for the same
 * reason. */
export const SAID_PLACE_RANK = 2.55;
/** isSaid reports whether a rank is one the sentence gives. */
export const isSaid = (rank: number): boolean => rank === SAID_RANK || rank === SAID_PLACE_RANK || rank === SAID_TOWN_RANK;
/** SAID_HIDE is what a second of hiding costs a name while the sentence says it. Any other hidden
 * second costs 1. */
const SAID_HIDE = 4;

const cross = (a: Box, b: Box) => Math.min(a[2], b[2]) > Math.max(a[0], b[0]) && Math.min(a[3], b[3]) > Math.max(a[1], b[1]);

/** clash reports whether two names' spots, or their leader lines, touch. */
export function clash(a: Cand, b: Cand): boolean {
  return cross(a.room ?? a.box, b.box) || cross(a.box, b.room ?? b.box) || (!!a.line && segHitsBox(a.line[0], a.line[1], b.box)) || (!!b.line && segHitsBox(b.line[0], b.line[1], a.box)) ||
    (!!a.gap && segHitsBox(a.gap[0], a.gap[1], b.box)) || (!!b.gap && segHitsBox(b.gap[0], b.gap[1], a.box)) ||
    (!!a.line && !!b.line && segsCross(a.line[0], a.line[1], b.line[0], b.line[1]));
}

/** planOne picks one name's spots over a run of steps at the least cost. toll is what a spot costs a
 * second over its own cost at a step, Infinity for one that is taken, and hide what hiding costs. */
function planOne(run: Cand[][], toll: (step: number, c: Cand) => number, hide: (step: number) => number, dt: number): { spots: (Cand | null)[]; cost: number } {
  let last: { c: Cand | null; cost: number }[] = [];
  const from: number[][] = [], states: (Cand | null)[][] = [];
  run.forEach((cands, n) => {
    const tolls = cands.map((c) => toll(n, c)), prev: number[] = [];
    const open: (Cand | null)[] = [null, ...cands.filter((_, j) => tolls[j] < Infinity)], fees = [0, ...tolls.filter((x) => x < Infinity)];
    const now = open.map((c, j) => {
      const stay = ((c ? c.cost : hide(n)) + fees[j]) * dt;
      if (!n) { prev.push(-1); return { c, cost: stay }; }
      let best = Infinity, at = 0;
      last.forEach((p, k) => {
        const turn = !c ? 0 : !p.c ? BACK_COST : Math.hypot(c.dx - p.c.dx, c.dy - p.c.dy) > MOVE_PX ? MOVE_COST : 0;
        // The same spot wins a tie, so a name never swaps between two names for one place.
        const sum = p.cost + turn + (c && p.c && c.id !== p.c.id ? 1e-4 : 0);
        if (sum < best) { best = sum; at = k; }
      });
      prev.push(at);
      return { c, cost: best + stay };
    });
    from.push(prev);
    states.push(open);
    last = now;
  });
  const out: (Cand | null)[] = new Array(run.length).fill(null);
  let k = last.reduce((b, s, j) => (s.cost < last[b].cost ? j : b), 0);
  const cost = last[k].cost;
  for (let n = run.length - 1; n >= 0; n--) {
    out[n] = states[n][k];
    k = from[n][k];
  }
  return { spots: out, cost };
}

/** Pick is one name's spots over the chapter, null where it hides, and what they cost. */
interface Pick {
  at: Map<number, Cand | null>;
  cost: number;
}

/** GAIN is the least that making room must save, in seconds of a name not showing. */
const GAIN = 0.25;
/** ASK_COST is what a boxed-in name counts for each spot of another it would take, so it asks as few
 * as it can to move. */
const ASK_COST = 0.3;

/** YIELD is what standing on a name of lower rank costs, as a part of hiding. It leaves room for the
 * move back onto it, so a name does not hide for one it outranks. */
const YIELD = 0.5;

/** Plan is the spot each name takes at each step, HIDDEN for none. */
export type Plan = Map<string, Map<number, number>>;

/** planNames returns the plan for a whole chapter at once. */
export function planNames(steps: Map<string, PlanItem>[], stepMs = PLAN_STEP_MS): Plan {
  const work = planBits(steps, stepMs);
  for (;;) { const bit = work.next(); if (bit.done) return bit.value; }
}

/** planBits works the plan out in small bits, one each time it is asked, so the stage can spread it
 * over frames. It returns the spot each name takes at each step, HIDDEN for none. A step a name is not
 * due at is left out. Names go by rank, then by their place in the queue, and each is then set
 * again with the rest in place. Last, others make room for a name they box in, where that costs less
 * than its hiding and hides no name of higher rank for longer. */
export function* planBits(steps: Map<string, PlanItem>[], stepMs = PLAN_STEP_MS): Generator<undefined, Plan> {
  const dt = stepMs / 1000, keys = new Map<string, { rank: number; low: number; i: number }>();
  for (const s of steps) for (const [k, q] of s) {
    const had = keys.get(k);
    keys.set(k, { rank: Math.max(q.rank, had?.rank ?? q.rank), low: Math.min(q.rank, had?.low ?? q.rank), i: !had || q.rank > had.rank ? q.i : had.i });
  }
  const order = [...keys].sort((a, b) => b[1].rank - a[1].rank || a[1].i - b[1].i).map(([k]) => k);
  // pick sets one name with the others in place. By rank, only names of its rank or higher hold
  // their spots. With all, every name does. With ask, none does, but each costs a little to move.
  // yields names one that gives way where this name outranks it, at what its hiding costs, so this
  // name makes room for as long as it can and takes the room back when it must.
  const hides = (rank: number) => (isSaid(rank) ? SAID_HIDE : 1);
  const pick = (key: string, others: Map<string, Pick>, how: 'rank' | 'all' | 'ask', yields?: string): Pick => {
    const at = new Map<number, Cand | null>();
    let cost = 0;
    for (let s = 0; s < steps.length; s++) {
      if (!steps[s].has(key)) continue;
      const start = s, run: Cand[][] = [];
      while (s < steps.length && steps[s].has(key)) run.push(steps[s++].get(key)!.cands);
      const taken = run.map((_, n) => {
        const mine = steps[start + n].get(key)!.rank, near = isSaid(mine), out: { c: Cand; fee: number }[] = [];
        for (const [k, p] of others) {
          const o = k !== key ? p.at.get(start + n) : null;
          if (!o) continue;
          // A name the sentence says keeps off the words alone.
          const c = near && o.room ? { ...o, room: undefined } : o;
          const rank = steps[start + n].get(k)!.rank;
          if (how !== 'rank' || rank >= mine) out.push({ c, fee: how === 'ask' ? ASK_COST : k === yields && rank < mine ? Math.min(hides(rank), hides(mine) * YIELD) : Infinity });
        }
        return out;
      });
      const got = planOne(run, (n, c) => {
        return taken[n].reduce((sum, o) => (clash(c, o.c) ? sum + o.fee : sum), 0);
      }, (n) => hides(steps[start + n].get(key)!.rank), dt);
      got.spots.forEach((c, n) => at.set(start + n, c));
      cost += got.cost;
    }
    return { at, cost };
  };
  let picked = new Map<string, Pick>();
  for (let pass = 0; pass < 2; pass++) for (const key of order) { picked.set(key, pick(key, picked, 'rank')); yield; }
  // over counts the steps a name hides at while it outranks another.
  const over = (k: string, p: Pick, by: string) => [...p.at].filter(([s, c]) => !c && steps[s].get(k)!.rank > (steps[s].get(by)?.rank ?? keys.get(by)!.low)).length;
  for (const key of order) {
    const was = picked.get(key)!;
    if (![...was.at].some(([s, c]) => !c && steps[s].get(key)!.cands.length > 0)) continue;
    const want = pick(key, picked, 'ask');
    yield;
    if (was.cost - want.cost < GAIN) continue;
    const trial = new Map(picked).set(key, want), met = order.filter((k) => k !== key && [...want.at].some(([s, c]) => {
      const o = c && picked.get(k)!.at.get(s);
      return !!c && !!o && clash(c, o);
    }));
    for (const k of met) { trial.set(k, pick(k, trial, 'all', key)); yield; }
    // Each name is set once more, so a spot freed on the way is used and the costs are its own.
    for (const k of [key, ...met]) { trial.set(k, pick(k, trial, 'all')); yield; }
    const saved = [key, ...met].reduce((sum, k) => sum + picked.get(k)!.cost - trial.get(k)!.cost, 0);
    if (saved >= GAIN && !met.some((k) => over(k, trial.get(k)!, key) > over(k, picked.get(k)!, key))) picked = trial;
  }
  return new Map([...picked].map(([k, p]) => [k, new Map([...p.at].map(([s, c]) => [s, c ? c.id : HIDDEN]))]));
}
