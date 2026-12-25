// The held line on the overlay: the position a side holds, a line in the side color on a dark
// casing. It forms along its length, holds, bends with the pressed stretch taking the seam,
// breaks to a gap with frayed ends, and may fade out whole with its name, or a part at a time. In a close shot it
// thins and lightens a little, and the bars carry the frame. A gap's frayed ends keep full
// strength at every shot. Its own side's bars replace it over their own length. Drawn first,
// under everything.

import { cutLine, inView } from './behind';
import type { Drawer, LabelLayer } from './draw';
import { windowAlpha } from './engine';
import type { Frame, PieceAt } from './engine';
import { FRAY_INK, heldAt, heldFade, heldInk, isHeld } from './held';
import type { HeldInk } from './held';
import { isKit } from './kit';
import type { Chapter, Fixture } from './types';

type Pt = [number, number];

/** CASING is the held line's dark casing. */
const CASING = 'rgba(10,14,26,0.85)';
/** FRAY_PX is how far short of a gap's edge the solid line stops, in px at every shot, the
 * stretch its strands fray across, and SPLAY_PX how far the outer strands spread. */
const FRAY_PX = 18;
const SPLAY_PX = 3;
/** STRANDS are a fray's strands, each as its side of the line and its reach toward the edge. */
const STRANDS: [number, number][] = [[-1, 0.62], [0, 1], [1, 0.8]];
/** SEAM_PX is the width of a bend's seam, as wide as a fighting front's. */
const SEAM_PX = 2.2;
/** BAR_ALPHA is the least strength at which a bar replaces the line under it. */
const BAR_ALPHA = 0.3;
/** NORMAL_M is how far either side of a line's middle its direction is read, in meters. */
const NORMAL_M = 20;
/** NAME_GAP_PX is the clear ground between a held line and its name, NAME_STEPS_PX the further steps
 * out a name takes to clear a bar lying on the line, and NAME_SHARES the places along the line it
 * tries, the middle first. */
const NAME_GAP_PX = 5;
const NAME_STEPS_PX = [0, 12, 24];
const NAME_SHARES = [0.5, 0.3, 0.7, 0.4, 0.6];
/** LINE_NAME_RANK sets a held line's name under the place names, which have fewer spots clear of the
 * lines than a line has places along it. */
const LINE_NAME_RANK = 0.9;

/** stroke strokes an open line of frame points. */
function stroke(d: Drawer, pts: Pt[], color: string, w: number): void {
  const g = d.g;
  g.strokeStyle = color; g.lineWidth = w;
  d.poly(pts, false); g.stroke();
}

/** drawHeldLines draws the chapter's held lines at t, each side's lines and then its own bars cut
 * out of them, and queues each line's name on the ground. inkOf gives a side's color as r, g, b. */
export function drawHeldLines(d: Drawer, L: LabelLayer, ch: Chapter, t: number, f: Frame, states: Map<string, PieceAt>, inkOf: (side: string) => [number, number, number]): void {
  const lines = (ch.fixtures ?? []).filter(isHeld);
  if (!lines.length) return;
  const g = d.g, ink = heldInk(d.ppm), ppm = Math.max(d.ppm, 1e-9);
  const sides = [...new Set(lines.map((fx) => fx.side ?? ''))];
  const named: [Fixture, Pt[][]][] = [];
  for (const side of sides) {
    const rgb = inkOf(side).join(',');
    for (const fx of lines.filter((l) => (l.side ?? '') === side)) {
      const at = heldAt(f, fx, t, FRAY_PX / ppm), fade = heldFade(fx, t);
      g.save(); g.globalAlpha = ink.alpha * fade; g.lineJoin = 'round'; g.lineCap = 'round';
      for (const [color, w] of [[CASING, ink.casing], [`rgb(${rgb})`, ink.line]] as const) at.stretches.forEach((s, i) => {
        g.globalAlpha = ink.alpha * fade * at.alphas[i];
        stroke(d, s, color, w);
      });
      g.restore();
      drawFrays(d, at.ends, rgb, { ...FRAY_INK, alpha: FRAY_INK.alpha * fade });
      // The pressed stretch of a bend takes the seam on the face the press came from. It flickers
      // while the line moves and dies out after.
      for (const s of at.seams) {
        const off = ink.casing / 2 + SEAM_PX / 2;
        const beside = (p: Pt): Pt => {
          const a = d.P(p[0], p[1]), b = d.P(p[0] + s.toward[0], p[1] + s.toward[1]), n = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
          return [a[0] + ((b[0] - a[0]) / n) * off, a[1] + ((b[1] - a[1]) / n) * off];
        };
        g.save(); g.lineJoin = 'round'; g.lineCap = 'round'; g.lineWidth = SEAM_PX;
        g.strokeStyle = `rgba(255,232,170,${s.a * fade * (0.55 + 0.3 * Math.sin(t / 60))})`;
        d.trace(cutLine(s.line, beside, d.H)); g.stroke();
        g.restore();
      }
      named.push([fx, at.stretches]);
    }
    // A bar of the line's own side replaces it over its own length.
    g.save(); g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000';
    for (const p of ch.pieces) {
      const st = states.get(p.id);
      if (p.side !== side || isKit(p.kind) || !st || st.alpha <= BAR_ALPHA || st.broken || st.surrendered) continue;
      const a = (st.face * Math.PI) / 180, fx0 = Math.cos(a) * st.depth / 2, fy0 = Math.sin(a) * st.depth / 2;
      const lx = -Math.sin(a) * st.len / 2, ly = Math.cos(a) * st.len / 2;
      d.poly([[st.x - lx - fx0, st.y - ly - fy0], [st.x + lx - fx0, st.y + ly - fy0], [st.x + lx + fx0, st.y + ly + fy0], [st.x - lx + fx0, st.y - ly + fy0]]);
      g.fill();
    }
    g.restore();
  }
  // Each line's name lies beside its longest stretch, clear of the line by its own size, so a line
  // running up the screen never strikes through its name.
  const shown = named.map(([fx, stretches]) => (heldFade(fx, t) > 0 ? stretches.flatMap((s) => d.cut(s)) : []));
  for (const [i, [fx, stretches]] of named.entries()) {
    const la = windowAlpha(fx.labels, t, 1, ch.endMs) * heldFade(fx, t);
    const longest = stretches.reduce<Pt[] | null>((m, s) => (!m || length(s) > length(m) ? s : m), null);
    if (!fx.label || la <= 0 || !longest || (fx.wideLabel && d.phone)) continue;
    const style = { serif: true, caps: true, size: 10.5 }, [x, y] = spotOn(d, longest, 0.5);
    L.ground = true;
    L.add(d, fx.label, x, y, { ...style, alpha: la * ink.alpha, avoid: true, names: { own: shown[i], rest: shown.filter((_, k) => k !== i).flat(), foes: shown.filter((_, k) => (named[k][0].side ?? '') !== (fx.side ?? '')).flat() }, spots: nameSpots(d, longest, d.labelBox(fx.label, 0, 0, style), ink.casing / 2 + NAME_GAP_PX) }, LINE_NAME_RANK);
    L.ground = false;
  }
}

/** drawFrays draws each open gap's ends in ink as strands that unravel from where the solid line
 * stops toward the gap's edge: side by side, of uneven lengths, spreading as the gap opens, so the
 * end reads as torn and not as a point. */
function drawFrays(d: Drawer, ends: ReturnType<typeof heldAt>['ends'], rgb: string, ink: Readonly<HeldInk>): void {
  const g = d.g, k = ink.line / FRAY_INK.line;
  for (const e of ends) {
    const b = d.P(e.base[0], e.base[1]), z = d.P(e.edge[0], e.edge[1]), ahead = d.P(e.edge[0] + e.into[0], e.edge[1] + e.into[1]);
    if (![b, z, ahead].every((p) => inView(p, d.H))) continue;
    const ux = ahead[0] - z[0], uy = ahead[1] - z[1], n = Math.hypot(ux, uy) || 1, nx = -uy / n, ny = ux / n;
    g.save(); g.globalAlpha = ink.alpha * e.alpha; g.lineCap = 'round';
    for (const [w, color] of [[ink.casing * 0.45, CASING], [ink.line * 0.5, `rgb(${rgb})`]] as const) {
      g.strokeStyle = color; g.lineWidth = w;
      for (const [side, reach] of STRANDS) {
        const s0 = side * ink.line * 0.35, s1 = side * (ink.line * 0.35 + SPLAY_PX * k * e.open);
        g.beginPath();
        g.moveTo(b[0] + nx * s0, b[1] + ny * s0);
        g.lineTo(b[0] + (z[0] - b[0]) * reach + nx * s1, b[1] + (z[1] - b[1]) * reach + ny * s1);
        g.stroke();
      }
    }
    g.restore();
  }
}

/** length returns a stretch's length in frame meters. */
function length(s: Pt[]): number {
  let l = 0;
  for (let i = 1; i < s.length; i++) l += Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]);
  return l;
}

/** nameSpots returns the shifts from the line's middle at which its name, whose box about its own
 * point is box, stands clear of the line by gap: either side, stepping out, then along the line, then
 * past its two ends, under the lower one before over the upper, and last off to the sides of those. */
function nameSpots(d: Drawer, line: Pt[], box: readonly number[], gap: number): [number, number, number][] {
  const [x0, y0] = spotOn(d, line, 0.5), hw = (box[2] - box[0]) / 2, hh = (box[3] - box[1]) / 2, mid = (box[1] + box[3]) / 2;
  const ends = [spotOn(d, line, 0), spotOn(d, line, 1)].sort((a, b) => b[1] - a[1]);
  return [...NAME_SHARES.flatMap((share) => {
    const [x, y, nx, ny] = spotOn(d, line, share), clear = gap + Math.abs(nx) * hw + Math.abs(ny) * hh;
    return NAME_STEPS_PX.flatMap((step) => [1, -1].map((side): [number, number, number] =>
      [x - x0 + side * nx * (clear + step), y - y0 + side * ny * (clear + step) - mid, 0]));
  }), ...ends.map(([x, y], i): [number, number, number] => [x - x0, y - y0 + (i ? -1 : 1) * (gap + hh) - mid, 0]),
  ...ends.flatMap(([x, y], i) => [-1, 1].map((side): [number, number, number] => [x - x0 + side * gap, y - y0 + (i ? -1 : 1) * (gap + hh) - mid, side]))];
}

/** spotOn returns the screen point a share of the way along a line and the line's normal there. */
function spotOn(d: Drawer, s: Pt[], share: number): [number, number, number, number] {
  const want = length(s) * share;
  let run = 0;
  for (let i = 1; i < s.length; i++) {
    const l = Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]);
    if (run + l >= want || i === s.length - 1) {
      const u = l > 0 ? (want - run) / l : 0, x = s[i - 1][0] + (s[i][0] - s[i - 1][0]) * u, y = s[i - 1][1] + (s[i][1] - s[i - 1][1]) * u;
      const ux = l > 0 ? (s[i][0] - s[i - 1][0]) / l : 0, uy = l > 0 ? (s[i][1] - s[i - 1][1]) / l : 0;
      const a = d.P(x - ux * NORMAL_M, y - uy * NORMAL_M), b = d.P(x + ux * NORMAL_M, y + uy * NORMAL_M), [px, py] = d.P(x, y);
      const dx = b[0] - a[0], dy = b[1] - a[1], n = Math.hypot(dx, dy) || 1;
      return [px, py, -dy / n, dx / n];
    }
    run += l;
  }
  const [px, py] = d.P(s[0][0], s[0][1]);
  return [px, py, 0, 0];
}
