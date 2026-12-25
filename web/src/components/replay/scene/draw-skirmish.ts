// Draws light troops: a loose row of dots in their side's color with a light edge, on a soft tint, and up
// close the short pale streaks of what they throw. skirmish.ts holds where each is. Nothing here depends on
// an earlier frame.

import { inView } from './behind';
import type { Outline } from './body';
import type { Drawer } from './draw';
import { noPaint } from './draw-kit';
import type { RibbonLook } from './draw-ribbon';
import { drawPatch, spotOf } from './draw-riders';
import { clamp, io, lerp, seg } from './engine';
import { SLICES, stirAt } from './ribbon';
import { DOTS, dotsAt } from './skirmish';
import type { Piece } from './types';

type Pt = [number, number];

/** DOT_PX is a dot's radius, on a desk and on a phone, RIM_PX how wide its light edge is, and NEAR_GROW how
 * much larger it is up close. */
const DOT_PX: Pt = [2.7, 2.2];
const RIM_PX: Pt = [1, 0.85];
const NEAR_GROW = 1.25;
/** TINT_ALPHA is how strongly the tint under the row covers the ground, and TINT_PX how far it reaches past
 * the row. */
const TINT_ALPHA = 0.2;
const TINT_PX = 6;
/** NEAR_PPM is where, in pixels per meter, the people between the first ones and what they all throw start
 * to show and where they show whole, on a desk and on a phone. */
const NEAR_PPM: Pt[] = [[0.58, 0.8], [0.4, 0.6]];
/** STREAK_PX is how long a streak is, on a desk and on a phone, STREAK_WIDE_PX how wide, STREAK its color,
 * and STREAK_ALPHA how strong. It takes no more than STREAK_SHARE of the way it flies. */
const STREAK_PX: Pt = [25, 19];
const STREAK_WIDE_PX: Pt = [1.5, 1.2];
const STREAK = '244,238,218';
const STREAK_ALPHA = 0.85;
const STREAK_SHARE = 0.55;
/** GLOW_POINTS is how many points a lit dot's edge has. */
const GLOW_POINTS = 10;

/** drawSkirmishers draws one row of light troops at scene time t, with room meters to the enemy ahead where
 * one is near enough to throw at. The dots' edges are lit by lit, 0 to 1. The caller notes its outline for
 * the labels first. */
export function drawSkirmishers(d: Drawer, p: Piece, body: Outline, look: RibbonLook, t: number, lit: number, room: number | undefined): void {
  if (noPaint.has(d.g)) return;
  const g = d.g, { ink } = look, desk = d.phone ? 1 : 0, at = spotOf(d, body), px = (a: Pt, b: Pt) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [r, l, b] = [body.front[0], body.front[SLICES], body.rear[0]], len = px(r, l), deep = px(r, b), corners = [at(0, 0), at(1, 0), at(0, 1), at(1, 1)];
  if (!corners.every((q) => inView(q, d.H))) return;
  const near = io(seg(d.ppm, ...NEAR_PPM[desk])), stir = stirAt(p, t), spot = (along: number, ahead: number) => at(0.5 + along / len, 0.5 - ahead / deep);
  const dots = dotsAt(DOTS[desk], look.seed, t, { len, deep, ppm: d.ppm }, stir), radius = DOT_PX[desk] * lerp(1, NEAR_GROW, near);
  g.save();
  drawPatch(d, at, px(corners[0], corners[1]), px(corners[0], corners[2]), ink.second, look.alpha * TINT_ALPHA, TINT_PX);
  const seen = dots.filter((q) => !q.late || near > 0.02).map((q) => ({ at: spot(q.along, q.ahead), late: q.late })).sort((a, c) => a.at[1] - c.at[1]);
  g.fillStyle = `rgb(${ink.fill.join(',')})`; g.strokeStyle = `rgb(${ink.light.join(',')})`; g.lineWidth = RIM_PX[desk];
  for (const q of seen) {
    g.globalAlpha = look.alpha * (q.late ? near : 1);
    g.beginPath(); g.arc(q.at[0], q.at[1], radius, 0, 7); g.fill(); g.stroke();
  }
  if (room !== undefined && near > 0.02 && stir > 0.02) {
    g.strokeStyle = `rgb(${STREAK})`; g.lineWidth = STREAK_WIDE_PX[desk]; g.lineCap = 'round';
    const from = deep / 2, long = Math.min(STREAK_PX[desk] / (room * d.ppm), STREAK_SHARE);
    for (const q of dots) {
      if (q.throws < 0) continue;
      // It leaves the front, crosses the ground between the two rows, and is gone at the other.
      const go = (u: number): Pt => { const a = room * u; return spot(q.from[0] + q.slant * a, Math.max(from, q.from[1]) + a); };
      const head = q.throws * (1 + long), fade = Math.min(1, 4 * q.throws, 4 * (1 - q.throws));
      g.globalAlpha = look.alpha * near * stir * STREAK_ALPHA * fade;
      d.trace([[go(clamp(head - long)), go(clamp(head))]]); g.stroke();
    }
  }
  g.restore();
  if (lit > 0.01) d.glow(seen.filter((q) => !q.late).map((q) => Array.from({ length: GLOW_POINTS }, (_, k): Pt => { const a = (2 * Math.PI * k) / GLOW_POINTS; return [q.at[0] + Math.cos(a) * radius, q.at[1] + Math.sin(a) * radius]; })), look.alpha * lit);
}
