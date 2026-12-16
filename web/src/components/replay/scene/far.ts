// The far place's locator: a small picture of the land around here and there, with a ring where
// the map is and a dot at the far place. Pure, so the card and the checks share it. The land is
// the world's coastline, which has not moved since any battle the stage plays, so it carries no
// modern names, roads, or borders.

import type { LatLon } from './types';

/** A ring of a land outline as [lon, lat] points. */
export type Ring = [number, number][];

/** Locator is the far place's locator laid out in a box. */
export interface Locator {
  /** here is where the map's frame lies, in box px. */
  here: [number, number];
  /** there is where the far place lies, in box px. */
  there: [number, number];
  /** land is an SVG path of the land outline inside the box, or "" with none. */
  land: string;
  /** way is the compass word for the far place's direction from here, such as "southwest". */
  way: string;
}

/** LOCATOR_MARGIN is the share of the span between the two points kept around them, so the land
 * shows how far apart they are. */
const LOCATOR_MARGIN = 0.45;

/** WAYS lists the eight compass words, from east counterclockwise. */
const WAYS = ['east', 'northeast', 'north', 'northwest', 'west', 'southwest', 'south', 'southeast'];

/** wayFrom returns the compass word for the direction from a to b. */
export function wayFrom(a: LatLon, b: LatLon): string {
  const k = Math.cos((((a[0] + b[0]) / 2) * Math.PI) / 180);
  const deg = (Math.atan2(b[0] - a[0], (b[1] - a[1]) * k) * 180) / Math.PI;
  return WAYS[(Math.round(deg / 45) + 8) % 8];
}

/** locate lays out the locator in a box w by h px: both points inside a margin, north up, east
 * right, longitude shrunk by the middle latitude's cosine, and the land rings clipped to the box
 * by the SVG itself. */
export function locate(here: LatLon, there: LatLon, w: number, h: number, land: Ring[] = []): Locator {
  const mid = (here[0] + there[0]) / 2, k = Math.cos((mid * Math.PI) / 180);
  const x0 = Math.min(here[1], there[1]) * k, x1 = Math.max(here[1], there[1]) * k;
  const y0 = Math.min(here[0], there[0]), y1 = Math.max(here[0], there[0]);
  const span = Math.max(x1 - x0, y1 - y0, 1e-6), pad = span * LOCATOR_MARGIN;
  // The view keeps the box's shape: the wider of the two spans sets the scale.
  const vw = Math.max(x1 - x0 + 2 * pad, ((y1 - y0 + 2 * pad) * w) / h), vh = (vw * h) / w;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const px = (lon: number, lat: number): [number, number] => [
    Math.round(((lon * k - (cx - vw / 2)) / vw) * w * 10) / 10,
    Math.round((((cy + vh / 2) - lat) / vh) * h * 10) / 10,
  ];
  const near = (lon: number, lat: number) => {
    const x = lon * k;
    return x > cx - vw && x < cx + vw && lat > cy - vh && lat < cy + vh;
  };
  const paths: string[] = [];
  for (const ring of land) {
    if (!ring.some(([lon, lat]) => near(lon, lat))) continue;
    paths.push(ring.map(([lon, lat], i) => `${i ? 'L' : 'M'}${px(lon, lat).join(' ')}`).join('') + 'Z');
  }
  return { here: px(here[1], here[0]), there: px(there[1], there[0]), land: paths.join(''), way: wayFrom(here, there) };
}
