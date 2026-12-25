// The stage's height tiles, mended before the map reads them. A public Terrarium tile can carry a
// corrupt patch whose heights flip between the format's lowest and highest values, which the map
// draws as a checkered square. A height outside the ground's own range counts as missing, and a
// missing height takes the mean of the good heights beside it, spreading in from the patch's edge.
// A patch that reaches sea level looks like ground to that rule, so the few such tiles load from the
// site's own mended copies. The mending is pure, so the checks run it on bare pixels.

import type maplibregl from 'maplibre-gl';

import type { Crag, SceneGround } from './types';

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

/** CRAG_PROTOCOL is the address scheme a crag's own height tiles load through. */
export const CRAG_PROTOCOL = 'crag';

/** cragBox returns the box a crag's line fills, as west, south, east, north in degrees. */
export function cragBox(c: Pick<Crag, 'line'>): [number, number, number, number] {
  const lat = c.line.map((p) => p[0]), lon = c.line.map((p) => p[1]);
  return [Math.min(...lon), Math.min(...lat), Math.max(...lon), Math.max(...lat)];
}

/** cragURL returns the address that loads a height tile template with a crag standing alone: mended
 * as the ground's tiles are, then flat at the crag's foot everywhere else. */
export function cragURL(url: string, g: Pick<SceneGround, 'low' | 'high' | 'wide'>, c: Crag): string {
  return `${CRAG_PROTOCOL}://${c.foot}/${cragBox(c).join('/')}/${mendedURL(url, g)}`;
}

/** parseCragURL returns the crag's foot and box and the mended address under it, or null when the
 * address is not a crag's. */
export function parseCragURL(url: string): { foot: number; box: [number, number, number, number]; url: string } | null {
  const m = /^crag:\/\/(-?[\d.]+)\/(-?[\d.]+)\/(-?[\d.]+)\/(-?[\d.]+)\/(-?[\d.]+)\/(.+)$/.exec(url);
  if (!m) return null;
  return { foot: Number(m[1]), box: [Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5])], url: m[6] };
}

/** tileAt returns the zoom, column, and row at the end of a height tile's address. */
function tileAt(url: string): [number, number, number] | null {
  const m = /\/(\d+)\/(\d+)\/(\d+)\.png$/.exec(url);
  return m && [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** standAlone lays a tile's heights flat at foot, all but those that rise above it inside box. The
 * foot is one height, so the ground meets the crag with no step. */
export function standAlone(px: Uint8ClampedArray, w: number, h: number, tile: [number, number, number], foot: number, box: [number, number, number, number]): void {
  const [z, tx, ty] = tile, n = 2 ** z;
  for (let y = 0; y < h; y++) {
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (ty + (y + 0.5) / h)) / n))) * 180) / Math.PI;
    for (let x = 0; x < w; x++) {
      const i = y * w + x, lon = ((tx + (x + 0.5) / w) / n) * 360 - 180;
      if (heightOf(px, i) > foot && lon >= box[0] && lon <= box[2] && lat >= box[1] && lat <= box[3]) continue;
      setHeight(px, i, foot);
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

/** loadTile loads a height tile through the mender. It comes back as it was when every height counts,
 * and mended otherwise, a patch with no good height beside it at the ground's low. With after, the
 * pixels pass through that too, which reports whether it changed them. */
async function loadTile(address: string, signal: AbortSignal, after?: (px: Uint8ClampedArray, w: number, h: number) => boolean): Promise<{ data: ImageBitmap }> {
  const at = parseMendedURL(address);
  if (!at) throw new Error(`not a mended tile address: ${address}`);
  const url = ownTile(at.url) ?? at.url;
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
      standAlone(px, w, h, tile, at.foot, at.box);
      return true;
    });
  });
}
