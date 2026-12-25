// The stage's height tiles, mended before the map reads them. A public Terrarium tile can carry a
// corrupt patch whose heights flip between the format's lowest and highest values, which the map
// draws as a checkered square. A height outside the ground's own range counts as missing, and a
// missing height takes the mean of the good heights beside it, spreading in from the patch's edge.
// A patch that reaches sea level looks like ground to that rule, so the few such tiles load from the
// site's own mended copies. The mending is pure, so the checks run it on bare pixels.
//
// A battle with its own height tiles holds only the ones near its field, and lists them. A tile it does
// not hold is turned down here with no request, and the map keeps drawing the wider tile over it.

import type maplibregl from 'maplibre-gl';

import type { Crag, LatLon, SceneGround } from './types';

/** HEIGHT_SLACK_M is how far past the ground's low and high a height may lie and still count, in
 * meters. A ground's low and high are its tint's ramp, and real ground runs past them: Big Round
 * Top stands above the field's high, and a region's peaks above its ramp. The corrupt heights lie
 * tens of kilometers out. */
export const HEIGHT_SLACK_M = 1000;

/** MEND_PROTOCOL is the address scheme the stage's height tiles load through. */
export const MEND_PROTOCOL = 'mended';

/** MENDED_TILES are the shared height tiles with a corrupt patch that reaches sea level, a real
 * height the mender cannot tell from ground, and the ones a modern quarry shows on, filled in for a
 * ground of 1863. The site serves its own copy of each, cut by scripts/mend_heights.py. */
export const MENDED_TILES: ReadonlySet<string> = new Set([
  '11/576/776', '11/580/777', '11/584/776', '12/1153/1552', '12/1153/1553',
  '12/1161/1555', '12/1169/1553', '12/1170/1556', '12/1170/1557', '13/2306/3105',
  '13/2306/3106', '13/2307/3105', '13/2307/3106', '13/2322/3111', '13/2338/3107',
  '13/2339/3107', '13/2341/3113', '13/2341/3114', '14/4613/6211', '14/4613/6212',
  '14/4644/6223', '14/4677/6214', '14/4678/6214', '14/4682/6227', '14/4682/6228',
  '15/9227/12423', '15/9227/12424', '15/9289/12446', '15/9355/12428', '15/9355/12429',
  '15/9356/12428', '15/9356/12429', '15/9364/12455', '15/9364/12456',
]);

/** ownTile returns the path of the site's mended copy of a shared height tile, or null when the
 * shared tile is sound or the address is not a shared tile's. */
export function ownTile(url: string): string | null {
  const m = /\/elevation-tiles-prod\/terrarium\/(\d+\/\d+\/\d+)\.png$/.exec(url);
  return m && MENDED_TILES.has(m[1]) ? `/heights/${m[1]}.png` : null;
}

/** TileBoxes lists the tiles a battle's own folder holds, by zoom: the first and last column and row, as
 * west, north, east, south. */
export type TileBoxes = Record<string, [number, number, number, number]>;

/** ownFolder returns the folder a battle's own height tile lies in, or null when the address is not one of
 * a battle's own. */
export function ownFolder(url: string): string | null {
  const m = /^(.*\/scenes\/[^/]+\/.+)\/\d+\/\d+\/\d+\.png$/.exec(url);
  return m && m[1];
}

/** holds reports whether a folder with these boxes has a tile, given as its zoom, column, and row. */
export function holds(boxes: TileBoxes, [z, x, y]: [number, number, number]): boolean {
  const b = boxes[z];
  return !!b && x >= b[0] && y >= b[1] && x <= b[2] && y <= b[3];
}

/** heightRange returns the heights that count on a ground, lowest and highest, in meters. */
export function heightRange(g: Pick<SceneGround, 'low' | 'high'>): [number, number] {
  return [g.low - HEIGHT_SLACK_M, g.high + HEIGHT_SLACK_M];
}

/** mendedURL returns the address that loads a height tile template through the mender for a
 * ground. A ground with a far view's ramp counts the heights of both, or its far lowlands would read
 * as missing. */
export function mendedURL(url: string, g: Pick<SceneGround, 'low' | 'high' | 'wide'>): string {
  const low = Math.min(g.low, g.wide?.low ?? g.low), high = Math.max(g.high, g.wide?.high ?? g.high);
  return `${MEND_PROTOCOL}://${low}/${high}/${url}`;
}

/** M_PER_LAT is the meters in a degree of latitude, and perLon returns those in one of longitude. */
const M_PER_LAT = 111320;
const perLon = (lat: number) => M_PER_LAT * Math.cos((lat * Math.PI) / 180);

/** CRAG_PROTOCOL is the address scheme a crag's own height tiles load through. */
export const CRAG_PROTOCOL = 'crag';

/** SKIRT_REACH_M is how far past a crag's foot its cover runs out over the ground, least and most, in
 * meters. */
const SKIRT_REACH_M: [number, number] = [30, 150];

/** cragBox returns the box a crag's line fills, grown by a margin in meters, as west, south, east, north
 * in degrees. With no margin given it takes in the cover round the foot too. */
export function cragBox(c: Pick<Crag, 'line'>, margin = SKIRT_REACH_M[1]): [number, number, number, number] {
  const lat = c.line.map((p) => p[0]), lon = c.line.map((p) => p[1]), up = margin / M_PER_LAT, out = margin / perLon(lat[0]);
  return [Math.min(...lon) - out, Math.min(...lat) - up, Math.max(...lon) + out, Math.max(...lat) + up];
}

/** cragURL returns the address that loads a height tile template with a crag standing alone: mended
 * as the ground's tiles are, then flat everywhere past the crag. */
export function cragURL(url: string, g: Pick<SceneGround, 'low' | 'high' | 'wide'>, c: Crag): string {
  const points = (line: LatLon[]) => line.map((p) => p.join(',')).join(';');
  return `${CRAG_PROTOCOL}://${c.foot}/${points(c.line)}/${points(c.crest)}/${mendedURL(url, g)}`;
}

/** parseCragURL returns the crag's shape and the mended address under it, or null when the address is
 * not a crag's. */
export function parseCragURL(url: string): (CragShape & { url: string }) | null {
  const m = /^crag:\/\/(-?[\d.]+)\/([-\d.,;]+)\/([-\d.,;]+)\/(.+)$/.exec(url);
  if (!m) return null;
  const [line, crest] = [m[2], m[3]].map((l) => l.split(';').map((p) => p.split(',').map(Number) as LatLon));
  return { foot: Number(m[1]), line, crest, url: m[4] };
}

/** CragShape is what a crag's height tiles are cut from: the height of its foot, the line round it, and
 * its crest. */
export type CragShape = Pick<Crag, 'foot' | 'line' | 'crest'>;

/** tileAt returns the zoom, column, and row at the end of a height tile's address. */
function tileAt(url: string): [number, number, number] | null {
  const m = /\/(\d+)\/(\d+)\/(\d+)\.png$/.exec(url);
  return m && [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** SKIRT_M is the height a crag's cover climbs from bare ground to the foot, in meters. It is too low to
 * throw a shade. */
export const SKIRT_M = 1;

/** EASE_M is the rise over a crag's foot, in meters, within which its slope comes in from nothing, so
 * its shade runs into the ground round it with no edge. */
const EASE_M = 16;

/** UNEVEN_M is how far above the foot that slope may start, in meters, and UNEVEN_RUN_M the ground over
 * which the start and the cover's reach rise and fall. An even foot ends the shade in a straight line. */
const UNEVEN_M = 8;
const UNEVEN_RUN_M = 60;

/** RIDGE_M is how far the crest is sharpened for its shade, in meters, and RIDGE_REACH_M how far to each
 * side that runs out. The 30 m survey under the tiles rounds a narrow top off. The terrain mesh does
 * not read these heights, so the hill is drawn no higher. */
const RIDGE_M = 16;
const RIDGE_REACH_M = 45;

/** corner returns a number from 0 to 1 for a whole pair, spread as if by chance and the same every time. */
function corner(x: number, y: number): number {
  const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return v - Math.floor(v);
}

/** uneven returns a number from 0 to 1 for a point on the ground, which rises and falls smoothly over
 * run meters. It is the same in every tile, so tiles meet. */
function uneven(lat: number, lon: number, run: number): number {
  const north = (lat * M_PER_LAT) / run, east = (lon * perLon(Math.round(lat))) / run;
  const y = Math.floor(north), x = Math.floor(east), ease = (u: number) => u * u * (3 - 2 * u), v = ease(north - y), u = ease(east - x);
  const row = (k: number) => corner(x, k) + u * (corner(x + 1, k) - corner(x, k));
  return row(y) + v * (row(y + 1) - row(y));
}

/** offLine returns how far a point lies from a line, in meters. */
function offLine(lat: number, lon: number, line: LatLon[]): number {
  const wide = perLon(lat);
  let near = Infinity;
  for (let i = 1; i < line.length; i++) {
    const ax = (line[i - 1][1] - lon) * wide, ay = (line[i - 1][0] - lat) * M_PER_LAT;
    const ex = (line[i][1] - line[i - 1][1]) * wide, ey = (line[i][0] - line[i - 1][0]) * M_PER_LAT;
    const u = Math.max(0, Math.min(1, -(ax * ex + ay * ey) / (ex * ex + ey * ey || 1)));
    near = Math.min(near, Math.hypot(ax + u * ex, ay + u * ey));
  }
  return near;
}

/** standAlone keeps only a crag of a tile's heights. The ground past it lies flat at the crag's foot. From
 * there a low skirt climbs unevenly to the foot line, and the crag's own slope eases in above it and rises
 * to a sharp ridge along the crest. */
export function standAlone(px: Uint8ClampedArray, w: number, h: number, tile: [number, number, number], c: CragShape): void {
  const [z, tx, ty] = tile, n = 2 ** z, [least, most] = SKIRT_REACH_M;
  const within = ([west, south, east, north]: number[]) => (lat: number, lon: number) => lon >= west && lon <= east && lat >= south && lat <= north;
  const near = within(cragBox(c)), own = within(cragBox(c, 0));
  for (let y = 0; y < h; y++) {
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (ty + (y + 0.5) / h)) / n))) * 180) / Math.PI;
    for (let x = 0; x < w; x++) {
      const i = y * w + x, lon = ((tx + (x + 0.5) / w) / n) * 360 - 180;
      if (!near(lat, lon)) {
        setHeight(px, i, c.foot);
        continue;
      }
      const rough = uneven(lat, lon, UNEVEN_RUN_M), rise = heightOf(px, i) - c.foot;
      if (rise <= 0 || !own(lat, lon)) {
        const left = Math.max(0, 1 - offLine(lat, lon, c.line) / (least + rough * (most - least)));
        setHeight(px, i, c.foot + SKIRT_M * left * left);
        continue;
      }
      const over = Math.max(0, rise - UNEVEN_M * rough), eased = over < EASE_M ? (over * over) / (2 * EASE_M) : over - EASE_M / 2;
      setHeight(px, i, c.foot + SKIRT_M + eased + RIDGE_M * Math.max(0, 1 - offLine(lat, lon, c.crest) / RIDGE_REACH_M) * Math.min(1, over / EASE_M));
    }
  }
}

/** parseMendedURL returns the tile address and the ground's low and high a mended address carries,
 * or null when it is not one. */
export function parseMendedURL(url: string): { url: string; low: number; high: number } | null {
  const m = /^mended:\/\/(-?[\d.]+)\/(-?[\d.]+)\/(.+)$/.exec(url);
  if (!m) return null;
  return { url: m[3], low: Number(m[1]), high: Number(m[2]) };
}

/** heightOf decodes the Terrarium height of pixel i in RGBA bytes. */
function heightOf(px: Uint8ClampedArray, i: number): number {
  return px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768;
}

/** setHeight writes a height into pixel i in Terrarium RGBA bytes. */
function setHeight(px: Uint8ClampedArray, i: number, m: number): void {
  const v = Math.max(0, Math.min(65535.99, m + 32768)), whole = Math.floor(v);
  px[i * 4] = whole >> 8;
  px[i * 4 + 1] = whole & 255;
  px[i * 4 + 2] = Math.floor((v - whole) * 256);
  px[i * 4 + 3] = 255;
}

/** mendHeights replaces every height in a w by h tile of Terrarium RGBA bytes that lies outside lo
 * to hi with the mean of the good heights beside it, filling a patch from its edge inward. A tile
 * with no good height at all takes fill everywhere. It returns how many heights it mended. */
export function mendHeights(px: Uint8ClampedArray, w: number, h: number, lo: number, hi: number, fill: number): number {
  const n = w * h, hs = new Float64Array(n), good = new Uint8Array(n);
  let left: number[] = [];
  for (let i = 0; i < n; i++) {
    hs[i] = heightOf(px, i);
    if (hs[i] >= lo && hs[i] <= hi) good[i] = 1;
    else left.push(i);
  }
  if (!left.length) return 0;
  const bad = left.slice();
  while (left.length) {
    const next: number[] = [], done: [number, number][] = [];
    for (const i of left) {
      const x = i % w, y = (i - x) / w;
      let sum = 0, k = 0;
      if (x > 0 && good[i - 1]) { sum += hs[i - 1]; k++; }
      if (x < w - 1 && good[i + 1]) { sum += hs[i + 1]; k++; }
      if (y > 0 && good[i - w]) { sum += hs[i - w]; k++; }
      if (y < h - 1 && good[i + w]) { sum += hs[i + w]; k++; }
      if (k) done.push([i, sum / k]);
      else next.push(i);
    }
    if (!done.length) {
      for (const i of next) hs[i] = fill;
      break;
    }
    for (const [i, v] of done) {
      hs[i] = v;
      good[i] = 1;
    }
    left = next;
  }
  for (const i of bad) setHeight(px, i, hs[i]);
  return bad.length;
}

/** registered is true once the mender's protocol is added to the map library. */
let registered = false;

/** NoTile is the error for a tile the folder does not hold. The map takes its status as a tile that is
 * not there, draws the wider one in its place, and reports nothing. */
class NoTile extends Error {
  readonly status = 404;
}

/** folders holds the tile list of each folder read so far. */
const folders = new Map<string, Promise<TileBoxes | null>>();

/** boxesOf returns a folder's tile list, read once. It is null when the list does not load, and then every
 * tile is asked for. */
function boxesOf(folder: string): Promise<TileBoxes | null> {
  const known = folders.get(folder);
  if (known) return known;
  const read = fetch(`${folder}/tiles.json`).then((r) => (r.ok ? (r.json() as Promise<TileBoxes>) : null)).catch(() => null);
  folders.set(folder, read);
  return read;
}

/** loadTile loads a height tile through the mender. It comes back as it was when every height counts,
 * and mended otherwise, a patch with no good height beside it at the ground's low. With after, the
 * pixels pass through that too, which reports whether it changed them. */
async function loadTile(address: string, signal: AbortSignal, after?: (px: Uint8ClampedArray, w: number, h: number) => boolean): Promise<{ data: ImageBitmap }> {
  const at = parseMendedURL(address);
  if (!at) throw new Error(`not a mended tile address: ${address}`);
  const url = ownTile(at.url) ?? at.url, folder = ownFolder(url), tile = tileAt(url);
  const boxes = folder && (await boxesOf(folder));
  if (boxes && tile && !holds(boxes, tile)) throw new NoTile(`no height tile: ${url}`);
  const r = await fetch(url, { signal });
  if (!r.ok) throw new Error(`height tile ${r.status}: ${url}`);
  const img = await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const c = new OffscreenCanvas(img.width, img.height), g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return { data: img };
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, img.width, img.height);
  const [lo, hi] = heightRange(at);
  const mended = mendHeights(d.data, img.width, img.height, lo, hi, at.low) > 0;
  if (!after?.(d.data, img.width, img.height) && !mended) return { data: img };
  img.close();
  return { data: await createImageBitmap(d, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }) };
}

/** registerMender adds the mender's protocol and the crag's to the map library through add, once. */
export function registerMender(add: typeof maplibregl.addProtocol): void {
  if (registered) return;
  registered = true;
  add(MEND_PROTOCOL, (params, abort) => loadTile(params.url, abort.signal));
  add(CRAG_PROTOCOL, (params, abort) => {
    const at = parseCragURL(params.url), tile = at && tileAt(at.url);
    if (!at || !tile) throw new Error(`not a crag tile address: ${params.url}`);
    return loadTile(at.url, abort.signal, (px, w, h) => {
      standAlone(px, w, h, tile, at);
      return true;
    });
  });
}
