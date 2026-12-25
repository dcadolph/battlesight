// Close ground's grass: an even grain of small tufts, lighter and darker than the field, laid over
// the relief where the height data runs out of detail and a slope reads as blurred cloth. It is one
// small picture repeated over the map's own tiles, so it lies still on the ground as the camera
// moves. The picture is worked out from its size alone, so it is the same every time.

import type maplibregl from 'maplibre-gl';

/** GRASS_PROTOCOL is the address scheme the grain's picture loads through. */
export const GRASS_PROTOCOL = 'grass';

/** GRAIN_PX is the side of the grain's picture in pixels. */
export const GRAIN_PX = 512;

/** TUFT_PX and PATCH_PX are how far the grain is smoothed to make its tufts, and how far to find the
 * level they stand on. Taking one from the other leaves tufts of one size and no larger blotches. */
const TUFT_PX = 1;
const PATCH_PX = 3;

/** GRAIN_INK is a tuft's dark and light, and GRAIN_ALPHA the most of it a pixel takes. */
const GRAIN_INK: [number[], number[]] = [[16, 24, 12], [214, 208, 156]];
const GRAIN_ALPHA = 0.2;

/** grainNoise returns even noise from -1 to 1 for every pixel of a square, the same on every call. */
function grainNoise(n: number): Float32Array {
  const out = new Float32Array(n * n);
  let s = 0x9e3779b9;
  for (let i = 0; i < out.length; i++) {
    s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5 | 0;
    let v = Math.imul(s ^ (s >>> 12), 0x297a2d39);
    v ^= v >>> 15;
    out[i] = (v >>> 0) / 0x7fffffff - 1;
  }
  return out;
}

/** smoothed returns a square of values averaged over r pixels each way, wrapping at its edges so the
 * picture meets itself. */
function smoothed(v: Float32Array, n: number, r: number): Float32Array {
  let from = v;
  for (const step of [1, n]) {
    const to = new Float32Array(from.length);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += step === 1 ? from[y * n + ((x + k + n) % n)] : from[((y + k + n) % n) * n + x];
      to[y * n + x] = sum / (2 * r + 1);
    }
    from = to;
  }
  return from;
}

/** grassGrain returns the grain's picture as red, green, blue, and alpha: clear between the tufts, and
 * as dark as it is light. */
export function grassGrain(n = GRAIN_PX): Uint8ClampedArray {
  const noise = grainNoise(n), tuft = smoothed(noise, n, TUFT_PX), patch = smoothed(noise, n, PATCH_PX);
  const v = tuft.map((a, i) => a - patch[i]), spread = Math.sqrt(v.reduce((a, b) => a + b * b, 0) / v.length);
  const px = new Uint8ClampedArray(n * n * 4);
  for (let i = 0; i < v.length; i++) {
    const at = v[i] / (2 * spread), ink = GRAIN_INK[at < 0 ? 0 : 1];
    px.set([...ink, 255 * GRAIN_ALPHA * Math.min(1, Math.abs(at))], i * 4);
  }
  return px;
}

/** grain keeps the picture once it is worked out, and registered is true once the map library knows its
 * address scheme, since every stage on a page shares one. */
let grain: ImageData | null = null;
let registered = false;

/** registerGrass teaches the map library to answer every tile of the grain with the one picture. */
export function registerGrass(add: typeof maplibregl.addProtocol): void {
  if (registered) return;
  registered = true;
  add(GRASS_PROTOCOL, async () => {
    grain ??= new ImageData(new Uint8ClampedArray(grassGrain()), GRAIN_PX);
    return { data: await createImageBitmap(grain) };
  });
}
