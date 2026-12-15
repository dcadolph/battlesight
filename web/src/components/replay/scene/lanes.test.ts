// Tests for the craft and the tanks of the Omaha chapter as the stage places them: no two craft
// come close or cross while both show, and a tank that fires faces its target. The stage's own
// pieceAt places every piece, so these read what is drawn, not only what the scene file says.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { frameOf, pieceAt } from './engine.ts';
import type { Frame } from './engine.ts';
import type { Chapter, Piece, Scene } from './types.ts';

type Pt = [number, number];

// GAP_M is the least clear water between two craft footprints, in meters, and AIM_DEG how far
// off its target's bearing a firing tank may face.
const GAP_M = 20;
const AIM_DEG = 20;
const STEP_MS = 100;

/** omaha returns the Omaha scene the server serves. */
function omaha(): Scene {
  return JSON.parse(readFileSync(new URL('../../../../../data/scenes/omaha-1944/scene.json', import.meta.url), 'utf8')) as Scene;
}

/** rect returns a footprint grown by pad meters on every side: frontage across the face, depth along it. */
function rect(x: number, y: number, face: number, len: number, depth: number, pad: number): Pt[] {
  const r = (face * Math.PI) / 180, fx = Math.cos(r), fy = Math.sin(r);
  const ax = (-fy * (len + 2 * pad)) / 2, ay = (fx * (len + 2 * pad)) / 2, dx = (fx * (depth + 2 * pad)) / 2, dy = (fy * (depth + 2 * pad)) / 2;
  return [[x - ax - dx, y - ay - dy], [x + ax - dx, y + ay - dy], [x + ax + dx, y + ay + dy], [x - ax + dx, y - ay + dy]];
}

/** overlap reports whether two convex polygons overlap, by the separating axis test. */
function overlap(a: Pt[], b: Pt[]): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length], nx = q[1] - p[1], ny = p[0] - q[0];
      const span = (s: Pt[]) => s.map(([x, y]) => x * nx + y * ny);
      const sa = span(a), sb = span(b);
      if (Math.max(...sa) <= Math.min(...sb) || Math.max(...sb) <= Math.min(...sa)) return false;
    }
  }
  return true;
}

/** cross reports whether the legs p to q and r to s cross at a point inside both. */
function cross(p: Pt, q: Pt, r: Pt, s: Pt): boolean {
  const turn = (a: Pt, b: Pt, c: Pt) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  return turn(r, s, p) * turn(r, s, q) < 0 && turn(p, q, r) * turn(p, q, s) < 0;
}

/** clashes returns every pair of craft that come within GAP_M or whose tracks cross while both show. */
function clashes(f: Frame, ch: Chapter): string[] {
  const craft = ch.pieces.filter((p) => p.kind === 'craft');
  const out: string[] = [];
  for (let i = 0; i < craft.length; i++) {
    for (let j = i + 1; j < craft.length; j++) {
      const a = craft[i], b = craft[j], ta: Pt[] = [], tb: Pt[] = [];
      let near = false;
      for (let t = 0; t <= ch.endMs; t += STEP_MS) {
        const pa = pieceAt(f, ch, a, t), pb = pieceAt(f, ch, b, t);
        if (pa.alpha < 0.05 || pb.alpha < 0.05) continue;
        near ||= overlap(rect(pa.x, pa.y, pa.face, pa.len, pa.depth, GAP_M / 2), rect(pb.x, pb.y, pb.face, pb.len, pb.depth, GAP_M / 2));
        for (const [tr, p] of [[ta, pa], [tb, pb]] as const) {
          const last = tr[tr.length - 1];
          if (!last || Math.hypot(p.x - last[0], p.y - last[1]) >= 1) tr.push([p.x, p.y]);
        }
      }
      const crossed = ta.some((_, m) => m > 0 && tb.some((__, n) => n > 0 && cross(ta[m - 1], ta[m], tb[n - 1], tb[n])));
      if (near) out.push(`${a.id}+${b.id} close`);
      if (crossed) out.push(`${a.id}+${b.id} cross`);
    }
  }
  return out;
}

/** misaims returns every tank fire during which the tank faces over AIM_DEG off its target. */
function misaims(f: Frame, ch: Chapter): string[] {
  const byId = new Map(ch.pieces.map((p) => [p.id, p] as [string, Piece]));
  const out: string[] = [];
  for (const e of ch.effects ?? []) {
    if (e.kind !== 'fire') continue;
    const src = byId.get(e.piece ?? ''), dst = byId.get(e.target ?? '');
    if (!src || src.kind !== 'armor' || !dst) continue;
    for (let t = e.from; t <= e.from + e.ms; t += STEP_MS) {
      const s = pieceAt(f, ch, src, t), d = pieceAt(f, ch, dst, t);
      if (s.alpha < 0.05) continue;
      const want = (Math.atan2(d.y - s.y, d.x - s.x) * 180) / Math.PI, off = Math.abs((((s.face - want) % 360) + 540) % 360 - 180);
      if (off > AIM_DEG) {
        out.push(`${src.id} ${off.toFixed(0)} off at ${t}`);
        break;
      }
    }
  }
  return out;
}

test('no two Omaha craft come close or cross while both show', () => {
  const sc = omaha();
  for (const ch of sc.chapters) assert.deepEqual(clashes(frameOf(sc), ch), [], ch.id);
});

test('two Omaha craft swapped at the start line cross, the check catches it', () => {
  const sc = omaha(), ch = sc.chapters[0];
  const a = ch.pieces.find((p) => p.id === 'a116-lcvp-0')!, b = ch.pieces.find((p) => p.id === 'a116-lcvp-1')!;
  [a.keys[0], b.keys[0]] = [{ ...a.keys[0], lat: b.keys[0].lat, lon: b.keys[0].lon }, { ...b.keys[0], lat: a.keys[0].lat, lon: a.keys[0].lon }];
  assert.ok(clashes(frameOf(sc), ch).includes('a116-lcvp-0+a116-lcvp-1 cross'));
});

test('every Omaha tank that fires faces its target', () => {
  const sc = omaha();
  const ch = sc.chapters[0];
  assert.ok(ch.effects?.some((e) => e.kind === 'fire' && ch.pieces.find((p) => p.id === e.piece)?.kind === 'armor'), 'the chapter has tank fire to check');
  for (const c of sc.chapters) assert.deepEqual(misaims(frameOf(sc), c), [], c.id);
});

test('a tank left on its landing heading misaims, the check catches it', () => {
  const sc = omaha(), ch = sc.chapters[0];
  for (const p of ch.pieces) if (p.kind === 'armor') p.keys = p.keys.slice(0, 2);
  assert.ok(misaims(frameOf(sc), ch).length > 0);
});
