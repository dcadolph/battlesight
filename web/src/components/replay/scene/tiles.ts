// The ground tiles a map is asked to keep past the ones its view needs, and which of them it draws.
// This reads and wraps the map library's own tile managers, and no canvas or map is touched.

/** TileId is a tile's name in the map library. */
export interface TileId {
  key: string;
  overscaledZ: number;
  scaledTo: (z: number) => TileId;
}

/** Tiles is the part of the map library's tile manager this reads, one for each source. Present in
 * MapLibre 5.24. */
export interface Tiles {
  used: boolean;
  usedForTerrain: boolean;
  tileSize: number;
  _source: { type: string; tileSize: number; minzoom: number; maxzoom: number; calculateTileZoom?: unknown };
  update: (tr: unknown, terrain?: unknown) => void;
  getTileByID: (key: string) => { hasData: () => boolean; state: string } | undefined;
  getVisibleCoordinates: (symbols?: boolean) => TileId[];
  _updateRetainedTiles: (ideal: TileId[], zoom: number) => Record<string, TileId>;
  _addTile: (id: TileId) => unknown;
}

/** Hold is what a tile manager is asked to keep: the tiles in want, and the keys of the ones among
 * them that it draws under the rest, in a view no more than finer zoom levels wider than them. */
interface Hold {
  want: Map<string, TileId>;
  under: Set<string>;
  finer: number;
}

/** holds keeps what each tile manager is asked to hold, by the manager. */
const holds = new WeakMap<Tiles, Hold>();

/** holdAhead makes a tile manager load and keep the tiles in want beside the ones its view needs. A
 * tile it only holds is left out of what it draws, unless under names it and it is no more than finer
 * zoom levels finer than the view. */
export function holdAhead(m: Tiles, want: Map<string, TileId>, under = new Set<string>(), finer = Infinity): void {
  const had = holds.has(m);
  holds.set(m, { want, under, finer });
  if (had) return;
  const retain = m._updateRetainedTiles.bind(m), visible = m.getVisibleCoordinates.bind(m);
  let spare = new Set<string>();
  m._updateRetainedTiles = (ideal, zoom) => {
    const keep = retain(ideal, zoom);
    spare = new Set();
    const hold = holds.get(m)!;
    for (const [key, id] of hold.want) {
      if (keep[key]) continue;
      m._addTile(id);
      keep[key] = id;
      if (!hold.under.has(key) || id.overscaledZ > zoom + hold.finer) spare.add(key);
    }
    return keep;
  };
  m.getVisibleCoordinates = (symbols) => visible(symbols).filter((id) => !spare.has(id.key));
}

/** tilesFor returns the tiles a manager would ask for under a camera, by the manager's own rule,
 * with nothing asked for and nothing about the manager changed. */
export function tilesFor(m: Tiles, tr: unknown, terrain?: unknown): TileId[] {
  const none = () => {};
  let ids: TileId[] = [];
  const probe = Object.assign(Object.create(m) as Tiles, {
    updateCacheSize: none, handleWrapJump: none, fire: none, _cleanUpRasterTiles: none, _cleanUpVectorTiles: none, _rasterFadeDuration: 0,
    _updateRetainedTiles: (ideal: TileId[]) => {
      ids = ideal;
      return {};
    },
  });
  probe.update(tr, terrain);
  return ids;
}

/** COARSE_LEVELS is how many zoom levels above the ground it stands in for the coarse ground is. */
export const COARSE_LEVELS = 3;

/** coarseOf returns the tiles COARSE_LEVELS above ids, none above the source's least zoom. */
export function coarseOf(ids: TileId[], minzoom: number): TileId[] {
  return ids.map((id) => id.scaledTo(Math.max(minzoom, Math.min(id.overscaledZ, id.overscaledZ - COARSE_LEVELS))));
}

/** heldIn reports that every tile a manager holds ahead has arrived or failed. */
export function heldIn(m: Tiles): boolean {
  return [...(holds.get(m)?.want.keys() ?? [])].every((k) => {
    const t = m.getTileByID(k);
    return !!t && (t.hasData() || t.state === 'errored');
  });
}
