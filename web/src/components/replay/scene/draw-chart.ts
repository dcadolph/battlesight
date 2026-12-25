// Draws the size chart over the dimmed map: each body as it draws on the ground, all facing up the
// screen, with its name over it. chart.ts holds where each stands. Nothing here depends on an earlier frame.

import { bodyAlpha, chartAt, dimAt, LIT_FOR_MS } from './chart';
import type { Placed } from './chart';
import type { Drawer } from './draw';
import { noPaint } from './draw-kit';
import { drawRibbon, type RibbonInk } from './draw-ribbon';
import { drawTroops } from './draw-troops';
import { litAt, pieceAt, toLatLon, toXY } from './engine';
import { lookOutline } from './looks';
import { outlineOf, RIBBON_POINTS, ribbonAt } from './ribbon';
import type { Chapter, Piece } from './types';

/** DIM is how dark the map goes under the chart. */
const DIM = 0.74;
/** UP is the way every body of the chart faces, up the screen. */
const UP = 90;

/** ChartName is a name of the chart as drawn, with its box. */
export interface ChartName {
  text: string;
  id: string;
  box: [number, number, number, number];
}

/** pieceOf returns a body of the chart as a piece whose middle stands at the frame's own point. */
function pieceOf(d: Drawer, { body: b }: Placed, len: number): Piece {
  const [lat, lon] = toLatLon(d.f, 0, 0), along = Array.from({ length: RIBBON_POINTS }, (_, i) => (i / (RIBBON_POINTS - 1) - 0.5) * len);
  const key = { t: 0, lat, lon, face: UP, len, depth: b.deep };
  if (b.kind === 'horse') return { id: b.name, name: b.name, side: b.side, kind: 'horse', sized: 'class', look: 'troops', keys: [key] };
  return { id: b.name, name: b.name, side: b.side, kind: 'ribbon', sized: 'class', grain: 'files', keys: [{ ...key, front: along.map((x): [number, number] => [x, b.deep / 2]), depths: along.map(() => b.deep) }] };
}

/** drawChart draws a chapter's size chart at scene time t and returns the names it shows. inkOf gives a
 * side's colors. */
export function drawChart(d: Drawer, ch: Chapter, t: number, inkOf: (side: string) => RibbonInk): ChartName[] {
  const c = ch.chart, dim = c ? dimAt(c, t) : 0;
  if (!c || dim <= 0 || noPaint.has(d.g)) return [];
  const g = d.g, nameW = (s: string) => { const b = d.labelBox(s, 0, 0, {}); return b[2] - b[0]; };
  g.save(); g.fillStyle = `rgba(10,14,26,${DIM * dim})`; g.fillRect(0, 0, d.W, d.H); g.restore();
  const { scale, bodies } = chartAt(c, d.W, d.H, d.phone, nameW), out: ChartName[] = [];
  bodies.forEach((q, seed) => {
    const alpha = bodyAlpha(c, q.body, t);
    if (alpha <= 0.01) return;
    const on = d.onto((lon, lat) => { const [x, y] = toXY(d.f, [lat, lon]); return [q.x + q.w / 2 + x * scale, q.y + q.h / 2 - y * scale]; }, scale);
    const p = pieceOf(d, q, q.w / scale), look = { ink: inkOf(q.body.side), alpha, seed };
    if (p.kind === 'ribbon') {
      const at = ribbonAt(d.f, p, t), body = outlineOf(p, at, on);
      drawRibbon(on, p, at, body, look, t);
      on.light(body, alpha * litAt([[q.body.at, q.body.at + LIT_FOR_MS]], t, ch.endMs));
    } else {
      const body = lookOutline(p, pieceAt(d.f, ch, p, t), on)!;
      drawTroops(on, p, body, look, t);
      on.light(body, alpha * litAt([[q.body.at, q.body.at + LIT_FOR_MS]], t, ch.endMs));
    }
    const x = q.nameX + nameW(q.body.name) / 2;
    d.drawLabel(q.body.name, x, q.nameY, { alpha });
    if (alpha > 0.16) out.push({ text: q.body.name, id: `chart-${q.body.side}-${q.body.kind}`, box: d.labelBox(q.body.name, x, q.nameY, {}) });
  });
  return out;
}
