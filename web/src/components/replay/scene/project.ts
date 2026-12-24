// The fast projection over terrain. `map.project` queries the terrain per point, which ran a
// phone at three frames a second. This reads heights from a cached grid of nodes 0.0001 degrees
// apart, blends the four around a point, and projects with the map's own 3D matrix. A point behind
// the camera goes far below the frame, so nothing there is drawn upside down over the picture.

import maplibregl from 'maplibre-gl';

import { toScreen } from './behind';
import { TERRAIN_SOURCE } from './ground';

/** Grid spacing of the cached height nodes, in degrees. */
const GRID = 0.0001;

/** The parts of MapLibre's internals the projection reads. Present in 5.24. */
interface Internals {
  transform: {
    zoom: number;
    width: number;
    height: number;
    worldSize: number;
    _pixelMatrix3D?: ArrayLike<number>;
  };
  terrain?: {
    getElevationForLngLatZoom: (ll: maplibregl.LngLat, z: number) => number;
    tileManager: { maxzoom: number };
  } | null;
}

/** A projection from longitude and latitude to screen pixels. */
export type Project = (lon: number, lat: number) => [number, number];

/** makeProjector returns the map's fast projection and a stop function. The height cache clears
 * whenever a terrain tile arrives. heightScale multiplies the heights read, and is 1 except in
 * the ground-lock gate's control. */
export function makeProjector(map: maplibregl.Map, heightScale = 1): { project: Project; stop: () => void } {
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
  const project: Project = (lon, lat) => {
    const tr = m.transform;
    if (!m.terrain || !tr._pixelMatrix3D) {
      const p = map.project([lon, lat]);
      return [p.x, p.y];
    }
    const z = Math.min(m.terrain.tileManager.maxzoom, Math.max(0, Math.floor(tr.zoom)));
    const fi = lat / GRID, fj = lon / GRID, i = Math.floor(fi), j = Math.floor(fj), a = fi - i, b = fj - j;
    const e = heightScale * ((node(i, j, z) * (1 - b) + node(i, j + 1, z) * b) * (1 - a) + (node(i + 1, j, z) * (1 - b) + node(i + 1, j + 1, z) * b) * a);
    const c = maplibregl.MercatorCoordinate.fromLngLat([lon, lat]);
    return toScreen(tr._pixelMatrix3D, c.x * tr.worldSize, c.y * tr.worldSize, e, tr.width, tr.height);
  };
  return { project, stop: () => map.off('data', onData) };
}
