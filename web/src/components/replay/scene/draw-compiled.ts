// The overlay a compiled scene is drawn on: side areas, ground names, movements, pieces, and the
// ranked labels. A piece too small to read at its class frontage draws as a fixed mark with its
// facing. A movement draws as a headed ribbon that stops at the first enemy mark on its way, or,
// in the marks style, as the piece's wake and a dashed intent line. The caption and the title are
// the replay's own, so they are not drawn here.

import { luminance } from '../look';
import type { CompiledPhase, CompiledScene, Ribbon } from './compile';
import { Drawer, drawGround, LabelLayer } from './draw';
import { frameOf, io, pieceAt, seg } from './engine';
import { leadSpots } from './leads';
import type { Frame, PieceAt } from './engine';
import type { Project } from './project';
import type { Chapter } from './types';

/** How a compiled scene shows movements: headed ribbons, or marks with wakes and intent lines. */
export type RegionStyle = 'ribbons' | 'marks';

/** Everything one compiled frame is drawn with. */
export interface CompiledDrawInput {
  g: CanvasRenderingContext2D;
  width: number;
  height: number;
  project: Project;
  scene: CompiledScene;
  /** chapter is the scene's chapter with its camera in place. */
  chapter: Chapter;
  t: number;
  /** chrome holds screen boxes labels keep clear of. */
  chrome: [number, number, number, number][];
  style: RegionStyle;
}

/** What a compiled stage keeps between frames. */
export interface CompiledFrameState {
  labels: LabelLayer;
  /** ranks is off only in the name census's control, which gives every unit name one rank. */
  ranks: boolean;
  /** leads is off only in the name census's control, which gives no key name a leader line. */
  leads: boolean;
  /** drawn holds the ids of the pieces drawn last frame at half strength or more. */
  drawn: string[];
  /** names caches the chapter as one phase shows it, with only the names that phase lists. */
  names: { ch: Chapter | null; phase: number; view: Chapter | null };
}

/** newCompiledFrameState returns fresh state for a compiled stage. */
export function newCompiledFrameState(): CompiledFrameState {
  return { labels: new LabelLayer(), ranks: true, leads: true, drawn: [], names: { ch: null, phase: -1, view: null } };
}

/** namesOf returns the chapter with only the place and ground names the phase lists, built once
 * a phase. */
function namesOf(ch: Chapter, phase: number, ph: CompiledPhase | undefined, fs: CompiledFrameState): Chapter {
  const c = fs.names;
  if (c.view && c.ch === ch && c.phase === phase) return c.view;
  const keep = new Set(ph?.names ?? []);
  const view: Chapter = { ...ch, places: (ch.places ?? []).filter((p) => keep.has(p.text)), names: (ch.names ?? []).filter((n) => keep.has(n.text)) };
  fs.names = { ch, phase, view };
  return view;
}

type Pt = [number, number];

// NAME_SPOKEN, NAME_ACTIVE, NAME_MOVE, and NAME_STANDING rank the names a frame lays out: a unit
// the narration speaks, one that moves or fights, a move's name, and a unit standing still. Area
// names rank 1.5 and ground names 1.
const NAME_SPOKEN = 2.8;
const NAME_ACTIVE = 2.4;
const NAME_MOVE = 2.2;
const NAME_STANDING = 2;

/** moveInk returns the light tint of a side's color a move's name is written in. */
function moveInk(hex: string): string {
  const n = parseInt(hex.replace('#', '').padEnd(6, '0').slice(0, 6), 16);
  const mix = (c: number, w: number) => Math.round(c * 0.45 + w * 0.55);
  return `rgb(${mix((n >> 16) & 255, 245)},${mix((n >> 8) & 255, 234)},${mix(n & 255, 210)})`;
}

// MARK_MIN_PX is the screen frontage under which a piece draws as a fixed mark.
const MARK_MIN_PX = 18;
// The mark's frontage and depth in px, on a desk and on a phone.
const MARK_W = 24;
const MARK_D = 8;
const MARK_W_PHONE = 20;
const MARK_D_PHONE = 7;
// RIBBON_FADE_MS is how long a ribbon takes to fade once its phase ends.
const RIBBON_FADE_MS = 500;

/** rgba returns a hex color as an rgba string at an opacity. */
function rgba(hex: string, a: number): string {
  const h = hex.replace('#', '');
  const v = h.length === 3 ? h.split('').map((c) => parseInt(c + c, 16)) : [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return `rgba(${v[0]},${v[1]},${v[2]},${a})`;
}

/** keyline returns the outline a side color reads against the ground with: light for a dark side
 * color, dark for any other. */
function keyline(hex: string): string {
  return luminance(hex) < 0.06 ? 'rgba(239,228,200,0.9)' : 'rgba(10,14,26,0.85)';
}

/** phaseAt returns the index of the phase holding scene time t. */
export function phaseAt(scene: CompiledScene, t: number): number {
  const ps = scene.compiled.phases;
  for (let i = 0; i < ps.length; i++) if (t < ps[i].to) return i;
  return ps.length - 1;
}

/** A piece on screen this frame. */
interface OnScreen {
  id: string;
  side: string;
  /** dashed is true for horse, drawn with a dashed edge as the studies draw Buford. */
  dashed: boolean;
  st: PieceAt;
  at: Pt;
  /** r is the piece's reach on screen, half its frontage. */
  r: number;
  mark: boolean;
}

/** drawCompiled draws one frame of a compiled scene at scene time t. */
export function drawCompiled(input: CompiledDrawInput, fs: CompiledFrameState): void {
  const { g, width: W, height: H, project, scene, chapter: ch, t, style } = input;
  const info = scene.compiled, f = frameOf(scene);
  const d = new Drawer(g, W, H, project, f);
  const L = fs.labels;
  g.clearRect(0, 0, W, H);
  const pi = phaseAt(scene, t), ph = info.phases[pi];
  const color = (side: string) => info.colors[side] ?? '#94a3b8';

  const states = ch.pieces.map((p) => ({ p, st: pieceAt(f, ch, p, t) }));
  const shown = states.filter((s) => s.st.alpha > 0.01);
  const mid: Pt = shown.length ? [shown.reduce((a, s) => a + s.st.x, 0) / shown.length, shown.reduce((a, s) => a + s.st.y, 0) / shown.length] : [0, 0];
  d.measure(mid);

  // Side areas of the phase under everything, edged so they hold on lit ground, and named.
  const areaNames: { text: string; at: Pt; a: number }[] = [];
  for (const r of info.regions) {
    if (t < r.from || t >= r.to + RIBBON_FADE_MS) continue;
    const a = t < r.to ? seg(t, r.from, r.from + 600) : 1 - seg(t, r.to, r.to + RIBBON_FADE_MS);
    const ring = r.ring.map((p) => d.PG(p));
    g.save();
    g.beginPath();
    ring.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.fillStyle = rgba(color(r.side), 0.14 * a);
    g.fill();
    g.lineJoin = 'round';
    g.lineWidth = 3.6;
    g.strokeStyle = `rgba(10,14,26,${0.4 * a})`;
    g.stroke();
    g.lineWidth = 1.8;
    g.strokeStyle = rgba(color(r.side), 0.8 * a);
    g.stroke();
    g.restore();
    if (r.label) areaNames.push({ text: r.label, at: [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length], a });
  }

  drawGround(d, L, namesOf(ch, pi, ph, fs), t, f);

  const markW = d.phone ? MARK_W_PHONE : MARK_W, markD = d.phone ? MARK_D_PHONE : MARK_D;
  const on: OnScreen[] = shown.map(({ p, st }) => {
    const at = d.P(st.x, st.y), r = (st.len * d.ppm) / 2;
    return { id: p.id, side: p.side, dashed: p.kind === 'horse', st, at, r: r * 2 >= MARK_MIN_PX ? r : markW / 2, mark: r * 2 < MARK_MIN_PX };
  });
  const byId = new Map(on.map((o) => [o.id, o]));

  // Movements of the phase, with the phase before fading out under them.
  for (const rb of info.ribbons) {
    if (t < rb.t0 || t >= rb.end + RIBBON_FADE_MS) continue;
    const a = t < rb.end ? 1 : 1 - seg(t, rb.end, rb.end + RIBBON_FADE_MS);
    const [F, T] = ribbonEnds(d, rb, on);
    const u = io(seg(t, rb.t0, rb.t1));
    const tip: Pt = [F[0] + (T[0] - F[0]) * u, F[1] + (T[1] - F[1]) * u];
    if (rb.name) {
      // A move's name rides upright at its line's middle, as long as the line lives.
      const na = a * seg(t, rb.t0, rb.t0 + 700);
      if (na > 0.02) L.add(d, rb.name, (F[0] + T[0]) / 2, (F[1] + T[1]) / 2, { serif: true, italic: true, size: d.phone ? 12.5 : 14, fill: moveInk(color(rb.side)), alpha: na, avoid: true, alts: [-18, 18] }, NAME_MOVE);
    }
    if (style === 'ribbons') {
      drawRibbon(g, F, tip, color(rb.side), a, d.phone);
    } else {
      const owner = rb.piece ? byId.get(rb.piece) : undefined;
      const from = owner ? owner.at : F;
      if (owner && ph) drawWake(d, f, ch, rb.piece!, ph.from, owner, color(rb.side), a, markW);
      g.save();
      g.setLineDash([6, 6]);
      g.lineWidth = 1.6;
      g.strokeStyle = `rgba(250,236,214,${0.65 * a})`;
      g.beginPath();
      g.moveTo(from[0], from[1]);
      g.lineTo(from[0] + (T[0] - from[0]) * io(seg(t, rb.t0, rb.t0 + 800)), from[1] + (T[1] - from[1]) * io(seg(t, rb.t0, rb.t0 + 800)));
      g.stroke();
      g.restore();
    }
  }

  // Pieces: true size when it reads, else a fixed mark with its facing.
  fs.drawn = [];
  for (const o of on) {
    const { st } = o, c = color(o.side), alpha = st.alpha * (st.broken ? 0.7 : 1);
    const ring = o.mark ? markRing(d, st, o.at, markW, markD) : bodyRing(d, st);
    if (st.alpha > 0.3) d.outlines.push(ring);
    g.save();
    g.globalAlpha = alpha;
    g.beginPath();
    ring.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 5; g.shadowOffsetX = 2; g.shadowOffsetY = 2.5;
    g.fillStyle = st.broken ? rgba(c, 0.55) : c;
    g.fill();
    g.shadowColor = 'transparent';
    g.lineJoin = 'round';
    g.lineWidth = o.mark ? 1.6 : 2;
    g.strokeStyle = keyline(c);
    if (st.broken || o.dashed) g.setLineDash([4, 3]);
    g.stroke();
    g.setLineDash([]);
    // The front: lit, and gold while the piece fights.
    g.beginPath();
    g.moveTo(ring[0][0], ring[0][1]);
    g.lineTo(ring[1][0], ring[1][1]);
    g.lineWidth = st.fight ? 2.4 : 1.3;
    g.strokeStyle = st.fight ? `rgba(255,232,170,${0.6 + 0.3 * Math.sin(t / 60)})` : 'rgba(255,245,225,0.75)';
    g.stroke();
    g.restore();
    if (st.alpha >= 0.5) fs.drawn.push(o.id);
  }

  // Names behind each piece, ranked spoken, then moving or fighting, then standing. A name tries
  // eight spots touching its piece and never sits on a piece. A spoken or moving name with no room
  // there tries spots further out with a line back to its piece. One with no room is listed.
  const spoken = new Set(ph?.spoken ?? []), active = new Set(ph?.active ?? []);
  for (const o of on) {
    const p = ch.pieces.find((q) => q.id === o.id);
    if (!p?.name || o.st.alpha <= 0.02) continue;
    const reach = o.mark ? markW / 2 : Math.max(o.r, (o.st.depth * d.ppm) / 2);
    const v = reach + 13, h = reach + 6, c = reach * 0.7 + 4;
    const spots: [number, number, number][] = [[0, v, 0], [0, -v, 0], [h, 0, 1], [-h, 0, -1], [c, c + 9, 1], [-c, c + 9, -1], [c, -c - 9, 1], [-c, -c - 9, -1]];
    const rank = !fs.ranks ? NAME_STANDING : spoken.has(o.id) ? NAME_SPOKEN : active.has(o.id) ? NAME_ACTIVE : NAME_STANDING;
    const lead = fs.leads && rank > NAME_STANDING ? { spots: leadSpots(reach), from: reach } : undefined;
    L.add(d, p.name, o.at[0], o.at[1], { alpha: o.st.alpha, avoid: true, spots, id: o.id, lead }, rank);
  }

  // Area names rank under the pieces' names and over the ground's.
  for (const n of areaNames) L.add(d, n.text, n.at[0], n.at[1], { serif: true, caps: true, size: 11, alpha: n.a, avoid: true, alts: [-18, 18] }, 1.5);

  L.flush(d, input.chrome, d.outlines.splice(0));

  const vg = g.createRadialGradient(W * 0.5, H * 0.45, Math.min(W, H) * 0.32, W * 0.5, H * 0.45, Math.max(W, H) * 0.85);
  vg.addColorStop(0, 'rgba(10,14,26,0)'); vg.addColorStop(1, 'rgba(10,14,26,0.45)'); g.fillStyle = vg; g.fillRect(0, 0, W, H);
}

/** faceVector returns the unit screen vector a piece faces along. */
function faceVector(d: Drawer, st: PieceAt, at: Pt): Pt {
  const a = (st.face * Math.PI) / 180, step = 20 / Math.max(d.ppm, 1e-9);
  const q = d.P(st.x + Math.cos(a) * step, st.y + Math.sin(a) * step);
  const dx = q[0] - at[0], dy = q[1] - at[1], n = Math.hypot(dx, dy) || 1;
  return [dx / n, dy / n];
}

/** markRing returns a fixed mark's outline on screen, front edge first, facing as the piece does. */
function markRing(d: Drawer, st: PieceAt, at: Pt, w: number, dep: number): Pt[] {
  const [fx, fy] = faceVector(d, st, at), lx = -fy, ly = fx;
  const hw = w / 2, hd = dep / 2;
  // Front left, front right, rear right, rear left.
  return [
    [at[0] + fx * hd + lx * hw, at[1] + fy * hd + ly * hw],
    [at[0] + fx * hd - lx * hw, at[1] + fy * hd - ly * hw],
    [at[0] - fx * hd - lx * hw, at[1] - fy * hd - ly * hw],
    [at[0] - fx * hd + lx * hw, at[1] - fy * hd + ly * hw],
  ];
}

/** bodyRing returns a piece's outline at its class frontage, front edge first. */
function bodyRing(d: Drawer, st: PieceAt): Pt[] {
  const a = (st.face * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a), hl = st.len / 2, hd = st.depth / 2;
  const at = (fwd: number, lat: number) => d.P(st.x + fwd * ca - lat * sa, st.y + fwd * sa + lat * ca);
  return [at(hd, hl), at(hd, -hl), at(-hd, -hl), at(-hd, hl)];
}

/** ribbonEnds returns a movement's tail and head on screen. The head stops short of the first
 * enemy piece the line runs into. */
function ribbonEnds(d: Drawer, rb: Ribbon, on: OnScreen[]): [Pt, Pt] {
  const F = d.PG(rb.from), T0 = d.PG(rb.to);
  const len = Math.hypot(T0[0] - F[0], T0[1] - F[1]);
  const foes = on.filter((o) => o.side !== rb.side && o.st.alpha > 0.5);
  if (len < 1 || !foes.length) return [F, T0];
  for (let s = 16; s <= len; s += 2) {
    const x = F[0] + ((T0[0] - F[0]) * s) / len, y = F[1] + ((T0[1] - F[1]) * s) / len;
    const hit = foes.find((o) => Math.hypot(o.at[0] - x, o.at[1] - y) < o.r + 4);
    if (hit) return [F, [x, y]];
  }
  return [F, T0];
}

/** drawRibbon draws a headed ribbon from tail to tip. */
function drawRibbon(g: CanvasRenderingContext2D, F: Pt, T: Pt, color: string, a: number, phone: boolean): void {
  const dx = T[0] - F[0], dy = T[1] - F[1], n = Math.hypot(dx, dy);
  if (n < 4) return;
  const ux = dx / n, uy = dy / n, lx = -uy, ly = ux;
  const hw = phone ? 3.5 : 4.5, headL = Math.min(n, phone ? 14 : 17), headW = phone ? 8 : 10;
  const bx = T[0] - ux * headL, by = T[1] - uy * headL;
  const pts: Pt[] = [
    [F[0] + lx * hw * 0.6, F[1] + ly * hw * 0.6], [bx + lx * hw, by + ly * hw], [bx + lx * headW, by + ly * headW], T,
    [bx - lx * headW, by - ly * headW], [bx - lx * hw, by - ly * hw], [F[0] - lx * hw * 0.6, F[1] - ly * hw * 0.6],
  ];
  g.save();
  g.globalAlpha = a;
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  const gr = g.createLinearGradient(F[0], F[1], T[0], T[1]);
  gr.addColorStop(0, rgba(color, 0.25)); gr.addColorStop(1, rgba(color, 0.85));
  g.fillStyle = gr;
  g.fill();
  g.lineJoin = 'round';
  g.lineWidth = 1.2;
  g.strokeStyle = 'rgba(10,14,26,0.7)';
  g.stroke();
  g.restore();
}

/** drawWake draws the band a piece leaves from where it stood when its phase began. */
function drawWake(d: Drawer, f: Frame, ch: Chapter, id: string, from: number, o: OnScreen, color: string, a: number, markW: number): void {
  const p = ch.pieces.find((q) => q.id === id);
  if (!p) return;
  const s0 = pieceAt(f, ch, p, from), S = d.P(s0.x, s0.y), E = o.at;
  const dx = E[0] - S[0], dy = E[1] - S[1], n = Math.hypot(dx, dy);
  if (n < 12) return;
  const lx = -dy / n, ly = dx / n, w = (o.mark ? markW : o.r * 2) * 0.4;
  const g = d.g;
  g.save();
  const gr = g.createLinearGradient(S[0], S[1], E[0], E[1]);
  gr.addColorStop(0, rgba(color, 0)); gr.addColorStop(1, rgba(color, 0.35 * a));
  g.fillStyle = gr;
  g.beginPath();
  g.moveTo(S[0] + lx * 1.5, S[1] + ly * 1.5); g.lineTo(E[0] + lx * w, E[1] + ly * w); g.lineTo(E[0] - lx * w, E[1] - ly * w); g.lineTo(S[0] - lx * 1.5, S[1] - ly * 1.5);
  g.closePath();
  g.fill();
  g.restore();
}
