// Picking the city lights out of the night picture.

// CITY_RED_LOW and CITY_RED_HIGH are the shares of full red where a pixel of
// the night picture starts to count as a city light and where it counts in
// full. The picture paints dark land in moonlit blue, as bright as a small
// town over desert, snow, and farmland, so brightness cannot tell the two
// apart. Red can: bare land stays near or under 0.12, and big cities
// run past 0.35.
export const CITY_RED_LOW = 0.14;
export const CITY_RED_HIGH = 0.5;

// CITY_LIGHTS is the shader line that reads the strength of the city light,
// 0 to 1, from nraw, the night picture's color.
export const CITY_LIGHTS = `float lights = smoothstep(${CITY_RED_LOW.toFixed(3)}, ${CITY_RED_HIGH.toFixed(3)}, nraw.r);`;
