/// <reference types="node" />
// Tests for picking city lights out of the night picture. Run with Node's own runner, which strips
// the types: node --test web/src/lib/globe/lights.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CITY_BLUE, CITY_CURVE, CITY_LIGHTS, CITY_PEAK, CITY_RED_HIGH, CITY_RED_LOW, CITY_WARM } from './lights.ts';

const clamp = (v: number): number => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** strength is the shader's light for a pixel, its red, green, and blue 0 to 255. */
function strength([r, , b]: number[]): number {
  return (
    CITY_PEAK *
    clamp((r / 255 - CITY_RED_LOW) / (CITY_RED_HIGH - CITY_RED_LOW)) ** CITY_CURVE *
    smooth(0, CITY_WARM, r / 255 - CITY_BLUE * (b / 255))
  );
}

// Colors read from three-globe's earth-night.jpg, version 2.45.2, shrunk four times as a globe on
// screen shrinks it: the pixel most like a city within a degree of each one, and in each dark place.
const cities = {
  Delhi: [90, 78, 79], Mumbai: [63, 57, 59], Kolkata: [71, 62, 61], Dhaka: [59, 57, 62],
  Chengdu: [46, 47, 55], Bangkok: [77, 73, 71], Jakarta: [63, 48, 50],
};
const dark = {
  Gobi: [5, 15, 29], Tibet: [21, 50, 72], Thar: [10, 29, 45], Sahara: [17, 27, 39],
  Greenland: [17, 25, 38], Arabia: [14, 53, 78],
};

test('every named city shows, and bare land stays dark', () => {
  for (const [name, c] of Object.entries(cities)) assert.ok(strength(c) > 0.04, `${name}: ${strength(c)}`);
  for (const [name, c] of Object.entries(dark)) assert.ok(strength(c) < 0.005, `${name}: ${strength(c)}`);
});

test('a dimmer city shows dimmer', () => {
  const { Delhi, Bangkok, Kolkata, Mumbai, Chengdu } = cities;
  const order = [Delhi, Bangkok, Kolkata, Mumbai, Chengdu].map(strength);
  for (let i = 1; i < order.length; i++) assert.ok(order[i] < order[i - 1], `place ${i}: ${order}`);
});

// Seventy-two pixels each from Japan and western Europe, evenly spaced from their dimmest to their
// brightest. Fewer miss the bright few that carry most of the light.
const lit = {
  Japan: [
    [8, 12, 15], [9, 10, 17], [7, 14, 19], [11, 12, 20], [8, 8, 21], [2, 12, 22], [2, 12, 22], [2, 12, 22],
    [3, 11, 22], [3, 12, 22], [5, 10, 22], [18, 18, 22], [3, 13, 23], [3, 13, 23], [5, 10, 23], [7, 11, 23],
    [13, 13, 23], [0, 12, 24], [3, 16, 24], [5, 13, 24], [0, 12, 25], [8, 14, 25], [25, 21, 23], [0, 12, 26],
    [1, 12, 26], [0, 12, 27], [1, 14, 27], [6, 11, 27], [20, 17, 27], [27, 22, 27], [0, 14, 28], [1, 11, 28],
    [4, 13, 28], [28, 28, 27], [3, 12, 29], [11, 20, 29], [0, 11, 30], [1, 13, 30], [8, 17, 30], [0, 13, 31],
    [1, 12, 31], [16, 20, 31], [1, 12, 32], [18, 20, 32], [25, 25, 32], [15, 22, 33], [3, 13, 34], [34, 34, 33],
    [31, 27, 35], [25, 26, 36], [25, 30, 37], [32, 31, 37], [12, 25, 39], [36, 28, 39], [25, 30, 40], [30, 32, 41],
    [26, 34, 42], [43, 35, 34], [32, 35, 44], [34, 33, 45], [46, 41, 48], [49, 45, 47], [51, 36, 38], [53, 46, 48],
    [56, 50, 45], [60, 45, 39], [62, 59, 62], [64, 60, 58], [76, 71, 71], [86, 88, 84], [92, 79, 75], [95, 93, 90],
  ],
  Europe: [
    [7, 8, 11], [10, 10, 13], [14, 13, 11], [4, 9, 16], [6, 12, 17], [4, 11, 18], [2, 12, 19], [1, 9, 20],
    [5, 11, 20], [10, 14, 20], [1, 11, 21], [2, 12, 21], [7, 12, 21], [21, 15, 21], [2, 12, 22], [4, 13, 22],
    [12, 12, 22], [5, 11, 23], [9, 14, 23], [2, 12, 24], [2, 12, 24], [3, 10, 24], [7, 12, 24], [11, 15, 24],
    [24, 24, 23], [7, 12, 25], [10, 19, 25], [3, 11, 26], [8, 16, 26], [16, 19, 26], [3, 17, 27], [13, 26, 27],
    [6, 18, 28], [12, 22, 28], [3, 14, 29], [10, 20, 29], [21, 24, 29], [6, 10, 30], [16, 18, 30], [5, 18, 31],
    [17, 20, 31], [2, 16, 32], [16, 20, 32], [32, 26, 25], [12, 18, 33], [22, 26, 33], [9, 24, 34], [23, 26, 34],
    [9, 22, 35], [32, 30, 35], [20, 23, 36], [10, 24, 37], [36, 30, 37], [37, 29, 38], [39, 31, 29], [31, 32, 40],
    [23, 31, 41], [31, 31, 42], [38, 37, 43], [21, 32, 45], [46, 42, 45], [48, 43, 43], [51, 45, 49], [48, 43, 54],
    [56, 49, 51], [58, 54, 55], [63, 45, 45], [68, 52, 46], [71, 76, 70], [84, 78, 71], [91, 84, 77], [96, 82, 73],
  ],
};

test('Japan and Europe glow about as they did before', () => {
  // Before is the rule the globe had when brightness alone marked a city.
  for (const [name, pixels] of Object.entries(lit)) {
    const now = pixels.reduce((sum, p) => sum + strength(p), 0);
    const before = pixels.reduce((sum, p) => sum + smooth(0.18, 0.55, Math.max(...p) / 255), 0);
    assert.ok(now / before > 0.85 && now / before < 1.25, `${name}: ${now / before}`);
  }
});

test('the shader writes whole float literals', () => {
  assert.equal(
    CITY_LIGHTS,
    'float lights = 0.720 * pow(clamp((nraw.r - 0.040) / 0.410, 0.0, 1.0), 2.400) * smoothstep(0.0, 0.080, nraw.r - 0.450 * nraw.b);',
  );
});
