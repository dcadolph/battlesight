// The ground ahead of the camera. The map asks for a ground tile on the frame that first shows it,
// so a turn swept bare green over the edge until the tile arrived. In the story the camera's path
// is known, so this loads the tiles the next seconds will show, a coarse copy of the ground the
// whole chapter stands on, and a tile past every edge of a still view. Tiles held ahead are not
// drawn. The map draws one the frame it comes into view, and draws the coarse copy, or the ground it
// last showed there, under any tile that is still on its way.

import type maplibregl from 'maplibre-gl';

import { transformAt } from './project';
import type { Transform } from './project';
import { COARSE_LEVELS, coarseOf, heldIn, holdAhead, tilesFor } from './tiles';
import type { TileId, Tiles } from './tiles';
import type { Rig } from './types';

/** NEAR_MS is how much of the camera's path has its ground loaded ahead, read every NEAR_STEP_MS. */
export const NEAR_MS = 5000;
export const NEAR_STEP_MS = 250;

/** COARSE_STEP_MS is how often the whole chapter's path is read for the coarse ground. */
export const COARSE_STEP_MS = 1000;

/** RIM_PX is how far past every edge a still view's ground is loaded, one height tile. */
export const RIM_PX = 256;

/** kindOf names what a manager's tiles depend on, so managers of one kind share one reading. */
function kindOf(m: Tiles): string {
  const s = m._source;
  return [s.type, m.usedForTerrain ? m.tileSize : s.tileSize, s.minzoom, s.maxzoom, m.usedForTerrain, !!s.calculateTileZoom].join('|');
}

/** Reading holds the tiles a camera needs, by the kind of manager and then by tile. */
type Reading = Map<string, TileId[]>;

/** Path is the story camera's way through a chapter. */
export interface Path {
  /** at is the camera at a scene time, t the scene time now, and end the chapter's last, in ms. */
  at: (t: number) => Rig;
  t: number;
  end: number;
}

/** Inner is the part of the map this reads. */
interface Inner {
  transform: Transform;
  terrain?: unknown;
  style?: { tileManagers?: Record<string, Tiles> };
}

/** GroundAhead keeps one map's ground loaded ahead of its camera, one reading each frame. */
export class GroundAhead {
  private key = '';
  private near = new Map<number, Reading>();
  private coarse: Reading = new Map();
  private coarseAt = 0;
  private rim: Reading = new Map();
  private rimAt = '';
  private still = '';
  private clear = false;

  /** drop lets go of every tile held ahead. */
  drop(map: maplibregl.Map): void {
    this.reset('');
    this.hold(managersOf(map));
  }

  /** step reads the ground one more moment of the path needs, soonest first, then the coarse ground
   * under the rest of the chapter, then the ground past the edges of a still view. key names the
   * chapter, the camera mode, and the stage's size: a change of any starts over. A null path is a
   * camera the viewer moves by hand. clear keeps the coarse ground of the close views out of a far wider
   * one, where its hills show as specks. */
  step(map: maplibregl.Map, key: string, path: Path | null, clear = false): void {
    this.clear = clear;
    const inner = map as unknown as Inner, all = managersOf(map);
    if (!all.length) return;
    if (key !== this.key) this.reset(key);
    let fresh = false;
    if (path) {
      const now = Math.floor(path.t / NEAR_STEP_MS), last = Math.floor(Math.min(path.end, path.t + NEAR_MS) / NEAR_STEP_MS);
      for (const k of this.near.keys()) if (k < now || k > last) { this.near.delete(k); fresh = true; }
      for (let k = now; k <= last; k++) {
        if (this.near.has(k)) continue;
        this.near.set(k, read(all, transformAt(map, path.at(k * NEAR_STEP_MS)), inner.terrain));
        this.hold(all);
        return;
      }
      if (this.coarseAt <= path.end) {
        const seen = read(all, transformAt(map, path.at(this.coarseAt)), inner.terrain);
        for (const m of all) {
          const kind = kindOf(m), has = this.coarse.get(kind) ?? [], keys = new Set(has.map((id) => id.key)), ids = seen.get(kind);
          if (!ids) continue;
          seen.delete(kind);
          for (const id of coarseOf(ids, m._source.minzoom)) {
            if (keys.has(id.key)) continue;
            keys.add(id.key);
            has.push(id);
          }
          this.coarse.set(kind, has);
        }
        this.coarseAt += COARSE_STEP_MS;
        this.hold(all);
        return;
      }
    } else if (this.near.size) {
      this.near.clear();
      fresh = true;
    }
    const tr = inner.transform, c = tr.center;
    const view = [c.lng, c.lat, tr.zoom, tr.pitch, tr.bearing].join('|'), still = view === this.still;
    this.still = view;
    if (still && view !== this.rimAt && this.loaded(all)) {
      const wide = tr.clone();
      wide.resize(tr.width + 2 * RIM_PX, tr.height + 2 * RIM_PX);
      this.rim = read(all, wide, inner.terrain);
      this.rimAt = view;
      fresh = true;
    }
    if (fresh) this.hold(all);
  }

  /** reset starts over under a new key. */
  private reset(key: string): void {
    this.key = key;
    this.near.clear();
    this.coarse = new Map();
    this.coarseAt = 0;
    this.rim = new Map();
    this.rimAt = '';
  }

  /** hold asks each manager to hold everything read so far for its kind. The coarse height tiles are
   * drawn under the sharp ones, since the map can miss an edge tile for a frame. */
  private hold(all: Tiles[]): void {
    for (const m of all) {
      const kind = kindOf(m), want = new Map<string, TileId>();
      for (const r of [this.coarse, ...this.near.values(), this.rim]) for (const id of r.get(kind) ?? []) want.set(id.key, id);
      holdAhead(m, want, new Set(m._source.type === 'raster-dem' ? this.coarse.get(kind)?.map((id) => id.key) : []), this.clear ? COARSE_LEVELS : Infinity);
    }
  }

  /** loaded reports that every tile held ahead has arrived or failed. */
  private loaded(all: Tiles[]): boolean {
    return all.every(heldIn);
  }
}

/** managersOf returns the tile managers whose tiles make up the drawn ground. An image source has
 * one tile, which is always loaded. */
function managersOf(map: maplibregl.Map): Tiles[] {
  return Object.values((map as unknown as Inner).style?.tileManagers ?? {}).filter((m) => (m.used || m.usedForTerrain) && m._source?.type !== 'image');
}

/** read returns the tiles every kind of manager needs under a camera. */
function read(all: Tiles[], tr: Transform, terrain: unknown): Reading {
  const out: Reading = new Map();
  for (const m of all) {
    const kind = kindOf(m);
    if (!out.has(kind)) out.set(kind, tilesFor(m, tr, terrain ?? undefined));
  }
  return out;
}
