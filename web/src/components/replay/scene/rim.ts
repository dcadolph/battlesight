// The rims a kit picture stands in, set out from a smoothed outline of the picture, so a tank's
// tracks and gun leave no bumps in them. Pure arithmetic on masks, no canvas.

/** RIM_PAD is the room in mask px kept about a picture for its rims. */
export const RIM_PAD = 64;

/** RIM_CLOSE is how wide a notch in a picture's outline, in mask px either side, its rims smooth
 * over. */
const RIM_CLOSE = 14;

/** FAR stands for a squared distance no mask reaches. */
const FAR = 1e12;

/** distances returns each pixel's distance in px to the nearest pixel inside holds true for, over
 * a grid w by h. */
export function distances(inside: (i: number) => boolean, w: number, h: number): Float32Array {
  const d = new Float64Array(w * h), n = Math.max(w, h);
  for (let i = 0; i < d.length; i++) d[i] = inside(i) ? 0 : FAR;
  const f = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  // One pass down each column and one along each row, each the lower envelope of the parabolas
  // standing on that line's squared distances.
  const pass = (len: number, at: (q: number) => number) => {
    for (let q = 0; q < len; q++) f[q] = d[at(q)];
    let k = 0;
    v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
    const cross = (q: number, p: number) => (f[q] + q * q - f[p] - p * p) / (2 * (q - p));
    for (let q = 1; q < len; q++) {
      let s = cross(q, v[k]);
      while (s <= z[k]) s = cross(q, v[--k]);
      v[++k] = q; z[k] = s; z[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < len; q++) {
      while (z[k + 1] < q) k++;
      d[at(q)] = (q - v[k]) ** 2 + f[v[k]];
    }
  };
  for (let x = 0; x < w; x++) pass(h, (q) => q * w + x);
  for (let y = 0; y < h; y++) pass(w, (q) => y * w + q);
  return Float32Array.from(d, Math.sqrt);
}

/** rimField returns, over a picture's mask padded by RIM_PAD on every side, each pixel's distance
 * outside the picture's outline once notches up to RIM_CLOSE either side are filled. alpha is the
 * mask's opacity, w by h, 0 to 255. */
export function rimField(alpha: ArrayLike<number>, w: number, h: number): { field: Float32Array; w: number; h: number } {
  const W = w + 2 * RIM_PAD, H = h + 2 * RIM_PAD;
  const solid = (i: number) => {
    const x = (i % W) - RIM_PAD, y = Math.floor(i / W) - RIM_PAD;
    return x >= 0 && y >= 0 && x < w && y < h && alpha[y * w + x] >= 128;
  };
  const out = distances(solid, W, H), back = distances((i) => out[i] > RIM_CLOSE, W, H);
  return { field: distances((i) => solid(i) || back[i] > RIM_CLOSE, W, H), w: W, h: H };
}

/** rimAlpha returns how solid a rim from inner to outer px outside an outline is at a distance d
 * from it, 0 to 1, soft over one px at each edge. */
export function rimAlpha(d: number, inner: number, outer: number): number {
  const c = (v: number) => Math.max(0, Math.min(1, v));
  return Math.min(c(outer - d + 0.5), inner > 0 ? c(d - inner + 0.5) : 1);
}

/** rimStep rounds a rim's reach to one of a few sizes about 5 percent apart, so a picture that
 * grows with the zoom reuses its rims. */
export function rimStep(r: number): number {
  return r > 0 ? Math.min(RIM_PAD - 1, Math.exp(Math.round(Math.log(r) / 0.05) * 0.05)) : 0;
}
