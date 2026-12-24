// What stands behind the camera. A flat projection divides by a point's depth, and behind the
// camera the depth is negative, so the point comes out upside down on the far side of the
// picture, and a line to it crosses the whole frame. Here such a point goes far below the frame
// instead, and a line is cut where it passes out of view. Pure, so the checks can test it.

type Pt = [number, number];

/** NEAR_SHARE is the depth, as a share of the frame's height, that a point must have to be in
 * front of the camera. It is where the map cuts its own ground. */
export const NEAR_SHARE = 1 / 50;
/** DEEP is how many frame heights down the screen a point counts as out of view behind. */
export const DEEP = 8;
/** HALVINGS is how many times a cut segment is halved to find where it leaves the view. */
const HALVINGS = 16;

/** toScreen projects a world point with a 4 by 4 pixel matrix, held column by column, to a frame
 * w by h. A point behind the camera lands at least DEEP frame heights down, on its own side. */
export function toScreen(m: ArrayLike<number>, x: number, y: number, z: number, w: number, h: number): Pt {
  const px = m[0] * x + m[4] * y + m[8] * z + m[12], py = m[1] * x + m[5] * y + m[9] * z + m[13];
  const depth = m[3] * x + m[7] * y + m[11] * z + m[15], near = h * NEAR_SHARE;
  if (depth >= near) return [px / depth, py / depth];
  return [w / 2 + (px - (w / 2) * depth) / near, Math.max(h / 2 + (py - (h / 2) * depth) / near, DEEP * h)];
}

/** inView reports whether a screen point is in front of the camera, for a frame h high. */
export function inView(p: Pt, h: number): boolean {
  return p[1] < DEEP * h;
}

/** cutLine projects a line of ground points and returns the runs of it in front of the camera,
 * each cut where the ground passes behind. A closed line returns one ring at most. */
export function cutLine(pts: Pt[], project: (p: Pt) => Pt, h: number, closed = false): Pt[][] {
  const at = pts.map(project), seen = at.map((p) => inView(p, h));
  if (seen.every(Boolean)) return at.length ? [at] : [];
  // leaves returns the last point in view on the way from a, in view, to b, behind.
  const leaves = (a: Pt, b: Pt): Pt => {
    let p = project(a);
    for (let i = 0; i < HALVINGS; i++) {
      const mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], q = project(mid);
      if (inView(q, h)) { a = mid; p = q; } else b = mid;
    }
    return p;
  };
  const runs: Pt[][] = [];
  let run: Pt[] = [];
  at.forEach((p, i) => {
    const j = i ? i - 1 : closed ? at.length - 1 : -1;
    if (j >= 0 && seen[j] !== seen[i]) run.push(seen[i] ? leaves(pts[i], pts[j]) : leaves(pts[j], pts[i]));
    if (seen[i]) run.push(p);
    else if (!closed && run.length) { runs.push(run); run = []; }
  });
  if (run.length) runs.push(run);
  return runs.filter((r) => r.length > (closed ? 2 : 1));
}
