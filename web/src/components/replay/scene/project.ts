// The fast projection over terrain. `map.project` queries the terrain per point, which ran a
// phone at three frames a second. This reads heights from a cached grid of nodes 0.0001 degrees
// apart, blends the four around a point, and projects with the map's own 3D matrix. A point behind
// the camera goes far below the frame, so nothing there is drawn upside down over the picture.

import maplibregl from 'maplibre-gl';

import { toScreen } from './behind';
import { TERRAIN_SOURCE } from './ground';
import type { Rig } from './types';

/** Grid spacing of the cached height nodes, in degrees. */
const GRID = 0.0001;

/** The parts of MapLibre's internals the projection reads. Present in 5.24. */
export interface Transform {
  center: maplibregl.LngLat;
  zoom: number;
  pitch: number;
  bearing: number;
  tileZoom: number;
  width: number;
  height: number;
  worldSize: number;
  _pixelMatrix3D?: ArrayLike<number>;
  clone: () => Transform;
  setCenter: (c: maplibregl.LngLat) => void;
  setZoom: (z: number) => void;
  setPitch: (p: number) => void;
  setBearing: (b: number) => void;
  setElevation: (e: number) => void;
  resize: (width: number, height: number) => void;
}
interface Internals {
  transform: Transform;
  terrain?: {
    getElevationForLngLatZoom: (ll: maplibregl.LngLat, z: number) => number;
    tileManager: { maxzoom: number };
  } | null;
}

/** transformAt returns the map's camera as it will be once it stands at v, with the camera's middle
 * set on the ground as the map sets it. */
export function transformAt(map: maplibregl.Map, v: Rig): Transform {
  const m = map as unknown as Internals, tr = m.transform.clone(), c = new maplibregl.LngLat(v.c[0], v.c[1]);
  tr.setCenter(c);
  tr.setZoom(v.z);
  tr.setPitch(v.p);
  tr.setBearing(v.b);
  tr.setElevation(groundUnder(m, tr));
  return tr;
}

/** groundUnder returns the height of the ground at the middle of a camera, 0 with no terrain. */
function groundUnder(m: Internals, tr: Transform): number {
  return m.terrain ? m.terrain.getElevationForLngLatZoom(tr.center, tr.tileZoom) : 0;
}

/** seatCamera sets the map's camera on the ground under its middle. The map does this itself, after it
 * has picked the tiles to draw, so without it a frame whose ground steps up or down is drawn from
 * tiles picked for the old height, and shows past their edge. */
export function seatCamera(map: maplibregl.Map): void {
  const m = map as unknown as Internals;
  if (m.terrain) m.transform.setElevation(groundUnder(m, m.transform));
}

/** A projection from longitude and latitude to screen pixels. */
export type Project = (lon: number, lat: number) => [number, number];

/** makeProjector returns the map's fast projection and a stop function. The height cache clears
 * whenever a terrain tile arrives. heightScale multiplies the heights read, and is 1 except in
 * the ground-lock gate's control. */
export function makeProjector(map: maplibregl.Map, heightScale = 1): { project: Project; ahead: (v: Rig) => Project; stop: () => void } {
  const elev = new Map<number, number>();
  const onData = (e: maplibregl.MapSourceDataEvent) => {
    if (e.sourceId === TERRAIN_SOURCE && e.tile) elev.clear();
  };
  map.on('data', onData);
  const m = map as unknown as Internals;
  const node = (i: number, j: number, z: number): number => {
    const k = z * 1e12 + i * 1e6 + j;
    let v = elev.get(k);
    if (v === undefined) {
      v = m.terrain!.getElevationForLngLatZoom(new maplibregl.LngLat(j * GRID, i * GRID), z);
      elev.set(k, v);
    }
    return v;
  };
  // on projects a point at height e.
  const on = (tr: Transform, lon: number, lat: number, e: number): [number, number] => {
    if (!tr._pixelMatrix3D) return [0, 0];
    const c = maplibregl.MercatorCoordinate.fromLngLat([lon, lat]);
    return toScreen(tr._pixelMatrix3D, c.x * tr.worldSize, c.y * tr.worldSize, e, tr.width, tr.height);
  };
  const through = (tr: Transform, lon: number, lat: number): [number, number] => {
    if (!m.terrain) return on(tr, lon, lat, 0);
    const z = Math.min(m.terrain.tileManager.maxzoom, Math.max(0, Math.floor(tr.zoom)));
    const fi = lat / GRID, fj = lon / GRID, i = Math.floor(fi), j = Math.floor(fj), a = fi - i, b = fj - j;
    const e = heightScale * ((node(i, j, z) * (1 - b) + node(i, j + 1, z) * b) * (1 - a) + (node(i + 1, j, z) * (1 - b) + node(i + 1, j + 1, z) * b) * a);
    return on(tr, lon, lat, e);
  };
  const project: Project = (lon, lat) => {
    const tr = m.transform;
    if (m.terrain && tr._pixelMatrix3D) return through(tr, lon, lat);
    const p = map.project([lon, lat]);
    return [p.x, p.y];
  };
  // ahead projects as the map will once its camera stands at v.
  const ahead = (v: Rig): Project => {
    const tr = transformAt(map, v);
    return (lon, lat) => through(tr, lon, lat);
  };
  return { project, ahead, stop: () => map.off('data', onData) };
}
