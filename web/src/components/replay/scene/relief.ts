// The hillshade's height tiles, evened after the map reads them, so no tile edge shows as a line across
// the ground. The map reads the slope at a tile's edge from the tile beside it. Three things there draw a
// line. Far tiles come at a lower zoom than near ones, and a neighbor at another zoom gives the edge
// nothing, which halves its slope. The map draws each zoom under 15 with more relief than the next, so
// two zooms meet in a step. The shared tiles leave a gap of about half a cell between neighbors, which
// steepens the slope over it. Here every tile in view has one zoom, every zoom has one relief, and each edge
// is filled from both sides with the gap taken out. The change is pure, so the checks run it on bare
// heights.

import { clamp } from './engine.ts';

/** Heights is the part of the map library's height tile this reads: dim cells a side, inside a border one
 * cell wide, as Terrarium bytes, and the factors that turn them into meters. Present in MapLibre 5.24. */
export interface Heights {
  dim: number;
  stride: number;
  data: Uint32Array;
  redFactor: number;
  greenFactor: number;
  blueFactor: number;
  baseShift: number;
  backfillBorder: (...from: never[]) => void;
}

/** ReliefTile is the part of the map library's tile this reads. */
export interface ReliefTile {
  tileID: { overscaledZ: number; canonical: { z: number; x: number; y: number } };
  dem?: Heights | null;
  neighboringTiles?: Record<string, unknown>;
  needsHillshadePrepare?: boolean;
}

/** RELIEF_LEVEL is the tile zoom whose relief every evened tile takes, the farthest a scene opens at. */
const RELIEF_LEVEL = 10;

/** VIEW_PX is the size of view, in square pixels, whose evened tiles come at the zoom its middle asks for.
 * A smaller view reads them finer and a larger one coarser, by up to ZOOM_LEAN levels, since a tilted view
 * at one zoom holds more tiles than the map's own mix. */
const VIEW_PX = 900_000;
const ZOOM_LEAN: [number, number] = [-0.5, 0.25];

/** evenZoom returns the zoom evened tiles are read at, near and far alike, from the one the middle of the
 * view asks for and the view's size. The map rounds it. */
export function evenZoom(middle: number, width: number, height: number): number {
  return middle + clamp(Math.log2(VIEW_PX / Math.max(1, width * height)) / 2, ...ZOOM_LEAN);
}

/** ownRelief returns how much taller the map draws the relief of a tile zoom than it stands. It is the
 * map library's own rule. */
export function ownRelief(z: number): number {
  return z < 15 ? 2 ** (0.3 * (15 - z)) : 1;
}

/** evenRelief returns the share of an evened tile's relief that a map zoom shows, which leaves the ground
 * the relief the map's own rule gives tiles of that zoom. A tile 256 px wide is one zoom past the map's. */
export function evenRelief(zoom: number): number {
  return Math.min(1, ownRelief(zoom + 1) / ownRelief(RELIEF_LEVEL));
}

/** Cells reads and writes a height tile's cells in 256ths of a meter, by their place in its bytes. */
interface Cells {
  get: (i: number) => number;
  set: (i: number, v: number) => void;
}

/** cellsOf opens a height tile's cells. */
function cellsOf(h: Pick<Heights, 'data'>): Cells {
  const px = new Uint8Array(h.data.buffer, h.data.byteOffset, h.data.byteLength);
  return {
    get: (i) => px[i * 4] * 65536 + px[i * 4 + 1] * 256 + px[i * 4 + 2],
    set: (i, to) => {
      const v = Math.max(0, Math.min(0xffffff, Math.round(to)));
      px[i * 4] = v >> 16;
      px[i * 4 + 1] = (v >> 8) & 255;
      px[i * 4 + 2] = v & 255;
      px[i * 4 + 3] = 255;
    },
  };
}

/** Side is one side of a tile as steps east and south, one of them zero. */
type Side = [number, number];

const SIDES: Side[] = [[-1, 0], [1, 0], [0, -1], [0, 1]];

/** sideOf returns the first cell of a tile's border on a side, the step along it, and the step in. */
function sideOf(h: Pick<Heights, 'dim' | 'stride'>, [dx, dy]: Side): { at: number; along: number; inward: number } {
  const { dim, stride } = h, last = dim + 1;
  return dx ? { at: stride + (dx < 0 ? 0 : last), along: stride, inward: -dx } : { at: 1 + (dy < 0 ? 0 : last * stride), along: 1, inward: -dy * stride };
}

/** carryCorners runs a tile's side borders on into its four corners. */
function carryCorners(h: Heights, c: Cells): void {
  const { stride } = h, end = h.dim + 1;
  for (const [x, step] of [[0, 1], [end, 1], [0, -1], [end, -1]]) {
    const at = (step > 0 ? 0 : end * stride) + x, along = step * stride;
    c.set(at, 2 * c.get(at + along) - c.get(at + 2 * along));
  }
}

/** carryEdges fills a height tile's border from the tile alone, each side's own slope run on past it. */
export function carryEdges(h: Heights): void {
  const c = cellsOf(h);
  for (const side of SIDES) {
    const { at, along, inward } = sideOf(h, side);
    for (let k = 0, i = at; k < h.dim; k++, i += along) c.set(i, 2 * c.get(i + inward) - c.get(i + 2 * inward));
  }
  carryCorners(h, c);
}

/** joinEdges fills the borders two tiles share, b lying off a on side. Where the step between them is
 * longer than the steps on either hand, the ground between was left out, and it is cut to their length. */
export function joinEdges(a: Heights, b: Heights, side: Side): void {
  if (a.dim !== b.dim) return;
  const ca = cellsOf(a), cb = cellsOf(b), sa = sideOf(a, side), sb = sideOf(b, [-side[0], -side[1]]);
  let over = 0, beside = 0;
  for (let k = 0, i = sa.at, j = sb.at; k < a.dim; k++, i += sa.along, j += sb.along) {
    const ea = ca.get(i + sa.inward), eb = cb.get(j + sb.inward);
    over += Math.abs(eb - ea);
    beside += (Math.abs(ea - ca.get(i + 2 * sa.inward)) + Math.abs(eb - cb.get(j + 2 * sb.inward))) / 2;
  }
  const share = over ? Math.max(0.5, Math.min(1, beside / over)) : 1;
  for (let k = 0, i = sa.at, j = sb.at; k < a.dim; k++, i += sa.along, j += sb.along) {
    const ea = ca.get(i + sa.inward), eb = cb.get(j + sb.inward);
    ca.set(i, ea + share * (eb - ea));
    cb.set(j, eb + share * (ea - eb));
  }
  carryCorners(a, ca);
  carryCorners(b, cb);
}

/** evened holds the height tiles already done, since the map can name one tile's arrival twice. */
const evened = new WeakSet<Heights>();

/** evenTile evens a height tile that has just arrived, and joins it to the evened tiles beside it, which
 * beside finds by key. It returns the ones it joined, whose own edges changed. The map's own filling of its
 * border is turned off. With level, its relief is the one every evened tile takes. */
export function evenTile(tile: ReliefTile, level: boolean, beside: (key: string) => ReliefTile | undefined): ReliefTile[] {
  const h = tile.dem, { overscaledZ, canonical: { z, x, y } } = tile.tileID;
  if (!h || evened.has(h)) return [];
  const joined: ReliefTile[] = [];
  evened.add(h);
  h.backfillBorder = () => {};
  carryEdges(h);
  for (const key of Object.keys(tile.neighboringTiles ?? {})) {
    const next = beside(key), other = next?.dem;
    if (!next || !other || !evened.has(other)) continue;
    const wide = 2 ** z, dx = ((next.tileID.canonical.x - x + wide + 1) % wide) - 1, dy = next.tileID.canonical.y - y;
    if (Math.abs(dx) + Math.abs(dy) !== 1) continue;
    joinEdges(h, other, [dx, dy]);
    next.needsHillshadePrepare = true;
    joined.push(next);
  }
  if (level) {
    const k = ownRelief(RELIEF_LEVEL) / ownRelief(overscaledZ);
    h.redFactor *= k;
    h.greenFactor *= k;
    h.blueFactor *= k;
    h.baseShift *= k;
  }
  tile.needsHillshadePrepare = true;
  return joined;
}
