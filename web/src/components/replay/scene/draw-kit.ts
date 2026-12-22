// The 1914 kit on the overlay: companies as small bars, armor, landing craft, warships, and air
// sorties as one of the owner's pictures each, strongpoints as dark works set into the ground,
// obstacle belts as bands ticked on their enemy side, naval gunfire, and fire into a piece. A kind draws at its true
// footprint where that is at least 14 px on screen, else as its fixed mark, in its side's color.
// Bars are drawn the way the line era draws bodies. Pictures are masks under /kits/ww2/, tinted
// here and never drawn by hand.

import { luminance } from '../look';
import { bodyPoints, bodyRing, faceVector, markRing } from './body';
import type { Drawer, LabelLayer } from './draw';
import { hash, io, pieceAt, seg, toXY, windowAlpha } from './engine';
import type { Frame, PieceAt } from './engine';
import { artTurn, blockDepthPx, blockHalf, burnAt, craftYaw, DECK_LIFT, flameTongues, grazeAt, groundShot, hullTurn, isKit, KIT_ART, KIT_MARK_DEPTH_PX, KIT_PLAN, KIT_TWO_TONE, kitSize, LOSS_PARTS, lostParts, noise, shotsAt, smokeAt, SORTIE_PX, sortieAt, spanRing, tideEdge, wakeFoam, zigzag } from './kit';
import { leadSpots } from './leads';
import type { Chapter, Fire, KitKind, LatLon, Piece, Scene, Surf } from './types';

type Pt = [number, number];
type Box = [number, number, number, number];

/** Everything a kit pass draws with. */
export interface KitFrame {
  d: Drawer;
  L: LabelLayer;
  scene: Scene;
  ch: Chapter;
  f: Frame;
  t: number;
  states: Map<string, PieceAt>;
  /** chrome holds the screen boxes laid over the stage. A piece under one is out of frame. */
  chrome: Box[];
}

/** One kit item as drawn last frame, for the gates. */
export interface KitDrawn {
  id: string;
  kind: KitKind | 'sortie';
  art: string;
  side: string;
  /** mark is true when the item drew as its fixed mark. */
  mark: boolean;
  box: Box;
  /** px is the long side the item drew at: a picture's, a bar's or band's length, a work's. */
  px: number;
  /** ring is an obstacle band's outline with its ticks, or a company block's outline, since a
   * slanted band's or block's box is mostly ground and the gates judge the shape itself. */
  ring?: Pt[];
  /** alpha is the item's opacity, below 1 while it fades in or out. */
  alpha: number;
}

/** kitDrawn holds last frame's kit items. The gates read it through the stage's handle. */
export const kitDrawn: KitDrawn[] = [];

/** kitSwitch holds the gates' switches: off draws no kit item, and same is the failing control
 * that draws armor with the landing craft's picture at the landing craft's size, two kinds with
 * one mark. */
export const kitSwitch = { off: false, same: false };

const ART_BASE = '/kits/ww2/';
// SIDE_FALLBACK colors a side with no color of its own, by its place in the scene's sides.
const SIDE_FALLBACK = ['#3f7de8', '#dc4a3c'];
// CASE_LIGHT and CASE_DARK are the casings a picture or bar holds against the ground with: light
// around a dark fill, dark around any other. CASE_DARK_BELOW is the fill luminance that splits them.
const CASE_LIGHT = 'rgb(239,228,200)';
const CASE_DARK = 'rgb(10,14,26)';
const CASE_DARK_BELOW = 0.18;
// SHADOW is the thin dark drop shadow under a picture, which holds it on sand, SHADOW_DX and
// SHADOW_DY its offset and SHADOW_BLUR_PX its blur, and SHADOW_PAD_PX how far it reaches past the
// picture.
const SHADOW = 'rgb(0,0,0)';
const SHADOW_DX = 2.2;
const SHADOW_DY = 2.8;
const SHADOW_BLUR_PX = 0;
const SHADOW_PAD_PX = 3.5;
// INK_DARK_MIN is the least luminance a dark side color's picture, tick, or work edge draws at,
// and INK_LIGHT_MIN a light one's. A side color under its floor is lightened toward white to
// reach it, so the mark holds on deep water and on the paler water inshore, while its dark
// shadow or casing holds it on sand. A dark color is held lower so it still reads as itself.
const INK_DARK_MIN = 0.24;
const INK_LIGHT_MIN = 0.43;
// WORK_EDGE_MIN is the least luminance a work's edge draws at. The edge alone holds a dark work
// on dark ground, and a thin line's soft rim reads darker than its color.
const WORK_EDGE_MIN = 0.3;
// BAR_HALO_PX is the halo around a bar or a work's area, a narrow rim of the casing's opposite
// tone that holds a bar on dark grass and the shadowed shingle without framing it.
const BAR_HALO_PX = 3;
// BAR_CASE_PX is a bar's casing width. On smoke and pale sand the dark casing carries a bar and on
// dark ground the light halo, so the casing is the heavier of the two and the halo stays light.
const BAR_CASE_PX = 3.6;
// SPAN_SOFT is the share of a sector company's wash, at each end, over which it fades in;
// WASH_ALPHA is the wash's strength, and WASH_PAD_PX how far it reaches past the block's depth
// on each side.
const SPAN_SOFT = 0.22;
const WASH_ALPHA = 0.18;
const WASH_PAD_PX = 6;
// WORK_HALO_PX is the light ring outside a work's edge, which holds the dark mark against dark
// ground and pale roads alike.
const WORK_HALO_PX = 2.2;
// BAND_PX is an obstacle band's width, BAND_CASE_PX the casing on each side of the band, and
// BAND_KEY_PX the thin keyline of the opposite tone outside the casing, so the band holds where it
// crosses from water onto sand. The ticks go without either so the belt does not read as a fence. TICK_PX is how
// far a tick stands out on the band's enemy side, TICK_W_PX its width, and TICK_GAP_PX the room
// between ticks.
const BAND_PX = 2.6;
const BAND_CASE_PX = 1.4;
const BAND_KEY_PX = 1.5;
const TICK_PX = 4.5;
const TICK_W_PX = 1.6;
const TICK_GAP_PX = 11;
// WORK_FILL is a work's near-black fill, WORK_EDGE_PX its side-colored edge, and WORK_ROUND the
// share of its shorter side its corners round off by, so a square footprint does not read as a
// framed tile.
const WORK_FILL = 'rgb(9,8,11)';
// WORK_LINES lists the fixture kinds drawn as a side's works: a fire trench as a zigzag of teeth
// TRENCH_STEP_PX long standing TRENCH_AMP_PX off its line, TRENCH_PX wide; an antitank wall as a
// heavy WALL_PX line; and wire as a fine WIRE_PX line. Each takes a dark casing LINE_CASE_PX wide
// on each side, so it holds on sand and grass.
export const WORK_LINES = ['fire-trench', 'antitank-wall', 'wire'];
const TRENCH_STEP_PX = 6;
const TRENCH_AMP_PX = 2.6;
const TRENCH_PX = 2;
const WALL_PX = 4.5;
const WIRE_PX = 1.2;
const LINE_CASE_PX = 1.2;
// WORK_RING_PX is the light outline a casemate's or a pit's picture stands in, and RING_LIGHT its
// tone, a little lighter than the light casing, so the picture holds 3:1 on dim grass.
const WORK_RING_PX = 2;
const RING_LIGHT = 'rgb(252,247,234)';
// RING_KEY_PX is the dark keyline outside a tank's or a broken craft's light outline, so the
// picture also holds where the ground around it is pale, under smoke or fire. ARMOR_RING_PX is
// the light outline a tank's picture, or a broken craft's under its own smoke, stands in, which
// holds it on dark water. Together they hold a tank under its own gun smoke at 3 to 1.
const RING_KEY_PX = 3;
const ARMOR_RING_PX = 3.6;
// BROKEN_ALPHA is the strength a broken piece's picture fades to.
const BROKEN_ALPHA = 0.75;
const WORK_EDGE_PX = 1.6;
const WORK_ROUND = 0.3;
// BELT_NAME_PX is the least length of a belt's line in frame that earns it a name.
const BELT_NAME_PX = 40;
// SHOT_FLIGHT_MS is how long a shell flies, and BURST_MS how long its burst and smoke last.
const SHOT_FLIGHT_MS = 700;
const BURST_MS = 2600;
// SORTIE_GAP_PX is the room between aircraft in a V, and SORTIE_TURN_PX the least radius of the
// turn for home, in px at the middle of the screen.
const SORTIE_GAP_PX = 14;
// SORTIE_LIFT is how many times farther an aircraft's shadow falls than a grounded piece's.
const SORTIE_LIFT = 1.8;
const SORTIE_TURN_PX = 8;
// PART_GAP_PX is the room between a lost part of a company's block and the body, opened over
// PART_OPEN_MS, and LOST_FADE how much of a lost part's strength goes, so it stays as a faint
// dashed ghost where it fell.
const PART_GAP_PX = 3;
const PART_OPEN_MS = 600;
const LOST_FADE = 0.8;
// LOST_SHOW is how far a part goes before it shows as going, so a loss reads as a part fading
// out, not as a hole that opens at once.
const LOST_SHOW = 0.3;
// A craft's travel is read over TRAVEL_SAMPLE_MS, and one slower than TRAVEL_MIN_MPS has stopped.
const TRAVEL_SAMPLE_MS = 300;
const TRAVEL_MIN_MPS = 0.3;
// A craft's wake is soft foam dropped every WAKE_STEP_MS and living WAKE_LIFE_MS: puffs WAKE_R_PX
// across when dropped and when they die, the V's arms WAKE_START_PX out from the keel and
// spreading WAKE_SPREAD_PX a second, at WAKE_A opacity. A grounded craft's bow shows SURF_PUFFS
// puffs of surf, coming in over SURF_IN_MS.
const WAKE_STEP_MS = 50;
const WAKE_LIFE_MS = 3200;
const WAKE_R_PX: [number, number] = [1.8, 6.5];
const WAKE_START_PX = 2.5;
const WAKE_SPREAD_PX = 7;
const WAKE_A = 0.42;
const SURF_PUFFS = 9;
const SURF_IN_MS = 500;
// Soft colors as r,g,b: foam, the sand fire throws up, and the sea that covers an obstacle's foot.
const FOAM = '238,244,246';
const DUST = '232,216,178';
const SEA = '12,30,42';
// TIDE_FILL is the open water a rising tide lays over the flat, matched to the map's sea as it
// shows on screen under the stage's warm wash.
const TIDE_FILL = 'rgb(10,25,36)';
// Fire: MG_ROUNDS tracer rounds a burst, MG_GAP_MS apart, each flying MG_FLIGHT_MS, and the sand
// each throws up lasting KICK_MS. A shell flies SHELL_FLIGHT_MS. A splash rises and falls over
// SPLASH_MS. A shot at a craft is a near miss NEAR_MISS_PX to twice that from it. TRACER_PX is a
// tracer's most length.
const MG_ROUNDS = 8;
const MG_GAP_MS = 45;
const MG_FLIGHT_MS = 300;
const KICK_MS = 650;
const SHELL_FLIGHT_MS = 450;
const SPLASH_MS = 1300;
const NEAR_MISS_PX = 12;
const TRACER_PX = 40;
const FIRE_LIFE: Record<Exclude<Fire['weapon'], 'musket'>, number> = {
  mg: MG_FLIGHT_MS + (MG_ROUNDS - 1) * MG_GAP_MS + Math.max(KICK_MS, SPLASH_MS),
  gun: SHELL_FLIGHT_MS + Math.max(BURST_MS, SPLASH_MS),
  indirect: Math.max(BURST_MS, SPLASH_MS),
};
// An obstacle belt with a picture draws one every OBST_GAP_M along its line, OBST_PX across on a
// desk and on a phone, in two staggered rows. A belt within SURF_WASH_M of breaking surf stands
// awash: foam at its feet and the sea over their lower part. Surf foam lies every SURF_STEP_M
// along its line.
const OBST_GAP_M = 34;
// BELT_SHADE is how far an obstacle picture's fill is taken toward black, so the belts sit quiet.
const BELT_SHADE = 0.35;
const OBST_PX: [number, number] = [11, 9];
const SURF_WASH_M = 25;
const SURF_STEP_M = 4;

const images = new Map<string, HTMLImageElement>();
const inks = new Map<string, string>();
const tints = new Map<string, HTMLCanvasElement>();
const sprites = new Map<string, HTMLCanvasElement>();
const shades = new Map<string, string>();
const listeners = new Set<() => void>();

/** onKitArt registers fn to run whenever a kit picture finishes loading, so a still frame can be
 * drawn again, and returns its removal. */
export function onKitArt(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** image returns a picture's mask once it has loaded, and starts the load the first time. */
function image(name: string): HTMLImageElement | null {
  let im = images.get(name);
  if (!im) {
    im = new Image();
    im.decoding = 'async';
    im.onload = () => listeners.forEach((fn) => fn());
    im.src = `${ART_BASE}${name}.png`;
    images.set(name, im);
  }
  return im.complete && im.naturalWidth > 0 ? im : null;
}

/** loadKitArt loads every kit picture and resolves once all have loaded or failed. */
export function loadKitArt(): Promise<void> {
  return Promise.all([...Object.keys(KIT_ART), ...Object.values(KIT_PLAN)].map((n) => {
    const im = images.get(n) ?? (image(n), images.get(n)!);
    return im.complete ? Promise.resolve() : new Promise<void>((res) => { im.addEventListener('load', () => res()); im.addEventListener('error', () => res()); });
  })).then(() => undefined);
}

/** tint returns a picture's mask filled with one color, made once per picture and color. */
function tint(name: string, im: HTMLImageElement, color: string): HTMLCanvasElement {
  const key = `${name}|${color}`;
  let c = tints.get(key);
  if (!c) {
    c = document.createElement('canvas');
    c.width = im.naturalWidth;
    c.height = im.naturalHeight;
    const g = c.getContext('2d')!;
    g.drawImage(im, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = color;
    g.fillRect(0, 0, c.width, c.height);
    tints.set(key, c);
  }
  return c;
}

/** shade returns a color BELT_SHADE of the way to black, made once per color. */
function shade(color: string): string {
  let c = shades.get(color);
  if (!c) {
    const [r, g, b] = rgbOf(color), k = 1 - BELT_SHADE;
    c = `rgb(${Math.round(r * k)},${Math.round(g * k)},${Math.round(b * k)})`;
    shades.set(color, c);
  }
  return c;
}

/** rgbOf returns a CSS color as red, green, and blue, read back from one painted pixel. */
function rgbOf(color: string): [number, number, number] {
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = color;
  g.fillRect(0, 0, 1, 1);
  const [r, gr, b] = g.getImageData(0, 0, 1, 1).data;
  return [r, gr, b];
}

/** tintTwo returns a two-tone picture with its hull, red 0, in color and its deck, red 255, a
 * lighter tone of it, DECK_LIFT of the way to white, its own opacity kept, made once per picture
 * and color. */
function tintTwo(name: string, im: HTMLImageElement, color: string): HTMLCanvasElement {
  const key = `${name}|two|${color}`;
  let c = tints.get(key);
  if (!c) {
    c = document.createElement('canvas');
    c.width = im.naturalWidth;
    c.height = im.naturalHeight;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    const [r, gr, b] = rgbOf(color);
    g.drawImage(im, 0, 0);
    const data = g.getImageData(0, 0, c.width, c.height), px = data.data;
    for (let i = 0; i < px.length; i += 4) {
      const u = (px[i] / 255) * DECK_LIFT;
      px[i] = r + (255 - r) * u;
      px[i + 1] = gr + (255 - gr) * u;
      px[i + 2] = b + (255 - b) * u;
    }
    g.putImageData(data, 0, 0);
    tints.set(key, c);
  }
  return c;
}

/** sideColor returns a side's color: its own, or the fallback for its place among the sides. */
export function sideColor(scene: Scene, side: string): string {
  const own = scene.sides[side]?.color;
  if (own) return own;
  const i = Object.keys(scene.sides).indexOf(side);
  return SIDE_FALLBACK[Math.max(0, i) % SIDE_FALLBACK.length];
}

/** ink returns the color a picture, tick, or work edge draws a fill in: the fill lightened toward
 * white in steps until it reaches its floor, INK_DARK_MIN for a dark fill and INK_LIGHT_MIN for
 * a light one, or least when that is higher. */
function ink(fill: string, least = 0): string {
  if (!fill.startsWith('#')) return fill;
  const key = `${fill}|${least}`;
  let c = inks.get(key);
  if (c) return c;
  const n = parseInt(fill.slice(1), 16), rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  c = fill;
  const floor = Math.max(least, luminance(fill) < CASE_DARK_BELOW ? INK_DARK_MIN : INK_LIGHT_MIN);
  for (let k = 1; k <= 20 && luminance(c) < floor; k++) {
    c = `#${rgb.map((v) => Math.round(v + ((255 - v) * k) / 20).toString(16).padStart(2, '0')).join('')}`;
  }
  inks.set(key, c);
  return c;
}

/** casing returns the casing a fill holds against the ground with. */
function casing(fill: string): string {
  return fill.startsWith('#') && luminance(fill) < CASE_DARK_BELOW ? CASE_LIGHT : CASE_DARK;
}

/** halo returns the ring drawn beyond a fill's casing, in the casing's opposite tone. */
function halo(fill: string): string {
  return casing(fill) === CASE_DARK ? CASE_LIGHT : CASE_DARK;
}

/** strokeHalo strokes a closed screen outline in the halo's tone, wide enough to stand out
 * BAR_HALO_PX past a casing stroke of width cased, in paint when given. Fill the outline after it. */
function strokeHalo(g: CanvasRenderingContext2D, ring: Pt[], fill: string, alpha: number, cased: number, paint?: CanvasGradient): void {
  g.save();
  g.globalAlpha = alpha;
  g.beginPath();
  ring.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  g.lineJoin = 'round';
  g.lineWidth = cased + 2 * BAR_HALO_PX;
  g.strokeStyle = paint ?? halo(fill);
  g.stroke();
  g.restore();
}

/** rgba returns a hex color as an rgba string at an opacity. */
function rgba(hex: string, a: number): string {
  const n = parseInt(hex.replace('#', ''), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/** softSprite returns a soft round puff in one color, full at its middle and clear at its edge,
 * made once per color, so foam, spray, and dust are drawn as images and never as hard shapes. */
function softSprite(rgb: string): HTMLCanvasElement {
  let c = sprites.get(rgb);
  if (!c) {
    c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!, gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, `rgba(${rgb},1)`);
    gr.addColorStop(0.4, `rgba(${rgb},0.6)`);
    gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    sprites.set(rgb, c);
  }
  return c;
}

/** puff draws a soft puff of a color at x and y, rx by ry px, at opacity a. */
function puff(g: CanvasRenderingContext2D, rgb: string, x: number, y: number, rx: number, ry: number, a: number): void {
  if (a <= 0.004 || rx <= 0.2 || ry <= 0.2) return;
  g.globalAlpha = Math.min(1, a);
  g.drawImage(softSprite(rgb), x - rx, y - ry, 2 * rx, 2 * ry);
}

/** drawSmall draws a small picture at x and y, size px across and turned by rot, in its side's
 * fill shaded BELT_SHADE of the way to black with no casing, so a field of obstacles sits dark and quiet on the sand, over a dark
 * copy of itself for a shadow, which is cheaper than the canvas shadow for many pictures. */
function drawSmall(g: CanvasRenderingContext2D, name: string, fill: string, x: number, y: number, size: number, rot: number, alpha: number): void {
  const im = image(name);
  if (!im || alpha <= 0.01) return;
  const ar = im.naturalWidth / im.naturalHeight, w = ar >= 1 ? size : size * ar, h = ar >= 1 ? size / ar : size;
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.globalAlpha = alpha * 0.6;
  g.drawImage(tint(name, im, SHADOW), -w / 2 + 1.4, -h / 2 + 1.8, w, h);
  g.globalAlpha = alpha;
  g.drawImage(tint(name, im, shade(fill)), -w / 2, -h / 2, w, h);
  g.restore();
}

/** fillOf returns a piece's fill this frame: its side's color, faded toward gray once broken,
 * and gray once surrendered. */
function fillOf(scene: Scene, p: Piece, st: PieceAt): string {
  if (st.surrendered) return '#c4beb6';
  const c = sideColor(scene, p.side);
  if (!st.broken) return c;
  const n = parseInt(c.slice(1), 16), mix = (v: number) => Math.round(v * 0.55 + 150 * 0.45);
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => mix(v).toString(16).padStart(2, '0')).join('')}`;
}

/** artOf returns the picture a piece draws, which the same-mark control swaps for armor. */
function artOf(p: Piece): string {
  if (kitSwitch.same && p.kind === 'armor') return 'lcvp';
  return p.art ?? '';
}

/** drawPicture draws a tinted picture centered at x and y with its long side longPx, turned by
 * rot, over a thin dark drop shadow cast lift times as far as a
 * grounded piece's, and returns its screen box. A two-tone picture's hull takes the ink and its
 * deck a lighter tone of it. With ring over 0 it stands in a light outline ring px wide, which
 * holds a work's picture on dark grass and sand; with key over 0 a dark keyline key px wide goes
 * outside that, which holds a tank's or a broken craft's picture on pale sand and smoke too. The
 * outline and keyline draw at full strength down to the faded alpha of a broken piece, so a
 * broken picture fades and its outline does not. It draws nothing until the picture has loaded. */
export function drawPicture(g: CanvasRenderingContext2D, name: string, fill: string, x: number, y: number, longPx: number, rot: number, alpha: number, lift = 1, ring = 0, key = 0): Box | null {
  const im = image(name);
  if (!im || alpha <= 0.01) return null;
  const ar = im.naturalWidth / im.naturalHeight, w = ar >= 1 ? longPx : longPx * ar, h = ar >= 1 ? longPx / ar : longPx;
  g.save();
  g.globalAlpha = alpha;
  g.shadowColor = SHADOW;
  g.shadowBlur = SHADOW_BLUR_PX;
  g.shadowOffsetX = SHADOW_DX * lift;
  g.shadowOffsetY = SHADOW_DY * lift;
  g.translate(x, y);
  if (rot) g.rotate(rot);
  if (ring > 0) {
    // The outline is the picture's own mask in the light casing tone, set out ring px all round.
    // The first pass casts the shadow, the second lays the whole outline clean over it, and the
    // picture goes on top with none.
    // With a keyline, it goes outside first and casts the shadow itself.
    const light = tint(name, im, RING_LIGHT);
    if (key > 0) {
      g.globalAlpha = Math.min(1, alpha / BROKEN_ALPHA);
      const dark = tint(name, im, CASE_DARK), out = ring + key;
      for (let i = 0; i < 16; i++) g.drawImage(dark, -w / 2 + out * Math.cos((i * Math.PI) / 8), -h / 2 + out * Math.sin((i * Math.PI) / 8), w, h);
      g.shadowColor = 'transparent';
    }
    for (const pass of key > 0 ? [1] : [0, 1]) {
      if (pass) g.shadowColor = 'transparent';
      for (let i = 0; i < 8; i++) g.drawImage(light, -w / 2 + ring * Math.cos((i * Math.PI) / 4), -h / 2 + ring * Math.sin((i * Math.PI) / 4), w, h);
    }
    g.globalAlpha = alpha;
  }
  g.drawImage(KIT_TWO_TONE.has(name) ? tintTwo(name, im, ink(fill)) : tint(name, im, ink(fill)), -w / 2, -h / 2, w, h);
  g.restore();
  const pad = ring + key;
  const cs = Math.abs(Math.cos(rot)), sn = Math.abs(Math.sin(rot)), hw = (w * cs + h * sn) / 2 + SHADOW_PAD_PX * lift + pad, hh = (w * sn + h * cs) / 2 + SHADOW_PAD_PX * lift + pad;
  return [x - hw, y - hh, x + hw, y + hh];
}

/** drawBand draws an obstacle belt as military maps do: one band from a to b in the side's color,
 * cased, with short plain ticks in the side's ink at even spacing on its enemy side, toward front, a unit vector. It
 * returns the band's screen box. */
function drawBand(g: CanvasRenderingContext2D, a: Pt, b: Pt, front: Pt, fill: string, alpha: number, dashed: boolean): Box | null {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len < 1 || alpha <= 0.01) return null;
  const n = Math.max(1, Math.round(len / TICK_GAP_PX)), ticks: [Pt, Pt][] = [];
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n, p: Pt = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
    ticks.push([p, [p[0] + front[0] * (BAND_PX / 2 + TICK_PX), p[1] + front[1] * (BAND_PX / 2 + TICK_PX)]]);
  }
  const line = (color: string, width: number) => {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
  };
  const color = ink(fill);
  g.save();
  g.globalAlpha = alpha;
  g.lineCap = 'butt';
  if (dashed) g.setLineDash([6, 4]);
  line(halo(fill), BAND_PX + 2 * (BAND_CASE_PX + BAND_KEY_PX));
  line(casing(fill), BAND_PX + 2 * BAND_CASE_PX);
  line(fill, BAND_PX);
  g.setLineDash([]);
  g.strokeStyle = color;
  g.lineWidth = TICK_W_PX;
  g.beginPath();
  for (const [p, q] of ticks) { g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); }
  g.stroke();
  g.restore();
  const pad = BAND_PX / 2 + BAND_CASE_PX + BAND_KEY_PX, xs = [a[0], b[0], ...ticks.map((t) => t[1][0])], ys = [a[1], b[1], ...ticks.map((t) => t[1][1])];
  return [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad];
}

/** bandRing returns the outline a band fills on screen, out to its ticks' tips when ticks is set.
 * Labels keep off the band without its ticks, so a label may cross a tick but never hides the band. */
function bandRing(a: Pt, b: Pt, front: Pt, ticks: boolean): Pt[] {
  const pad = BAND_PX / 2 + BAND_CASE_PX + BAND_KEY_PX, reach = ticks ? BAND_PX / 2 + TICK_PX + 1 : pad;
  return [
    [a[0] - front[0] * pad, a[1] - front[1] * pad],
    [b[0] - front[0] * pad, b[1] - front[1] * pad],
    [b[0] + front[0] * reach, b[1] + front[1] * reach],
    [a[0] + front[0] * reach, a[1] + front[1] * reach],
  ];
}

/** bandOf returns the line down the middle of a belt's outline, end to end, and the unit vector
 * toward its front edge, its enemy side. */
function bandOf(ring: Pt[]): { ends: [Pt, Pt]; front: Pt } {
  const [fl, fr, rr, rl] = ring, mid = (p: Pt, q: Pt): Pt => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const ends: [Pt, Pt] = [mid(fl, rl), mid(fr, rr)], f = mid(fl, fr), c = mid(ends[0], ends[1]);
  const dx = f[0] - c[0], dy = f[1] - c[1], n = Math.hypot(dx, dy);
  if (n > 1e-6) return { ends, front: [dx / n, dy / n] };
  // A belt too shallow to show its front takes the left normal of its line.
  const lx = ends[1][0] - ends[0][0], ly = ends[1][1] - ends[0][1], m = Math.hypot(lx, ly) || 1;
  return { ends, front: [ly / m, -lx / m] };
}

/** drawWork draws a strongpoint as a solid dark mark set into the ground: its outline filled near
 * black with its corners rounded off, ringed in light, edged in its side's ink, and dashed once
 * broken. Its fight shows in the smoke over it, not in its edge. A taken work fills with fill,
 * the gray of a surrendered piece, inside a dark edge, as a taken casemate's picture does. */
function drawWork(g: CanvasRenderingContext2D, ring: Pt[], fill: string, alpha: number, dashed: boolean, taken: boolean): void {
  const n = ring.length, side = Math.min(...ring.map((p, i) => Math.hypot(ring[(i + 1) % n][0] - p[0], ring[(i + 1) % n][1] - p[1])));
  const r = side * WORK_ROUND, mid = (i: number): Pt => [(ring[i][0] + ring[(i + 1) % n][0]) / 2, (ring[i][1] + ring[(i + 1) % n][1]) / 2];
  g.save();
  g.globalAlpha = alpha;
  g.beginPath();
  g.moveTo(...mid(n - 1));
  for (let i = 0; i < n; i++) g.arcTo(ring[i][0], ring[i][1], ...mid(i), r);
  g.closePath();
  g.lineJoin = 'round';
  g.lineWidth = WORK_EDGE_PX + 2 * WORK_HALO_PX;
  g.strokeStyle = CASE_LIGHT;
  g.stroke();
  g.fillStyle = taken ? fill : WORK_FILL;
  g.fill();
  g.lineWidth = WORK_EDGE_PX;
  g.strokeStyle = taken ? CASE_DARK : ink(fill, WORK_EDGE_MIN);
  if (dashed) g.setLineDash([5, 4]);
  g.stroke();
  g.restore();
}

/** boxRing returns a screen box as an outline labels keep clear of. */
function boxRing(b: Box): Pt[] {
  return [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]];
}

/** ringBox returns the screen box around an outline. */
function ringBox(r: Pt[]): Box {
  return [Math.min(...r.map((p) => p[0])), Math.min(...r.map((p) => p[1])), Math.max(...r.map((p) => p[0])), Math.max(...r.map((p) => p[1]))];
}

/** caseRing strokes a closed screen outline with a bar's casing, over a body the shared drawer
 * filled with its thinner stroke. */
function caseRing(g: CanvasRenderingContext2D, ring: Pt[], color: string, alpha: number, dashed: boolean): void {
  g.save();
  g.globalAlpha = alpha;
  g.beginPath();
  ring.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  g.lineJoin = 'round';
  g.lineWidth = BAR_CASE_PX;
  g.strokeStyle = color;
  if (dashed) g.setLineDash([5, 4]);
  g.stroke();
  g.restore();
}

/** fillRing fills and cases a screen outline as the compiled stage fills a piece, with its front
 * edge lit, and gold while it fights. */
function fillRing(g: CanvasRenderingContext2D, ring: Pt[], fill: string, alpha: number, dashed: boolean, fight: boolean, t: number): void {
  strokeHalo(g, ring, fill, alpha, BAR_CASE_PX);
  g.save();
  g.globalAlpha = alpha;
  g.beginPath();
  ring.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 5; g.shadowOffsetX = 2; g.shadowOffsetY = 2.5;
  g.fillStyle = fill;
  g.fill();
  g.shadowColor = 'transparent';
  g.lineJoin = 'round';
  g.lineWidth = BAR_CASE_PX;
  g.strokeStyle = casing(fill);
  if (dashed) g.setLineDash([4, 3]);
  g.stroke();
  g.setLineDash([]);
  g.beginPath();
  g.moveTo(ring[0][0], ring[0][1]);
  g.lineTo(ring[1][0], ring[1][1]);
  g.lineWidth = fight ? 2.4 : 1.3;
  g.strokeStyle = fight ? `rgba(255,232,170,${0.6 + 0.3 * Math.sin(t / 60)})` : 'rgba(255,245,225,0.75)';
  g.stroke();
  g.restore();
}

/** nameKit queues a kit piece's name inside its windows, on spots touching the piece, then on
 * spots further out with a line back to it, as the compiled stage lays out unit names. */
function nameKit(k: KitFrame, p: Piece, st: PieceAt, at: Pt, reach: number): void {
  if (!p.name || !inFrame(k, at)) return;
  const al = st.alpha * windowAlpha(p.named ?? [], k.t, 500, k.ch.endMs);
  if (al <= 0.02) return;
  const v = reach + 13, h = reach + 6, c = reach * 0.7 + 4;
  const spots: [number, number, number][] = [[0, v, 0], [0, -v, 0], [h, 0, 1], [-h, 0, -1], [c, c + 9, 1], [-c, c + 9, -1], [c, -c - 9, 1], [-c, -c - 9, -1]];
  k.L.add(k.d, p.name, at[0], at[1], { alpha: al, avoid: true, spots, id: p.id, lead: { spots: leadSpots(reach), from: reach } }, 2);
}

/** clipLine returns the part of a screen line inside the canvas, or null when none is. */
function clipLine([a, b]: [Pt, Pt], W: number, H: number): [Pt, Pt] | null {
  let t0 = 0, t1 = 1;
  const dx = b[0] - a[0], dy = b[1] - a[1];
  for (const [p, q] of [[-dx, a[0]], [dx, W - a[0]], [-dy, a[1]], [dy, H - a[1]]]) {
    if (p === 0) {
      if (q < 0) return null;
      continue;
    }
    const r = q / p;
    if (p < 0) t0 = Math.max(t0, r);
    else t1 = Math.min(t1, r);
    if (t0 > t1) return null;
  }
  return [[a[0] + dx * t0, a[1] + dy * t0], [a[0] + dx * t1, a[1] + dy * t1]];
}

/** inFrame reports whether a screen point is in the frame: on the canvas and under no chrome. A
 * piece out of frame gets no name, so no label stands at the edge for a piece nobody can see. */
function inFrame(k: KitFrame, [x, y]: Pt): boolean {
  if (x < 0 || y < 0 || x > k.d.W || y > k.d.H) return false;
  return !k.chrome.some((c) => x >= c[0] && x <= c[2] && y >= c[1] && y <= c[3]);
}

/** record notes a drawn kit item for the gates and, when shut is set, keeps labels off it. */
function record(k: KitFrame, item: Omit<KitDrawn, 'alpha'>, alpha: number, shut = true): void {
  kitDrawn.push({ ...item, alpha });
  if (shut && alpha > 0.3) k.d.outlines.push(boxRing(item.box));
}

/** kitPieces returns the chapter's kit pieces of the given kinds that show at t. */
function kitPieces(k: KitFrame, kinds: KitKind[]): Piece[] {
  if (kitSwitch.off) return [];
  return k.ch.pieces.filter((p) => isKit(p.kind) && kinds.includes(p.kind as KitKind) && (k.states.get(p.id)?.alpha ?? 0) > 0.01);
}

/** SurfLine is a surf effect's line in frame meters and its strength this frame, and on a rising
 * tide the flood line its open water runs out to. */
interface SurfLine {
  line: Pt[];
  a: number;
  flood?: Pt[];
}

/** surfLines returns the surf effects breaking at the frame's time, as lines in frame meters,
 * each coming in and going out over 1.5 s, a rising tide's at the edge it has reached. */
function surfLines(k: KitFrame): SurfLine[] {
  const out: SurfLine[] = [];
  for (const e of k.ch.effects ?? []) {
    if (e.kind !== 'surf') continue;
    const s = e as Surf, from = s.from;
    if (k.t < from || k.t > from + s.ms) continue;
    const xy = (r: LatLon[]) => r.map((q) => toXY(k.f, q) as Pt);
    const rise = (s.rise ?? []).map((r) => ({ t: r.t, route: xy(r.route) }));
    out.push({
      line: tideEdge(xy(s.route), from, rise, k.t),
      a: Math.min(1, (k.t - from) / 1500, (from + s.ms - k.t) / 1500),
      flood: s.flood ? xy(s.flood) : undefined,
    });
  }
  return out;
}

/** drawFlood lays open water between a rising tide's edge and its flood line, the sand the tide
 * has covered, in the tone the map's own sea shows on screen. */
function drawFlood(k: KitFrame, s: SurfLine): void {
  if (!s.flood || s.flood.length < 2) return;
  const { d } = k, g = d.g;
  g.save();
  g.beginPath();
  [...s.line, ...[...s.flood].reverse()].forEach((p, i) => {
    const [x, y] = d.P(p[0], p[1]);
    if (i) g.lineTo(x, y);
    else g.moveTo(x, y);
  });
  g.closePath();
  g.fillStyle = TIDE_FILL;
  g.fill();
  g.restore();
}

/** nearSurf returns how far a piece's middle lies from the nearest breaking surf, in meters. */
function nearSurf(st: PieceAt, surf: SurfLine[]): number {
  let best = Infinity;
  for (const s of surf) {
    for (let i = 1; i < s.line.length; i++) {
      const [a, b] = [s.line[i - 1], s.line[i]], dx = b[0] - a[0], dy = b[1] - a[1], ll = dx * dx + dy * dy;
      const u = ll > 0 ? Math.max(0, Math.min(1, ((st.x - a[0]) * dx + (st.y - a[1]) * dy) / ll)) : 0;
      best = Math.min(best, Math.hypot(st.x - a[0] - dx * u, st.y - a[1] - dy * u));
    }
  }
  return best;
}

/** drawSurf draws surf along the water's edge as soft foam every SURF_STEP_M along it: a broken
 * line of puffs that swell and ebb as waves run along the shore, washing up onto the land side
 * and back, with a fainter backwash on the sea side. Each puff keeps its place on the line, so
 * the foam moves only by its slow breathing and never steps. */
function drawSurf(k: KitFrame, s: SurfLine): void {
  const { d, t } = k, g = d.g, pad = 40;
  let cum = 0;
  g.save();
  for (let i = 1; i < s.line.length; i++) {
    const a = s.line[i - 1], b = s.line[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len <= 0) continue;
    const A = d.P(a[0], a[1]), B = d.P(b[0], b[1]);
    if ((A[0] < -pad && B[0] < -pad) || (A[0] > d.W + pad && B[0] > d.W + pad) || (A[1] < -pad && B[1] < -pad) || (A[1] > d.H + pad && B[1] > d.H + pad)) {
      cum += len;
      continue;
    }
    // The land lies on the line's right: its screen direction is the normal there.
    const rx = (b[1] - a[1]) / len, ry = -(b[0] - a[0]) / len, mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const M = d.P(mid[0], mid[1]), Q = d.P(mid[0] + rx * 10, mid[1] + ry * 10), nn = Math.hypot(Q[0] - M[0], Q[1] - M[1]) || 1;
    const nx = (Q[0] - M[0]) / nn, ny = (Q[1] - M[1]) / nn;
    for (let j = Math.ceil(cum / SURF_STEP_M); j * SURF_STEP_M <= cum + len; j++) {
      const u = (j * SURF_STEP_M - cum) / len, x = A[0] + (B[0] - A[0]) * u, y = A[1] + (B[1] - A[1]) * u;
      const wave = 0.5 + 0.5 * Math.sin(j * SURF_STEP_M * 0.03 - t * 0.0014 + 1.5 * noise(j));
      const reach = 1 + 2.5 * wave + 1.2 * Math.sin(t / 1300 + noise(j) * 6.283), r = 5 + 3.5 * noise(j + 0.7);
      puff(g, FOAM, x + nx * reach, y + ny * reach, r * 1.5, r * 0.7, s.a * (0.05 + 0.13 * wave) * (0.75 + 0.25 * noise(j + 0.2)));
      if (j % 3 === 0) {
        const back = 4 + 2 * Math.sin(t / 1700 + j);
        puff(g, FOAM, x - nx * back, y - ny * back, r * 2.2, r * 0.9, s.a * 0.04 * (0.6 + 0.4 * wave));
      }
    }
    cum += len;
  }
  g.restore();
}

/** drawBelt draws an obstacle belt as its picture scattered along its line every OBST_GAP_M, in
 * two loose staggered rows, each a little turned and sized apart so the belt reads as a field of
 * obstacles and not a pattern. A belt awash stands in foam with the sea over the foot of each
 * obstacle. It returns the screen box of what it drew. */
function drawBelt(k: KitFrame, p: Piece, st: PieceAt, fill: string, awash: boolean): Box | null {
  const { d, t } = k, g = d.g, art = p.art ?? '', a = (st.face * Math.PI) / 180;
  const lx = -Math.sin(a), ly = Math.cos(a), fx = Math.cos(a), fy = Math.sin(a), alpha = st.alpha;
  if (!image(art) || alpha <= 0.01) return null;
  const n = Math.max(1, Math.round(st.len / OBST_GAP_M)), size0 = OBST_PX[d.phone ? 1 : 0];
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
  g.save();
  for (let i = 0; i < n; i++) {
    const seed = i * 3.7 + st.len * 0.013 + st.x * 0.001 + hash(art.length * 31 + art.charCodeAt(0)) * 97;
    const u = (i + 0.5) / n - 0.5 + ((noise(seed) - 0.5) * 0.9) / n;
    const lane = Math.floor(noise(seed + 5) * 3) - 1, apart = Math.max(0.3 * st.depth, 3.5 / Math.max(d.ppm, 1e-9));
    const across = lane * apart + (noise(seed + 1) - 0.5) * apart;
    const [x, y] = d.P(st.x + lx * u * st.len + fx * across, st.y + ly * u * st.len + fy * across);
    if (x < -20 || y < -20 || x > d.W + 20 || y > d.H + 20) continue;
    const size = size0 * (0.85 + 0.3 * noise(seed + 2)), rot = (noise(seed + 3) - 0.5) * 0.35;
    if (awash) puff(g, FOAM, x, y + size * 0.32, size * 0.95, size * 0.4, alpha * (0.32 + 0.14 * Math.sin(t / 650 + seed)));
    drawSmall(g, art, fill, x, y, size, rot, alpha);
    if (awash) {
      puff(g, SEA, x, y + size * 0.36, size * 0.62, size * 0.24, alpha * 0.75);
      puff(g, FOAM, x + Math.sin(t / 800 + seed) * 1.2, y + size * 0.16, size * 0.55, size * 0.12, alpha * (0.28 + 0.12 * Math.sin(t / 520 + seed * 1.3)));
    }
    const h = size / 2 + 2;
    box[0] = Math.min(box[0], x - h); box[1] = Math.min(box[1], y - h);
    box[2] = Math.max(box[2], x + h); box[3] = Math.max(box[3], y + h);
  }
  g.restore();
  return box[0] < Infinity ? box : null;
}

/** drawKitWorks draws strongpoints and obstacle belts, under every body. It starts the frame's
 * list of kit items. */
export function drawKitWorks(k: KitFrame): void {
  kitDrawn.length = 0;
  const { d, scene } = k, g = d.g;
  // Surf breaks along the water's edge under everything else.
  const surf = kitSwitch.off ? [] : surfLines(k);
  for (const s of surf) drawFlood(k, s);
  for (const s of surf) drawSurf(k, s);
  // Each name goes on the belt of that name with the most of its line in frame, so a belt whose
  // middle is off screen still carries its name once. Parallel belts would all name themselves
  // at one spot, so the k-th of n names sits (k + 1) / (n + 1) of the way along its part in frame.
  const best = new Map<string, { p: Piece; st: PieceAt; seen: [Pt, Pt]; len: number }>();
  for (const p of kitPieces(k, ['obstacles'])) {
    const st = k.states.get(p.id)!, fill = fillOf(scene, p, st), at = d.P(st.x, st.y);
    const sz = kitSize('obstacles', st.len, st.depth, d.ppm, d.phone);
    const { ends, front } = bandOf(sz.mark ? markRing(d, st, at, sz.px, 2 * TICK_PX) : bodyRing(d, st));
    const b = p.art && !sz.mark
      ? drawBelt(k, p, st, fill, nearSurf(st, surf) < SURF_WASH_M)
      : drawBand(g, ends[0], ends[1], front, fill, st.alpha, st.broken || st.surrendered);
    if (!b) continue;
    const px = Math.hypot(ends[1][0] - ends[0][0], ends[1][1] - ends[0][1]);
    // Labels keep off the band itself, not its whole box, which a slanted belt makes mostly ground.
    record(k, { id: p.id, kind: 'obstacles', art: p.art && !sz.mark ? p.art : 'belt', side: p.side, mark: sz.mark, box: b, px, ring: bandRing(ends[0], ends[1], front, true) }, st.alpha, false);
    if (st.alpha > 0.3) d.lines.push(bandRing(ends[0], ends[1], front, false));
    const seen = clipLine(ends, d.W, d.H);
    if (!p.name || !seen) continue;
    const len = Math.hypot(seen[1][0] - seen[0][0], seen[1][1] - seen[0][1]);
    const was = best.get(p.name);
    if ((sz.mark || len >= BELT_NAME_PX) && (!was || len > was.len)) best.set(p.name, { p, st, seen, len });
  }
  [...best.values()].forEach(({ p, st, seen }, i, all) => {
    const u = (i + 1) / (all.length + 1);
    nameKit(k, p, st, [seen[0][0] + (seen[1][0] - seen[0][0]) * u, seen[0][1] + (seen[1][1] - seen[0][1]) * u], BAND_PX / 2 + TICK_PX);
  });
  drawWorkLines(k);
  for (const p of kitPieces(k, ['strongpoint'])) {
    const st = k.states.get(p.id)!, fill = fillOf(scene, p, st), at = d.P(st.x, st.y);
    if (p.art) {
      // A casemate or a machine-gun pit: its picture, its embrasure or gun turned to its field of fire.
      const sz = kitSize('strongpoint', st.len, st.depth, d.ppm, d.phone, p.art), [fx, fy] = faceVector(d, st, at);
      const b = drawPicture(g, p.art, fill, at[0], at[1], sz.px, artTurn(p.art, fx, fy), st.alpha * (st.broken ? BROKEN_ALPHA : 1), 1, WORK_RING_PX);
      if (!b) continue;
      record(k, { id: p.id, kind: 'strongpoint', art: p.art, side: p.side, mark: sz.mark, box: b, px: sz.px }, st.alpha);
      nameKit(k, p, st, at, Math.max(b[2] - b[0], b[3] - b[1]) / 2);
      continue;
    }
    const sz = kitSize('strongpoint', st.len, st.depth, d.ppm, d.phone);
    const ring = sz.mark ? markRing(d, st, at, sz.px, sz.px * 0.8) : bodyRing(d, st);
    drawWork(g, ring, fill, st.alpha, st.broken, st.surrendered);
    const rb = ringBox(ring), ext = WORK_EDGE_PX / 2 + WORK_HALO_PX, box: Box = [rb[0] - ext, rb[1] - ext, rb[2] + ext, rb[3] + ext];
    record(k, { id: p.id, kind: 'strongpoint', art: 'work', side: p.side, mark: sz.mark, box, px: sz.px }, st.alpha);
    nameKit(k, p, st, at, Math.max(box[2] - box[0], box[3] - box[1]) / 2);
  }
}

/** drawWorkLines draws the chapter's trenches, antitank walls, and wire in their side's color,
 * each over a dark casing, as map symbols drawn at one screen size at every zoom. */
function drawWorkLines(k: KitFrame): void {
  const { d, scene, ch } = k, g = d.g;
  for (const fx of ch.fixtures ?? []) {
    if (!WORK_LINES.includes(fx.kind) || !fx.line || fx.line.length < 2) continue;
    const color = ink(sideColor(scene, fx.side ?? '')), raw = fx.line.map((q) => d.PG(q) as Pt);
    const pts = fx.kind === 'fire-trench' ? zigzag(raw, TRENCH_STEP_PX, TRENCH_AMP_PX) : raw;
    const w = fx.kind === 'fire-trench' ? TRENCH_PX : fx.kind === 'antitank-wall' ? WALL_PX : WIRE_PX;
    g.save();
    g.lineJoin = fx.kind === 'fire-trench' ? 'miter' : 'round';
    g.lineCap = 'butt';
    for (const [c, lw] of [[casing(color), w + 2 * LINE_CASE_PX], [color, w]] as [string, number][]) {
      g.strokeStyle = c;
      g.lineWidth = lw;
      g.beginPath();
      pts.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])));
      g.stroke();
    }
    g.restore();
  }
}

/** drawKitMovers draws companies, armor, landing craft, and warships, over the works. */
export function drawKitMovers(k: KitFrame): void {
  const { d, scene, ch, t } = k, g = d.g;
  ch.pieces.forEach((p, idx) => {
    if (kitSwitch.off || !isKit(p.kind) || p.kind === 'obstacles' || p.kind === 'strongpoint') return;
    const st = k.states.get(p.id)!;
    if (!st || st.alpha <= 0.01) return;
    const kind = p.kind as KitKind, fill = fillOf(scene, p, st), at = d.P(st.x, st.y);
    const sz = kitSize(kitSwitch.same && kind === 'armor' ? 'craft' : kind, st.len, st.depth, d.ppm, d.phone, artOf(p));
    const alpha = st.alpha * (st.broken ? BROKEN_ALPHA : 1);
    if (kind === 'company') {
      let ring: Pt[];
      const sector = (p.margin ?? 0) > 0, dep = blockDepthPx(st.depth, d.ppm, d.phone);
      if (sector) {
        // A company the rows place only by beach sector: a faint wash over the stretch it may
        // be on, and a filled block at its frontage where the scene sets it.
        drawWash(k, st, p.margin ?? 0, dep + 2 * WASH_PAD_PX, fill, alpha);
        ring = spanRing((x, y) => d.P(x, y), st.x, st.y, st.face, blockHalf(st.len, d.ppm, d.phone), dep);
        const loss = p.states?.find((s) => s.kind === 'waver' && (s.losses ?? 0) > 0);
        if (loss && t >= loss.from) {
          const gone = lostParts(LOSS_PARTS, loss.losses ?? 0, loss.lossAt ?? 0, seg(t, loss.from, loss.to));
          drawParts(g, ring, gone, PART_GAP_PX * seg(t, loss.from, loss.from + PART_OPEN_MS), fill, alpha, st.broken, st.fight, t);
        } else {
          fillRing(g, ring, fill, alpha, st.broken, st.fight, t);
        }
        if (alpha > 0.3) d.outlines.push(ring);
      } else if (!sz.mark) {
        const pts = bodyPoints(ch, p, st, t, idx);
        const outline = [...pts.front, ...pts.rear.slice().reverse()].map((q) => d.P(q[0], q[1]));
        strokeHalo(g, outline, fill, alpha, BAR_CASE_PX);
        d.fillBody(pts, fill, alpha, st.broken, p.side, casing(fill));
        caseRing(g, outline, casing(fill), alpha, st.broken);
        d.edge(pts.front, 'rgba(255,245,225,0.8)', 1.3);
        if (st.fight) d.edge(pts.front, `rgba(255,232,170,${alpha * (0.5 + 0.3 * Math.sin(t / 60 + idx))})`, 2.2);
        ring = [...pts.front, ...pts.rear.slice().reverse()].map((q) => d.P(q[0], q[1]));
      } else {
        ring = markRing(d, st, at, sz.px, KIT_MARK_DEPTH_PX[d.phone ? 1 : 0]);
        fillRing(g, ring, fill, alpha, st.broken, st.fight, t);
        if (alpha > 0.3) d.outlines.push(ring);
      }
      // The gates' box is the bar as drawn, casing and halo included.
      const ext = BAR_CASE_PX / 2 + BAR_HALO_PX, rb = ringBox(ring), box: Box = [rb[0] - ext, rb[1] - ext, rb[2] + ext, rb[3] + ext];
      kitDrawn.push({ id: p.id, kind, art: '', side: p.side, mark: sz.mark && !sector, box, px: sector ? Math.hypot(ring[1][0] - ring[0][0], ring[1][1] - ring[0][1]) : sz.px, ring, alpha });
      // A block's name sits beside its depth, not out past its length.
      const reach = sector ? dep / 2 + 2 : Math.max(box[2] - box[0], box[3] - box[1]) / 2;
      nameKit(k, p, st, at, reach);
      return;
    }
    const name = artOf(p), view = KIT_ART[name], [fx, fy] = faceVector(d, st, at);
    let rot = view === 'top' ? artTurn(name, fx, fy) : 0, drawn = name;
    if (view === 'hull') {
      // A craft is drawn from above, its bow leading along its travel, a few degrees off for the
      // current and the helm.
      const { dir, moving } = travel(k, p, st, at);
      rot = hullTurn(dir, craftYaw(idx * 7.31 + 3, t));
      drawn = KIT_PLAN[name];
      if (p.wake) drawWake(k, p, at, [Math.sin(rot), -Math.cos(rot)], sz.px, moving, alpha);
    } else if (p.wake) {
      drawWake(k, p, at, [fx, fy], sz.px, travel(k, p, st, at).moving, alpha);
    }
    const b = drawPicture(g, drawn, fill, at[0], at[1], sz.px, rot, alpha, 1, kind === 'armor' || st.broken ? ARMOR_RING_PX : 0, kind === 'armor' || st.broken ? RING_KEY_PX : 0);
    if (!b) return;
    record(k, { id: p.id, kind, art: name, side: p.side, mark: sz.mark, box: b, px: sz.px }, alpha);
    nameKit(k, p, st, at, Math.max(b[2] - b[0], b[3] - b[1]) / 2);
  });
}

/** drawParts draws a company's block as parts along its front, left end first, each part's share
 * gone in gone. Parts under LOST_SHOW gone side by side draw as one body. A part past it fades
 * and stays as a faint dashed ghost, gap px clear of the body on each side. */
function drawParts(g: CanvasRenderingContext2D, ring: Pt[], gone: number[], gap: number, fill: string, alpha: number, broken: boolean, fight: boolean, t: number): void {
  const n = gone.length, [fl, fr, rr, rl] = ring, len = Math.hypot(fr[0] - fl[0], fr[1] - fl[1]) || 1;
  const along = (a: Pt, b: Pt, u: number, px: number): Pt => [a[0] + (b[0] - a[0]) * u + ((fr[0] - fl[0]) / len) * px, a[1] + (b[1] - a[1]) * u + ((fr[1] - fl[1]) / len) * px];
  const span = (i: number, j: number, h0: number, h1: number): Pt[] => [along(fl, fr, i / n, h0), along(fl, fr, j / n, h1), along(rl, rr, j / n, h1), along(rl, rr, i / n, h0)];
  const whole = (i: number) => gone[i] < LOST_SHOW;
  for (let i = 0; i < n; ) {
    let j = i + 1;
    if (whole(i)) {
      while (j < n && whole(j)) j++;
      fillRing(g, span(i, j, i > 0 ? gap / 2 : 0, j < n ? -gap / 2 : 0), fill, alpha, broken, fight, t);
    } else {
      const u = (gone[i] - LOST_SHOW) / (1 - LOST_SHOW);
      fillRing(g, span(i, j, i > 0 ? gap / 2 : 0, j < n ? -gap / 2 : 0), fill, alpha * (1 - LOST_FADE * u), true, false, t);
    }
    i = j;
  }
}

/** travel returns the screen direction a piece moves in, read over TRAVEL_SAMPLE_MS, and whether
 * it moves at all. A piece at rest takes its facing. */
function travel(k: KitFrame, p: Piece, st: PieceAt, at: Pt): { dir: Pt; moving: boolean } {
  const { d, f, ch, t } = k, was = pieceAt(f, ch, p, t - TRAVEL_SAMPLE_MS);
  const mps = Math.hypot(st.x - was.x, st.y - was.y) / (TRAVEL_SAMPLE_MS / 1000);
  if (mps < TRAVEL_MIN_MPS) return { dir: faceVector(d, st, at), moving: false };
  const q = d.P(was.x, was.y), n = Math.hypot(at[0] - q[0], at[1] - q[1]);
  return n > 1e-6 ? { dir: [(at[0] - q[0]) / n, (at[1] - q[1]) / n], moving: true } : { dir: faceVector(d, st, at), moving: true };
}

/** drawWake draws a craft's or ship's wake under it: soft foam it dropped along its own track,
 * which stays where it fell, widens into a V, and fades astern. A craft that has stopped at its
 * last key has grounded, and surf breaks softly about its bow, bow being the unit screen vector
 * its bow points along and px its picture's length. */
function drawWake(k: KitFrame, p: Piece, at: Pt, bow: Pt, px: number, moving: boolean, alpha: number): void {
  const { d, f, ch, t } = k, g = d.g, ppm = Math.max(d.ppm, 1e-9);
  const foam = wakeFoam((te) => {
    const s = pieceAt(f, ch, p, te);
    return [s.x, s.y];
  }, t, { life: WAKE_LIFE_MS, step: WAKE_STEP_MS, spread: WAKE_SPREAD_PX / ppm, start: WAKE_START_PX / ppm, r0: WAKE_R_PX[0] / ppm, r1: WAKE_R_PX[1] / ppm, a0: WAKE_A });
  g.save();
  for (const fm of foam) {
    const [x, y] = d.P(fm.x, fm.y), r = fm.r * ppm;
    puff(g, FOAM, x, y, r, r * 0.85, fm.a * alpha);
  }
  const last = p.keys[p.keys.length - 1];
  if (!moving && p.keys.length > 1 && t >= last.t) {
    // Surf about the grounded bow: soft puffs in a crescent that breathe in and out.
    const come = Math.min(1, (t - last.t) / SURF_IN_MS), [bx, by] = [at[0] + bow[0] * px * 0.45, at[1] + bow[1] * px * 0.45];
    for (let i = 0; i < SURF_PUFFS; i++) {
      const phi = (i / (SURF_PUFFS - 1) - 0.5) * 2.4, ca = Math.cos(phi), sa = Math.sin(phi);
      const vx = bow[0] * ca - bow[1] * sa, vy = bow[0] * sa + bow[1] * ca;
      const reach = 3 + px * 0.12 + 2.2 * Math.sin(t / 560 + i * 1.7), r = 2.4 + 1.6 * noise(i + 0.3) + 0.8 * Math.sin(t / 430 + i);
      puff(g, FOAM, bx + vx * reach, by + vy * reach, r, r * 0.8, alpha * come * (0.3 + 0.18 * Math.sin(t / 470 + i * 2.1)));
    }
  }
  g.restore();
}

/** drawWash draws the stretch a sector company may be on, as far as the row's margin reaches
 * either way: a faint band of its side's color dep px deep, softened toward both ends, with no
 * casing, so it reads as a place and not as a body. */
function drawWash(k: KitFrame, st: PieceAt, margin: number, dep: number, fill: string, alpha: number): void {
  const { d } = k, g = d.g, ring = spanRing((x, y) => d.P(x, y), st.x, st.y, st.face, margin, dep);
  const a: Pt = [(ring[0][0] + ring[3][0]) / 2, (ring[0][1] + ring[3][1]) / 2], b: Pt = [(ring[1][0] + ring[2][0]) / 2, (ring[1][1] + ring[2][1]) / 2];
  const gr = g.createLinearGradient(a[0], a[1], b[0], b[1]);
  gr.addColorStop(0, rgba(fill, 0)); gr.addColorStop(SPAN_SOFT, rgba(fill, 1));
  gr.addColorStop(1 - SPAN_SOFT, rgba(fill, 1)); gr.addColorStop(1, rgba(fill, 0));
  g.save();
  g.globalAlpha = alpha * WASH_ALPHA;
  g.beginPath();
  ring.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  g.fillStyle = gr;
  g.fill();
  g.restore();
}

/** burst draws a shell's burst at a ground point a ms after it lands: a flash, then smoke. It draws
 * no ring, which on a work would read as a mark inside it. */
function burst(d: Drawer, f: Frame, at: [number, number], a: number): void {
  const [mx, my] = toXY(f, at);
  burstAt(d, mx, my, a);
}

/** burstAt draws a shell's burst at a frame point a ms after it lands. */
function burstAt(d: Drawer, mx: number, my: number, a: number): void {
  if (a < 0 || a > BURST_MS) return;
  const g = d.g, [x, y] = d.P(mx, my);
  if (a < 300) {
    const u = a / 300;
    g.save();
    g.fillStyle = `rgba(255,236,190,${0.85 * (1 - u)})`;
    g.beginPath(); g.arc(x, y, 4 + 10 * io(u), 0, 7); g.fill();
    g.restore();
  }
  const u = a / BURST_MS;
  d.smoke(mx + u * 30, my + u * 20, 22 + u * 48, 0.55 * (1 - u));
}

/** splash draws a near miss in the water at a screen point a ms after it lands: a soft plume that
 * rises and falls back, and foam spreading at its foot, size times as large for a shell. */
function splash(g: CanvasRenderingContext2D, [x, y]: Pt, a: number, size: number): void {
  if (a < 0 || a > SPLASH_MS) return;
  const u = a / SPLASH_MS, rise = Math.sin(Math.PI * Math.min(1, u / 0.75)), fall = Math.pow(1 - u, 1.3);
  g.save();
  puff(g, FOAM, x, y, size * (3 + 9 * io(u)), size * (1.4 + 3.6 * io(u)), 0.5 * fall);
  const h = size * 12 * rise, w = Math.max(1.8, size * (2.2 + 1.8 * u));
  puff(g, FOAM, x, y - h * 0.45, w, Math.max(w, h * 0.55), 0.8 * fall);
  puff(g, FOAM, x + size * (noise(x) - 0.5) * 3, y - h * 0.85, w * 0.8, w, 0.55 * fall);
  g.restore();
}

/** kick draws the sand a bullet throws up at a screen point a ms after it strikes: a soft spurt
 * that leaps and settles into a drifting puff of dust. */
function kick(g: CanvasRenderingContext2D, [x, y]: Pt, a: number): void {
  if (a < 0 || a > KICK_MS) return;
  const u = a / KICK_MS, leap = 13 * Math.sin(Math.PI * Math.min(1, u / 0.5)), fall = Math.pow(1 - u, 1.3);
  g.save();
  if (a < 70) puff(g, '255,236,190', x, y, 3, 3, 0.9);
  puff(g, DUST, x, y - leap * 0.5, 2.2 + 1.8 * u, Math.max(2.4, leap * 0.65), 0.95 * fall);
  puff(g, DUST, x + 4 * u, y - 1.5, 3 + 6 * u, 2 + 3 * u, 0.55 * fall);
  g.restore();
}

/** seaward returns whether a point in frame meters lies on the sea side of the nearest breaking
 * surf, so fire that falls there splashes instead of throwing up sand. */
function seaward(q: Pt, surf: SurfLine[]): boolean {
  let best = Infinity, sea = false;
  for (const s of surf) {
    for (let i = 1; i < s.line.length; i++) {
      const [a, b] = [s.line[i - 1], s.line[i]], dx = b[0] - a[0], dy = b[1] - a[1], ll = dx * dx + dy * dy;
      const u = ll > 0 ? Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / ll)) : 0;
      const dd = Math.hypot(q[0] - a[0] - dx * u, q[1] - a[1] - dy * u);
      if (dd < best) {
        best = dd;
        sea = dx * (q[1] - a[1]) - dy * (q[0] - a[0]) > 0;
      }
    }
  }
  return sea;
}

/** streak draws a projectile's glowing streak from S toward T, its head a share u of the way, its
 * tail share behind it but never over most px, climbing by lift of the way's length mid-flight. */
function streak(g: CanvasRenderingContext2D, S: Pt, T: Pt, u: number, share: number, most: number, lift: number, core: string, width: number): void {
  const L = Math.hypot(T[0] - S[0], T[1] - S[1]) || 1, back = Math.min(share, most / L);
  const pt = (v: number): Pt => [S[0] + (T[0] - S[0]) * v, S[1] + (T[1] - S[1]) * v - Math.sin(Math.PI * v) * lift * L];
  const [x0, y0] = pt(Math.max(0, u - back)), [x, y] = pt(u);
  const gr = g.createLinearGradient(x0, y0, x, y);
  gr.addColorStop(0, 'rgba(255,170,80,0)');
  gr.addColorStop(1, core);
  g.save();
  g.lineCap = 'round';
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = 0.3;
  g.strokeStyle = gr; g.lineWidth = width + 4;
  g.beginPath(); g.moveTo(x0, y0); g.lineTo(x, y); g.stroke();
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 1;
  g.lineWidth = width; g.stroke();
  g.restore();
}

/** aimAt returns where a shot numbered seed falls on a target, in frame meters: somewhere along a
 * company's block or a work's front, or a near miss beside a craft or ship. */
function aimAt(d: Drawer, p: Piece, st: PieceAt, seed: number): Pt {
  const a = (st.face * Math.PI) / 180, lx = -Math.sin(a), ly = Math.cos(a), fx = Math.cos(a), fy = Math.sin(a);
  if (p.kind === 'craft' || p.kind === 'warship') {
    const r = (NEAR_MISS_PX * (1 + hash(seed + 1))) / Math.max(d.ppm, 1e-9), th = hash(seed + 2) * Math.PI * 2;
    return [st.x + Math.cos(th) * r, st.y + Math.sin(th) * r];
  }
  const half = p.kind === 'company' && (p.margin ?? 0) > 0 ? blockHalf(st.len, d.ppm, d.phone) : st.len / 2;
  const along = (hash(seed) - 0.5) * 1.8 * half, across = (hash(seed + 3) - 0.5) * st.depth;
  return [st.x + lx * along + fx * across, st.y + ly * along + fy * across];
}

/** grazeTo returns where round r of a machine-gun burst numbered seed, fired at fired, strikes: on
 * a company or work, grazing along and across it and the open ground either side as the gun
 * traverses, and beside a craft or ship, a near miss. */
function grazeTo(d: Drawer, p: Piece, st: PieceAt, seed: number, fired: number, r: number): Pt {
  if (p.kind === 'craft' || p.kind === 'warship') return aimAt(d, p, st, seed * 11 + r);
  const a = (st.face * Math.PI) / 180, lx = -Math.sin(a), ly = Math.cos(a), fx = Math.cos(a), fy = Math.sin(a);
  const sector = p.kind === 'company' && (p.margin ?? 0) > 0, ppm = Math.max(d.ppm, 1e-9);
  const half = sector ? blockHalf(st.len, d.ppm, d.phone) : st.len / 2, dep = sector ? blockDepthPx(st.depth, d.ppm, d.phone) / ppm : st.depth;
  const gz = grazeAt(seed, fired, r, MG_ROUNDS);
  return [st.x + lx * gz.along * half + fx * gz.across * dep, st.y + ly * gz.along * half + fy * gz.across * dep];
}

/** drawFire draws one fire effect's live shots: machine-gun bursts of glowing tracer that graze
 * across the target and the ground about it, throwing up sand or splashing, a gun's flash and
 * shell that bursts or splashes, or indirect bursts and splashes with no line. Fire draws only
 * while its target shows, and from a piece only while that piece shows. Musket fire draws with
 * the line era's bodies instead. */
function drawFire(k: KitFrame, e: Fire, n: number, surf: SurfLine[]): void {
  if (e.weapon === 'musket') return;
  const { d, ch, t, f } = k, g = d.g;
  const land = e.land ? (toXY(f, e.land) as Pt) : null;
  const tp = land ? undefined : ch.pieces.find((q) => q.id === e.target), ts = tp ? k.states.get(tp.id) : undefined;
  if (!land && (!tp || !ts || ts.alpha < 0.05)) return;
  let S: Pt | null = null;
  if (e.piece) {
    const s = k.states.get(e.piece);
    if (!s || s.alpha < 0.05) return;
    S = d.P(s.x, s.y);
  } else if (e.at) {
    S = d.PG(e.at);
  }
  const hull = !!tp && (tp.kind === 'craft' || tp.kind === 'warship');
  for (const s of shotsAt(e.from, e.ms, e.every ?? 0, FIRE_LIFE[e.weapon], t)) {
    const seed = s.i * 7 + n * 131;
    // Fire on open ground falls about its point, with no piece to graze or bite.
    const ground = land ? groundShot(land, e.spread ?? 0, seed) : null;
    const water = hull || (!!ground && seaward(ground, surf));
    if (e.weapon === 'mg' && S && !ground) {
      const fired = e.from + s.i * (e.every ?? 0);
      if (s.age < (MG_ROUNDS - 1) * MG_GAP_MS + 60) {
        g.save(); puff(g, '255,226,160', S[0], S[1], 4, 4, 0.5 + 0.4 * noise(seed + Math.floor(s.age / 40))); g.restore();
      }
      for (let r = 0; r < MG_ROUNDS; r++) {
        const a = s.age - r * MG_GAP_MS;
        if (a < 0) continue;
        const aim = grazeTo(d, tp!, ts!, seed, fired, r), T = d.P(aim[0], aim[1]);
        if (a < MG_FLIGHT_MS) streak(g, S, T, a / MG_FLIGHT_MS, 0.3, TRACER_PX, 0, 'rgba(255,214,140,1)', 2);
        if (water || seaward(aim, surf)) splash(g, T, a - MG_FLIGHT_MS, 1);
        else kick(g, T, a - MG_FLIGHT_MS);
      }
      continue;
    }
    const aim = ground ?? aimAt(d, tp!, ts!, seed), T = d.P(aim[0], aim[1]);
    if (e.weapon === 'gun' && S) {
      if (s.age < 180) {
        g.save(); puff(g, '255,240,200', S[0], S[1], 4 + 8 * (s.age / 180), 4 + 8 * (s.age / 180), 0.9 * (1 - s.age / 180)); g.restore();
      }
      if (s.age < SHELL_FLIGHT_MS) streak(g, S, T, s.age / SHELL_FLIGHT_MS, 0.08, TRACER_PX, 0.04, 'rgba(255,244,214,0.95)', 1.8);
      if (water) splash(g, T, s.age - SHELL_FLIGHT_MS, 1.4);
      else burstAt(d, aim[0], aim[1], s.age - SHELL_FLIGHT_MS);
    } else if (e.weapon === 'indirect') {
      if (water) splash(g, T, s.age, 1.4);
      else {
        burstAt(d, aim[0], aim[1], s.age);
        kick(g, T, s.age * 0.6);
      }
    }
  }
}

// FIRE_SHARE is a fire's height as a share of its piece's long side on screen, held between
// FIRE_MIN_PX (desk, phone) and FIRE_MAX_PX so a far fire still reads and a near one does not
// swallow its piece. FIRE_FOOT is how far below the piece's middle the flames stand, as a share
// of their height. FIRE_OUTER, FIRE_MID, and FIRE_CORE are the flame's tones from its edge in,
// and FIRE_GLOW the light it casts about it.
const FIRE_SHARE = 0.75;
const FIRE_MIN_PX = [20, 17];
const FIRE_MAX_PX = 44;
const FIRE_FOOT = 0.18;
const FIRE_OUTER = '206,58,20';
const FIRE_MID = '255,138,32';
const FIRE_CORE = '255,228,150';
const FIRE_GLOW = '255,140,50';

/** flamePath traces one flame standing on a base at x, y: a foot w px either side, rising h px
 * to a tip leaning lean px to the side, with a rounded foot. */
function flamePath(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, lean: number): void {
  g.beginPath();
  g.moveTo(x - w, y);
  g.quadraticCurveTo(x - w * 0.95, y - h * 0.55, x + lean, y - h);
  g.quadraticCurveTo(x + w * 0.95, y - h * 0.55, x + w, y);
  g.quadraticCurveTo(x, y + w * 0.9, x - w, y);
  g.closePath();
}

/** drawBurning draws the fire on each burning piece, over any smoke that rises from it: a warm
 * glow about it and flickering flames rising from its middle, sized to its picture, in three
 * tones from a dark red edge to a pale core so they hold on dark water and pale smoke alike. */
function drawBurning(k: KitFrame): void {
  const { d, ch, t } = k, g = d.g;
  ch.pieces.forEach((p, idx) => {
    if (!isKit(p.kind)) return;
    for (const s of p.states ?? []) {
      if (s.kind !== 'burning') continue;
      const st = k.states.get(p.id), u = burnAt(s, t, ch.endMs);
      if (!st || u <= 0) continue;
      const a = Math.min(1, st.alpha) * u;
      if (a <= 0.01) continue;
      const sz = kitSize(p.kind as KitKind, st.len, st.depth, d.ppm, d.phone, artOf(p));
      const H = Math.min(FIRE_MAX_PX, Math.max(FIRE_MIN_PX[d.phone ? 1 : 0], sz.px * FIRE_SHARE)) * (0.55 + 0.45 * u);
      const [x, y0] = d.P(st.x, st.y), y = y0 + H * FIRE_FOOT;
      const tongues = flameTongues(idx, t);
      g.save();
      g.globalCompositeOperation = 'lighter';
      const glow = g.createRadialGradient(x, y - H * 0.35, 0, x, y - H * 0.35, H * 1.25);
      glow.addColorStop(0, `rgba(${FIRE_GLOW},${0.42 * a})`);
      glow.addColorStop(1, `rgba(${FIRE_GLOW},0)`);
      g.fillStyle = glow;
      g.fillRect(x - H * 1.3, y - H * 1.6, H * 2.6, H * 2.6);
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = a;
      g.shadowColor = 'rgba(0,0,0,0.55)'; g.shadowBlur = 3; g.shadowOffsetY = 1;
      for (const [tone, scale] of [[FIRE_OUTER, 1], [FIRE_MID, 0.7], [FIRE_CORE, 0.4]] as [string, number][]) {
        g.fillStyle = `rgb(${tone})`;
        for (const q of tongues) {
          flamePath(g, x + q.x * H, y, H * 0.17 * (0.6 + 0.4 * q.h) * scale, q.h * H * scale, q.lean * H);
          g.fill();
        }
        g.shadowColor = 'transparent';
      }
      g.restore();
    }
  });
}

/** drawKitEffects draws smoke, the fire on burning pieces, naval gunfire, air sorties, and fire,
 * over every piece. Musket fire is the line era's and draws with the bodies. */
export function drawKitEffects(k: KitFrame): void {
  if (kitSwitch.off) return;
  const { d, scene, ch, f, t } = k, g = d.g;
  for (const e of ch.effects ?? []) {
    if (e.kind !== 'smoke') continue;
    for (const p of smokeAt(e.route.map((q) => toXY(f, q) as Pt), e.from, e.ms, t)) d.smoke(p.x, p.y, p.r, p.a);
  }
  drawBurning(k);
  const surf = surfLines(k);
  (ch.effects ?? []).forEach((e, n) => {
    if (e.kind === 'fire') drawFire(k, e, n, surf);
  });
  for (const e of ch.effects ?? []) {
    if (e.kind !== 'naval') continue;
    const st = k.states.get(e.piece);
    if (!st) continue;
    const S = d.P(st.x, st.y), T = d.PG(e.at);
    for (let i = 0; i < e.count; i++) {
      const age = t - (e.from + i * e.every);
      if (age < 0 || age > SHOT_FLIGHT_MS + BURST_MS) continue;
      if (age < 180) {
        const u = age / 180;
        g.save();
        g.fillStyle = `rgba(255,240,200,${0.9 * (1 - u)})`;
        g.beginPath(); g.arc(S[0], S[1], 3 + 9 * u, 0, 7); g.fill();
        g.restore();
      }
      if (age < SHOT_FLIGHT_MS) {
        // The shell climbs and falls on its way, a short bright streak.
        const u = age / SHOT_FLIGHT_MS, lift = -Math.sin(Math.PI * u) * 0.12 * Math.hypot(T[0] - S[0], T[1] - S[1]);
        const x = S[0] + (T[0] - S[0]) * u, y = S[1] + (T[1] - S[1]) * u + lift;
        const u0 = Math.max(0, u - 0.06), x0 = S[0] + (T[0] - S[0]) * u0, y0 = S[1] + (T[1] - S[1]) * u0 - Math.sin(Math.PI * u0) * 0.12 * Math.hypot(T[0] - S[0], T[1] - S[1]);
        g.save();
        g.lineCap = 'round';
        g.strokeStyle = 'rgba(10,14,26,0.6)'; g.lineWidth = 3.4;
        g.beginPath(); g.moveTo(x0, y0); g.lineTo(x, y); g.stroke();
        g.strokeStyle = 'rgba(255,244,214,0.95)'; g.lineWidth = 1.8; g.stroke();
        g.restore();
      }
      burst(d, f, e.at, age - SHOT_FLIGHT_MS);
    }
  }
  for (const e of ch.effects ?? []) {
    if (e.kind !== 'sortie') continue;
    const route = e.route.map((p) => toXY(f, p) as Pt);
    // A flight draws as one picture, however many aircraft fly in it.
    const s = sortieAt({ route, from: e.from, ms: e.ms, returns: e.returns ?? true, count: 1, spacing: SORTIE_GAP_PX / d.ppm, turn: SORTIE_TURN_PX / d.ppm }, t);
    burst(d, f, e.route[e.route.length - 1], t - s.strike);
    if (!s.sprites.length) continue;
    const fill = sideColor(scene, e.side), alpha = s.sprites[0].alpha;
    if (s.trail.length > 1) {
      const pts = s.trail.map((p) => d.P(p[0], p[1]));
      g.save();
      g.setLineDash([2, 5]);
      g.lineCap = 'round';
      for (let i = 1; i < pts.length; i++) {
        g.strokeStyle = `rgba(250,246,236,${0.7 * alpha * (i / pts.length)})`;
        g.lineWidth = 1.6;
        g.beginPath(); g.moveTo(pts[i - 1][0], pts[i - 1][1]); g.lineTo(pts[i][0], pts[i][1]); g.stroke();
      }
      g.restore();
    }
    const px = SORTIE_PX[d.phone ? 1 : 0];
    s.sprites.forEach((sp, i) => {
      const at = d.P(sp.x, sp.y), q = d.P(sp.x + Math.cos(sp.heading) / Math.max(d.ppm, 1e-9), sp.y + Math.sin(sp.heading) / Math.max(d.ppm, 1e-9));
      const rot = Math.atan2(q[1] - at[1], q[0] - at[0]) + Math.PI / 2;
      const b = drawPicture(g, e.art, fill, at[0], at[1], px, rot, sp.alpha, SORTIE_LIFT);
      if (b) kitDrawn.push({ id: `sortie-${e.from}-${i}`, kind: 'sortie', art: e.art, side: e.side, mark: true, box: b, px, alpha: sp.alpha });
    });
  }
}
