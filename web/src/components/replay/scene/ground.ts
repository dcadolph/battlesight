// The studies' ground: the stretched color ramp over the field's own height range, the
// three-light hillshade, the period layers, terrain, and the warm wash. Ported from the
// Gettysburg study pages, whose map setup is the same in both.

import type maplibregl from 'maplibre-gl';
import type { ExpressionSpecification, FilterSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl';

import { clamp, lerp } from './engine.ts';
import { GRASS_PROTOCOL } from './grass.ts';
import { cragBox, SKIRT_M } from './heights.ts';
import { evenRelief, evenTile, evenZoom } from './relief.ts';
import type { ReliefTile } from './relief.ts';
import type { Crag, HeightRamp, SceneGround } from './types';

/** The ramp from the field's low ground to its high ground. */
const RAMP: [number, string][] = [
  [0, '#1c2e24'], [0.22, '#2f4229'], [0.45, '#4a5631'], [0.68, '#6f6a3a'], [0.86, '#8a7a44'], [1, '#a08e56'],
];

/** DRY_RAMP is the ramp of dry summer ground: cut stubble on the low ground, straw above it. */
const DRY_RAMP: [number, string][] = [
  [0, '#6a662f'], [0.22, '#716a30'], [0.45, '#7a6e31'], [0.68, '#857537'], [0.86, '#937f44'], [1, '#a38f58'],
];

/** Terrain exaggeration in the story and tilted cameras. */
export const TERRAIN_EXAGGERATION = 1.8;

/** The terrain source the mesh and the projection read. */
export const TERRAIN_SOURCE = 'dem3';

/** The warm wash laid over the map with a soft-light blend. */
export const WARM_WASH =
  'linear-gradient(135deg, rgba(255,214,150,0.28) 0%, rgba(255,214,150,0) 55%, rgba(20,40,90,0.22) 100%)';

/** SHARED_HEIGHTS is the shared Terrarium height tile template. */
const SHARED_HEIGHTS = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';

/** HEIGHTS_MAXZOOM is the deepest zoom a scene's own height tiles are cut to. */
const HEIGHTS_MAXZOOM = 14;

/** dem returns a Terrarium height source, read up to maxzoom from tiles, the shared tiles unless
 * given. The studies load it three times: tint, shade, mesh. */
function dem(maxzoom = 15, tiles = SHARED_HEIGHTS): maplibregl.RasterDEMSourceSpecification {
  return {
    type: 'raster-dem',
    tiles: [tiles],
    encoding: 'terrarium',
    tileSize: 256,
    maxzoom,
  };
}

/** COAST_MAXZOOM is the zoom a coastal ground's hillshade and shore read their heights at. The
 * tiles cut the coast in 30 m stairs, which the hillshade lights as a fence of blocks; read at
 * about 25 m a pixel they average into a smooth ramp. */
const COAST_MAXZOOM = 12;

/** LIGHTS are the compass directions the hillshade's three lights come from, in degrees, on a
 * ground whose camera opens looking north. */
const LIGHTS = [315, 280, 350];

/** shadeLayer is the three-light hillshade over a height source, the second one unless given. The lights stay put on the
 * ground, turned by turn degrees. A light that follows the camera cannot work here: under the
 * terrain mesh the map keeps each ground tile's picture, so after a turn the old tiles hold the old
 * light beside new ones in the new, with a hard edge between them. */
function shadeLayer(turn = 0, id = 'shade', source = 'dem2'): LayerSpecification {
  return {
    id, type: 'hillshade', source, paint: {
      'hillshade-method': 'multidirectional', 'hillshade-exaggeration': 1.0,
      'hillshade-illumination-anchor': 'map', 'hillshade-illumination-direction': LIGHTS.map((d) => (((d + turn) % 360) + 360) % 360), 'hillshade-illumination-altitude': [32, 28, 40],
      'hillshade-highlight-color': ['#ffe2a8', '#ffd08f', '#c9dcff'],
      'hillshade-shadow-color': ['#0a1122', '#101a2c', '#0a1122'],
    },
  } as LayerSpecification;
}

/** SEA_M is the height at and under which the shore layer lays flat water, and SEA_EDGE_M the
 * height by which the water has faded into the ground's own tint. */
const SEA_M = 0.5;
const SEA_EDGE_M = 1.5;

/** SEA_FLAT is the color of open water. */
const SEA_FLAT = '#16303f';

/** shoreLayer lays flat water over the hillshade at sea level, read from the coarse coastal
 * heights so the water's edge runs smooth. */
function shoreLayer(): LayerSpecification {
  return {
    id: 'shore', type: 'color-relief', source: 'dem2', paint: {
      'color-relief-color': ['interpolate', ['linear'], ['elevation'], SEA_M, SEA_FLAT, SEA_EDGE_M, 'rgba(22,48,63,0)'],
      'color-relief-opacity': 1,
    },
  } as LayerSpecification;
}

/** RIVER is the blue a region ground's rivers are drawn in, the period streams' own, and
 * RIVER_CASE the dark line under it that keeps it off the relief. */
const RIVER = '#5d93ad';
const RIVER_CASE = 'rgba(8,18,28,0.75)';

/** WIDE_FADE_Z are the zooms between which a ground's far look, its tint and its quiet, gives way to the
 * field's own. */
const WIDE_FADE_Z: [number, number] = [10, 12];

/** QUIET_RIVER is the share of its width a river keeps in a quiet far view, and QUIET_SHADE the strength of
 * the relief there, against 1 for a field's. */
const QUIET_RIVER = 2 / 3;
const QUIET_SHADE = 0.3;

/** NAME_HALO is the width in px and the strength of the dark round a ground name, and FAR_HALO the same in a
 * quiet far view, where the names lie over a whole country's relief. */
export const NAME_HALO: [number, number] = [3.4, 0.8];
const FAR_HALO: [number, number] = [5, 0.96];

/** FAR_PPM are the pixels per meter between which a quiet far view gives way to the field's own look. They
 * are the scales at the zooms where its relief and rivers do. */
const FAR_PPM: [number, number] = [0.015, 0.06];

/** nameHalo returns the dark round a ground name at a scale. */
export function nameHalo(quietFar: boolean, ppm: number): [number, number] {
  if (!quietFar) return NAME_HALO;
  const near = clamp(Math.log(ppm / FAR_PPM[0]) / Math.log(FAR_PPM[1] / FAR_PPM[0]), 0, 1);
  return [lerp(FAR_HALO[0], NAME_HALO[0], near), lerp(FAR_HALO[1], NAME_HALO[1], near)];
}

/** FIELD_RIVER is the width in px of the water, and of the casing round it, of a river that runs through
 * its own valley band, by zoom. The river is a wing of the field there, so it widens as the view comes
 * down, about as wide as its water. */
const FIELD_RIVER: [number, number, number][] = [[12, 4, 2], [13.5, 7, 4], [15, 13, 5], [17, 40, 6]];

/** FIELD_RIVER_Z are the zooms between which such a river comes in. From farther off it would be the one
 * river of a whole country. */
const FIELD_RIVER_Z: [number, number] = [8, 10];

/** riverWidth returns a river line's width by zoom, the main stems wider than their branches, and
 * the casing wider again by case px. A quiet far view thins them all. */
function riverWidth(caseless: boolean, quiet: boolean, field: boolean): ExpressionSpecification {
  const add = caseless ? 0 : 1.6, share = quiet ? QUIET_RIVER : 1;
  const wide = (main: number, branch: number, k: number) => ['match', ['get', 'weight'], 'main', (main + add) * k, (branch + add) * k];
  return ['interpolate', ['linear'], ['zoom'], 6, wide(1.4, 0.8, share), WIDE_FADE_Z[0], wide(3, 1.8, share), ...(quiet && !field ? [WIDE_FADE_Z[1], wide(3, 1.8, 1)] : []), ...(field ? FIELD_RIVER.flatMap(([z, water, edge]) => [z, water + (caseless ? 0 : edge)]) : [])] as unknown as ExpressionSpecification;
}

/** riverLayers draws a region ground's rivers over the hillshade: a dark casing, then the water.
 * They carry no names. The chapter names the rivers its story needs. field widens them near the ground,
 * and leaves them out of a view as wide as a country. */
function riverLayers(quiet: boolean, field: boolean): LayerSpecification[] {
  const line = { type: 'line', source: 'rivers', layout: { 'line-cap': 'round', 'line-join': 'round' } } as const;
  const near = field ? { 'line-opacity': ['interpolate', ['linear'], ['zoom'], FIELD_RIVER_Z[0], 0, FIELD_RIVER_Z[1], 1] } : {};
  return [
    { ...line, id: 'river-case', paint: { 'line-color': RIVER_CASE, 'line-width': riverWidth(false, quiet, field), ...near } },
    { ...line, id: 'river', paint: { 'line-color': RIVER, 'line-width': riverWidth(true, quiet, field), ...near } },
  ] as LayerSpecification[];
}

/** VALLEY_OPACITY is the strength of the valley band where it is whole. */
const VALLEY_OPACITY = 0.12;

/** valleyLayer lays the soft band of a river's flat valley floor over the ground, under the river. */
function valleyLayer(): LayerSpecification {
  return { id: 'valley', type: 'raster', source: 'valley', paint: { 'raster-opacity': VALLEY_OPACITY, 'raster-fade-duration': 0 } };
}

/** tintOf returns a color ramp stretched over a height range, the green field's unless given. */
function tintOf(r: HeightRamp, ramp = RAMP): ExpressionSpecification {
  return [
    'interpolate', ['linear'], ['elevation'],
    ...ramp.flatMap(([u, c]) => [r.low + u * (r.high - r.low), c]),
  ] as unknown as ExpressionSpecification;
}

/** wideLayer lays a ground's far tint over the field's: whole in a far view, and gone by the zoom a
 * field is shown at. */
function wideLayer(r: HeightRamp, ramp: [number, string][]): LayerSpecification {
  const [far, near] = WIDE_FADE_Z;
  return {
    id: 'tint-wide', type: 'color-relief', source: 'dem', maxzoom: near, paint: {
      'color-relief-color': tintOf(r, ramp),
      'color-relief-opacity': ['interpolate', ['linear'], ['zoom'], far, 1, near, 0],
    },
  } as LayerSpecification;
}

/** GRASS_Z are the zooms between which a ground's grass comes in, and GRASS_SHADE the strength of the
 * relief under it, against 1 for a field's. Closer than that the height data has no detail left, and
 * full relief turns its smoothing into folds. */
const GRASS_Z: [number, number] = [14.4, 15];
const GRASS_SHADE = 0.6;

/** GRASS_TILE_Z is the one tile level the grain is laid at, so a tuft keeps its size on the ground. */
const GRASS_TILE_Z = 15;

/** grassLayer lays the grain over close ground. */
function grassLayer(): LayerSpecification {
  return {
    id: 'grass', type: 'raster', source: 'grass', minzoom: GRASS_Z[0],
    paint: { 'raster-fade-duration': 0, 'raster-opacity': ['interpolate', ['linear'], ['zoom'], GRASS_Z[0], 0, GRASS_Z[1], 1] },
  };
}

/** EVEN_SOURCE is the height source a grass ground's hillshade reads. Its tiles are evened as they arrive,
 * so their edges do not show. The other grounds keep the hillshade they were drawn with. */
export const EVEN_SOURCE = 'dem-even';

/** EVEN_Z are the zooms over which the share an evened hillshade shows still changes. */
const EVEN_Z: [number, number] = [8, 14];

/** evenStops are the zooms and strengths of an evened hillshade: the strength asked for by stops, times
 * the share of the tiles' relief each zoom shows, read every quarter zoom. */
function evenStops(stops: number[]): number[] {
  const at = (z: number) => {
    const i = stops.findIndex((v, k) => k % 2 === 0 && v >= z);
    if (i <= 0) return stops[i === 0 ? 1 : stops.length - 1];
    return lerp(stops[i - 1], stops[i + 1], (z - stops[i - 2]) / (stops[i] - stops[i - 2]));
  };
  const zooms = new Set(stops.filter((_, k) => k % 2 === 0));
  for (let z = EVEN_Z[0]; z <= EVEN_Z[1]; z += 0.25) zooms.add(z);
  return [...zooms].sort((a, b) => a - b).flatMap((z) => [z, at(z) * evenRelief(z)]);
}

/** groundShade is a ground's own hillshade, fainter in a quiet far view and under close grass. Under grass
 * its height tiles are evened. */
function groundShade(g: SceneGround, turn: number): LayerSpecification {
  const shade = shadeLayer(turn, 'shade', g.grass ? EVEN_SOURCE : 'dem2');
  const stops = [...(g.quietFar ? [WIDE_FADE_Z[0], QUIET_SHADE, WIDE_FADE_Z[1], 1] : []), ...(g.grass ? [GRASS_Z[0], 1, GRASS_Z[1], GRASS_SHADE] : [])];
  return stops.length ? { ...shade, paint: { ...shade.paint, 'hillshade-exaggeration': ['interpolate', ['linear'], ['zoom'], ...(g.grass ? evenStops(stops) : stops)] } } as LayerSpecification : shade;
}

/** CRAG_SOURCE is the height source that holds a ground's crag alone, and CRAG_FADE_Z the zooms between
 * which its marks come in. A far view shows neither. */
export const CRAG_SOURCE = 'crag';
const CRAG_FADE_Z: [number, number] = [11, 12.5];

/** CRAG_GRASS is how much of the ground's own grass color is laid over a crag's hillshade, by meters
 * over the flat its heights stand on. That hillshade's shadow turns a steep face near black. */
const CRAG_GRASS: [number, number][] = [[0, 0], [SKIRT_M, 0.5], [SKIRT_M + 5, 0.66], [SKIRT_M + 14, 0.76]];

/** CRAG_ROCK is the bare rock near a crag's crest, by meters over its foot. */
const CRAG_ROCK: [number, string][] = [[24, 'rgba(118,113,96,0)'], [46, 'rgba(118,113,96,0.55)'], [70, 'rgba(134,128,108,0.65)']];

/** CRAG_SHADOW is the shade on a crag's dark face, which lets the ground color show through, and
 * CRAG_GRASS_SHADOW the same under close grass, whose softer relief leaves the field round it lighter.
 * CRAG_LIGHT is how much of the ground's own light its lit face takes, as a hex alpha. */
const CRAG_SHADOW = 'rgba(14,20,20,0.36)';
const CRAG_GRASS_SHADOW = 'rgba(14,20,20,0.24)';
const CRAG_LIGHT = 'c0';

/** CRAG_CREST is the lit edge along a crag's top, faint, and faded out at both ends. */
const CRAG_CREST: [number, string][] = [[0, 'rgba(196,188,146,0)'], [0.3, 'rgba(196,188,146,0.5)'], [0.7, 'rgba(196,188,146,0.5)'], [1, 'rgba(196,188,146,0)']];

/** cragSources returns a crag's own heights, asked for only where it stands, and the line of its
 * crest. */
function cragSources(c: Crag, maxzoom: number, heights?: string): StyleSpecification['sources'] {
  return {
    [CRAG_SOURCE]: { ...dem(maxzoom, heights), bounds: cragBox(c) },
    'crag-crest': { type: 'geojson', lineMetrics: true, data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: c.crest.map(([lat, lon]) => [lon, lat]) } } },
  };
}

/** LEVEL_SLOPE is the slope the map reads on flat ground. It keeps a slope in 256 steps with none
 * of them at zero, so flat ground comes out a hair above it, east and south. */
const LEVEL_SLOPE = (128 / 255) * 8 - 4;

/** levelAltitude returns the height, in degrees, at which a hillshade light from direction dir leaves
 * flat ground at latitude lat bare. A higher light brightens it and a lower one darkens it. */
export function levelAltitude(dir: number, lat: number): number {
  const rad = Math.PI / 180, slope = (2 * LEVEL_SLOPE) / Math.cos(lat * rad), toward = slope * (Math.cos(dir * rad) - Math.sin(dir * rad));
  return (Math.asin((0.5 * Math.hypot(1, slope, slope)) / Math.hypot(1, toward)) - Math.atan(toward)) / rad;
}

/** rampColor returns the ground color at a height as red, green, and blue. */
function rampColor(r: SceneGround, h: number): number[] {
  const ramp = r.dry ? DRY_RAMP : RAMP;
  const u = (h - r.low) / (r.high - r.low), i = Math.max(1, Math.min(ramp.length - 1, ramp.findIndex(([v]) => v >= u))), [a, from] = ramp[i - 1], [b, to] = ramp[i];
  const part = (hex: string, k: number) => parseInt(hex.slice(1 + 2 * k, 3 + 2 * k), 16), t = Math.max(0, Math.min(1, (u - a) / (b - a)));
  return [0, 1, 2].map((k) => Math.round(part(from, k) + t * (part(to, k) - part(from, k))));
}

/** cragCover lays the grass at the crag's foot over its hillshade, and bare rock over that near the
 * crest. */
function cragCover(c: Crag, ground: SceneGround): LayerSpecification[] {
  const grass = rampColor(ground, c.foot).join(','), cover = (id: string, stops: [number, string][]) => ({
    id, type: 'color-relief', source: CRAG_SOURCE, minzoom: CRAG_FADE_Z[0],
    paint: { 'color-relief-color': ['interpolate', ['linear'], ['elevation'], ...stops.flatMap(([m, color]) => [c.foot + m, color])] },
  });
  return [cover('crag-grass', CRAG_GRASS.map(([m, a]) => [m, `rgba(${grass},${a})`])), cover('crag-rock', CRAG_ROCK)] as LayerSpecification[];
}

/** cragShade is the crag's own hillshade. The crag's heights are flat around it, so its lights
 * stand at the heights that leave the flat part of each tile clear. Under grass its shade lightens as
 * the grass comes in. */
function cragShade(c: Crag, turn: number, grass: boolean): LayerSpecification {
  const shade = shadeLayer(turn, 'crag-shade', CRAG_SOURCE), paint = shade.paint as { 'hillshade-illumination-direction': number[]; 'hillshade-highlight-color': string[]; 'hillshade-shadow-color': string[] };
  const all = (color: string) => ['literal', paint['hillshade-shadow-color'].map(() => color)];
  return {
    ...shade, minzoom: CRAG_FADE_Z[0], paint: {
      ...paint, 'hillshade-illumination-altitude': paint['hillshade-illumination-direction'].map((d) => levelAltitude(d, c.line[0][0])),
      'hillshade-highlight-color': paint['hillshade-highlight-color'].map((color) => color + CRAG_LIGHT),
      'hillshade-shadow-color': grass ? ['interpolate', ['linear'], ['zoom'], GRASS_Z[0], all(CRAG_SHADOW), GRASS_Z[1], all(CRAG_GRASS_SHADOW)] : all(CRAG_SHADOW)[1],
    },
  } as unknown as LayerSpecification;
}

/** cragLayers draws the crag by light and shade on its own ground color, with a soft lit edge along the
 * crest. The ground's grass, over, lies between the two. */
function cragLayers(c: Crag, ground: SceneGround, turn: number, over: LayerSpecification[]): LayerSpecification[] {
  const [far, near] = CRAG_FADE_Z;
  return [
    ...cragCover(c, ground),
    cragShade(c, turn, over.length > 0),
    ...over,
    {
      id: 'crag-crest', type: 'line', source: 'crag-crest', minzoom: far, layout: { 'line-join': 'round' }, paint: {
        'line-gradient': ['interpolate', ['linear'], ['line-progress'], ...CRAG_CREST.flat()], 'line-blur': 0.8,
        'line-width': ['interpolate', ['linear'], ['zoom'], 12.5, 1, 14, 1.4, 15.4, 2], 'line-opacity': ['interpolate', ['linear'], ['zoom'], far, 0, near, 1],
      },
    },
  ] as unknown as LayerSpecification[];
}

/** groundKey names what a ground's map style is built from, so two chapters whose keys match
 * share a map and a change of key swaps the style. turn is how far its lights are turned. The credit
 * is not part of it. */
export function groundKey(g: SceneGround, turn = 0): string {
  return JSON.stringify([turn, g.low, g.high, g.exaggeration, g.period ?? '', !!g.modern, g.heights ?? '', g.scale ?? 'field', g.rivers ?? '', g.wide ? [g.wide.low, g.wide.high] : 0, g.crag ? [g.crag.foot, ...g.crag.line.flat(), ...g.crag.crest.flat()] : 0, !!g.quietFar, !!g.grass, g.valley ? [g.valley.url, ...g.valley.corners.flat()] : 0, !!g.dry]);
}

/** groundStyle returns the map style: background, height tint, and hillshade. A coastal ground,
 * one whose low reaches sea level, reads its tint and hillshade from coarser heights, whose 30 m
 * cells would otherwise tint a plateau in blocks, and adds flat water. A ground with its own
 * height tiles, at heights, reads all three sources from them at full depth. A ground with rivers
 * draws the river lines read from that address over the hillshade. The tint's ramp runs from the
 * ground's own low to its high, so a region ground sets one for its mountains and a field for its
 * ridges. A ground with a wide ramp takes that one in its far views and its own up close. A
 * ground with a crag draws it as a hill of its own. One with a quiet far view takes fainter relief and thinner rivers
 * there, one with grass takes its grain up close, and a dry one takes straw for green. One with a valley
 * band lays its picture, read from the address valley, under the rivers. turn turns the hillshade's
 * lights, in degrees. */
export function groundStyle(ground: SceneGround, heights?: string, rivers?: string, turn = 0, valley?: string): StyleSpecification {
  const coast = ground.low <= 0, grass = ground.grass ? [grassLayer()] : [], ramp = ground.dry ? DRY_RAMP : RAMP;
  return {
    version: 8,
    sources: {
      ...(heights
        ? { dem: dem(HEIGHTS_MAXZOOM, heights), dem2: dem(HEIGHTS_MAXZOOM, heights), [TERRAIN_SOURCE]: dem(HEIGHTS_MAXZOOM, heights) }
        : { dem: dem(), dem2: dem(coast ? COAST_MAXZOOM : 15), [TERRAIN_SOURCE]: dem() }),
      ...(rivers ? { rivers: { type: 'geojson', data: rivers } as const } : {}),
      ...(ground.valley && valley ? { valley: { type: 'image', url: valley, coordinates: ground.valley.corners } as const } : {}),
      ...(ground.crag ? cragSources(ground.crag, heights ? HEIGHTS_MAXZOOM : 15, heights) : {}),
      ...(ground.grass ? { [EVEN_SOURCE]: dem(heights ? HEIGHTS_MAXZOOM : coast ? COAST_MAXZOOM : 15, heights), grass: { type: 'raster', tiles: [`${GRASS_PROTOCOL}://{z}/{x}/{y}`], tileSize: 256, minzoom: GRASS_TILE_Z, maxzoom: GRASS_TILE_Z } as const } : {}),
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#33452a' } },
      { id: 'tint', type: 'color-relief', source: coast ? 'dem2' : 'dem', paint: { 'color-relief-color': tintOf(ground, ramp), 'color-relief-opacity': 1 } },
      ...(ground.wide ? [wideLayer(ground.wide, ramp)] : []),
      groundShade(ground, turn),
      ...(ground.crag ? cragLayers(ground.crag, ground, turn, grass) : grass),
      ...(coast ? [shoreLayer()] : []),
      ...(ground.valley && valley ? [valleyLayer()] : []),
      ...(rivers ? riverLayers(!!ground.quietFar, !!valley) : []),
    ] as LayerSpecification[],
  };
}

/** The sea ramp from the frame's deep water to its shallows. */
const SEA_RAMP: [number, string][] = [[0, '#0b1a2b'], [0.35, '#11304a'], [0.7, '#1a4862'], [1, '#2a6379']];

/** WATER is the deep slate the vector water layer is drawn in on land frames. */
const WATER = '#14222f';

/** SEA_WATER is the deep blue the vector water layer is drawn in at sea. */
const SEA_WATER = '#11304a';

/** FLAT_RANGE_M is the height range under which a frame takes the flat clause: a ramp this tall
 * centered on the median. */
const FLAT_RANGE_M = 40;

/** SEA_SHARE is the share of water in a frame over which it takes the sea ramp. */
const SEA_SHARE = 0.5;

/** A box as west, south, east, north in degrees. */
export type GeoBox = [number, number, number, number];

/** HeightField holds height samples read from the frame's own terrain tiles. */
export interface HeightField {
  /** lon and lat place each sample, h is its height in meters. */
  lon: Float32Array;
  lat: Float32Array;
  h: Float32Array;
}

/** FittedGround is a scene's ground fitted in the browser from its own terrain. */
export interface FittedGround extends SceneGround {
  /** flat is true when the land's range was under 40 m and took the centered ramp. */
  flat: boolean;
  /** sea is true when the frame is mostly water and takes the sea ramp. */
  sea: boolean;
  /** seaLow and seaHigh are the water's 2nd and 98th depth percentiles, in meters. */
  seaLow: number;
  seaHigh: number;
  /** water is the share of samples at or under sea level. */
  water: number;
}

/** GROUND_CREDIT names the sources a compiled scene's ground is drawn from. */
export const GROUND_CREDIT = 'Ground: Mapzen terrain tiles (USGS, NASA SRTM, NOAA ETOPO1), water from OpenStreetMap contributors via OpenFreeMap.';

/** tileOf returns the tile column and row holding a point at a zoom. */
function tileOf(lon: number, lat: number, z: number): [number, number] {
  const n = 2 ** z, r = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  return [Math.floor(((lon + 180) / 360) * n), Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n)];
}

/** readHeights reads the terrain tiles over a box, at the closest zoom that keeps to maxTiles,
 * and returns about 60,000 height samples inside the box. Null when no tile loads. */
export async function readHeights(box: GeoBox, maxTiles = 16): Promise<HeightField | null> {
  let z = 13;
  for (; z > 1; z--) {
    const [x0, y0] = tileOf(box[0], box[3], z), [x1, y1] = tileOf(box[2], box[1], z);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) <= maxTiles) break;
  }
  const [x0, y0] = tileOf(box[0], box[3], z), [x1, y1] = tileOf(box[2], box[1], z);
  const n = 2 ** z, count = (x1 - x0 + 1) * (y1 - y0 + 1);
  const step = Math.max(1, Math.floor(Math.sqrt((count * 65536) / 60000)));
  const lon: number[] = [], lat: number[] = [], h: number[] = [];
  const jobs: Promise<void>[] = [];
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      const tx = ((x % n) + n) % n;
      jobs.push((async () => {
        const r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${tx}/${y}.png`);
        if (!r.ok) return;
        const img = await createImageBitmap(await r.blob());
        const c = new OffscreenCanvas(img.width, img.height), g = c.getContext('2d');
        if (!g) return;
        g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, img.width, img.height).data, w = img.width;
        for (let py = 0; py < img.height; py += step) {
          const yy = (y + py / img.height) / n, la = (Math.atan(Math.sinh(Math.PI * (1 - 2 * yy))) * 180) / Math.PI;
          if (la < box[1] || la > box[3]) continue;
          for (let px = 0; px < w; px += step) {
            const lo = ((x + px / w) / n) * 360 - 180;
            if (lo < box[0] || lo > box[2]) continue;
            const i = (py * w + px) * 4;
            lon.push(lo); lat.push(la); h.push(d[i] * 256 + d[i + 1] + d[i + 2] / 256 - 32768);
          }
        }
      })().catch(() => {}));
    }
  }
  await Promise.all(jobs);
  if (!h.length) return null;
  return { lon: Float32Array.from(lon), lat: Float32Array.from(lat), h: Float32Array.from(h) };
}

/** HeightStats holds a box's land range and its water share. */
export interface HeightStats {
  /** low and high are the land's 2nd and 98th height percentiles; median its middle. */
  low: number;
  high: number;
  median: number;
  /** water is the share of samples at or under sea level, and seaLow and seaHigh its 2nd and
   * 98th depth percentiles. */
  water: number;
  seaLow: number;
  seaHigh: number;
  /** n is the number of samples read. */
  n: number;
}

/** pick returns the p share point of a sorted list. */
function pick(s: number[], p: number): number {
  return s.length ? s[Math.min(s.length - 1, Math.max(0, Math.floor(p * (s.length - 1))))] : 0;
}

/** heightStats returns the land range and water share of the samples inside box, or of all of
 * them without one. Samples at or under sea level count as water. */
export function heightStats(f: HeightField, box?: GeoBox): HeightStats {
  const land: number[] = [], sea: number[] = [];
  for (let i = 0; i < f.h.length; i++) {
    if (box && (f.lon[i] < box[0] || f.lon[i] > box[2] || f.lat[i] < box[1] || f.lat[i] > box[3])) continue;
    (f.h[i] > 0 ? land : sea).push(f.h[i]);
  }
  land.sort((a, b) => a - b);
  sea.sort((a, b) => a - b);
  const n = land.length + sea.length;
  return {
    low: pick(land, 0.02), high: pick(land, 0.98), median: pick(land, 0.5),
    water: n ? sea.length / n : 0, seaLow: pick(sea, 0.02), seaHigh: pick(sea, 0.98), n,
  };
}

/** fitGround returns the ground for a frame from its height stats: land stretched over its 2nd to
 * 98th percentile, a range under 40 m centered on the median, and a frame mostly water, or one
 * the caller marks naval, on the sea ramp. Null stats give a plain lowland. */
export function fitGround(st: HeightStats | null, naval: boolean): FittedGround {
  const base = { exaggeration: TERRAIN_EXAGGERATION, credit: GROUND_CREDIT, modern: true };
  if (!st || st.n === 0) return { ...base, low: 0, high: 200, flat: false, sea: naval, seaLow: -2000, seaHigh: -10, water: 0 };
  let low = st.low, high = st.high, flat = false;
  if (high - low < FLAT_RANGE_M) {
    flat = true;
    low = st.median - FLAT_RANGE_M / 2;
    high = st.median + FLAT_RANGE_M / 2;
  }
  const seaHigh = Math.min(st.seaHigh, -1);
  let seaLow = Math.min(st.seaLow, -1);
  if (seaHigh - seaLow < FLAT_RANGE_M) seaLow = seaHigh - FLAT_RANGE_M;
  return { ...base, low, high, flat, sea: naval || st.water >= SEA_SHARE, seaLow, seaHigh, water: st.water };
}

/** reliefExpr returns the color-relief expression for a fitted ground: water below sea level,
 * on the sea ramp stretched to its depths when the frame is at sea, and the land ramp above. */
export function reliefExpr(g: FittedGround): ExpressionSpecification {
  const stops: (number | string)[] = [];
  // Land is never stretched below a meter, so the water stops stay under it in rising order.
  const lo = Math.max(1, g.low), hi = Math.max(lo + FLAT_RANGE_M, g.high);
  if (g.sea) for (const [u, c] of SEA_RAMP) stops.push(g.seaLow + u * (g.seaHigh - g.seaLow), c);
  else stops.push(-200, WATER, -1, '#18293a');
  stops.push(0, RAMP[0][1]);
  for (const [u, c] of RAMP) stops.push(lo + u * (hi - lo), c);
  return ['interpolate', ['linear'], ['elevation'], ...stops] as unknown as ExpressionSpecification;
}

/** compiledStyle returns the map style for a compiled scene: the fitted tint, vector water and
 * rivers from OpenStreetMap, and the same hillshade as the curated ground. The water lies over
 * the hillshade, since the sea floor's coarse heights shade into blocks on land frames and into a
 * crumpled foil at sea. On land frames it is solid. At sea it lets a little of the lit sea floor
 * show through. */
export function compiledStyle(g: FittedGround): StyleSpecification {
  const style: StyleSpecification = {
    version: 8,
    sources: {
      dem: dem(), dem2: dem(), [TERRAIN_SOURCE]: dem(),
      omt: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#22301f' } },
      { id: 'tint', type: 'color-relief', source: 'dem', paint: { 'color-relief-color': reliefExpr(g), 'color-relief-opacity': 1 } },
      { id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water', paint: { 'fill-color': waterColor(g), 'fill-opacity': waterOpacity(g) } },
      {
        id: 'rivers', type: 'line', source: 'omt', 'source-layer': 'waterway', filter: ['in', ['get', 'class'], ['literal', ['river', 'canal']]],
        paint: { 'line-color': '#1d3446', 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.7, 10, 1.6, 14, 4] },
      },
      shadeLayer(),
    ] as LayerSpecification[],
  };
  style.layers.push(...style.layers.splice(2, 2));
  return style;
}

/** placeWater paints the water layers for a ground on a built map and lays them over the
 * hillshade. */
export function placeWater(map: maplibregl.Map, g: FittedGround): void {
  map.setPaintProperty('water', 'fill-color', waterColor(g));
  map.setPaintProperty('water', 'fill-opacity', waterOpacity(g));
  map.moveLayer('water');
  map.moveLayer('rivers');
}

/** waterColor returns the vector water's color: deep blue at sea, slate on land. */
export function waterColor(g: FittedGround): string {
  return g.sea ? SEA_WATER : WATER;
}

/** waterOpacity returns how solid the vector water is drawn: mostly solid at sea, solid on land. */
export function waterOpacity(g: FittedGround): number {
  return g.sea ? 0.8 : 1;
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

/** A fitted period sheet laid over the ground as a picture. */
export interface PeriodSheet {
  /** url is the picture's path, relative to the scene's folder. */
  url: string;
  /** corners are the picture's top left, top right, bottom right, and bottom left as [lon, lat]. */
  corners: [[number, number], [number, number], [number, number], [number, number]];
  /** opacity is how strongly the sheet shows, 0 to 1. */
  opacity: number;
}

/** The period bundle a scene's `ground.period` names. */
export interface PeriodBundle {
  rights: string;
  layers: Record<string, GeoJSON.FeatureCollection>;
  /** sheet is an optional fitted period map drawn over the ground, under the pieces. */
  sheet?: PeriodSheet;
}

/** SEA_FILL is the open water a coastal bundle's `sea` layer lays seaward of the shoreline, and
 * FLAT_FILL the wet sand its `flat` layer lays between the water's edge and the shore. LAND_FILL is
 * the wash its `land` layer lays over the tint and hillshade, where height tiles too coarse for the
 * frame would otherwise light the ground in blocks; LAND_OPACITY is how much of them it covers. */
const SEA_FILL = '#0a1a26';
const FLAT_FILL = '#655d46';
const LAND_FILL = '#5a663f';
const LAND_OPACITY = 0.5;

/** PERIOD_FADE_Z are the zooms between which period lines come in on a ground with a far view, where
 * they would crowd into a smudge. */
const PERIOD_FADE_Z: [number, number] = [11, 12.5];

/** nearOnly returns a period line layer that comes in as a far view falls to the field. */
export function nearOnly(o: LayerSpecification): LayerSpecification {
  if (o.type !== 'line') return o;
  const [far, near] = PERIOD_FADE_Z, full = o.paint?.['line-opacity'] ?? 1;
  return { ...o, minzoom: far, paint: { ...o.paint, 'line-opacity': ['interpolate', ['linear'], ['zoom'], far, 0, near, full] } } as LayerSpecification;
}

/** DONGA is the kind of a traced stream drawn as a dry gully, and the two filters keep it from the wet ones. */
const DONGA = 'donga';
const NOT_DONGA = ['!=', ['get', 'KIND'], DONGA] as unknown as FilterSpecification;
const IS_DONGA = ['==', ['get', 'KIND'], DONGA] as unknown as FilterSpecification;

/** DONGA_PX is how wide a gully draws from bank to bank, in px at two zooms. It doubles with each zoom between
 * them, as the ground does, so it covers about 42 meters. */
const DONGA_PX: [number, number][] = [[11, 1.25], [17, 80]];

/** dongaLayers returns the layers of a gully cut by the rains: soft dark banks, the bank that faces the
 * light, and the cut between them. */
export function dongaLayers(): (LayerSpecification & { source: string })[] {
  const wide = (share: number) => ['interpolate', ['exponential', 2], ['zoom'], ...DONGA_PX.flatMap(([z, px]) => [z, px * share])] as unknown as ExpressionSpecification;
  const line = (id: string, paint: object) => ({ id, type: 'line', source: 'p-stream63', filter: IS_DONGA, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint }) as LayerSpecification & { source: string };
  return [
    line('donga-bank', { 'line-color': '#0c0f08', 'line-opacity': 0.6, 'line-width': wide(1), 'line-blur': wide(0.35) }),
    line('donga-lit', { 'line-color': '#e2cf9c', 'line-opacity': 0.7, 'line-width': wide(0.2), 'line-offset': wide(-0.32), 'line-blur': wide(0.08) }),
    line('donga-cut', { 'line-color': '#100d08', 'line-opacity': 0.95, 'line-width': wide(0.44) }),
  ];
}

/** addPeriodLayers adds the period ground once the style has loaded. Layers whose source the
 * bundle lacks are skipped. A coastal bundle may carry `sea` and `flat` polygons, which cover the
 * height tiles' stepped waterline, a `land` polygon, which mutes coarse height tiles' blocks, and
 * a fitted sheet, drawn over them; base is the scene's folder the sheet's path is read from. With
 * far, for a ground that opens on a far view, its lines come in as the camera falls. */
export function addPeriodLayers(map: maplibregl.Map, period: PeriodBundle, base = '', far = false): void {
  map.addImage('wood', woodPattern(), { pixelRatio: 2 });
  map.addImage('orchard', orchardPattern(), { pixelRatio: 2 });
  map.addImage('house', houseIcon(), { pixelRatio: 2 });
  for (const [k, fc] of Object.entries(period.layers)) map.addSource('p-' + k, { type: 'geojson', data: fc });
  const has = (src: string) => !!period.layers[src.slice(2)];
  const L = (o: LayerSpecification & { source: string }, before?: string) => {
    if (!has(o.source)) return;
    map.addLayer(far ? nearOnly(o) : o, before && map.getLayer(before) ? before : undefined);
  };
  const zoomed = (a: number, b: number, c: number, d: number) =>
    ['interpolate', ['linear'], ['zoom'], a, b, c, d] as unknown as ExpressionSpecification;
  const houseSize = zoomed(13, 0.6, 16, 1.2);
  L({ id: 'wood', type: 'fill', source: 'p-cover63', filter: ['==', ['get', 'COVER'], 'woods'], paint: { 'fill-pattern': 'wood', 'fill-opacity': 0.95 } }, 'shade');
  L({ id: 'orchard', type: 'fill', source: 'p-cover63', filter: ['==', ['get', 'COVER'], 'orch'], paint: { 'fill-pattern': 'orchard', 'fill-opacity': 0.95 } }, 'shade');
  L({ id: 'water', type: 'fill', source: 'p-stmpy63', paint: { 'fill-color': '#0f2638' } });
  L({ id: 'stream-c', type: 'line', source: 'p-stream63', filter: NOT_DONGA, paint: { 'line-color': '#0b1a26', 'line-opacity': 0.8, 'line-width': 3 } });
  L({ id: 'stream', type: 'line', source: 'p-stream63', filter: NOT_DONGA, paint: { 'line-color': '#5d93ad', 'line-width': 1.3 } });
  for (const o of dongaLayers()) L(o);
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
  L({ id: 'land', type: 'fill', source: 'p-land', paint: { 'fill-color': LAND_FILL, 'fill-opacity': LAND_OPACITY, 'fill-antialias': false } });
  L({ id: 'sea', type: 'fill', source: 'p-sea', paint: { 'fill-color': SEA_FILL, 'fill-opacity': 1, 'fill-antialias': false } });
  L({ id: 'flat', type: 'fill', source: 'p-flat', paint: { 'fill-color': FLAT_FILL, 'fill-opacity': 0.9, 'fill-antialias': false } });
  if (period.sheet) {
    const { url, corners, opacity } = period.sheet;
    map.addSource('p-sheet', { type: 'image', url: base ? `${base}/${url}` : url, coordinates: corners });
    map.addLayer({ id: 'sheet', type: 'raster', source: 'p-sheet', paint: { 'raster-opacity': opacity, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } });
  }
  L({ id: 'bldg', type: 'symbol', source: 'p-bldghist', layout: { 'icon-image': 'house', 'icon-allow-overlap': true, 'icon-size': houseSize } });
  L({ id: 'burned', type: 'symbol', source: 'p-damagept', layout: { 'icon-image': 'house', 'icon-allow-overlap': true, 'icon-size': houseSize }, paint: { 'icon-opacity': 0.55 } });
}

/** MinMax is a terrain tile's height range in exaggerated meters, null where its heights are
 * unknown. */
export type MinMax = { minElevation: number | null; maxElevation: number | null };

/** FLOOR_SLACK_M is how far below sea level floorBounds sets every terrain tile's floor, in
 * exaggerated meters. MapLibre's cull and its drawn mesh disagree by a few meters, and the top row
 * of a tilted frame grazes the ground, so a few meters there is a long way across the far land: a
 * floor at sea level still culled a far tile the top row touched, a notch past the ground's edge
 * in Pickett's Charge. Thirty meters closed that notch and five did not; 200 leaves room. */
export const FLOOR_SLACK_M = 200;

/** floorBounds returns a terrain tile range lookup whose floor sits FLOOR_SLACK_M below sea level
 * or below the tile's own low ground, whichever is lower. MapLibre culls a terrain tile whose
 * height range misses the camera's view. Under a tilted camera it can read a far tile's range from
 * heights that sit above the tile's own low ground, so the far row is culled and the frame shows
 * past the ground's edge, as Gettysburg's tilted views did. A floor below sea level keeps any land
 * in view drawn. */
export function floorBounds(get: (id: never) => MinMax): (id: never) => MinMax {
  return (id) => {
    const r = get(id);
    return { minElevation: Math.min(r.minElevation ?? 0, 0) - FLOOR_SLACK_M, maxElevation: r.maxElevation };
  };
}

/** floored holds the terrains whose range lookup floorBounds already wraps. */
const floored = new WeakSet<object>();

/** applyTerrain sets the terrain mesh for a camera mode: off overhead, on otherwise. The mesh's
 * tile ranges take floorBounds unless floor is false, which only the edge gate's control asks. */
export function applyTerrain(map: maplibregl.Map, overhead: boolean, floor = true): void {
  map.setTerrain(overhead ? null : { source: TERRAIN_SOURCE, exaggeration: TERRAIN_EXAGGERATION });
  const t = (map as unknown as { terrain?: { getMinMaxElevation: (id: never) => MinMax } | null }).terrain;
  if (floor && t && !floored.has(t)) {
    t.getMinMaxElevation = floorBounds(t.getMinMaxElevation.bind(t));
    floored.add(t);
  }
}

/** GroundTiles is the part of the map that keeps its height tiles, and the pictures of its ground. */
interface GroundTiles {
  style?: { tileManagers?: Record<string, { getTileByID: (key: string) => ReliefTile | undefined }> };
  terrain?: { tileManager?: { freeRtt?: (id: ReliefTile['tileID']) => void } } | null;
  transform: { width: number; height: number };
}

/** evenGround evens the height tiles of a map's hillshades as they arrive, and reads a grass ground's at
 * one zoom, near and far alike. It holds through a change of ground, and leaves alone a ground with neither
 * grass nor a crag. */
export function evenGround(map: maplibregl.Map): void {
  const inner = map as unknown as GroundTiles;
  map.on('style.load', () => {
    const s = map.getSource(EVEN_SOURCE);
    if (s) s.calculateTileZoom = (middle) => evenZoom(middle, inner.transform.width, inner.transform.height);
  });
  map.on('sourcedata', (e) => {
    if (!e.tile || (e.sourceId !== EVEN_SOURCE && e.sourceId !== CRAG_SOURCE)) return;
    const joined = evenTile(e.tile as ReliefTile, e.sourceId === EVEN_SOURCE, (key) => inner.style?.tileManagers?.[e.sourceId]?.getTileByID(key));
    // The map draws the new tile's ground again, but not the ground of the tiles its arrival changed.
    for (const t of joined) inner.terrain?.tileManager?.freeRtt?.(t.tileID);
  });
}

/** GROUND_STEPS is how many times in one zoom level the kept ground tiles are drawn again. */
const GROUND_STEPS = 4;

/** redrawGround drops the pictures the map keeps of its ground tiles once the zoom has passed into
 * another step, and returns the step. The map draws a tile's woods, roads, and streams at the zoom it
 * had when the tile came in and keeps that picture, so tiles from before and after a zoom stand side
 * by side with trees and roads of two sizes. */
export function redrawGround(map: maplibregl.Map, was: number): number {
  const step = Math.floor(map.getZoom() * GROUND_STEPS);
  if (step !== was) (map as unknown as { terrain?: { tileManager?: { freeRtt?: () => void } } | null }).terrain?.tileManager?.freeRtt?.();
  return step;
}
