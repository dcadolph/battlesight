/// <reference types="node" />
// Tests for the underlay sphere. Run with Node's own runner, which strips the types:
// node --test web/src/lib/globe/underlay.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import * as THREE from 'three';

import { drawUnderlayFirst, underlayGeometry } from './underlay.ts';

// The tile shader finds a vertex's place on the city lights picture as atan(x, z) / 2pi + 0.5, and
// the whole-earth picture is laid on by the sphere's own u. Both must name the same longitude.
test('the underlay picture and the city lights agree on longitude', () => {
  const geometry = underlayGeometry(100);
  const { position, uv } = geometry.attributes;
  let checked = 0;
  for (let i = 0; i < position.count; i++) {
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
    if (Math.hypot(x, z) < 1) continue; // A pole has no longitude.
    const lights = Math.atan2(x, z) / (2 * Math.PI) + 0.5;
    const off = Math.abs(lights - uv.getX(i)) % 1;
    assert.ok(Math.min(off, 1 - off) < 1e-4, `vertex ${i} (${x}, ${y}, ${z}): lights ${lights}, picture ${uv.getX(i)}`);
    checked++;
  }
  assert.ok(checked > 7000, `checked ${checked} vertices`);
});

// Tiles keep the default order, 0, and three.js draws solid objects from the lowest order up.
test('the underlay is drawn after the black back layer and before every tile, and leaves no depth', () => {
  const engine = new THREE.Group();
  const back = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
  const tile = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshLambertMaterial());
  const underlay = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshLambertMaterial());
  engine.add(back, tile);
  drawUnderlayFirst(underlay, engine);
  assert.ok(back.renderOrder < underlay.renderOrder && underlay.renderOrder < tile.renderOrder);
  assert.equal(tile.renderOrder, 0);
  assert.equal(underlay.material.depthWrite, false);
  assert.equal(tile.material.depthWrite, true);
});
