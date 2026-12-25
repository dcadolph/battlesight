// The size chart: bodies of two armies set side by side over the dimmed map, foot above and horse
// below, every one at the same ground a person, so the eye compares them. This holds where each stands
// on the screen, a pure function of the chart and the stage. draw-chart.ts draws it.

import { clamp, io, seg } from './engine.ts';
import type { SizeBody, SizeChart } from './types';

/** DIM_MS is how long the map takes to dim, and to come back. BODY_MS is how long a body takes to come in. */
export const DIM_MS = 700;
const BODY_MS = 450;
/** LIT_FOR_MS is how long a body's edge draws bright once it is in, as the words speak of it. */
export const LIT_FOR_MS = 2600;

/** dimAt returns how far the chart is up at scene time t, 0 to 1. */
export function dimAt(c: Pick<SizeChart, 'from' | 'to'>, t: number): number {
  return io(seg(t, c.from, c.from + DIM_MS)) * (1 - io(seg(t, c.to, c.to + DIM_MS)));
}

/** bodyAlpha returns how strongly one body of the chart shows at t. It goes with the chart. */
export function bodyAlpha(c: Pick<SizeChart, 'from' | 'to'>, b: Pick<SizeBody, 'at'>, t: number): number {
  return io(seg(t, b.at, b.at + BODY_MS)) * (1 - io(seg(t, c.to, c.to + DIM_MS)));
}

/** wideOf returns how wide a body stands in meters, which its people, its depth and the ground a person
 * takes give. */
export function wideOf(c: Pick<SizeChart, 'personM2'>, b: Pick<SizeBody, 'people' | 'deep'>): number {
  return (b.people * c.personM2) / b.deep;
}

/** Room is what the chart keeps on the screen, in px: the least room at each side, the room between the
 * two armies, between a name and its body, between the rows, and how tall a name is. */
interface Room { side: number; between: number; name: number; row: number; tall: number }
const DESK: Room = { side: 56, between: 56, name: 7, row: 34, tall: 21 };
const PHONE: Room = { side: 14, between: 16, name: 6, row: 26, tall: 20 };
/** MOST_PX is the widest the two armies draw together, and SIDE_SHARE the share of a wide stage left open
 * at each side. */
const MOST_PX = 1100;
const SIDE_SHARE = 0.08;
/** MIDDLE is how far down the stage the chart's middle stands, clear of the caption under it. */
const MIDDLE = 0.44;

/** Placed is a body of the chart on the screen: its left and top edge and its size in px, and its name's
 * left edge and middle. */
export interface Placed {
  body: SizeBody;
  x: number;
  y: number;
  w: number;
  h: number;
  nameX: number;
  nameY: number;
}

/** chartAt places a chart on a stage W by H px and returns its scale in px a meter. The first side named
 * stands on the left. nameW gives how wide a name draws. Every edge of a column stands on one line, and
 * a name too wide for its column gives way to the stage's edge. */
export function chartAt(c: SizeChart, W: number, H: number, phone: boolean, nameW: (name: string) => number): { scale: number; bodies: Placed[] } {
  const r = phone ? PHONE : DESK, side = phone ? r.side : Math.max(r.side, W * SIDE_SHARE), room = Math.min(W - 2 * side, MOST_PX);
  const sides = [...new Set(c.bodies.map((b) => b.side))], rows = (['foot', 'horse'] as const).map((k) => c.bodies.filter((b) => b.kind === k)).filter((l) => l.length);
  const widest = sides.map((s) => Math.max(...c.bodies.filter((b) => b.side === s).map((b) => wideOf(c, b))));
  const names = Math.max(...c.bodies.filter((b) => b.side === sides[sides.length - 1]).map((b) => nameW(b.name)));
  const all = widest.reduce((a, b) => a + b, 0), last = widest[widest.length - 1], gaps = r.between * (sides.length - 1);
  // The last column holds its bodies and its names, whichever is wider.
  const scale = Math.max(1e-3, Math.min((room - gaps) / all, all > last ? (room - gaps - names) / (all - last) : Infinity));
  const wide = Math.max(all * scale, (all - last) * scale + names) + gaps, left = (W - wide) / 2;
  const starts = sides.map((_, i) => left + widest.slice(0, i).reduce((a, b) => a + b * scale + r.between, 0));
  const tall = rows.map((l) => Math.max(...l.map((b) => b.deep)) * scale), high = tall.reduce((a, h) => a + h + r.tall + r.name, 0) + r.row * (rows.length - 1);
  let y = H * MIDDLE - high / 2;
  const bodies = rows.flatMap((l, i) => {
    const top = y + r.tall + r.name, nameY = y + r.tall / 2;
    y = top + tall[i] + r.row;
    return l.map((body): Placed => {
      const x = starts[sides.indexOf(body.side)];
      return { body, x, y: top, w: wideOf(c, body) * scale, h: body.deep * scale, nameX: clamp(x, 0, Math.max(0, W - r.side - nameW(body.name))), nameY };
    });
  });
  return { scale, bodies };
}
