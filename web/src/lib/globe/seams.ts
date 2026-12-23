// Hiding the edges in the satellite tiles on the night side.

// The tiles are stitched from satellite passes, and over China some passes
// caught snow or haze and their neighbors did not, so bright strips meet dark
// land along straight edges. The day side hides them in its own brightness. On
// the night side they are the brightest thing after the cities. The whole-earth
// base picture has no such edges, so seen from far off, the night side draws it
// in the tiles' colors instead.

// SEAM_NEAR and SEAM_FAR are the camera altitudes, in globe radii, between
// which the base picture takes over. The landing rests at 2.05 and a chosen
// battle at 1.1, so a close view keeps every detail the tiles hold.
export const SEAM_NEAR = 1.3;
export const SEAM_FAR = 1.9;

// BASE_GAIN, BASE_POWER, and BASE_FLOOR turn the base picture's land into the
// tiles' colors, per channel in linear light: gain * base^power + floor. They
// were fitted to the two pictures' medians over all land the tiles draw clean.
export const BASE_GAIN = [2.3, 3.16, 1.175];
export const BASE_POWER = [2.06, 2.2, 1.6];
export const BASE_FLOOR = [0.012, 0.025, 0.03];

// BASE_TOP is the brightest the base picture's land is drawn, about where the
// tiles' snow sits.
export const BASE_TOP = 0.9;

// BASE_OCEAN darkens the base picture's ocean to the tiles' ocean. Measured on
// rendered frames, its open ocean is about 2, 3, and 4.5 times the tiles' in
// linear red, green, and blue.
export const BASE_OCEAN = [0.46, 0.34, 0.24];

const vec3 = (v: number[]): string => `vec3(${v.map((n) => n.toFixed(4)).join(', ')})`;

// HIDE_SEAMS is the shader code that mixes c, a tile's color in linear light,
// toward the base picture. It needs eq, gx, and gy, the pixel's place on an
// equirectangular picture and its gradients, sea, 1 on water and 0 on land, and
// nightMix, 1 on the night side and 0 on the day side.
export const HIDE_SEAMS = `
  float far = smoothstep(${SEAM_NEAR.toFixed(3)}, ${SEAM_FAR.toFixed(3)}, length(cameraPosition) / length(vBsGeo) - 1.0);
  vec3 base = textureGrad(uBaseMap, eq, gx, gy).rgb;
  vec3 baseLand = min(${vec3(BASE_GAIN)} * pow(base, ${vec3(BASE_POWER)}) + ${vec3(BASE_FLOOR)}, vec3(${BASE_TOP.toFixed(3)}));
  c = mix(c, mix(baseLand, base * ${vec3(BASE_OCEAN)}, sea), uBaseReady * far * nightMix);`;
