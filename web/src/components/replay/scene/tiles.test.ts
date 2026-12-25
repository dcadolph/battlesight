// Tests for the ground tiles held ahead of the camera: what a tile manager is asked to keep and what
// it draws of that. Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/tiles.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { coarseOf, heldIn, holdAhead, tilesFor } from './tiles.ts';
import type { TileId, Tiles } from './tiles.ts';

/** tile returns a tile's name at a zoom level. */
const tile = (key: string, z = 14): TileId => ({ key, overscaledZ: z, scaledTo: (to) => tile(`${key}@${to}`, to) });

/** Fake is a tile manager that keeps what its view asks for and draws all it holds. */
interface Fake extends Tiles {
  asked: string[];
  view: TileId[];
  kept: Record<string, TileId>;
}

/** manager returns a tile manager whose view asks for ids. */
function manager(ids: TileId[]): Fake {
  return {
    asked: [], view: ids, kept: {}, used: true, usedForTerrain: false, tileSize: 256,
    _source: { type: 'raster-dem', tileSize: 256, minzoom: 8, maxzoom: 15 },
    update(this: Fake) { this.kept = this._updateRetainedTiles(this.view, this.view[0]?.overscaledZ ?? 14); },
    getTileByID: () => undefined,
    getVisibleCoordinates(this: Fake) { return Object.values(this.kept); },
    _updateRetainedTiles: (ideal) => Object.fromEntries(ideal.map((id) => [id.key, id])),
    _addTile(this: Fake, id) { this.asked.push(id.key); return id; },
  };
}

/** named returns some tiles by their names. */
const named = (...ids: TileId[]) => new Map(ids.map((id) => [id.key, id]));

test('a tile held ahead is loaded and kept, and is not drawn until the view needs it', () => {
  const m = manager([tile('a'), tile('b')]);
  holdAhead(m, named(tile('b'), tile('c')));
  m.update(null);
  assert.deepEqual(m.asked, ['c'], 'the view asks for its own tiles itself');
  assert.deepEqual(Object.keys(m.kept).sort(), ['a', 'b', 'c']);
  assert.deepEqual(m.getVisibleCoordinates().map((id) => id.key), ['a', 'b']);
  // The camera turns, and the tile is drawn the frame it comes into view.
  m.view = [tile('b'), tile('c')];
  m.update(null);
  assert.deepEqual(m.getVisibleCoordinates().map((id) => id.key), ['b', 'c']);
  assert.deepEqual(m.asked, ['c'], 'it is already there');
});

test('a coarse tile named as under is drawn beside the sharp ones', () => {
  const m = manager([tile('a')]);
  holdAhead(m, named(tile('c'), tile('low')), new Set(['low']));
  m.update(null);
  assert.deepEqual(m.getVisibleCoordinates().map((id) => id.key), ['a', 'low']);
});

test('a coarse tile far finer than a wide view is held and is not drawn', () => {
  const m = manager([tile('wide', 6)]);
  holdAhead(m, named(tile('near', 9), tile('fine', 10)), new Set(['near', 'fine']), 3);
  m.update(null);
  assert.deepEqual(Object.keys(m.kept).sort(), ['fine', 'near', 'wide']);
  assert.deepEqual(m.getVisibleCoordinates().map((id) => id.key), ['wide', 'near']);
});

test('a new hold replaces the last, and an empty one lets every tile go', () => {
  const m = manager([tile('a')]);
  holdAhead(m, named(tile('c')));
  holdAhead(m, named(tile('d')));
  m.update(null);
  assert.deepEqual(Object.keys(m.kept), ['a', 'd']);
  holdAhead(m, new Map());
  m.update(null);
  assert.deepEqual(Object.keys(m.kept), ['a']);
});

test('reading the tiles of another camera asks for nothing and changes nothing', () => {
  const m = manager([tile('a'), tile('b')]);
  holdAhead(m, named(tile('c')));
  m.update(null);
  m.asked = [];
  const kept = m.kept;
  assert.deepEqual(tilesFor(m, null).map((id) => id.key), ['a', 'b']);
  assert.deepEqual(m.asked, []);
  assert.equal(m.kept, kept);
});

test('the coarse ground is a few levels up, and never past the least zoom of its source', () => {
  assert.deepEqual(coarseOf([tile('a', 14)], 8).map((id) => id.overscaledZ), [11]);
  assert.deepEqual(coarseOf([tile('a', 9)], 8).map((id) => id.overscaledZ), [8]);
  assert.deepEqual(coarseOf([], 8), []);
});

test('the ground is in once every tile held ahead has arrived or failed', () => {
  const m = manager([]), state: Record<string, string> = {};
  m.getTileByID = (k) => (state[k] ? { hasData: () => state[k] === 'loaded', state: state[k] } : undefined);
  assert.ok(heldIn(m), 'nothing held');
  holdAhead(m, named(tile('a'), tile('b')));
  assert.ok(!heldIn(m));
  state.a = 'loaded';
  state.b = 'loading';
  assert.ok(!heldIn(m));
  state.b = 'errored';
  assert.ok(heldIn(m));
});
