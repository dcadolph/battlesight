/// <reference types="node" />
// Tests for the stage framing math. Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/stage.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  blendKeeps,
  boxFill,
  chooseFrame,
  clearPadding,
  FRAME_CLEAR_GAP,
  frameForBox,
  holdFrame,
  holdShare,
  insidePadding,
  mixCamera,
  projectCamera,
  projectToScreen,
  STAGE_HOLD_FILL,
  STAGE_HOLD_FILL_MAX,
  stagePadding,
} from './stage.ts';
import type { LngLat, StageBox, StageCamera, StagePadding, StageRect } from './stage.ts';

test('clearPadding grows the top or bottom pad past each control box', () => {
  const W = 406, H = 313;
  const base = stagePadding(W, H);
  const tests: { Name: string; Boxes: StageRect[]; WantPad: StagePadding }[] = [
    { // Test 0: No boxes keep the stage padding.
      Name: 'none', Boxes: [], WantPad: base,
    },
    { // Test 1: The phone's view switch rises past the bottom pad, so the bottom grows.
      Name: 'switch', Boxes: [[12, 239, 134, 285]],
      WantPad: { ...base, bottom: H - 239 + FRAME_CLEAR_GAP },
    },
    { // Test 2: The map credit inside the bottom pad changes nothing.
      Name: 'credit', Boxes: [[8, 289, 406, 305]], WantPad: base,
    },
    { // Test 3: A badge in the upper half past the top pad grows the top.
      Name: 'badge', Boxes: [[273, 8, 406, 60]], WantPad: { ...base, top: 60 + FRAME_CLEAR_GAP },
    },
    { // Test 4: A tall box is capped at 35 percent of the height.
      Name: 'cap', Boxes: [[0, 170, 406, 313]], WantPad: { ...base, bottom: H * 0.35 },
    },
    { // Test 5: A box off the screen and an empty box change nothing.
      Name: 'off', Boxes: [[0, 400, 50, 450], [10, 200, 10, 260]], WantPad: base,
    },
  ];
  for (const tt of tests) {
    assert.deepEqual(clearPadding(base, W, H, tt.Boxes), tt.WantPad, tt.Name);
  }
});

test('frameForBox keeps the box inside a given padding', () => {
  const W = 406, H = 313;
  const pad = clearPadding(stagePadding(W, H), W, H, [[12, 239, 134, 285]]);
  const box: StageBox = [0.4, 50.8, 0.7, 51.0];
  const fr = frameForBox(box, W, H, pad);
  for (const p of [[box[0], box[1]], [box[2], box[3]], [box[0], box[3]], [box[2], box[1]]] as LngLat[]) {
    assert.ok(insidePadding(projectToScreen(p, fr, W, H), W, H, pad), `corner ${p} inside the padding`);
  }
});

test('projectCamera matches the flat projection at pitch 0', () => {
  const W = 430, H = 313;
  const fr = { center: [0.5, 50.9] as LngLat, zoom: 10 };
  const cam: StageCamera = { center: fr.center, zoom: fr.zoom, pitch: 0, bearing: 0 };
  for (const p of [[0.5, 50.9], [0.55, 50.95], [0.42, 50.86]] as LngLat[]) {
    const want = projectToScreen(p, fr, W, H);
    const got = projectCamera(p, cam, W, H)!;
    assert.ok(Math.abs(got[0] - want[0]) < 1e-6 && Math.abs(got[1] - want[1]) < 1e-6, `${p}: ${got} against ${want}`);
  }
});

test('projectCamera puts the bearing at the top and the near side low', () => {
  const W = 400, H = 400;
  const cam: StageCamera = { center: [0, 0], zoom: 12, pitch: 50, bearing: 90 };
  const east = projectCamera([0.01, 0], cam, W, H)!;
  assert.ok(Math.abs(east[0] - W / 2) < 1e-6 && east[1] < H / 2, `east ahead at ${east}`);
  const west = projectCamera([-0.01, 0], cam, W, H)!;
  assert.ok(west[1] > H / 2, `west behind at ${west}`);
  // The far side shrinks under the tilt, so the point ahead sits nearer the middle.
  assert.ok(H / 2 - east[1] < west[1] - H / 2, 'far side shrinks');
  assert.equal(projectCamera([-5, 0], cam, W, H), null, 'a point far behind the camera has no pixel');
});

test('blendKeeps catches a blend that leaves the frame', () => {
  const W = 390, H = 500;
  const pad = stagePadding(W, H);
  const pts: LngLat[] = [[34.80, 32.20], [34.83, 32.22]];
  const fr = frameForBox([34.80, 32.20, 34.83, 32.22], W, H, pad);
  const top: StageCamera = { center: fr.center, zoom: fr.zoom, pitch: 0, bearing: 0 };
  const tests: { Name: string; Tilt: StageCamera; WantResult: boolean }[] = [
    { // Test 0: The same camera keeps every point.
      Name: 'same', Tilt: top, WantResult: true,
    },
    { // Test 1: A tilt that also zooms out keeps every point on the way.
      Name: 'wider', Tilt: { ...top, zoom: top.zoom - 1, pitch: 50, bearing: 30 }, WantResult: true,
    },
    { // Test 2: A tilt that zooms in two steps and slides away loses the points midway.
      Name: 'closer', Tilt: { ...top, center: [34.9, 32.3], zoom: top.zoom + 2, pitch: 50 }, WantResult: false,
    },
  ];
  for (const tt of tests) {
    assert.equal(blendKeeps(top, tt.Tilt, pts, W, H, pad), tt.WantResult, tt.Name);
  }
});

test('mixCamera blends each part in a straight line', () => {
  const a: StageCamera = { center: [0, 10], zoom: 8, pitch: 0, bearing: 0 };
  const b: StageCamera = { center: [2, 12], zoom: 10, pitch: 50, bearing: 90 };
  assert.deepEqual(mixCamera(a, b, 0.5), { center: [1, 11], zoom: 9, pitch: 25, bearing: 45 });
});

test('holdShare asks a narrow stage for more of the held frame than a desk', () => {
  const side = (w: number): StagePadding => ({ top: 0, bottom: 0, left: w, right: w });
  const tests: { Name: string; Width: number; Pad: StagePadding; WantResult: number }[] = [
    { // Test 0: The upright phone, 340 px of padded width, asks for the maximum.
      Name: 'phone', Width: 406, Pad: side(33), WantResult: STAGE_HOLD_FILL_MAX,
    },
    { // Test 1: The desk, 1208 px of padded width, keeps the hold fill.
      Name: 'desk', Width: 1416, Pad: side(104), WantResult: STAGE_HOLD_FILL,
    },
    { // Test 2: A stage between asks for 200 px of its 500 px padded width.
      Name: 'between', Width: 600, Pad: side(50), WantResult: 0.4,
    },
    { // Test 3: A stage with no padded width still asks for the maximum.
      Name: 'empty', Width: 10, Pad: side(20), WantResult: STAGE_HOLD_FILL_MAX,
    },
  ];
  for (const tt of tests) {
    assert.ok(Math.abs(holdShare(tt.Width, tt.Pad) - tt.WantResult) < 1e-9, `${tt.Name}: ${holdShare(tt.Width, tt.Pad)}`);
  }
});

// heldScene returns a stage, a held frame around a wide box, and the box of the action scaled
// by k about the wide box's middle.
function heldScene(W: number, H: number, k: number) {
  const pad = stagePadding(W, H);
  const wide: StageBox = [10, 40, 12, 41];
  const held = frameForBox(wide, W, H, pad);
  const cx = (wide[0] + wide[2]) / 2, cy = (wide[1] + wide[3]) / 2;
  const hx = ((wide[2] - wide[0]) / 2) * k, hy = ((wide[3] - wide[1]) / 2) * k;
  const box: StageBox = [cx - hx, cy - hy, cx + hx, cy + hy];
  const points: LngLat[] = [[box[0], box[1]], [box[2], box[3]]];
  return { pad, held, box, points };
}

test('holdFrame holds by the share given and by the hold fill without one', () => {
  const W = 406, H = 583;
  const { pad, held, box } = heldScene(W, H, 0.6);
  const fill = boxFill(box, held, W, H, pad);
  assert.ok(fill > 0.38 && fill < 0.46, `setup fill ${fill}`);
  assert.equal(holdFrame(held, box, W, H, pad), true, 'the hold fill keeps the frame');
  assert.equal(holdFrame(held, box, W, H, pad, 0.5), false, 'a share of 0.5 lets it go');
  const out: StageBox = [box[0] + 5, box[1], box[2] + 5, box[3]];
  assert.equal(holdFrame(held, out, W, H, pad, 0.1), false, 'a box outside the frame never holds');
});

test('chooseFrame on a phone reframes in close where a desk holds', () => {
  const tests: { Name: string; W: number; H: number; K: number; WantResult: boolean }[] = [
    { // Test 0: Action spread over most of the held frame holds on the phone.
      Name: 'phone spread', W: 406, H: 583, K: 0.85, WantResult: true,
    },
    { // Test 1: Action in under half of the held frame reframes on the phone.
      Name: 'phone small', W: 406, H: 583, K: 0.6, WantResult: false,
    },
    { // Test 2: The same action holds on the desk, as today's page does.
      Name: 'desk small', W: 1416, H: 754, K: 0.6, WantResult: true,
    },
    { // Test 3: Action in a sixth of the held frame reframes on the desk too.
      Name: 'desk tiny', W: 1416, H: 754, K: 0.25, WantResult: false,
    },
  ];
  for (const tt of tests) {
    const { pad, held, box, points } = heldScene(tt.W, tt.H, tt.K);
    const share = holdShare(tt.W, pad);
    const got = chooseFrame(held, box, null, () => held, tt.W, tt.H, points, points, pad, share);
    assert.equal(got.hold, tt.WantResult, `${tt.Name}: fill ${boxFill(box, held, tt.W, tt.H, pad).toFixed(2)} share ${share}`);
    if (!got.hold) assert.ok(got.frame.zoom > held.zoom + 0.4, `${tt.Name}: the new frame is closer`);
  }
});

test('chooseFrame keeps the hold fill when no share is given', () => {
  const W = 406, H = 583;
  const { pad, held, box, points } = heldScene(W, H, 0.6);
  assert.equal(chooseFrame(held, box, null, () => held, W, H, points, points, pad).hold, true);
});
