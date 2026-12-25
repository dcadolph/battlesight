// Where a chapter's title card stands. The card shows over the wide shot while units stand on it,
// so its height is picked once from every view it shows over: the nearest to its usual place whose
// box touches no unit. Pure, so the overlay and the tests share it, and a scrubbed frame and a
// played one put the card in the same place.

import { bodyPoints, markRing } from './body.ts';
import { lerp, pieceAt, seg, toLatLon } from './engine.ts';
import type { Frame } from './engine.ts';
import { blockDepthPx, blockHalf, isKit, KIT_MARK_DEPTH_PX, kitSize, spanRing } from './kit.ts';
import type { Project } from './project.ts';
import { lookOutline } from './looks.ts';
import { outlineOf, ribbonAt } from './ribbon.ts';
import type { Chapter, Rig } from './types.ts';

type Pt = [number, number];
type Box = [number, number, number, number];

/** CARD_FADE_MS is how long the title card takes to fade once the first camera move starts. */
export const CARD_FADE_MS = 600;
/** SAMPLE_MS is the time between the views the card's height is judged over. */
const SAMPLE_MS = 500;
/** STEP_PX is how far apart the heights tried are. */
const STEP_PX = 6;
/** BODY_CLEAR_PX is the room kept between the card's box and a unit: the unit's outline and
 * shadow, and what the ground's own height moves it from its place on flat ground. The widest is
 * tried first, and each narrower one only when no height leaves that much. */
const BODY_CLEAR_PX = [16, 8, 4];
/** SEEN_ALPHA is the least strength a unit shows at to count. */
const SEEN_ALPHA = 0.05;
/** EARTH_M is the length of the equator in meters, and TILE_PX the map's tile size. */
const EARTH_M = 40075016.7;
const TILE_PX = 512;
/** EYE_HEIGHTS is how many screen heights the map's lens, 36.87 degrees tall, stands from its center. */
const EYE_HEIGHTS = 1.5;

/** flatProject projects as the map does over flat ground. */
export function flatProject(rig: Rig, W: number, H: number): Project {
  const lat0 = (rig.c[1] * Math.PI) / 180, perDeg = EARTH_M / 360;
  const ppm = (TILE_PX * 2 ** rig.z) / (EARTH_M * Math.cos(lat0));
  const b = (rig.b * Math.PI) / 180, p = (rig.p * Math.PI) / 180, eye = EYE_HEIGHTS * H;
  return (lon, lat) => {
    const e = (lon - rig.c[0]) * perDeg * Math.cos(lat0) * ppm, n = (lat - rig.c[1]) * perDeg * ppm;
    const x = e * Math.cos(b) - n * Math.sin(b), y = e * Math.sin(b) + n * Math.cos(b);
    const k = eye / (eye + y * Math.sin(p));
    return [W / 2 + x * k, H / 2 - y * Math.cos(p) * k];
  };
}

/** cardEnd returns when a chapter's title card is gone: its first camera move's start and the
 * fade, or 0 with no move. */
export function cardEnd(ch: Pick<Chapter, 'camera'>): number {
  const first = ch.camera.beats.find((b) => 'from' in b) as { from: number } | undefined;
  return first ? first.from + CARD_FADE_MS : 0;
}

/** cardAlpha returns the title card's strength at a time. */
export function cardAlpha(ch: Pick<Chapter, 'camera'>, t: number): number {
  const end = cardEnd(ch);
  return end > 0 ? 1 - seg(t, end - CARD_FADE_MS, end) : 0;
}

/** unitRings returns the screen outline of every unit a chapter shows at a time. */
export function unitRings(ch: Chapter, f: Frame, t: number, project: Project, phone: boolean): Pt[][] {
  const P = (x: number, y: number): Pt => {
    const [lat, lon] = toLatLon(f, x, y);
    return project(lon, lat);
  };
  const out: Pt[][] = [];
  ch.pieces.forEach((p, i) => {
    const st = pieceAt(f, ch, p, t);
    if (st.alpha < SEEN_ALPHA) return;
    const at = P(st.x, st.y);
    const body = () => {
      const o = bodyPoints(ch, p, st, t, i);
      return [...o.front, ...o.rear.slice().reverse()].map((q) => P(q[0], q[1]));
    };
    const a = P(st.x - 100, st.y), b = P(st.x + 100, st.y), ppm = Math.hypot(b[0] - a[0], b[1] - a[1]) / 200;
    const v = { P, ppm, phone }, o = p.kind === 'ribbon' ? outlineOf(p, ribbonAt(f, p, t), v) : lookOutline(p, st, v);
    if (o) {
      out.push([...o.front, ...o.rear.slice().reverse()].map((q) => P(q[0], q[1])));
      return;
    }
    if (!isKit(p.kind) || p.kind === 'obstacles') {
      out.push(body());
      return;
    }
    const sz = kitSize(p.kind, st.len, st.depth, ppm, phone, p.art);
    if (p.kind === 'company') {
      if ((p.margin ?? 0) > 0) out.push(spanRing(P, st.x, st.y, st.face, blockHalf(st.len, ppm, phone), blockDepthPx(st.depth, ppm, phone)));
      else out.push(sz.mark ? markRing({ P, ppm }, st, at, sz.px, KIT_MARK_DEPTH_PX[phone ? 1 : 0]) : body());
      return;
    }
    // A picture turns with its piece, so its box is as wide as it is long.
    const h = sz.px / 2;
    out.push([[at[0] - h, at[1] - h], [at[0] + h, at[1] - h], [at[0] + h, at[1] + h], [at[0] - h, at[1] + h]]);
  });
  return out;
}

/** coveredArea returns the area in px² of a polygon that lies inside a box. */
export function coveredArea(poly: Pt[], [x0, y0, x1, y1]: Box): number {
  let pts = poly;
  // Each side of the box cuts the polygon in turn: the axis it bounds, where, and which way is in.
  for (const [axis, at, dir] of [[0, x0, 1], [0, x1, -1], [1, y0, 1], [1, y1, -1]] as const) {
    const out: Pt[] = [], depth = (p: Pt) => (p[axis] - at) * dir;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length], da = depth(a), db = depth(b);
      if ((da >= 0) !== (db >= 0)) {
        const u = da / (da - db);
        out.push([lerp(a[0], b[0], u), lerp(a[1], b[1], u)]);
      }
      if (db >= 0) out.push(b);
    }
    pts = out;
    if (!pts.length) return 0;
  }
  let sum = 0;
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length];
    sum += a[0] * b[1] - b[0] * a[1];
  });
  return Math.abs(sum) / 2;
}

/** cardShift returns how far down, in px, to move the card's box from its usual place so it touches
 * no unit in any of the frames given, each a list of outlines. It tries the nearest heights first,
 * up before down, with the box's top no higher than top and its foot no lower than foot. When no
 * height is clear it returns the one that covers the least at its worst frame. */
export function cardShift(box: Box, top: number, foot: number, frames: Pt[][][]): number {
  const wide: Box = [box[0] - BODY_CLEAR_PX[0], 0, box[2] + BODY_CLEAR_PX[0], 0];
  // Only a unit that reaches the card's width can ever lie under it.
  const near = frames.map((rings) => rings.filter((r) => r.some((p) => p[0] > wide[0]) && r.some((p) => p[0] < wide[2])))
    .filter((rings) => rings.length > 0);
  const worst = (dy: number, pad: number) => {
    const b: Box = [box[0] - pad, box[1] + dy - pad, box[2] + pad, box[3] + dy + pad];
    return near.reduce((m, rings) => Math.max(m, rings.reduce((s, r) => s + coveredArea(r, b), 0)), 0);
  };
  const up = Math.max(0, box[1] - top), down = Math.max(0, foot - box[3]);
  const tries = [0];
  for (let k = STEP_PX; k <= Math.max(up, down); k += STEP_PX) {
    if (k <= up) tries.push(-k);
    if (k <= down) tries.push(k);
  }
  for (const pad of BODY_CLEAR_PX) for (const dy of tries) if (worst(dy, pad) === 0) return dy;
  let best = 0, least = Infinity;
  for (const dy of tries) {
    const area = worst(dy, 0);
    if (area < least) {
      least = area;
      best = dy;
    }
  }
  return best;
}

/** cardFrames returns the outlines of a chapter's units at each view its title card shows over.
 * viewAt gives the camera at a time. */
export function cardFrames(ch: Chapter, f: Frame, viewAt: (t: number) => Rig, W: number, H: number, phone: boolean): Pt[][][] {
  const end = cardEnd(ch), out: Pt[][][] = [];
  for (let t = 0; t < end + SAMPLE_MS; t += SAMPLE_MS) {
    const at = Math.min(t, end);
    out.push(unitRings(ch, f, at, flatProject(viewAt(at), W, H), phone));
  }
  return out;
}
