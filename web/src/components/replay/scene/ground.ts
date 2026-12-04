// The studies' ground: the stretched color ramp over the field's own height range, the
// three-light hillshade, the 1863 period layers, terrain, and the warm wash. Ported from the
// Gettysburg study pages, whose map setup is the same in both.

import type maplibregl from 'maplibre-gl';
import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl';

import type { SceneGround } from './types';

/** The ramp from the field's low ground to its high ground. */
const RAMP: [number, string][] = [
  [0, '#1c2e24'], [0.22, '#2f4229'], [0.45, '#4a5631'], [0.68, '#6f6a3a'], [0.86, '#8a7a44'], [1, '#a08e56'],
];

/** Terrain exaggeration in the story and tilted cameras. */
export const TERRAIN_EXAGGERATION = 1.8;

/** The terrain source the mesh and the projection read. */
export const TERRAIN_SOURCE = 'dem3';

/** The warm wash laid over the map with a soft-light blend. */
export const WARM_WASH =
  'linear-gradient(135deg, rgba(255,214,150,0.28) 0%, rgba(255,214,150,0) 55%, rgba(20,40,90,0.22) 100%)';

/** dem returns a Terrarium height source. The studies load it three times: tint, shade, mesh. */
function dem(): maplibregl.RasterDEMSourceSpecification {
  return {
    type: 'raster-dem',
    tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
    encoding: 'terrarium',
    tileSize: 256,
    maxzoom: 15,
  };
}

/** groundStyle returns the map style: background, height tint, and hillshade. */
export function groundStyle(ground: SceneGround): StyleSpecification {
  const relief = [
    'interpolate', ['linear'], ['elevation'],
    ...RAMP.flatMap(([u, c]) => [ground.low + u * (ground.high - ground.low), c]),
  ] as unknown as ExpressionSpecification;
  return {
    version: 8,
    sources: { dem: dem(), dem2: dem(), [TERRAIN_SOURCE]: dem() },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#33452a' } },
      { id: 'tint', type: 'color-relief', source: 'dem', paint: { 'color-relief-color': relief, 'color-relief-opacity': 1 } },
      {
        id: 'shade', type: 'hillshade', source: 'dem2', paint: {
          'hillshade-method': 'multidirectional', 'hillshade-exaggeration': 1.0,
          'hillshade-illumination-direction': [315, 280, 350], 'hillshade-illumination-altitude': [32, 28, 40],
          'hillshade-highlight-color': ['#ffe2a8', '#ffd08f', '#c9dcff'],
          'hillshade-shadow-color': ['#0a1122', '#101a2c', '#0a1122'],
        },
      },
    ] as LayerSpecification[],
  };
}

/** pattern draws a square image on a canvas and returns its pixels. */
function pattern(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void): ImageData {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  draw(g, size);
  return g.getImageData(0, 0, size, size);
}

/** woodPattern is a canopy of lit crowns. */
function woodPattern(): ImageData {
  return pattern(36, (g, s) => {
    g.fillStyle = '#132619';
    g.fillRect(0, 0, s, s);
    const crowns = [[6, 7, 6], [20, 5, 7], [31, 13, 6], [12, 19, 7], [27, 27, 7], [5, 30, 6], [18, 32, 5]];
    for (const [x, y, r] of crowns) {
      for (const [ox, oy] of [[0, 0], [s, 0], [-s, 0], [0, s], [0, -s]]) {
        g.fillStyle = '#0b1810'; g.beginPath(); g.arc(x + ox + 1.6, y + oy + 1.8, r, 0, 7); g.fill();
        g.fillStyle = '#25472c'; g.beginPath(); g.arc(x + ox, y + oy, r, 0, 7); g.fill();
        g.fillStyle = '#3a6a3e'; g.beginPath(); g.arc(x + ox - r * 0.35, y + oy - r * 0.35, r * 0.45, 0, 7); g.fill();
      }
    }
  });
}

/** orchardPattern is rows of trees. */
function orchardPattern(): ImageData {
  return pattern(14, (g, s) => {
    g.clearRect(0, 0, s, s);
    g.fillStyle = '#10200f'; g.beginPath(); g.arc(8, 8, 3.2, 0, 7); g.fill();
    g.fillStyle = '#3b6a37'; g.beginPath(); g.arc(7, 7, 3, 0, 7); g.fill();
  });
}

/** houseIcon is a period building. */
function houseIcon(): ImageData {
  return pattern(24, (g) => {
    g.fillStyle = '#1a1c12'; g.beginPath(); g.moveTo(4, 21); g.lineTo(4, 10); g.lineTo(12, 3); g.lineTo(20, 10); g.lineTo(20, 21); g.closePath(); g.fill();
    g.fillStyle = '#efe4c8'; g.beginPath(); g.moveTo(6, 19); g.lineTo(6, 11); g.lineTo(12, 6); g.lineTo(18, 11); g.lineTo(18, 19); g.closePath(); g.fill();
  });
}

/** The period bundle a scene's `ground.period` names. */
export interface PeriodBundle {
  rights: string;
  layers: Record<string, GeoJSON.FeatureCollection>;
}

/** addPeriodLayers adds the 1863 ground once the style has loaded. Layers whose source the
 * bundle lacks are skipped. */
export function addPeriodLayers(map: maplibregl.Map, period: PeriodBundle): void {
  map.addImage('wood', woodPattern(), { pixelRatio: 2 });
  map.addImage('orchard', orchardPattern(), { pixelRatio: 2 });
  map.addImage('house', houseIcon(), { pixelRatio: 2 });
  for (const [k, fc] of Object.entries(period.layers)) map.addSource('p-' + k, { type: 'geojson', data: fc });
  const has = (src: string) => !!period.layers[src.slice(2)];
  const L = (o: LayerSpecification & { source: string }, before?: string) => {
    if (!has(o.source)) return;
    map.addLayer(o, before && map.getLayer(before) ? before : undefined);
  };
  const zoomed = (a: number, b: number, c: number, d: number) =>
    ['interpolate', ['linear'], ['zoom'], a, b, c, d] as unknown as ExpressionSpecification;
  const houseSize = zoomed(13, 0.6, 16, 1.2);
  L({ id: 'wood', type: 'fill', source: 'p-cover63', filter: ['==', ['get', 'COVER'], 'woods'], paint: { 'fill-pattern': 'wood', 'fill-opacity': 0.95 } }, 'shade');
  L({ id: 'orchard', type: 'fill', source: 'p-cover63', filter: ['==', ['get', 'COVER'], 'orch'], paint: { 'fill-pattern': 'orchard', 'fill-opacity': 0.95 } }, 'shade');
  L({ id: 'water', type: 'fill', source: 'p-stmpy63', paint: { 'fill-color': '#0f2638' } });
  L({ id: 'stream-c', type: 'line', source: 'p-stream63', paint: { 'line-color': '#0b1a26', 'line-opacity': 0.8, 'line-width': 3 } });
  L({ id: 'stream', type: 'line', source: 'p-stream63', paint: { 'line-color': '#5d93ad', 'line-width': 1.3 } });
  L({ id: 'fence', type: 'line', source: 'p-fenall63', paint: { 'line-color': '#e2d3a8', 'line-opacity': zoomed(13, 0.18, 15, 0.42), 'line-width': zoomed(13, 0.5, 16, 1.2) } });
  L({ id: 'lane', type: 'line', source: 'p-road1895', filter: ['==', ['get', 'TYPE'], 'LANE'], layout: { 'line-cap': 'round' }, paint: { 'line-color': '#cdb98a', 'line-opacity': 0.45, 'line-width': 1, 'line-dasharray': [3, 2] } });
  L({ id: 'road-c', type: 'line', source: 'p-road1895', filter: ['==', ['get', 'TYPE'], 'ROAD'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#1a1c12', 'line-opacity': 0.55, 'line-width': 3.6 } });
  L({ id: 'road', type: 'line', source: 'p-road1895', filter: ['==', ['get', 'TYPE'], 'ROAD'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#d9c48e', 'line-opacity': 0.8, 'line-width': 1.6 } });
  L({ id: 'street', type: 'line', source: 'p-street63', paint: { 'line-color': '#d9c48e', 'line-opacity': 0.7, 'line-width': 1.2 } });
  L({ id: 'rail-c', type: 'line', source: 'p-rail1863', paint: { 'line-color': '#15140f', 'line-width': 3 } });
  L({ id: 'rail', type: 'line', source: 'p-rail1863', paint: { 'line-color': '#e2d3a8', 'line-width': 1.4, 'line-dasharray': [1, 2.5] } });
  L({ id: 'works', type: 'line', source: 'p-damageln', filter: ['==', ['get', 'TYPE'], 2], paint: { 'line-color': '#5a3d22', 'line-width': 2.4, 'line-opacity': 0.9 } });
  L({ id: 'wood-edge', type: 'line', source: 'p-cover63', filter: ['==', ['get', 'COVER'], 'woods'], paint: { 'line-color': '#0a140c', 'line-width': 1.6, 'line-opacity': 0.75 } });
  L({ id: 'tree', type: 'circle', source: 'p-tree63', paint: { 'circle-radius': zoomed(13, 1.4, 16, 4.5), 'circle-color': '#2f5a34', 'circle-stroke-color': '#0b1810', 'circle-stroke-width': 0.8 } });
  L({ id: 'bldg', type: 'symbol', source: 'p-bldghist', layout: { 'icon-image': 'house', 'icon-allow-overlap': true, 'icon-size': houseSize } });
  L({ id: 'burned', type: 'symbol', source: 'p-damagept', layout: { 'icon-image': 'house', 'icon-allow-overlap': true, 'icon-size': houseSize }, paint: { 'icon-opacity': 0.55 } });
}

/** applyTerrain sets the terrain mesh for a camera mode: off overhead, on otherwise. */
export function applyTerrain(map: maplibregl.Map, overhead: boolean): void {
  map.setTerrain(overhead ? null : { source: TERRAIN_SOURCE, exaggeration: TERRAIN_EXAGGERATION });
}
