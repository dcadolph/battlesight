// Leader lines: when a key unit's name finds no room touching its piece, it may sit further out
// with a thin line back to the piece. The order a label tries its spots in lives here too. The
// geometry here is pure so the checks can test it.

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

/** wholeNames returns whether each label shows, given which found room. The lines of one name share
 * a group, and one line without room holds back the rest, so half a name never shows. */
export function wholeNames(labels: { ok: boolean; group?: string }[]): boolean[] {
  const cut = new Set(labels.filter((l) => !l.ok && l.group !== undefined).map((l) => l.group));
  return labels.map((l) => l.ok && !(l.group !== undefined && cut.has(l.group)));
}
