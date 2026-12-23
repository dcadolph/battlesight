// Picking the city lights out of the night picture.

// The night picture paints dark land in moonlit blue, as bright as a small town
// over desert, snow, and farmland, so brightness cannot tell the two apart.
// Red can: a city is white or warm and bare land is blue. A whole globe on
// screen shrinks the picture four to eight times, which mixes a lone city with
// the blue land round it, so the test weighs red against blue.

// CITY_BLUE is the share of its blue that a pixel's red must pass to count as
// lit, and CITY_WARM is how far past it, as a share of full, counts in full.
export const CITY_BLUE = 0.45;
export const CITY_WARM = 0.08;

// CITY_RED_LOW and CITY_RED_HIGH are the shares of full red between which a
// light grows from nothing to CITY_PEAK, and CITY_CURVE bends the way up, so a
// dim city still shows and a big one stands well above it. Together they keep
// Japan and Europe within a fifth of the light they had when brightness alone
// marked a city, whether the picture is drawn whole or shrunk four times.
export const CITY_RED_LOW = 0.04;
export const CITY_RED_HIGH = 0.45;
export const CITY_CURVE = 2.4;
export const CITY_PEAK = 0.72;

// CITY_LIGHTS is the shader line that reads the strength of the city light,
// 0 to CITY_PEAK, from nraw, the night picture's color.
export const CITY_LIGHTS =
  `float lights = ${CITY_PEAK.toFixed(3)} * pow(clamp((nraw.r - ${CITY_RED_LOW.toFixed(3)}) / ${(CITY_RED_HIGH - CITY_RED_LOW).toFixed(3)}, 0.0, 1.0), ${CITY_CURVE.toFixed(3)})` +
  ` * smoothstep(0.0, ${CITY_WARM.toFixed(3)}, nraw.r - ${CITY_BLUE.toFixed(3)} * nraw.b);`;
