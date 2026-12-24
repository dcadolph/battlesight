/// <reference types="node" />
// Tests for when the camera arrives: in the Omaha scene no move lasts over 2 s, every tilt turns
// inside the moves, and the camera is still by 1 s into each sentence that brings a new view.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import type { Scene } from './types.ts';

// MOVE_MS is the longest a camera move may last, and SETTLED_MS how far into its sentence a move
// may still run.
const MOVE_MS = 2000;
const SETTLED_MS = 1000;

const scene = JSON.parse(readFileSync(new URL('../../../../../data/scenes/omaha-1944/scene.json', import.meta.url), 'utf8')) as Scene;

for (const ch of scene.chapters) {
  const moves = ch.camera.beats.flatMap((b) => ('from' in b ? [b] : []));

  test(`${ch.id}: no camera move lasts over 2 s, and none runs past the first second of its sentence`, () => {
    assert.ok(moves.length > 0);
    for (const m of moves) {
      assert.ok(m.to - m.from <= MOVE_MS, `${m.view} lasts ${m.to - m.from} ms`);
      const s = ch.sentences.findLast((x) => x.at < m.to)!;
      // A pull back that leads into the next move ends before the sentence it leads to.
      const leads = moves.some((n) => n.from === m.to);
      assert.ok(leads || m.to - s.at <= SETTLED_MS, `${m.view} still moves ${m.to - s.at} ms into its sentence`);
    }
  });

  test(`${ch.id}: the camera tilts only while it moves`, () => {
    for (const w of ch.camera.tilt ?? []) {
      for (const [from, to] of [w.in, w.out]) {
        assert.ok(moves.some((m) => m.from <= from && to <= m.to), `the tilt from ${from} to ${to} turns a still camera`);
      }
    }
  });
}
