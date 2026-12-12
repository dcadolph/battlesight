// The chapter rail: chapters grouped by day, each as wide as it is long. It is also the scrub
// bar, so this maps a chapter and a time to a place on the rail and a place back to a chapter
// and a time. Pure, so the stage and the checks share it.

/** RailChapter is what the rail needs to know of a chapter. */
export interface RailChapter {
  id: string;
  day: string;
  ms: number;
}

/** RailSeg is one chapter's span on the rail, in px from the rail's left edge. */
export interface RailSeg {
  /** i is the chapter's index in the scene. */
  i: number;
  id: string;
  day: string;
  ms: number;
  x0: number;
  x1: number;
}

/** RailDay is one day's span on the rail. */
export interface RailDay {
  day: string;
  x0: number;
  x1: number;
}

/** RailLayout is the rail laid out at one width. */
export interface RailLayout {
  width: number;
  segs: RailSeg[];
  days: RailDay[];
}

/** RAIL_GAP is the gap between two chapters of one day, in px. */
export const RAIL_GAP = 3;

/** RAIL_DAY_GAP is the gap between two days, in px. */
export const RAIL_DAY_GAP = 12;

/** railLayout lays the chapters out across width px, grouped by day in the order each day first
 * appears, each chapter as wide as it is long. */
export function railLayout(chapters: RailChapter[], width: number, gap = RAIL_GAP, dayGap = RAIL_DAY_GAP): RailLayout {
  const order: string[] = [];
  for (const c of chapters) if (!order.includes(c.day)) order.push(c.day);
  const groups = order.map((day) => chapters.map((c, i) => ({ ...c, i })).filter((c) => c.day === day));
  const n = chapters.length;
  const gaps = (n - order.length) * gap + (order.length - 1) * dayGap;
  const total = chapters.reduce((s, c) => s + Math.max(0, c.ms), 0);
  const per = total > 0 ? Math.max(0, width - gaps) / total : 0;
  const segs: RailSeg[] = [], days: RailDay[] = [];
  let x = 0;
  groups.forEach((g, k) => {
    if (k) x += dayGap;
    const d0 = x;
    g.forEach((c, j) => {
      if (j) x += gap;
      const w = Math.max(0, c.ms) * per;
      segs.push({ i: c.i, id: c.id, day: c.day, ms: c.ms, x0: x, x1: x + w });
      x += w;
    });
    days.push({ day: g[0].day, x0: d0, x1: x });
  });
  return { width, segs, days };
}

/** railX returns the place on the rail of chapter i at time t, clamped to the chapter. */
export function railX(L: RailLayout, i: number, t: number): number {
  const s = L.segs.find((q) => q.i === i);
  if (!s) return 0;
  const u = s.ms > 0 ? Math.max(0, Math.min(1, t / s.ms)) : 0;
  return s.x0 + u * (s.x1 - s.x0);
}

/** railPlace returns the chapter and time at a place on the rail. A place in a gap or off either
 * end goes to the nearest chapter's nearest edge. */
export function railPlace(L: RailLayout, x: number): { i: number; t: number } {
  if (!L.segs.length) return { i: 0, t: 0 };
  let best = L.segs[0], gap = Infinity;
  for (const s of L.segs) {
    const d = x < s.x0 ? s.x0 - x : x > s.x1 ? x - s.x1 : 0;
    if (d < gap) {
      gap = d;
      best = s;
    }
  }
  const w = best.x1 - best.x0, u = w > 0 ? Math.max(0, Math.min(1, (x - best.x0) / w)) : 0;
  return { i: best.i, t: Math.round(u * best.ms) };
}

/** clock returns a time in ms as minutes and seconds, such as 1:05, rounded down to the second. */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
