// The 1914 kit on the overlay: companies as small bars, armor, landing craft, warships, and air
// sorties as one of the owner's pictures each, strongpoints as works set into the ground,
// obstacle belts as bands ticked on their enemy side, naval gunfire, and fire into a piece. A kind draws at its true
// footprint where that is at least 14 px on screen, else as its fixed mark, in its side's color.
// Bars are drawn the way the line era draws bodies. Pictures are masks under /kits/ww2/, tinted
// here and never drawn by hand.

import { luminance } from '../look';
import { inView } from './behind';
import { bodyPoints, bodyRing, faceVector, markRing } from './body';
import type { Drawer, LabelLayer } from './draw';
import { hash, io, pieceAt, seg, sentenceAt, toXY, windowAlpha } from './engine';
import type { Frame, PieceAt } from './engine';
import { artTurn, BLOCK_CASE_PX, BLOCK_HALO_PX, blockDepthPx, blockHalf, burnAt, CASE_DARK, CASE_LIGHT, craftYaw, DECK_LIFT, fadeRuns, flameTongues, grazeAt, groundShot, hullTurn, isKit, joinPosts, KIT_ART, KIT_MARK_DEPTH_PX, KIT_PLAN, KIT_TWO_TONE, kitSize, LOSS_PARTS, looseAlpha, lostParts, noise, shotsAt, smokeAt, SORTIE_PX, sortieAt, spanRing, tankUnder, tideEdge, wakeFoam, zigzag } from './kit';
import type { PostGroup, PostMark } from './kit';
import { inFrame, leadSpots } from './leads';
import { SAID_RANK, UNIT_RANK } from './lookahead';
import { saidIn } from './said';
import { RIM_PAD, rimAlpha, rimField, rimStep } from './rim';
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
  /** joined keeps how strongly each joined mark shows, from frame to frame. */
  joined: JoinedMarks;
}

/** JoinedMarks is how strongly each mark that stands for several works shows, 0 to 1, by the works
 * it stands for, and when that was. */
export interface JoinedMarks {
  shown: Map<string, number>;
  clock: number;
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
// A picture or bar holds against the ground with CASE_LIGHT around a dark fill and CASE_DARK
// around any other. CASE_DARK_BELOW is the fill luminance that splits them.
const CASE_DARK_BELOW = 0.18;
// SHADOW is the thin dark drop shadow under a picture, which holds it on sand, SHADOW_DX and
// SHADOW_DY its offset and SHADOW_BLUR_PX its blur, and SHADOW_PAD_PX how far it reaches past the
// picture.
const SHADOW = 'rgb(0,0,0)';
const SHADOW_DX = 2.2;
const SHADOW_DY = 2.8;
const SHADOW_BLUR_PX = 0;
const SHADOW_PAD_PX = 3.5;
// INK_DARK_MIN is the least luminance a dark side color's picture or tick draws at,
// and INK_LIGHT_MIN a light one's. A side color under its floor is lightened toward white to
// reach it, so the mark holds on deep water and on the paler water inshore, while its dark
// shadow or casing holds it on sand. A dark color is held lower so it still reads as itself.
const INK_DARK_MIN = 0.24;
const INK_LIGHT_MIN = 0.43;
// SPAN_SOFT is the share of a sector company's wash, at each end, over which it fades in;
// WASH_ALPHA is the wash's strength, and WASH_PAD_PX how far it reaches past the block's depth
// on each side.
const SPAN_SOFT = 0.22;
const WASH_ALPHA = 0.18;
const WASH_PAD_PX = 6;
// WORK_HALO_PX is the light ring outside a work's edge, which holds the mark against dark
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
// WORK_PART_PX is the thin dark edge about a work's picture inside its light outline, which parts
// it from another work of its side it lies on once the two share one outline. A tank or a broken
// craft takes a company block's dark casing and light halo instead.
const WORK_PART_PX = 1;
const RING_LIGHT = 'rgb(252,247,234)';
// BROKEN_ALPHA is the strength a broken piece's picture fades to.
const BROKEN_ALPHA = 0.75;
// RIMS_KEPT is how many made rims stay in memory.
const RIMS_KEPT = 64;
// WORK_EDGE_PX is a plain work's dark edge, and WORK_ROUND the share of its shorter side its corners
// round off by, a little, as the other works' pictures do.
const WORK_EDGE_PX = 1.6;
const WORK_ROUND = 0.12;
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
// FADE_ALPHA is the strength of the soft fade where a company's lost parts fell, at the body's end.
const FADE_ALPHA = 0.5;
// LOST_SHOW is how far a part goes before it shows as going, so a loss reads as a part fading
// out, not as a hole that opens at once.
const LOST_SHOW = 0.3;
// A craft's travel is read over TRAVEL_SAMPLE_MS, and one slower than TRAVEL_MIN_MPS has stopped.
const TRAVEL_SAMPLE_MS = 300;
const TRAVEL_MIN_MPS = 0.3;
/** JOIN_MS is how long works that come to cover each other take to turn into one mark. */
const JOIN_MS = 200;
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
// MUZZLE_PX is how far past the edge of a piece's picture its shots leave from.
const MUZZLE_PX = 3;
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
const halves = new WeakMap<HTMLCanvasElement, HTMLCanvasElement[]>();
const sprites = new Map<string, HTMLCanvasElement>();
const shades = new Map<string, string>();
const fields = new Map<string, ReturnType<typeof rimField>>();
const rims = new Map<string, HTMLCanvasElement>();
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

/** noPaint holds the canvases that paint nothing, which the look ahead draws on. Pictures drawn there
 * give their boxes and make no tints or rims, which are slow and would never be seen. */
export const noPaint = new WeakSet<CanvasRenderingContext2D>();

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

/** fit returns a tinted picture halved until its long side is under twice longPx on the canvas's own
 * pixels, each half made once. One step down from the full picture skips most of its pixels and
 * leaves jagged edges. */
function fit(g: CanvasRenderingContext2D, c: HTMLCanvasElement, longPx: number): HTMLCanvasElement {
  const m = g.getTransform(), want = longPx * Math.hypot(m.a, m.b);
  let list = halves.get(c);
  if (!list) halves.set(c, (list = [c]));
  let i = 0;
  while (Math.max(list[i].width, list[i].height) >= 2 * want && Math.min(list[i].width, list[i].height) > 2) {
    if (!list[i + 1]) {
      const h = document.createElement('canvas');
      h.width = Math.ceil(list[i].width / 2);
      h.height = Math.ceil(list[i].height / 2);
      h.getContext('2d')!.drawImage(list[i], 0, 0, h.width, h.height);
      list.push(h);
    }
    i++;
  }
  return list[i];
}

/** rim returns a picture's rim in one color, from inner to outer mask px outside its smoothed
 * outline, on a canvas RIM_PAD larger than the picture on every side. With bare set the picture's
 * own shape is cut from it, so a faded picture over it shows the ground and not the rim. The last
 * RIMS_KEPT made are kept. */
function rim(name: string, im: HTMLImageElement, color: string, inner: number, outer: number, bare: boolean): HTMLCanvasElement {
  const key = `${name}|${color}|${inner.toFixed(2)}|${outer.toFixed(2)}|${bare}`;
  let c = rims.get(key);
  if (!c) {
    const w = im.naturalWidth, h = im.naturalHeight;
    let fl = fields.get(name);
    if (!fl) {
      const m = document.createElement('canvas');
      m.width = w;
      m.height = h;
      const mg = m.getContext('2d', { willReadFrequently: true })!;
      mg.drawImage(im, 0, 0);
      const px = mg.getImageData(0, 0, w, h).data;
      fields.set(name, (fl = rimField(Uint8Array.from({ length: w * h }, (_, i) => px[i * 4 + 3]), w, h)));
    }
    c = document.createElement('canvas');
    c.width = fl.w;
    c.height = fl.h;
    const g = c.getContext('2d')!, data = g.createImageData(fl.w, fl.h), [r, gr, b] = rgbOf(color);
    for (let i = 0; i < fl.field.length; i++) {
      data.data.set([r, gr, b, Math.round(255 * rimAlpha(fl.field[i], inner, outer))], i * 4);
    }
    g.putImageData(data, 0, 0);
    if (bare) {
      g.globalCompositeOperation = 'destination-out';
      g.drawImage(im, RIM_PAD, RIM_PAD);
    }
  }
  // Set again on every use, so the oldest in the map is the one longest unused.
  rims.delete(key);
  rims.set(key, c);
  if (rims.size > RIMS_KEPT) rims.delete(rims.keys().next().value!);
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
 * a light one. */
function ink(fill: string): string {
  if (!fill.startsWith('#')) return fill;
  let c = inks.get(fill);
  if (c) return c;
  const n = parseInt(fill.slice(1), 16), rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  c = fill;
  const floor = luminance(fill) < CASE_DARK_BELOW ? INK_DARK_MIN : INK_LIGHT_MIN;
  for (let k = 1; k <= 20 && luminance(c) < floor; k++) {
    c = `#${rgb.map((v) => Math.round(v + ((255 - v) * k) / 20).toString(16).padStart(2, '0')).join('')}`;
  }
  inks.set(fill, c);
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

/** strokeRim strokes a closed screen outline in one tone, reaching px out past it. The outline's
 * own fill goes on after and covers the inner half. A faded outline would show that half through
 * its fill, so its rim draws only outside it. */
function strokeRim(g: CanvasRenderingContext2D, ring: Pt[], color: string, alpha: number, px: number, shadow: boolean): void {
  g.save();
  if (alpha < 1) {
    g.beginPath();
    g.rect(-1e4, -1e4, 3e4, 3e4);
    trace(g, ring);
    g.clip('evenodd');
  }
  // A rim holds its strength down to a broken piece's faded alpha, as a picture's outline does.
  g.globalAlpha = Math.min(1, alpha / BROKEN_ALPHA);
  if (shadow) { g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 5; g.shadowOffsetX = 2; g.shadowOffsetY = 2.5; }
  g.beginPath();
  trace(g, ring);
  g.lineJoin = 'miter';
  g.miterLimit = 3;
  g.lineWidth = 2 * px;
  g.strokeStyle = color;
  g.stroke();
  g.restore();
}

/** trace adds a closed screen outline to the path being drawn. */
function trace(g: CanvasRenderingContext2D, ring: Pt[]): void {
  ring.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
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
  if (a <= 0.004 || rx <= 0.2 || ry <= 0.2 || noPaint.has(g)) return;
  g.globalAlpha = Math.min(1, a);
  g.drawImage(softSprite(rgb), x - rx, y - ry, 2 * rx, 2 * ry);
}

/** drawSmall draws a small picture at x and y, size px across and turned by rot, in its side's
 * fill shaded BELT_SHADE of the way to black with no casing, so a field of obstacles sits dark and quiet on the sand, over a dark
 * copy of itself for a shadow, which is cheaper than the canvas shadow for many pictures. */
function drawSmall(g: CanvasRenderingContext2D, name: string, fill: string, x: number, y: number, size: number, rot: number, alpha: number): void {
  const im = image(name);
  if (!im || alpha <= 0.01 || noPaint.has(g)) return;
  const ar = im.naturalWidth / im.naturalHeight, w = ar >= 1 ? size : size * ar, h = ar >= 1 ? size / ar : size;
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.globalAlpha = alpha * 0.6;
  g.drawImage(fit(g, tint(name, im, SHADOW), size), -w / 2 + 1.4, -h / 2 + 1.8, w, h);
  g.globalAlpha = alpha;
  g.drawImage(fit(g, tint(name, im, shade(fill)), size), -w / 2, -h / 2, w, h);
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

/** Layers draws one mark in three passes, so marks standing together can share one outer ring: every
 * mark's shadow goes down first, then every light ring, then every mark itself. */
interface Layers {
  shadow: () => void;
  ring: () => void;
  body: () => void;
  box: Box;
}

/** drawLayers draws marks that share one outer ring, pass by pass. */
function drawLayers(marks: Layers[]): void {
  for (const m of marks) m.shadow();
  for (const m of marks) m.ring();
  for (const m of marks) m.body();
}

/** pictureLayers returns the passes of a tinted picture centered at x and y with its long side
 * longPx, turned by rot, over a thin dark drop shadow cast lift times as far as a grounded
 * piece's, and its screen box. A two-tone picture's hull takes the ink and its deck a lighter tone
 * of it. With light over 0 it stands in two rims, as a company's block does: a dark one dark px
 * wide against the picture and a light one light px wide outside that, which hold it on any ground.
 * The rims keep their full strength down to the faded alpha of a broken piece. It returns null
 * until the picture has loaded. */
function pictureLayers(g: CanvasRenderingContext2D, name: string, fill: string, x: number, y: number, longPx: number, rot: number, alpha: number, dark = 0, light = 0, lift = 1): Layers | null {
  const im = image(name);
  if (!im || alpha <= 0.01) return null;
  const long = Math.max(im.naturalWidth, im.naturalHeight), k = longPx / long;
  const w = im.naturalWidth * k, h = im.naturalHeight * k;
  const stamp = (src: HTMLCanvasElement, a: number, cast: boolean) => {
    g.save();
    g.globalAlpha = a;
    if (cast) { g.shadowColor = SHADOW; g.shadowBlur = SHADOW_BLUR_PX; g.shadowOffsetX = SHADOW_DX * lift; g.shadowOffsetY = SHADOW_DY * lift; }
    g.translate(x, y);
    if (rot) g.rotate(rot);
    const sw = src.width * k, sh = src.height * k;
    g.drawImage(fit(g, src, Math.max(sw, sh)), -sw / 2, -sh / 2, sw, sh);
    g.restore();
  };
  const held = Math.min(1, alpha / BROKEN_ALPHA), pad = dark + light + SHADOW_PAD_PX * lift;
  // The light rim starts half a px inside the dark one's edge, so no ground shows between them.
  const outer = () => rim(name, im, RING_LIGHT, rimStep(Math.max(0, dark - 0.5) / k), rimStep((dark + light) / k), false);
  const cs = Math.abs(Math.cos(rot)), sn = Math.abs(Math.sin(rot)), hw = (w * cs + h * sn) / 2 + pad, hh = (w * sn + h * cs) / 2 + pad;
  const none = () => {}, box: Box = [x - hw, y - hh, x + hw, y + hh];
  if (noPaint.has(g)) return { shadow: none, ring: none, body: none, box };
  return {
    // The outermost layer casts the shadow, and the layers over it lay clean on top with none.
    shadow: () => { if (light > 0) stamp(outer(), held, true); },
    ring: () => { if (light > 0) stamp(outer(), held, false); },
    body: () => {
      if (dark > 0) stamp(rim(name, im, CASE_DARK, 0, rimStep(dark / k), alpha < 1), held, false);
      stamp(KIT_TWO_TONE.has(name) ? tintTwo(name, im, ink(fill)) : tint(name, im, ink(fill)), alpha, !(light > 0));
    },
    box,
  };
}

/** drawPicture draws a picture on its own, all its passes at once, and returns its screen box, or
 * null until the picture has loaded. */
function drawPicture(...at: Parameters<typeof pictureLayers>): Box | null {
  const m = pictureLayers(...at);
  if (m) drawLayers([m]);
  return m && m.box;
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

/** workLayers returns the passes of a strongpoint whose type is not known as a plain mark set into
 * the ground: its outline filled in its side's color as the works with pictures are, with nothing
 * inside, edged in dark, ringed in light, and dashed once broken. Its fight shows in the smoke over
 * it, not in its edge. A taken work's fill is the gray of a surrendered piece. */
function workLayers(g: CanvasRenderingContext2D, ring: Pt[], fill: string, alpha: number, dashed: boolean): Layers {
  const n = ring.length, side = Math.min(...ring.map((p, i) => Math.hypot(ring[(i + 1) % n][0] - p[0], ring[(i + 1) % n][1] - p[1])));
  const r = side * WORK_ROUND, mid = (i: number): Pt => [(ring[i][0] + ring[(i + 1) % n][0]) / 2, (ring[i][1] + ring[(i + 1) % n][1]) / 2];
  const pass = (draw: () => void) => () => {
    g.save();
    g.globalAlpha = alpha;
    g.beginPath();
    g.moveTo(...mid(n - 1));
    for (let i = 0; i < n; i++) g.arcTo(ring[i][0], ring[i][1], ...mid(i), r);
    g.closePath();
    g.lineJoin = 'round';
    draw();
    g.restore();
  };
  const rb = ringBox(ring), ext = WORK_EDGE_PX / 2 + WORK_HALO_PX;
  return {
    shadow: () => {},
    ring: pass(() => {
      g.lineWidth = WORK_EDGE_PX + 2 * WORK_HALO_PX;
      g.strokeStyle = CASE_LIGHT;
      g.stroke();
    }),
    body: pass(() => {
      g.fillStyle = ink(fill);
      g.fill();
      g.lineWidth = WORK_EDGE_PX;
      g.strokeStyle = CASE_DARK;
      if (dashed) g.setLineDash([5, 4]);
      g.stroke();
    }),
    box: [rb[0] - ext, rb[1] - ext, rb[2] + ext, rb[3] + ext],
  };
}

/** boxRing returns a screen box as an outline labels keep clear of. */
function boxRing(b: Box): Pt[] {
  return [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]];
}

/** ringBox returns the screen box around an outline. */
function ringBox(r: Pt[]): Box {
  return [Math.min(...r.map((p) => p[0])), Math.min(...r.map((p) => p[1])), Math.max(...r.map((p) => p[0])), Math.max(...r.map((p) => p[1]))];
}

/** Block is one company's body as drawn this frame. */
interface Block {
  /** ring is the whole outline on screen, front edge first. */
  ring: Pt[];
  /** parts are the outlines still standing or going, each with how much of it shows, from 0 to 1:
   * one whole outline until the company takes losses. */
  parts: { ring: Pt[]; show: number }[];
  /** fades are the outlines of the parts lost, each with how far it has gone and the ends its soft
   * fade runs between, strongest at from. An even fade has no to. */
  fades: { ring: Pt[]; gone: number; from: Pt; to?: Pt }[];
  fill: string;
  alpha: number;
  fight: boolean;
}

/** drawBlocks draws one side's company blocks in passes, so blocks that touch share one outer
 * ring: the fades of the parts lost, every light ring over every shadow, and then each block's own
 * dark casing and fill, so its casing still parts it from a block it lies on. The rims go outside
 * the fill and never into it. A fight lights the front edge gold. */
function drawBlocks(k: KitFrame, blocks: Block[]): void {
  const { d, t } = k, g = d.g, cased = BLOCK_CASE_PX[d.phone ? 1 : 0], ringed = cased + BLOCK_HALO_PX[d.phone ? 1 : 0];
  for (const b of blocks) for (const f of b.fades) drawFade(g, f, b.fill, b.alpha);
  for (const shadow of [true, false]) {
    for (const b of blocks) for (const p of b.parts) strokeRim(g, p.ring, halo(b.fill), b.alpha * p.show, ringed, shadow);
  }
  for (const b of blocks) {
    for (const p of b.parts) strokeRim(g, p.ring, casing(b.fill), b.alpha * p.show, cased, false);
    for (const p of b.parts) {
      g.save();
      g.globalAlpha = b.alpha * p.show;
      g.beginPath();
      trace(g, p.ring);
      g.fillStyle = b.fill;
      g.fill();
      if (b.fight) {
        g.beginPath();
        p.ring.slice(0, p.ring.length / 2).forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
        g.lineWidth = 2.4;
        g.strokeStyle = `rgba(255,232,170,${0.6 + 0.3 * Math.sin(t / 60)})`;
        g.stroke();
      }
      g.restore();
    }
  }
}

/** drawFade draws where part of a company fell as a soft wash of its side's color. */
function drawFade(g: CanvasRenderingContext2D, f: Block['fades'][number], fill: string, alpha: number): void {
  g.save();
  g.globalAlpha = alpha * f.gone;
  g.beginPath();
  trace(g, f.ring);
  if (f.to) {
    const gr = g.createLinearGradient(f.from[0], f.from[1], f.to[0], f.to[1]);
    gr.addColorStop(0, rgba(fill, FADE_ALPHA));
    gr.addColorStop(1, rgba(fill, 0));
    g.fillStyle = gr;
  } else {
    g.fillStyle = rgba(fill, FADE_ALPHA / 2);
  }
  g.fill();
  g.restore();
}

/** splitBlock splits a block outline into the parts standing or going and the fades of the parts
 * lost, gone being each part's share gone, left end first, and last the same once the loss is
 * done. Parts under LOST_SHOW gone side by side draw as one body. */
function splitBlock(ring: Pt[], gone: number[], last: number[]): Pick<Block, 'parts' | 'fades'> {
  const n = gone.length, [fl, fr, rr, rl] = ring, on = (a: Pt, b: Pt, u: number): Pt => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
  const span = (i: number, j: number): Pt[] => [on(fl, fr, i / n), on(fl, fr, j / n), on(rl, rr, j / n), on(rl, rr, i / n)];
  const shown = gone.map((v) => Math.max(0, (v - LOST_SHOW) / (1 - LOST_SHOW)));
  // Neighbors gone as far as each other draw as one outline, so no seam shows between them.
  const runs: { i: number; j: number; u: number }[] = [];
  shown.forEach((u, i) => {
    const was = runs[runs.length - 1];
    if (was && was.u === u) was.j = i + 1;
    else runs.push({ i, j: i + 1, u });
  });
  const mid = (i: number) => on(on(fl, fr, i / n), on(rl, rr, i / n), 0.5);
  const fades: Block['fades'] = [];
  for (const f of fadeRuns(last)) {
    const [from, to] = f.body === 'left' ? [mid(f.i), mid(f.j)] : [mid(f.j), mid(f.i)];
    for (const r of runs) {
      const i = Math.max(r.i, f.i), j = Math.min(r.j, f.j);
      if (r.u > 0 && i < j) fades.push({ ring: span(i, j), gone: r.u, from, to: f.body === 'both' ? undefined : to });
    }
  }
  return { parts: runs.filter((r) => r.u < 1).map((r) => ({ ring: span(r.i, r.j), show: 1 - r.u })), fades };
}

/** nameKit queues a kit piece's name inside its windows, on spots touching the piece, then on
 * spots further out with a line back to it, as the compiled stage lays out unit names. One the
 * sentence says goes before the rest. */
function nameKit(k: KitFrame, p: Piece, st: PieceAt, at: Pt, reach: number): void {
  if (!p.name || !inFrame(at, k.d.W, k.d.H, k.chrome)) return;
  const al = st.alpha * windowAlpha(p.named ?? [], k.t, 500, k.ch.endMs);
  if (al <= 0.02) return;
  const v = reach + 13, h = reach + 6, c = reach * 0.7 + 4;
  // A craft is small and sails among others, so a name off to its side reads as a neighbor's. It
  // goes under or over the craft, or further out with a line.
  const spots: [number, number, number][] = [[0, v, 0], [0, -v, 0]];
  if (p.kind !== 'craft') spots.push([h, 0, 1], [-h, 0, -1], [c, c + 9, 1], [-c, c + 9, -1], [c, -c - 9, 1], [-c, -c - 9, -1]);
  k.L.add(k.d, p.name, at[0], at[1], { alpha: al, avoid: true, spots, id: p.id, lead: { spots: leadSpots(reach), from: reach } },
    saidIn(k.ch)[sentenceAt(k.ch.sentences, k.t)]?.has(p.name) ? SAID_RANK : UNIT_RANK);
}

/** clipLine returns the part of a screen line inside the canvas, or null when none is. */
export function clipLine([a, b]: [Pt, Pt], W: number, H: number): [Pt, Pt] | null {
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

/** record notes a drawn kit item for the gates and, when shut is set, keeps labels off it. */
function record(k: KitFrame, item: Omit<KitDrawn, 'alpha'>, alpha: number, shut = true): void {
  kitDrawn.push({ ...item, alpha });
  k.d.mark(item.id, item.side, item.ring ?? boxRing(item.box), alpha, { thing: item.kind === 'obstacles' });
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
  d.poly([...s.line, ...[...s.flood].reverse()]);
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
    if (!inView(A, d.H) || !inView(B, d.H) || (A[0] < -pad && B[0] < -pad) || (A[0] > d.W + pad && B[0] > d.W + pad) || (A[1] < -pad && B[1] < -pad) || (A[1] > d.H + pad && B[1] > d.H + pad)) {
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
  // Fire falls on the ground, so it goes under every work and body and stops at their edges.
  if (!kitSwitch.off) (k.ch.effects ?? []).forEach((e, n) => {
    if (e.kind === 'fire') drawFire(k, e, n, surf);
  });
  // A side's works share one outer ring where they stand close, and never the other side's.
  const works = new Map<string, Layers[]>(), noted: (() => void)[] = [];
  const drawWork = (p: Piece, st: PieceAt, at: Pt) => {
    const fill = fillOf(scene, p, st), sz = kitSize('strongpoint', st.len, st.depth, d.ppm, d.phone, p.art);
    let m: Layers | null;
    if (p.art) {
      // A casemate or a machine-gun pit: its picture, its embrasure or gun turned to its field of fire.
      const [fx, fy] = faceVector(d, st, at);
      m = pictureLayers(g, p.art, fill, at[0], at[1], sz.px, artTurn(p.art, fx, fy), st.alpha * (st.broken ? BROKEN_ALPHA : 1), WORK_PART_PX, WORK_RING_PX);
    } else {
      m = workLayers(g, sz.mark ? markRing(d, st, at, sz.px, sz.px) : bodyRing(d, st), fill, st.alpha, st.broken);
    }
    if (!m) return;
    const { box } = m;
    group(works, p.side).push(m);
    noted.push(() => {
      record(k, { id: p.id, kind: 'strongpoint', art: p.art ?? 'work', side: p.side, mark: sz.mark, box, px: sz.px }, st.alpha);
      nameKit(k, p, st, at, Math.max(box[2] - box[0], box[3] - box[1]) / 2);
    });
  };
  const posts = kitPieces(k, ['strongpoint']), one = joinWorks(k, posts);
  for (const p of posts) {
    const st = k.states.get(p.id)!, alone = 1 - Math.min(1, one.reduce((s, j) => s + (j.ids.includes(p.id) ? j.show : 0), 0));
    if (alone > 0.01) drawWork(p, { ...st, alpha: st.alpha * alone }, d.P(st.x, st.y));
  }
  for (const j of one) {
    const st = k.states.get(j.lead)!;
    drawWork(posts.find((p) => p.id === j.lead)!, { ...st, alpha: st.alpha * j.show }, j.at);
  }
  for (const side of works.values()) drawLayers(side);
  for (const note of noted) note();
}

/** joinWorks returns the marks that stand for several works of one strongpoint, on a phone, where the
 * works' own marks would cover each other, with how strongly each shows. One comes and goes over
 * JOIN_MS as the camera nears, and the works' own marks go and come under it. */
function joinWorks(k: KitFrame, works: Piece[]): (PostGroup & { show: number })[] {
  const { d, joined } = k, now = performance.now(), step = k.L.snap || !joined.clock ? 1 : Math.min(1, (now - joined.clock) / JOIN_MS);
  joined.clock = now;
  const marks = new Map(works.map((p): [string, PostMark] => {
    const st = k.states.get(p.id)!;
    return [p.id, { id: p.id, post: p.post, art: p.art, at: d.P(st.x, st.y), px: kitSize('strongpoint', st.len, st.depth, d.ppm, d.phone, p.art).px }];
  }));
  const groups = new Map((d.phone ? joinPosts([...marks.values()]) : []).map((j) => [j.ids.join('+'), j]));
  for (const key of groups.keys()) if (!joined.shown.has(key)) joined.shown.set(key, 0);
  const out: (PostGroup & { show: number })[] = [];
  for (const [key, was] of joined.shown) {
    const show = was + Math.max(-step, Math.min(step, (groups.has(key) ? 1 : 0) - was)), ids = key.split('+');
    // One on its way out stands on for the works it stood for, wherever they are now.
    const j = groups.get(key) ?? joinPosts(ids.flatMap((id) => marks.get(id) ?? []).map((m) => ({ ...m, at: [0, 0] })))[0];
    if (show <= 0 || !j || ids.some((id) => !marks.has(id))) {
      joined.shown.delete(key);
      continue;
    }
    joined.shown.set(key, show);
    const at = ids.map((id) => marks.get(id)!.at);
    out.push({ ...j, at: [at.reduce((s, p) => s + p[0], 0) / at.length, at.reduce((s, p) => s + p[1], 0) / at.length], show });
  }
  return out;
}

/** group returns the list a map holds under a key, made empty the first time. */
function group<T>(m: Map<string, T[]>, key: string): T[] {
  let list = m.get(key);
  if (!list) m.set(key, (list = []));
  return list;
}

/** drawWorkLines draws the chapter's trenches, antitank walls, and wire in their side's color,
 * each over a dark casing, as map symbols drawn at one screen size at every zoom. */
function drawWorkLines(k: KitFrame): void {
  const { d, scene, ch } = k, g = d.g;
  for (const fx of ch.fixtures ?? []) {
    if (!WORK_LINES.includes(fx.kind) || !fx.line || fx.line.length < 2) continue;
    const color = ink(sideColor(scene, fx.side ?? '')), raw = d.cutG(fx.line);
    const runs = fx.kind === 'fire-trench' ? raw.map((r) => zigzag(r, TRENCH_STEP_PX, TRENCH_AMP_PX)) : raw;
    d.strokes.push(...runs);
    const w = fx.kind === 'fire-trench' ? TRENCH_PX : fx.kind === 'antitank-wall' ? WALL_PX : WIRE_PX;
    g.save();
    g.lineJoin = fx.kind === 'fire-trench' ? 'miter' : 'round';
    g.lineCap = 'butt';
    for (const [c, lw] of [[casing(color), w + 2 * LINE_CASE_PX], [color, w]] as [string, number][]) {
      g.strokeStyle = c;
      g.lineWidth = lw;
      d.trace(runs);
      g.stroke();
    }
    g.restore();
  }
}

/** blockOf returns a company's body as drawn this frame. A company the rows place only by beach
 * sector stands as a filled block at its frontage where the scene sets it, and loses parts as it
 * takes losses. Any other draws at its true footprint, or as its fixed mark. */
function blockOf(k: KitFrame, p: Piece, idx: number, st: PieceAt): Block {
  const { d, ch, scene, t } = k, sz = kitSize('company', st.len, st.depth, d.ppm, d.phone, artOf(p));
  const own = { fill: fillOf(scene, p, st), alpha: st.alpha * (st.broken ? BROKEN_ALPHA : 1), fight: st.fight };
  if ((p.margin ?? 0) > 0) {
    const ring = spanRing((x, y) => d.P(x, y), st.x, st.y, st.face, blockHalf(st.len, d.ppm, d.phone), blockDepthPx(st.depth, d.ppm, d.phone));
    const loss = p.states?.find((s) => s.kind === 'waver' && (s.losses ?? 0) > 0);
    if (!loss || t < loss.from) return { ...own, ring, parts: [{ ring, show: 1 }], fades: [] };
    const gone = (u: number) => lostParts(LOSS_PARTS, loss.losses ?? 0, loss.lossAt ?? 0, u);
    return { ...own, ring, ...splitBlock(ring, gone(seg(t, loss.from, loss.to)), gone(1)) };
  }
  let ring: Pt[];
  if (sz.mark) {
    ring = markRing(d, st, d.P(st.x, st.y), sz.px, KIT_MARK_DEPTH_PX[d.phone ? 1 : 0]);
  } else {
    const pts = bodyPoints(ch, p, st, t, idx);
    ring = [...pts.front, ...pts.rear.slice().reverse()].map((q) => d.P(q[0], q[1]));
  }
  return { ...own, ring, parts: [{ ring, show: 1 }], fades: [] };
}

/** drawKitMovers draws companies, armor, landing craft, and warships, over the works. Tanks that
 * would hide a company go down first, then companies, a side at a time, so blocks that touch share
 * one outer ring, then everything else. */
export function drawKitMovers(k: KitFrame): void {
  const { d, ch } = k;
  const blocks = new Map<string, Block>(), sides = new Map<string, Block[]>();
  if (!kitSwitch.off) ch.pieces.forEach((p, idx) => {
    const st = k.states.get(p.id);
    if (p.kind !== 'company' || !st || st.alpha <= 0.01) return;
    const b = blockOf(k, p, idx, st);
    blocks.set(p.id, b);
    group(sides, p.side).push(b);
    // A faint wash lies over the stretch a sector company may be on.
    if ((p.margin ?? 0) > 0) drawWash(k, st, p.margin!, blockDepthPx(st.depth, d.ppm, d.phone) + 2 * WASH_PAD_PX, b.fill, b.alpha);
  });
  const under = new Map<string, Box | null>();
  if (!kitSwitch.off) ch.pieces.forEach((p, idx) => {
    const st = k.states.get(p.id);
    if (p.kind !== 'armor' || !st || st.alpha <= 0.01) return;
    const at = d.P(st.x, st.y), half = moverSize(k, p, st).px / 2;
    const box: Box = [at[0] - half, at[1] - half, at[0] + half, at[1] + half];
    const covers = ch.pieces.some((c, j) => {
      const b = blocks.get(c.id);
      return !!b && tankUnder(idx, j, !!st.broken, box, ringBox(b.ring));
    });
    if (covers) under.set(p.id, paintMover(k, p, idx, st, at));
  });
  for (const side of sides.values()) drawBlocks(k, side);
  ch.pieces.forEach((p, idx) => {
    if (kitSwitch.off || !isKit(p.kind) || p.kind === 'obstacles' || p.kind === 'strongpoint') return;
    const st = k.states.get(p.id)!;
    if (!st || st.alpha <= 0.01) return;
    const kind = p.kind as KitKind, at = d.P(st.x, st.y);
    const sz = moverSize(k, p, st);
    const alpha = st.alpha * (st.broken ? BROKEN_ALPHA : 1);
    if (kind === 'company') {
      const { ring } = blocks.get(p.id)!, sector = (p.margin ?? 0) > 0;
      if (alpha > 0.3) d.outlines.push(ring);
      d.mark(p.id, p.side, ring, alpha);
      // The gates' box is the block as drawn, casing and halo included.
      const ext = BLOCK_CASE_PX[d.phone ? 1 : 0] + BLOCK_HALO_PX[d.phone ? 1 : 0], rb = ringBox(ring), box: Box = [rb[0] - ext, rb[1] - ext, rb[2] + ext, rb[3] + ext];
      kitDrawn.push({ id: p.id, kind, art: '', side: p.side, mark: sz.mark && !sector, box, px: sector ? Math.hypot(ring[1][0] - ring[0][0], ring[1][1] - ring[0][1]) : sz.px, ring, alpha });
      // A block's name sits beside its depth, not out past its length.
      const reach = sector ? blockDepthPx(st.depth, d.ppm, d.phone) / 2 + 2 : Math.max(box[2] - box[0], box[3] - box[1]) / 2;
      nameKit(k, p, st, at, reach);
      return;
    }
    const b = under.has(p.id) ? under.get(p.id)! : paintMover(k, p, idx, st, at);
    if (!b) return;
    record(k, { id: p.id, kind, art: artOf(p), side: p.side, mark: sz.mark, box: b, px: sz.px }, alpha);
    nameKit(k, p, st, at, Math.max(b[2] - b[0], b[3] - b[1]) / 2);
  });
}

/** moverSize returns the size a moving piece draws at. */
function moverSize(k: KitFrame, p: Piece, st: PieceAt): ReturnType<typeof kitSize> {
  const kind = p.kind as KitKind;
  return kitSize(kitSwitch.same && kind === 'armor' ? 'craft' : kind, st.len, st.depth, k.d.ppm, k.d.phone, artOf(p));
}

/** paintMover paints a tank, craft, or ship with its wake, and returns the box its picture fills,
 * or null when the picture is not loaded. */
function paintMover(k: KitFrame, p: Piece, idx: number, st: PieceAt, at: Pt): Box | null {
  const { d, scene, t } = k, name = artOf(p), view = KIT_ART[name], [fx, fy] = faceVector(d, st, at);
  const px = moverSize(k, p, st).px, alpha = st.alpha * (st.broken ? BROKEN_ALPHA : 1), ringed = p.kind === 'armor' || st.broken;
  let rot = view === 'top' ? artTurn(name, fx, fy) : 0, drawn = name;
  if (view === 'hull') {
    // A craft is drawn from above, its bow leading along its travel, a few degrees off for the
    // current and the helm.
    const { dir, moving } = travel(k, p, st, at);
    rot = hullTurn(dir, craftYaw(idx * 7.31 + 3, t));
    drawn = KIT_PLAN[name];
    if (p.wake) drawWake(k, p, at, [Math.sin(rot), -Math.cos(rot)], px, moving, alpha);
  } else if (p.wake) {
    drawWake(k, p, at, [fx, fy], px, travel(k, p, st, at).moving, alpha);
  }
  const size = d.phone ? 1 : 0;
  return drawPicture(d.g, drawn, fillOf(scene, p, st), at[0], at[1], px, rot, alpha, ringed ? BLOCK_CASE_PX[size] : 0, ringed ? BLOCK_HALO_PX[size] : 0);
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
 * tail share behind it but never over most px, climbing by lift of the way's length mid-flight, at
 * alpha strength. */
function streak(g: CanvasRenderingContext2D, S: Pt, T: Pt, u: number, share: number, most: number, lift: number, core: string, width: number, alpha = 1): void {
  const L = Math.hypot(T[0] - S[0], T[1] - S[1]) || 1, back = Math.min(share, most / L);
  const pt = (v: number): Pt => [S[0] + (T[0] - S[0]) * v, S[1] + (T[1] - S[1]) * v - Math.sin(Math.PI * v) * lift * L];
  const [x0, y0] = pt(Math.max(0, u - back)), [x, y] = pt(u);
  const gr = g.createLinearGradient(x0, y0, x, y);
  gr.addColorStop(0, 'rgba(255,170,80,0)');
  gr.addColorStop(1, core);
  g.save();
  g.lineCap = 'round';
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = 0.3 * alpha;
  g.strokeStyle = gr; g.lineWidth = width + 4;
  g.beginPath(); g.moveTo(x0, y0); g.lineTo(x, y); g.stroke();
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = alpha;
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
 * while its target shows, and from a piece only while that piece shows. Fire from a point has no
 * gun the source places, so it shows no flash and fades in on its way. Musket fire draws with the
 * line era's bodies instead. */
function drawFire(k: KitFrame, e: Fire, n: number, surf: SurfLine[]): void {
  if (e.weapon === 'musket') return;
  const { d, ch, t, f } = k, g = d.g;
  const land = e.land ? (toXY(f, e.land) as Pt) : null;
  const tp = land ? undefined : ch.pieces.find((q) => q.id === e.target), ts = tp ? k.states.get(tp.id) : undefined;
  if (!land && (!tp || !ts || ts.alpha < 0.05)) return;
  let S: Pt | null = null, out = 0;
  if (e.piece) {
    const s = k.states.get(e.piece), by = ch.pieces.find((q) => q.id === e.piece);
    if (!s || !by || s.alpha < 0.05) return;
    S = d.P(s.x, s.y);
    if (isKit(by.kind)) out = kitSize(by.kind as KitKind, s.len, s.depth, d.ppm, d.phone, artOf(by)).px / 2 + MUZZLE_PX;
  } else if (e.at) {
    S = d.PG(e.at);
  }
  const placed = !!e.piece, shown = (u: number): number => (placed ? 1 : looseAlpha(u));
  // A shot leaves from the edge of the piece that fires it, so the piece does not hide its flash.
  const muzzle = (T: Pt): Pt => {
    const L = Math.hypot(T[0] - S![0], T[1] - S![1]) || 1, u = Math.min(0.4, out / L);
    return [S![0] + (T[0] - S![0]) * u, S![1] + (T[1] - S![1]) * u];
  };
  const hull = !!tp && (tp.kind === 'craft' || tp.kind === 'warship');
  for (const s of shotsAt(e.from, e.ms, e.every ?? 0, FIRE_LIFE[e.weapon], t)) {
    const seed = s.i * 7 + n * 131;
    // Fire on open ground falls about its point, with no piece to graze or bite.
    const ground = land ? groundShot(land, e.spread ?? 0, seed) : null;
    const water = hull || (!!ground && seaward(ground, surf));
    if (e.weapon === 'mg' && S && !ground) {
      const fired = e.from + s.i * (e.every ?? 0);
      if (placed && s.age < (MG_ROUNDS - 1) * MG_GAP_MS + 60) {
        const M = muzzle(d.P(ts!.x, ts!.y));
        g.save(); puff(g, '255,226,160', M[0], M[1], 4, 4, 0.5 + 0.4 * noise(seed + Math.floor(s.age / 40))); g.restore();
      }
      for (let r = 0; r < MG_ROUNDS; r++) {
        const a = s.age - r * MG_GAP_MS;
        if (a < 0) continue;
        const aim = grazeTo(d, tp!, ts!, seed, fired, r), T = d.P(aim[0], aim[1]);
        if (a < MG_FLIGHT_MS) streak(g, muzzle(T), T, a / MG_FLIGHT_MS, 0.3, TRACER_PX, 0, 'rgba(255,214,140,1)', 2, shown(a / MG_FLIGHT_MS));
        if (water || seaward(aim, surf)) splash(g, T, a - MG_FLIGHT_MS, 1);
        else kick(g, T, a - MG_FLIGHT_MS);
      }
      continue;
    }
    const aim = ground ?? aimAt(d, tp!, ts!, seed), T = d.P(aim[0], aim[1]);
    if (e.weapon === 'gun' && S) {
      if (placed && s.age < 180) {
        const M = muzzle(T);
        g.save(); puff(g, '255,240,200', M[0], M[1], 4 + 8 * (s.age / 180), 4 + 8 * (s.age / 180), 0.9 * (1 - s.age / 180)); g.restore();
      }
      if (s.age < SHELL_FLIGHT_MS) streak(g, muzzle(T), T, s.age / SHELL_FLIGHT_MS, 0.08, TRACER_PX, 0.04, 'rgba(255,244,214,0.95)', 1.8, shown(s.age / SHELL_FLIGHT_MS));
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

/** drawKitEffects draws smoke, the fire on burning pieces, naval gunfire, and air sorties, over every
 * piece. Musket fire is the line era's and draws with the bodies, and other fire under the works. */
export function drawKitEffects(k: KitFrame): void {
  if (kitSwitch.off) return;
  const { d, scene, ch, f, t } = k, g = d.g;
  for (const e of ch.effects ?? []) {
    if (e.kind !== 'smoke') continue;
    for (const p of smokeAt(e.route.map((q) => toXY(f, q) as Pt), e.from, e.ms, t)) d.smoke(p.x, p.y, p.r, p.a);
  }
  drawBurning(k);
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
      const pts = s.trail.map((p) => d.P(p[0], p[1])).filter((p) => inView(p, d.H));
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
      const b = drawPicture(g, e.art, fill, at[0], at[1], px, rot, sp.alpha, 0, 0, SORTIE_LIFT);
      if (b) kitDrawn.push({ id: `sortie-${e.from}-${i}`, kind: 'sortie', art: e.art, side: e.side, mark: true, box: b, px, alpha: sp.alpha });
    });
  }
}
