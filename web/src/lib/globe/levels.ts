// Tile level arithmetic for the globe's imagery engine. Pure functions with no
// three.js, browser, or React imports, so the page and the Node checks share
// them.

// TILE_TEXELS is the width, in texels, of one imagery tile.
const TILE_TEXELS = 256;

// levelBase returns the altitude, in globe radii, at which tile level 0 puts
// one texel on each device pixel at the center of the view. Level idx meets
// that at levelBase / 2^idx.
//
// At altitude a the surface point under the camera is a radii away, so one
// device pixel spans 2 a tan(fov / 2) / H radii there, where H is the canvas
// height in device pixels. Level L lays 256 x 2^L texels around a
// circumference of 2 pi radii. Texels per pixel is then
// 256 x 2^L x a x tan(fov / 2) / (pi x H), which is 1 at
// a = pi H / (256 tan(fov / 2)) / 2^L.
export function levelBase(heightPx: number, fovDeg: number): number {
  const half = Math.tan((fovDeg * Math.PI) / 180 / 2);
  return (Math.PI * heightPx) / (TILE_TEXELS * half);
}

// tileThreshold returns the camera altitude, in globe radii, at or above which
// tile level idx is chosen: the highest altitude where the level still gives
// one texel a device pixel. The engine picks the lowest level whose threshold
// the altitude meets, so capping level cap's threshold at 1 keeps every
// framing a radius or more out at that level or below.
export function tileThreshold(base: number, idx: number, cap: number): number {
  const t = base / 2 ** idx;
  return idx === cap ? Math.min(t, 1) : t;
}

// levelThresholds returns count thresholds for a canvas whose level base is
// base, or null when base is not a positive number. A canvas that is hidden
// or not laid out yet has no height, and thresholds of zero would send the
// engine to its deepest level, since it skips zero thresholds.
export function levelThresholds(count: number, base: number, cap: number): number[] | null {
  if (!(base > 0) || !Number.isFinite(base)) return null;
  return Array.from({ length: count }, (_, idx) => tileThreshold(base, idx, cap));
}

// engineLevel returns the level three-slippy-map-globe picks for a camera at
// altitude: the first index whose nonzero threshold the altitude meets, past
// the end when none does, clamped to the engine's bounds.
export function engineLevel(thresholds: number[], altitude: number, minLevel: number, maxLevel: number): number {
  const idx = thresholds.findIndex((t) => t && t <= altitude);
  return Math.min(maxLevel, Math.max(minLevel, idx < 0 ? thresholds.length : idx));
}

// allSettled reports whether every tile asked for has settled, with at least
// one asked.
export function allSettled(asked: number, settled: number): boolean {
  return asked > 0 && settled >= asked;
}

// capLifted returns whether the planet cap is lifted: once the first level
// has filled, it stays lifted whatever is asked for later.
export function capLifted(lifted: boolean, firstLevelFilled: boolean): boolean {
  return lifted || firstLevelFilled;
}
