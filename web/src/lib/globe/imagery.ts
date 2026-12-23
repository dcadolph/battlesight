import { useEffect, useState, useSyncExternalStore } from 'react';
import type { GlobeMethods } from 'react-globe.gl';
import * as THREE from 'three';

import { HI_RES_EARTH, TOPOLOGY_BUMP } from '../../data/cities';
import { allSettled, capLifted, levelBase, levelThresholds } from './levels';
import { fadeOpacity, loadPicture, retryWait } from './picture';
import { BASE_OCEAN } from './seams';
import { drawUnderlayFirst, underlayGeometry } from './underlay';

// IMAGERY_LAYER is the EOX Sentinel-2 cloudless WMTS layer the globe streams.
// EOX publishes the 2016 and 2017 layers under CC BY 4.0 and later years under
// a non-commercial share-alike license, which is not used. The 2017 layer is
// not a global mosaic: it serves blank white tiles over much of Africa and
// Asia. The 2016 layer covers the whole planet.
export const IMAGERY_LAYER = 's2cloudless_3857';

// IMAGERY_TILE_PREFIX is the WMTS tile path up to the zoom level, in the Web
// Mercator tile matrix set g.
const IMAGERY_TILE_PREFIX = `https://tiles.maps.eox.at/wmts/1.0.0/${IMAGERY_LAYER}/default/g/`;

// earthTileUrl returns the Sentinel-2 cloudless tile for a Web Mercator x, y
// and zoom level.
export const earthTileUrl = (x: number, y: number, level: number): string =>
  `${IMAGERY_TILE_PREFIX}${level}/${y}/${x}.jpg`;

// IMAGERY_ATTRIBUTION is the attribution EOX publishes for IMAGERY_LAYER in
// its WMTS capabilities, verbatim. IMAGERY_LINKS holds the two links that
// string names.
export const IMAGERY_ATTRIBUTION =
  'EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH (Contains modified Copernicus ' +
  'Sentinel data 2016) released under Creative Commons Attribution 4.0 International License.';
export const IMAGERY_LINKS = {
  eox: 'https://cloudless.eox.at',
  license: 'https://creativecommons.org/licenses/by/4.0/',
};

// IMAGERY_MAX_LEVEL caps the tile zoom level. Below the camera floor the
// tactical map takes over, so deeper tiles would never be seen.
export const IMAGERY_MAX_LEVEL = 12;

// CAMERA_FLOOR_ALTITUDE is the lowest camera altitude, in globe radii, the
// orbit controls allow. 0.06 is about 380 km above the surface.
export const CAMERA_FLOOR_ALTITUDE = 0.06;

// TILE_ERROR_WINDOW_MS and TILE_ERROR_LIMIT set the fallback trip: more than
// TILE_ERROR_LIMIT tiles that run out of retries inside the window turn tiles
// off for the session.
const TILE_ERROR_WINDOW_MS = 10_000;
const TILE_ERROR_LIMIT = 12;

// tileErrorTimes holds the timestamps of recent tile load failures.
let tileErrorTimes: number[] = [];
// tilesFailed records that the fallback tripped. It never resets in a session.
let tilesFailed = false;
// listeners are notified once when tilesFailed flips.
const listeners = new Set<() => void>();

// countTileFailure records an imagery tile that ran out of retries and trips
// the fallback when too many do inside the window.
function countTileFailure(): void {
  if (tilesFailed) return;
  const now = performance.now();
  tileErrorTimes = tileErrorTimes.filter((t) => now - t < TILE_ERROR_WINDOW_MS);
  tileErrorTimes.push(now);
  if (tileErrorTimes.length <= TILE_ERROR_LIMIT) return;
  tilesFailed = true;
  console.warn(
    `globe imagery: ${tileErrorTimes.length} tiles failed in ${TILE_ERROR_WINDOW_MS / 1000} s: ` +
      'falling back to the stock texture',
  );
  listeners.forEach((fn) => fn());
}

// subscribeTilesFailed registers fn for the fallback trip.
function subscribeTilesFailed(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// IMAGERY_READY_CAP_MS bounds how long the first-load imagery cue waits for
// tiles. It never clears the cue before the whole-earth base picture is in.
const IMAGERY_READY_CAP_MS = 30_000;

// imageryReady records that the first globe imagery painted. It never resets
// in a session, so the cue shows on first load only.
let imageryReady = false;
// basePictureReady records that the whole-earth picture under the tiles is
// loaded and decoded.
let basePictureReady = false;
// readyCapPassed records that IMAGERY_READY_CAP_MS ran out.
let readyCapPassed = false;
// readyWatcherInstalled guards the one-time loading manager hook.
let readyWatcherInstalled = false;
// readyListeners are notified once when imageryReady flips.
const readyListeners = new Set<() => void>();

// markImageryReady flips imageryReady once and notifies its subscribers.
function markImageryReady(): void {
  if (imageryReady) return;
  imageryReady = true;
  readyListeners.forEach((fn) => fn());
}

// markBasePictureReady records the base picture, and clears the cue at once
// when the wait for tiles has already run out.
function markBasePictureReady(): void {
  basePictureReady = true;
  if (readyCapPassed) markImageryReady();
}

// installImageryReadyWatcher marks imagery ready the first time three.js's
// default loading manager drains its queue after the base picture and at
// least one imagery tile loaded. A drained queue means every texture requested so far, tiles and
// globe dressing alike, is on the sphere.
function installImageryReadyWatcher(): void {
  if (readyWatcherInstalled) return;
  readyWatcherInstalled = true;
  const manager = THREE.DefaultLoadingManager;
  const failedTiles = new Set<string>();
  let tileLoaded = false;
  const previousError = manager.onError;
  manager.onError = (url: string) => {
    previousError?.call(manager, url);
    if (url.startsWith(IMAGERY_TILE_PREFIX)) failedTiles.add(url);
  };
  const previousProgress = manager.onProgress;
  manager.onProgress = (url: string, loaded: number, total: number) => {
    previousProgress?.call(manager, url, loaded, total);
    if (url.startsWith(IMAGERY_TILE_PREFIX) && !failedTiles.has(url)) tileLoaded = true;
    if (basePictureReady && tileLoaded && loaded === total) markImageryReady();
  };
  setTimeout(() => {
    if (imageryReady) return;
    readyCapPassed = true;
    console.warn(
      `globe imagery: not ready after ${IMAGERY_READY_CAP_MS / 1000} s: ` +
        (basePictureReady ? 'clearing the loading cue' : 'waiting for the base picture'),
    );
    if (basePictureReady) markImageryReady();
  }, IMAGERY_READY_CAP_MS);
}

// subscribeImageryReady registers fn for the imageryReady flip.
function subscribeImageryReady(fn: () => void): () => void {
  readyListeners.add(fn);
  return () => readyListeners.delete(fn);
}

// useImageryReady reports whether the first globe imagery has painted.
export function useImageryReady(): boolean {
  return useSyncExternalStore(subscribeImageryReady, () => imageryReady);
}

// TileEngine is the slice of the three-slippy-map-globe instance this app
// touches: the group that receives tile meshes, its level controls, and the
// call that tells it where the camera is.
export type TileEngine = THREE.Object3D & {
  thresholds: number[];
  maxLevel: number;
  updatePov: (camera: THREE.Camera) => void;
};

// tileEngineOf finds the three-slippy-map-globe instance in the scene. It is
// the only object carrying both a thresholds array and a maxLevel.
export function tileEngineOf(scene: THREE.Scene): TileEngine | undefined {
  let found: TileEngine | undefined;
  scene.traverse((obj) => {
    const o = obj as Partial<TileEngine>;
    if (!found && Array.isArray(o.thresholds) && typeof o.maxLevel === 'number') {
      found = obj as TileEngine;
    }
  });
  return found;
}

// stockSphereHasMap reports whether the hidden stock sphere has its texture,
// so the fallback can show it without a frame of untextured shader.
function stockSphereHasMap(scene: THREE.Scene): boolean {
  let has = false;
  scene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    const mat = mesh.material as THREE.MeshPhongMaterial | undefined;
    if (mesh.isMesh && mat?.isMeshPhongMaterial && mat.map) has = true;
  });
  return has;
}

// PLANET_FIRST_LEVEL and PLANET_CAP_LEVEL bound the tile level of a
// whole-planet framing, a camera a globe radius or more out. With far-side
// tiles held back, the landing measured about 140 tiles at level 4 and 500 at
// level 5 over its first 45 s of flight and spin, and level 6 would ask for
// about four times level 5. Level 4 fills in a few seconds, so a framing
// stops there until every level 4 tile asked for has settled, then sharpens
// to level 5 over the level 4 tiles, which the engine keeps behind the new
// ones.
const PLANET_FIRST_LEVEL = 4;
const PLANET_CAP_LEVEL = 5;

// globeLevelBase returns the level base of a globe's canvas and camera.
function globeLevelBase(globe: GlobeMethods): number {
  const camera = globe.camera() as THREE.PerspectiveCamera;
  return levelBase(globe.renderer().domElement.height, camera.fov);
}

// TILE_RETRIES and TILE_RETRY_MS set how a failed tile load is retried: up
// to TILE_RETRIES more tries, the first after TILE_RETRY_MS and each next
// one after twice the wait. The base picture has nothing behind it, so it is
// tried until it arrives, at most RETRY_WAIT_LIMIT_MS apart.
const TILE_RETRIES = 3;
const TILE_RETRY_MS = 1_500;
const RETRY_WAIT_LIMIT_MS = 24_000;

// retryInstalled guards the one-time TextureLoader hook.
let retryInstalled = false;

// tilesAsked and tilesSettled count imagery tile loads by level: asked when
// the engine requests one, settled when it loads or runs out of retries.
const tilesAsked = new Map<number, number>();
const tilesSettled = new Map<number, number>();
// settleListeners are told each time a tile settles.
const settleListeners = new Set<() => void>();

// tileLevel returns the zoom level in an imagery tile URL.
function tileLevel(url: string): number {
  return Number(url.slice(IMAGERY_TILE_PREFIX.length).split('/')[0]);
}

// levelFilled reports whether every tile asked for at level has settled,
// with at least one asked.
function levelFilled(level: number): boolean {
  return allSettled(tilesAsked.get(level) ?? 0, tilesSettled.get(level) ?? 0);
}

// planetCapLifted records that level 4 has filled once, which lifts the
// planet cap for the rest of the session. The counts are shared by every
// globe, so a replay globe asking for level 4 tiles later would otherwise
// put the cap back the next time thresholds are set, and the engine drops
// every tile above the level it falls to.
let planetCapLifted = false;

// planetCap returns the level a whole-planet framing is capped at now.
function planetCap(): number {
  planetCapLifted = capLifted(planetCapLifted, levelFilled(PLANET_FIRST_LEVEL));
  return planetCapLifted ? PLANET_CAP_LEVEL : PLANET_FIRST_LEVEL;
}

// tuned holds the globes tuneGlobe has set up, so the far-side gate can ask
// where each camera is. A globe leaves the set once its canvas is gone.
const tuned = new Set<GlobeMethods>();

// FAR_SIDE_POLL_MS is how often held tiles are checked against the cameras.
const FAR_SIDE_POLL_MS = 300;

// heldTiles are tile loads waiting for their tile to turn toward a camera.
let heldTiles: { url: string; start: () => void }[] = [];
// heldTimer polls heldTiles while any are waiting.
let heldTimer: ReturnType<typeof setInterval> | undefined;

// tilePoints returns the latitude and longitude of a Web Mercator tile's
// four corners and its center.
function tilePoints(x: number, y: number, level: number): [number, number][] {
  const n = 2 ** level;
  const lng = (i: number) => (i / n) * 360 - 180;
  const lat = (j: number) => THREE.MathUtils.radToDeg(Math.atan(Math.sinh(Math.PI * (1 - (2 * j) / n))));
  return [
    [lat(y), lng(x)],
    [lat(y), lng(x + 1)],
    [lat(y + 1), lng(x)],
    [lat(y + 1), lng(x + 1)],
    [lat(y + 0.5), lng(x + 0.5)],
  ];
}

// arcDegrees returns the great-circle angle between two points, in degrees.
function arcDegrees(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const r = THREE.MathUtils.degToRad;
  const cos =
    Math.sin(r(lat1)) * Math.sin(r(lat2)) + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.cos(r(lng1 - lng2));
  return THREE.MathUtils.radToDeg(Math.acos(Math.min(1, Math.max(-1, cos))));
}

// tileFacing reports whether an imagery tile can be seen by any tuned globe:
// a corner or the center lies inside the camera's horizon, widened by half
// the tile's width so an edge that crosses the horizon between its corners
// still counts. With no globe tuned yet every tile counts.
function tileFacing(url: string): boolean {
  const [level, y, x] = url.slice(IMAGERY_TILE_PREFIX.length).replace('.jpg', '').split('/').map(Number);
  const points = tilePoints(x, y, level);
  const margin = 180 / 2 ** level;
  let anyLive = false;
  for (const globe of tuned) {
    if (!globe.renderer().domElement.isConnected) {
      tuned.delete(globe);
      continue;
    }
    anyLive = true;
    const pov = globe.pointOfView();
    const horizon = THREE.MathUtils.radToDeg(Math.acos(1 / (1 + pov.altitude))) + margin;
    if (points.some(([lat, lng]) => arcDegrees(lat, lng, pov.lat, pov.lng) < horizon)) return true;
  }
  return !anyLive;
}

// releaseHeldTiles starts every held tile that now faces a camera, and stops
// polling once none are held.
function releaseHeldTiles(): void {
  const waiting: typeof heldTiles = [];
  for (const held of heldTiles) {
    if (tilesFailed || tileFacing(held.url)) held.start();
    else waiting.push(held);
  }
  heldTiles = waiting;
  if (heldTiles.length === 0 && heldTimer !== undefined) {
    clearInterval(heldTimer);
    heldTimer = undefined;
  }
}

// settleTile counts a settled tile and tells the listeners.
function settleTile(level: number): void {
  tilesSettled.set(level, (tilesSettled.get(level) ?? 0) + 1);
  settleListeners.forEach((fn) => fn());
}

// UPLOAD_RETRIES caps how many fresh copies of a tile whose upload failed
// are fetched.
const UPLOAD_RETRIES = 3;

// uploadFailed reports whether the last WebGL call on any tuned globe
// raised INVALID_VALUE, the error Chrome raises when it cannot read an
// image's pixels at upload ("bad image data"). Reading the error also
// clears it.
function uploadFailed(): boolean {
  let failed = false;
  for (const globe of tuned) {
    const gl = globe.renderer().getContext();
    if (gl.getError() === gl.INVALID_VALUE) failed = true;
  }
  return failed;
}

// watchUpload replaces a tile texture's image with a fresh copy when its
// upload fails. Chrome now and then refuses the pixels of a tile image that
// loaded and decodes fine, the same image fails every upload after, and
// three.js marks the texture uploaded all the same, so the tile would stay
// black for the rest of the session. The copy skips the browser's cache, so
// it is fetched and decoded anew. three.js calls onUpdate at the end
// of each upload, while the error the upload raised is still pending.
function watchUpload(texture: THREE.Texture<HTMLImageElement>, url: string): void {
  let copies = 0;
  texture.onUpdate = () => {
    if (!uploadFailed() || copies >= UPLOAD_RETRIES) return;
    copies++;
    loadPicture(url, { fresh: true }).then(
      (image) => {
        texture.image = image;
        texture.needsUpdate = true;
      },
      (err: unknown) => console.warn('globe imagery: fresh tile copy failed:', err),
    );
  };
}

// loadWhole loads a picture into a new texture, trying again after a failed
// or cut-off try until giveUp says to stop. It reports to three.js's default
// loading manager the way three.js's own image loader does, so the ready
// watcher sees these loads too.
function loadWhole(
  url: string,
  giveUp: (failedTries: number) => boolean,
  onLoad: (texture: THREE.Texture<HTMLImageElement>) => void,
  onGiveUp: (err: unknown) => void,
): void {
  const manager = THREE.DefaultLoadingManager;
  let failedTries = 0;
  const attempt = async () => {
    manager.itemStart(url);
    let image: HTMLImageElement | undefined;
    try {
      image = await loadPicture(url, { fresh: failedTries > 0 });
    } catch (err) {
      failedTries++;
      if (giveUp(failedTries)) onGiveUp(err);
      else setTimeout(attempt, retryWait(failedTries, TILE_RETRY_MS, RETRY_WAIT_LIMIT_MS));
      manager.itemError(url);
    }
    try {
      if (!image) return;
      const texture = new THREE.Texture(image);
      texture.needsUpdate = true;
      onLoad(texture);
    } finally {
      manager.itemEnd(url);
    }
  };
  void attempt();
}

// installTileRetry hooks imagery tile loads in four ways. Only a picture that
// arrived whole and is decoded reaches the engine, so a tile cut off on the
// way never paints its missing part gray: the coarser tiles or the underlay
// show in its place. A failed load tries again: the tile engine marks a tile
// as loading when it asks for it and clears the mark only on success, so
// without a retry one dropped request leaves a coarse patch for the rest of
// the session. A tile whose upload fails gets a fresh copy of its image
// (watchUpload). And a tile on the far side of the planet waits until it
// turns toward a camera: the engine tests tiles against the view frustum
// only, which takes in the whole planet, back included, at every whole-planet
// framing. The engine creates its own TextureLoader, so the hook goes on the
// prototype, and it touches only imagery tiles and the base picture. The
// engine ignores the texture load returns. Only a tile that runs out of
// retries counts toward the fallback trip.
function installTileRetry(): void {
  if (retryInstalled) return;
  retryInstalled = true;
  const proto = THREE.TextureLoader.prototype;
  const load = proto.load;
  proto.load = function (this: THREE.TextureLoader, url, onLoad, onProgress, onError) {
    if (url === HI_RES_EARTH) {
      loadWhole(url, () => false, (texture) => onLoad?.(texture), () => undefined);
      return new THREE.Texture<HTMLImageElement>();
    }
    if (typeof url !== 'string' || !url.startsWith(IMAGERY_TILE_PREFIX)) {
      return load.call(this, url, onLoad, onProgress, onError);
    }
    const level = tileLevel(url);
    const start = () => {
      tilesAsked.set(level, (tilesAsked.get(level) ?? 0) + 1);
      loadWhole(
        url,
        (failedTries) => tilesFailed || failedTries > TILE_RETRIES,
        (texture) => {
          watchUpload(texture, url);
          onLoad?.(texture);
          settleTile(level);
        },
        (err) => {
          onError?.(err);
          countTileFailure();
          settleTile(level);
        },
      );
    };
    if (tilesFailed || tileFacing(url)) {
      start();
    } else {
      heldTiles.push({ url, start });
      heldTimer ??= setInterval(releaseHeldTiles, FAR_SIDE_POLL_MS);
    }
    return new THREE.Texture<HTMLImageElement>();
  };
}

// TILE_FADE_MS is how long a new tile takes to fade in over what is under it.
const TILE_FADE_MS = 200;

// TILE_FADE_ORDER draws fading tiles before every other see-through object,
// so country fills and markers stay on top of them.
const TILE_FADE_ORDER = -1;

// fadeTileIn fades a tile in from the first frame it is drawn, over the
// coarser tiles or the underlay beneath it, then makes it solid again.
export function fadeTileIn(tile: THREE.Mesh<THREE.BufferGeometry, THREE.Material>): void {
  const { material, renderOrder } = tile;
  let startedAt: number | undefined;
  material.transparent = true;
  material.opacity = 0;
  tile.renderOrder = TILE_FADE_ORDER;
  tile.onBeforeRender = () => {
    const now = performance.now();
    startedAt ??= now;
    material.opacity = fadeOpacity(now - startedAt, TILE_FADE_MS);
    if (material.opacity < 1) return;
    material.transparent = false;
    material.needsUpdate = true;
    tile.renderOrder = renderOrder;
    tile.onBeforeRender = () => undefined;
  };
}

// UNDERLAY_NAME names the underlay sphere in the scene.
export const UNDERLAY_NAME = 'imagery-underlay';

// UNDERLAY_SCALE sets the underlay sphere's radius against the tiles'. It
// sits just under the tiles and above the engine's black back layer at 0.99.
const UNDERLAY_SCALE = 0.997;

// UNDERLAY_TINT darkens the whole underlay as its ocean needs. Ocean is most
// of what a gap shows, so the tint matches it and lets land run a little dark.
const UNDERLAY_TINT = new THREE.Color(...BASE_OCEAN);

// basePictures holds each tile engine's base picture once it has loaded, and
// basePictureWaiters the function waiting for one that has not.
const basePictures = new WeakMap<THREE.Object3D, THREE.Texture>();
const basePictureWaiters = new WeakMap<THREE.Object3D, (picture: THREE.Texture) => void>();

// onBasePicture hands fn the engine's base picture, now or when it loads. Each
// engine has its own, so no picture is uploaded twice. One fn waits at a time.
export function onBasePicture(engine: THREE.Object3D, fn: (picture: THREE.Texture) => void): void {
  const picture = basePictures.get(engine);
  if (picture) fn(picture);
  else basePictureWaiters.set(engine, fn);
}

// addUnderlay puts the self-hosted Earth texture on a sphere just under the
// tiles, so a tile that has not arrived shows the planet rather than the
// engine's black back layer. Its 4096 texels around the equator match tile
// level 4. It joins the engine, so it hides with the tiles on the fallback.
function addUnderlay(engine: TileEngine, radius: number): void {
  if (engine.getObjectByName(UNDERLAY_NAME)) return;
  const material = new THREE.MeshLambertMaterial({ color: UNDERLAY_TINT });
  new THREE.TextureLoader().load(HI_RES_EARTH, (texture) => {
    texture.colorSpace = THREE.SRGBColorSpace;
    material.map = texture;
    material.needsUpdate = true;
    basePictures.set(engine, texture);
    basePictureWaiters.get(engine)?.(texture);
    markBasePictureReady();
  });
  const underlay = new THREE.Mesh(underlayGeometry(radius * UNDERLAY_SCALE), material);
  underlay.name = UNDERLAY_NAME;
  drawUnderlayFirst(underlay, engine);
  engine.add(underlay);
}

// relevelers holds, for each tuned globe, the function that sets its level
// thresholds again and has its tile engine pick its level at once.
const relevelers = new WeakMap<GlobeMethods, () => void>();

// tuneGlobe applies the camera floor, the tile engine's level limits, and
// the underlay to a ready globe. The globe reports ready before its layers
// join the scene, so the engine lookup retries every frame, which also
// catches it before the first tiles are requested. The level thresholds
// follow the canvas height, so they are set again whenever the canvas
// changes size, and once more when level 4 has filled, to lift the planet
// level cap. The engine picks its level only when told where the camera is,
// which the globe does only when the camera moves, so each change of
// thresholds tells it at once: a camera at rest would otherwise keep the old
// level until the viewer touches the globe.
export function tuneGlobe(globe: GlobeMethods | undefined): void {
  if (!globe) return;
  installTileRetry();
  tuned.add(globe);
  try {
    globe.controls().minDistance = globe.getGlobeRadius() * (1 + CAMERA_FLOOR_ALTITUDE);
  } catch (err) {
    console.warn('globe imagery: camera floor skipped:', err);
  }
  let attempts = 0;
  const tryEngine = () => {
    attempts++;
    try {
      const engine = tileEngineOf(globe.scene());
      if (!engine) {
        if (attempts < 120) requestAnimationFrame(tryEngine);
        else console.warn('globe imagery: tile engine not found: default levels kept');
        return;
      }
      if (relevelers.has(globe)) return;
      engine.maxLevel = IMAGERY_MAX_LEVEL;
      const setLevels = () => {
        const thresholds = levelThresholds(engine.thresholds.length, globeLevelBase(globe), planetCap());
        if (!thresholds) return;
        engine.thresholds = thresholds;
        engine.updatePov(globe.camera());
      };
      relevelers.set(globe, setLevels);
      setLevels();
      if (planetCap() === PLANET_FIRST_LEVEL) {
        const sharpen = () => {
          if (planetCap() === PLANET_FIRST_LEVEL) return;
          settleListeners.delete(sharpen);
          setLevels();
        };
        settleListeners.add(sharpen);
      }
      let frame = 0;
      new ResizeObserver(() => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(setLevels);
      }).observe(globe.renderer().domElement);
      addUnderlay(engine, globe.getGlobeRadius());
    } catch (err) {
      console.warn('globe imagery: tile tuning skipped:', err);
    }
  };
  tryEngine();
}

// relevelGlobe sets a tuned globe's level thresholds again and has its tile
// engine pick its level for the camera where it is now. A globe whose
// render loop was halted calls it when the loop resumes, since nothing it
// missed while halted told the engine where the camera is.
export function relevelGlobe(globe: GlobeMethods | undefined): void {
  if (globe) relevelers.get(globe)?.();
}

// ImageryStage is where a globe is in the fallback sequence: streaming tiles,
// loading the stock texture behind the tiles, or showing the stock sphere.
export type ImageryStage = 'tiles' | 'loading' | 'stock';

// GlobeImageryProps is the imagery prop bundle a react-globe.gl Globe takes.
export interface GlobeImageryProps {
  // globeTileEngineUrl streams tiles while set.
  globeTileEngineUrl: ((x: number, y: number, level: number) => string) | null;
  // globeImageUrl is the stock texture, only requested once the fallback trips.
  globeImageUrl: string | null;
  // bumpImageUrl is the stock relief map, requested with globeImageUrl.
  bumpImageUrl: string | null;
}

// useGlobeImagery returns the imagery props for a globe and its fallback
// stage. Both globes share it so they cannot drift. On the fallback trip it
// requests the stock texture first and hides the tiles only once the stock
// sphere has its map.
export function useGlobeImagery(globeRef: { current: GlobeMethods | undefined }): {
  props: GlobeImageryProps;
  stage: ImageryStage;
} {
  installTileRetry();
  installImageryReadyWatcher();
  const failed = useSyncExternalStore(subscribeTilesFailed, () => tilesFailed);
  const [stockReady, setStockReady] = useState(false);

  useEffect(() => {
    if (!failed || stockReady) return;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout>;
    const poll = () => {
      attempts++;
      const globe = globeRef.current;
      if (globe && stockSphereHasMap(globe.scene())) {
        setStockReady(true);
        return;
      }
      if (attempts < 100) timer = setTimeout(poll, 120);
      else console.warn('globe imagery: stock texture never loaded: keeping tiles');
    };
    poll();
    return () => clearTimeout(timer);
  }, [failed, stockReady, globeRef]);

  const stage: ImageryStage = !failed ? 'tiles' : stockReady ? 'stock' : 'loading';
  useEffect(() => {
    if (stage === 'stock') markImageryReady();
  }, [stage]);
  return {
    stage,
    props: {
      globeTileEngineUrl: stage === 'stock' ? null : earthTileUrl,
      globeImageUrl: failed ? HI_RES_EARTH : null,
      bumpImageUrl: failed ? TOPOLOGY_BUMP : null,
    },
  };
}
