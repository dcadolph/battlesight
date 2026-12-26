/// <reference types="node" />
// Tests for the period ground's coastal layers: the sea and flat polygons and the fitted sheet.
// Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/ground.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CRAG_SOURCE, EVEN_SOURCE, FLOOR_SLACK_M, addPeriodLayers, applyTerrain, dongaLayers, evenGround, floorBounds, groundKey, groundStyle, levelAltitude, NAME_HALO, nameHalo, nearOnly, redrawGround } from './ground.ts';
import type { MinMax, PeriodBundle } from './ground.ts';
import { cragBox } from './heights.ts';
import { evenRelief } from './relief.ts';
import type { Crag } from './types';

// The period patterns paint on a canvas, so a context that takes any call stands in for one.
const anyCall = new Proxy({}, { get: () => () => ({}), set: () => true });
(globalThis as unknown as { document: unknown }).document = { createElement: () => ({ getContext: () => anyCall }) };

/** fakeMap records the sources and layers a call adds, in order. */
function fakeMap() {
  const sources: Record<string, Record<string, unknown>> = {};
  const layers: string[] = [];
  const map = {
    addImage: () => {},
    addSource: (id: string, s: Record<string, unknown>) => { sources[id] = s; },
    addLayer: (l: { id: string }, before?: string) => { if (before) layers.splice(layers.indexOf(before), 0, l.id); else layers.push(l.id); },
    getLayer: (id: string) => layers.includes(id),
  };
  return { map: map as unknown as Parameters<typeof addPeriodLayers>[0], sources, layers };
}

const empty: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
const corners: [[number, number], [number, number], [number, number], [number, number]] = [[0, 1], [1, 1], [1, 0], [0, 0]];

test('a coastal bundle lays land, sea, flat, and the sheet over the shade, the sheet read from the scene folder', () => {
  const f = fakeMap();
  f.layers.push('shade');
  const p: PeriodBundle = { rights: 'r', layers: { land: empty, sea: empty, flat: empty }, sheet: { url: 'sheet.png', corners, opacity: 0.8 } };
  addPeriodLayers(f.map, p, '/scenes/x');
  assert.deepEqual(f.layers, ['shade', 'land', 'sea', 'flat', 'sheet']);
  assert.equal(f.sources['p-sheet'].url, '/scenes/x/sheet.png');
  assert.deepEqual(f.sources['p-sheet'].coordinates, corners);
});

test('a bundle with no coastal layers and no sheet adds none of them', () => {
  const f = fakeMap();
  addPeriodLayers(f.map, { rights: 'r', layers: { tree63: empty } });
  assert.deepEqual(f.layers, ['tree']);
  assert.equal(f.sources['p-sheet'], undefined);
});

test('a coastal ground tints from the coarse heights, and an inland ground from the fine', () => {
  const src = (low: number) => (groundStyle({ low, high: 90 } as Parameters<typeof groundStyle>[0]).layers.find((l) => l.id === 'tint') as { source: string }).source;
  assert.equal(src(0), 'dem2');
  assert.equal(src(140), 'dem');
});

test('a ground with its own height tiles reads every height source from them, to zoom 14', () => {
  const g = { low: 0, high: 80 } as Parameters<typeof groundStyle>[0];
  const url = 'http://x/scenes/b/heights/{z}/{x}/{y}.png';
  const own = groundStyle(g, url).sources as Record<string, { tiles: string[]; maxzoom: number }>;
  for (const id of ['dem', 'dem2', 'dem3']) {
    assert.deepEqual(own[id].tiles, [url], id);
    assert.equal(own[id].maxzoom, 14, id);
  }
  const shared = groundStyle(g).sources as Record<string, { tiles: string[] }>;
  assert.notDeepEqual(shared.dem.tiles, [url]);
});

test('a terrain tile range floors its slack below sea level, and keeps its own ceiling', () => {
  const cases: [string, MinMax, MinMax][] = [
    ['known high ground', { minElevation: 290, maxElevation: 330 }, { minElevation: -FLOOR_SLACK_M, maxElevation: 330 }],
    ['ground under the sea', { minElevation: -40, maxElevation: 12 }, { minElevation: -40 - FLOOR_SLACK_M, maxElevation: 12 }],
    ['unknown heights', { minElevation: null, maxElevation: null }, { minElevation: -FLOOR_SLACK_M, maxElevation: null }],
  ];
  for (const [name, range, want] of cases) assert.deepEqual(floorBounds(() => range)(undefined as never), want, name);
});

test('the tilted mesh takes the floor, and overhead clears the mesh', () => {
  let terrain: { getMinMaxElevation: () => MinMax } | null = null;
  const map = {
    get terrain() { return terrain; },
    setTerrain(spec: unknown) { terrain = spec ? { getMinMaxElevation: () => ({ minElevation: 200, maxElevation: 260 }) } : null; },
  } as unknown as Parameters<typeof applyTerrain>[0];
  applyTerrain(map, false);
  assert.deepEqual(terrain!.getMinMaxElevation(), { minElevation: -FLOOR_SLACK_M, maxElevation: 260 });
  applyTerrain(map, true);
  assert.equal(terrain, null);
});

test('a ground with rivers draws them from its file over the hillshade, and one without has none', () => {
  const g = { low: 90, high: 650, scale: 'region' } as Parameters<typeof groundStyle>[0];
  const url = 'http://x/scenes/b/rivers.geojson';
  const style = groundStyle(g, undefined, url);
  assert.deepEqual((style.sources.rivers as { data: string }).data, url);
  const ids = style.layers.map((l) => l.id);
  assert.ok(ids.indexOf('river') > ids.indexOf('shade') && ids.indexOf('river-case') > ids.indexOf('shade'));
  assert.equal(groundStyle(g).sources.rivers, undefined);
  assert.ok(!groundStyle(g).layers.some((l) => l.id.startsWith('river')));
});

test('a valley band lies over the ground and under the river, and a ground without one has none', () => {
  const g = { low: 1, high: 60, rivers: 'rivers.geojson', valley: { url: 'valley.png', corners } } as Parameters<typeof groundStyle>[0];
  const url = 'http://x/scenes/b/valley.png';
  const style = groundStyle(g, undefined, 'r', 0, url), ids = style.layers.map((l) => l.id);
  assert.deepEqual(style.sources.valley, { type: 'image', url, coordinates: corners });
  assert.deepEqual(ids, ['bg', 'tint', 'shade', 'valley', 'river-case', 'river']);
  const paint = style.layers[3].paint as Record<string, number>;
  assert.ok(paint['raster-opacity'] >= 0.1 && paint['raster-opacity'] <= 0.14);
  const bare = groundStyle({ ...g, valley: undefined }, undefined, 'r');
  assert.equal(bare.sources.valley, undefined);
  assert.ok(!bare.layers.some((l) => l.id === 'valley'));
  assert.notEqual(groundKey(g), groundKey({ ...g, valley: undefined }));
  assert.notEqual(groundKey(g), groundKey({ ...g, valley: { url: 'other.png', corners } }));
});

test('a river in its own valley band widens as the view comes down, and any other keeps its width', () => {
  const g = { low: 1, high: 60, rivers: 'rivers.geojson', valley: { url: 'valley.png', corners } } as Parameters<typeof groundStyle>[0];
  const width = (id: string, valley?: string, ground = g) => (groundStyle(ground, undefined, 'r', 0, valley).layers.find((l) => l.id === id) as unknown as { paint: { 'line-width': unknown[] } }).paint['line-width'];
  const last = (e: unknown[]) => e.slice(-2) as number[];
  const [z, water] = last(width('river', 'valley.png')), [, edge] = last(width('river-case', 'valley.png'));
  assert.ok(z >= 16 && water >= 30 && edge > water);
  const stops = width('river', 'valley.png').slice(3).filter((_, i) => i % 2 === 0) as number[];
  assert.ok(stops.every((v, i) => i === 0 || v > stops[i - 1]), 'the zooms rise');
  assert.deepEqual(width('river'), width('river', undefined, { ...g, valley: undefined }));
  assert.ok((last(width('river'))[0] as number) < 12);
});

test('dry ground takes straw in place of green over the same heights, and a green field keeps its own', () => {
  const g = { low: 1, high: 60 } as Parameters<typeof groundStyle>[0];
  const color = (ground: typeof g) => (groundStyle(ground).layers.find((l) => l.id === 'tint') as unknown as { paint: { 'color-relief-color': (string | number)[] } }).paint['color-relief-color'].slice(3);
  const green = color(g), dry = color({ ...g, dry: true }), heights = (v: (string | number)[]) => v.filter((x) => typeof x === 'number');
  assert.deepEqual(heights(dry), heights(green));
  assert.equal(green[1], '#1c2e24');
  for (const c of dry.filter((x) => typeof x === 'string') as string[]) {
    const [r, gr, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
    assert.ok(b < 0.65 * r && Math.abs(r - gr) < 0.15 * r, `${c} is a straw color`);
  }
  assert.notEqual(groundKey(g), groundKey({ ...g, dry: true }));
});

test("a region ground stretches its tint over its own range, not the field's", () => {
  const stops = (g: Parameters<typeof groundStyle>[0]) => {
    const e = (groundStyle(g).layers.find((l) => l.id === 'tint') as unknown as { paint: { 'color-relief-color': unknown[] } }).paint['color-relief-color'];
    return [e[3], e[e.length - 2]];
  };
  assert.deepEqual(stops({ low: 140, high: 185 } as Parameters<typeof groundStyle>[0]), [140, 185]);
  assert.deepEqual(stops({ low: 90, high: 650, scale: 'region' } as Parameters<typeof groundStyle>[0]), [90, 650]);
});

test('a wide ramp tints the far view over the field tint and is gone by the zoom of a field', () => {
  const g = { low: 1130, high: 1330, wide: { low: 125, high: 1455 } } as Parameters<typeof groundStyle>[0];
  const layers = groundStyle(g).layers as unknown as { id: string; maxzoom?: number; paint: Record<string, unknown[]> }[];
  assert.deepEqual(layers.map((l) => l.id), ['bg', 'tint', 'tint-wide', 'shade']);
  const wide = layers[2], color = wide.paint['color-relief-color'];
  assert.deepEqual([color[3], color[color.length - 2]], [125, 1455]);
  assert.deepEqual(wide.paint['color-relief-opacity'], ['interpolate', ['linear'], ['zoom'], 10, 1, 12, 0]);
  assert.equal(wide.maxzoom, 12);
  assert.ok(!groundStyle({ ...g, wide: undefined }).layers.some((l) => l.id === 'tint-wide'));
  assert.notEqual(groundKey(g), groundKey({ ...g, wide: undefined }));
  assert.notEqual(groundKey(g), groundKey({ ...g, wide: { low: 125, high: 1500 } }));
});

test('a ground name has a wider, darker halo in a quiet far view alone', () => {
  assert.deepEqual(nameHalo(false, 0.01), NAME_HALO);
  assert.deepEqual(nameHalo(true, 0.2), NAME_HALO);
  const [wide, dark] = nameHalo(true, 0.01), [half, dim] = nameHalo(true, 0.03);
  assert.ok(wide > half && half > NAME_HALO[0] && dark > dim && dim > NAME_HALO[1] && dark <= 1);
});

test('a river in its own valley band is left out of a view as wide as a country', () => {
  const g = { low: 1, high: 60, rivers: 'rivers.geojson', valley: { url: 'valley.png', corners } } as Parameters<typeof groundStyle>[0];
  const shown = (valley?: string) => groundStyle(g, undefined, 'http://x/rivers.geojson', 0, valley).layers.filter((l) => l.id.startsWith('river')).map((l) => (l.paint as Record<string, unknown>)['line-opacity']);
  for (const at of shown('http://x/valley.png')) assert.deepEqual((at as unknown[]).slice(3), [8, 0, 10, 1]);
  assert.deepEqual(shown(), [undefined, undefined]);
});

test('a quiet far view has fainter relief and rivers a third thinner, back to the field\'s by its zoom', () => {
  const g = { low: 1130, high: 1330, wide: { low: 125, high: 1455 } } as Parameters<typeof groundStyle>[0], quiet = { ...g, quietFar: true };
  const paint = (of: typeof g, id: string) => (groundStyle(of, undefined, 'http://x/rivers.geojson').layers.find((l) => l.id === id) as unknown as { paint: Record<string, unknown> }).paint;
  assert.equal(paint(g, 'shade')['hillshade-exaggeration'], 1);
  const relief = paint(quiet, 'shade')['hillshade-exaggeration'] as unknown[];
  assert.deepEqual([relief[3], relief[5], relief[6]], [10, 12, 1]);
  assert.ok((relief[4] as number) < 0.5);
  for (const id of ['river', 'river-case']) {
    const full = paint(g, id)['line-width'] as unknown[][], thin = paint(quiet, id)['line-width'] as unknown[][];
    for (const at of [4, 6]) for (const k of [3, 4]) assert.ok(Math.abs((thin[at][k] as number) - ((full[at][k] as number) * 2) / 3) < 1e-9);
    assert.deepEqual([thin[7], thin[8]], [12, full[6]]);
  }
  assert.notEqual(groundKey(g), groundKey(quiet));
});

/** CRAG is a small hill the checks draw. */
const CRAG = { foot: 1235, line: [[-28.35, 30.65], [-28.35, 30.654], [-28.354, 30.652], [-28.35, 30.65]], crest: [[-28.353, 30.652], [-28.351, 30.652]], row: 'hill' } as Crag;

test('close grass softens the relief and lies over the hill, under its crest and the rivers', () => {
  const g = { low: 1130, high: 1330, exaggeration: 1.8, credit: '', crag: CRAG }, grass = { ...g, grass: true };
  const style = groundStyle(grass, undefined, 'http://x/rivers.geojson'), ids = style.layers.map((l) => l.id), at = ids.indexOf('grass');
  assert.ok(at > ids.indexOf('crag-shade') && at < ids.indexOf('crag-crest') && at < ids.indexOf('river-case'));
  const relief = (style.layers.find((l) => l.id === 'shade') as unknown as { paint: Record<string, unknown[]> }).paint['hillshade-exaggeration'];
  const strength = (zoom: number) => (relief[relief.indexOf(zoom) + 1] as number) / evenRelief(zoom);
  assert.ok(Math.abs(strength(14) - 1) < 1e-9 && Math.abs(strength(14.4) - 1) < 1e-9);
  assert.ok(strength(15) < 1);
  // The hill's own shade lightens over the same zooms, since the field round it does.
  const shade = (style.layers.find((l) => l.id === 'crag-shade') as unknown as { paint: Record<string, unknown[]> }).paint['hillshade-shadow-color'], alpha = (k: number) => Number(/([\d.]+)\)$/.exec((shade[k] as [string, string[]])[1][0])?.[1]);
  assert.deepEqual([shade[3], shade[5]], [14.4, 15]);
  assert.ok(alpha(6) < alpha(4));
  assert.ok(!groundStyle(g).layers.some((l) => l.id === 'grass') && !groundStyle(g).sources.grass);
  // Only a ground with grass reads the evened heights, at the depth the others read theirs.
  const shadeOf = (of: typeof g) => (groundStyle(of).layers.find((l) => l.id === 'shade') as { source: string }).source;
  assert.deepEqual([shadeOf(g), shadeOf(grass)], ['dem2', EVEN_SOURCE]);
  assert.ok(!groundStyle(g).sources[EVEN_SOURCE]);
  assert.deepEqual(style.sources[EVEN_SOURCE], style.sources.dem2);
  assert.notEqual(groundKey(g), groundKey(grass));
});

test('a crag takes a grass cover, bare rock, its own shade, and a lit crest, and no line around its foot', () => {
  const crag = CRAG;
  const g = { low: 1130, high: 1330, exaggeration: 1.8, credit: '', crag };
  const style = groundStyle(g);
  assert.deepEqual(style.layers.map((l) => l.id), ['bg', 'tint', 'shade', 'crag-grass', 'crag-rock', 'crag-shade', 'crag-crest']);
  const [shade, again] = [style.layers[2], style.layers[5]] as unknown as { paint: Record<string, unknown>; source: string }[];
  assert.deepEqual(again.paint['hillshade-illumination-direction'], shade.paint['hillshade-illumination-direction']);
  assert.notDeepEqual(again.paint['hillshade-shadow-color'], shade.paint['hillshade-shadow-color']);
  assert.equal(again.source, 'crag');
  assert.deepEqual((style.sources.crag as { bounds?: number[] }).bounds, cragBox(crag));
  // The crest is one line, clear at both ends, and the cover is clear on the flat ground round the hill.
  const line = (style.sources['crag-crest'] as unknown as { data: { geometry: { coordinates: number[][] } } }).data.geometry.coordinates;
  assert.deepEqual(line, [[30.652, -28.353], [30.652, -28.351]]);
  const crest = (style.layers[6] as unknown as { paint: Record<string, unknown[]> }).paint['line-gradient'], grass = (style.layers[3] as unknown as { paint: Record<string, unknown[]> }).paint['color-relief-color'];
  for (const end of [crest[4], crest[crest.length - 1], grass[4]]) assert.match(String(end), /,0\)$/);
  assert.equal(grass[3], 1235);
  assert.ok(!groundStyle({ ...g, crag: undefined }).sources.crag);
  assert.notEqual(groundKey(g), groundKey({ ...g, crag: undefined }));
  assert.notEqual(groundKey(g), groundKey({ ...g, crag: { ...crag, crest: [[-28.353, 30.652], [-28.3515, 30.652]] } }));
});

test("a crag's second shading leaves the flat ground around it bare", () => {
  const rad = Math.PI / 180, lat = -28.36, flat = (2 * ((128 / 255) * 8 - 4)) / Math.cos(lat * rad);
  // The map's own multidirectional formula, in which one half draws nothing.
  const lit = (dir: number, alt: number) =>
    (Math.sin(alt * rad) + Math.cos(alt * rad) * flat * (Math.cos(dir * rad) - Math.sin(dir * rad))) / Math.hypot(1, flat, flat);
  for (const dir of [315, 280, 350, 45, 135, 225]) assert.ok(Math.abs(lit(dir, levelAltitude(dir, lat)) - 0.5) < 1e-9, `${dir}`);
  assert.ok(Math.abs(lit(315, 30) - 0.5) > 0.04);
});

test('two chapters on one ground share a key, and a change of ground or rivers changes it', () => {
  const field = { low: 140, high: 185, exaggeration: 1.8, credit: 'a' };
  assert.equal(groundKey(field), groundKey({ ...field, credit: 'another credit' }));
  assert.notEqual(groundKey(field), groundKey({ ...field, scale: 'region' }));
  assert.notEqual(groundKey(field), groundKey({ ...field, rivers: 'rivers.geojson' }));
  assert.notEqual(groundKey(field), groundKey({ ...field, low: 90, high: 650 }));
});

test('the hillshade lights stay put on the ground, turned as asked, and a turn is another ground', () => {
  const g = { low: 140, high: 185 } as Parameters<typeof groundStyle>[0];
  const paint = (turn?: number) => (groundStyle(g, undefined, undefined, turn).layers.find((l) => l.id === 'shade') as unknown as { paint: Record<string, unknown> }).paint;
  const cases: [string, number | undefined, number[]][] = [
    ['north up', undefined, [315, 280, 350]],
    ['turned past north', 210, [165, 130, 200]],
    ['turned the other way', -300, [15, 340, 50]],
  ];
  for (const [name, turn, want] of cases) {
    assert.equal(paint(turn)['hillshade-illumination-anchor'], 'map', name);
    assert.deepEqual(paint(turn)['hillshade-illumination-direction'], want, name);
  }
  assert.equal(groundKey(g), groundKey(g, 0));
  assert.notEqual(groundKey(g), groundKey(g, 210));
});

test('kept ground tiles are drawn again only when the zoom enters another quarter level', () => {
  let zoom = 14.1, freed = 0;
  const map = { getZoom: () => zoom, terrain: { tileManager: { freeRtt: () => { freed++; } } } } as unknown as Parameters<typeof redrawGround>[0];
  let step = redrawGround(map, NaN);
  assert.equal(freed, 1);
  for (const [z, want] of [[14.2, 1], [14.3, 2], [14.3, 2], [15, 3], [14.9, 4]]) {
    zoom = z;
    step = redrawGround(map, step);
    assert.equal(freed, want, `zoom ${z}`);
  }
  const flat = { getZoom: () => 14, terrain: null } as unknown as Parameters<typeof redrawGround>[0];
  assert.equal(redrawGround(flat, 0), 56);
});

test('a period line stays out of a far view and comes in at its own strength', () => {
  const line = nearOnly({ id: 'stream', type: 'line', source: 'p-stream63', paint: { 'line-opacity': 0.8, 'line-width': 3 } }) as unknown as { minzoom: number; paint: Record<string, unknown> };
  assert.equal(line.minzoom, 11);
  assert.deepEqual(line.paint, { 'line-opacity': ['interpolate', ['linear'], ['zoom'], 11, 0, 12.5, 0.8], 'line-width': 3 });
  const bare = nearOnly({ id: 'stream', type: 'line', source: 'p-stream63' }) as unknown as { paint: Record<string, unknown> };
  assert.deepEqual(bare.paint['line-opacity'], ['interpolate', ['linear'], ['zoom'], 11, 0, 12.5, 1]);
  const fill = { id: 'water', type: 'fill', source: 'p-stmpy63' } as const;
  assert.equal(nearOnly(fill), fill);
});

test('a donga is drawn as a dry cut in place of the blue of a stream', () => {
  type Line = { id: string; filter?: unknown; paint: Record<string, unknown> };
  const added: Line[] = [], map = { addImage: () => {}, addSource: () => {}, getLayer: () => undefined, addLayer: (o: Line) => added.push(o) };
  const wood = (globalThis as { document?: unknown }).document;
  const g = new Proxy({}, { get: (_, k) => (k === 'getImageData' ? () => ({}) : () => {}), set: () => true });
  (globalThis as { document?: unknown }).document = { createElement: () => ({ getContext: () => g }) };
  try {
    addPeriodLayers(map as unknown as Parameters<typeof addPeriodLayers>[0], { rights: '', layers: { stream63: { type: 'FeatureCollection', features: [] } } });
  } finally {
    (globalThis as { document?: unknown }).document = wood;
  }
  const dry = dongaLayers();
  assert.deepEqual(added.map((l) => l.id), ['stream-c', 'stream', ...dry.map((l) => l.id)]);
  for (const l of added) assert.deepEqual(l.filter, [l.id.startsWith('donga') ? '==' : '!=', ['get', 'KIND'], 'donga'], l.id);
  for (const l of dry) assert.notEqual((l as unknown as Line).paint['line-color'], added[1].paint['line-color']);
});

test("a grass ground's height tiles are read at one zoom, evened as they come, and drawn again with their neighbors", () => {
  const hears: Record<string, (e?: unknown) => void> = {}, source: { calculateTileZoom?: (middle: number) => number } = {}, freed: unknown[] = [];
  const heights = () => ({ dim: 2, stride: 4, data: new Uint32Array(16), redFactor: 256, greenFactor: 1, blueFactor: 1 / 256, baseShift: 32768, backfillBorder: () => {} });
  const tile = (x: number) => ({ tileID: { overscaledZ: 13, canonical: { z: 13, x, y: 5 } }, dem: heights(), neighboringTiles: { a: {} } });
  const a = tile(4), b = tile(5), other = tile(6);
  evenGround({
    on: (name: string, f: (e?: unknown) => void) => { hears[name] = f; },
    getSource: (id: string) => (id === EVEN_SOURCE ? source : undefined),
    transform: { width: 390, height: 844 },
    style: { tileManagers: { [EVEN_SOURCE]: { getTileByID: () => a } } },
    terrain: { tileManager: { freeRtt: (id: unknown) => freed.push(id) } },
  } as never);
  hears['style.load']();
  assert.ok(Math.abs(source.calculateTileZoom!(13) - 13) <= 0.5);
  for (const [sourceId, t] of [[EVEN_SOURCE, a], [EVEN_SOURCE, b], ['dem2', other], [EVEN_SOURCE, undefined]]) hears.sourcedata({ sourceId, tile: t });
  assert.deepEqual([a.dem.redFactor === b.dem.redFactor, a.dem.redFactor !== 256, other.dem.redFactor], [true, true, 256]);
  assert.deepEqual(freed, [a.tileID]);
  // The crag's own tiles keep their relief, since its hill is shaded apart from the field.
  const crag = tile(7);
  hears.sourcedata({ sourceId: CRAG_SOURCE, tile: crag });
  assert.equal(crag.dem.redFactor, 256);
});
