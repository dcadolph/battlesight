/// <reference types="node" />
// Tests for whole-picture loading. Run with Node's own runner, which strips the types:
// node --test web/src/lib/globe/picture.test.ts

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { fadeOpacity, isWholeJpeg, loadPicture, retryWait } from './picture.ts';

// earth is the self-hosted base picture, a real whole JPEG.
const earth = new Uint8Array(readFileSync(new URL('../../../public/textures/earth-blue-marble-4k.jpg', import.meta.url)));

test('isWholeJpeg accepts a whole file and refuses a cut one', () => {
  const tests = [
    { Name: 'whole', In: earth, Want: true },
    { Name: 'half', In: earth.slice(0, earth.length >> 1), Want: false },
    { Name: 'one byte short', In: earth.slice(0, -1), Want: false },
    { Name: 'head missing', In: earth.slice(2), Want: false },
    { Name: 'empty', In: new Uint8Array(), Want: false },
    { Name: 'markers only', In: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), Want: false },
  ];
  for (const tc of tests) assert.equal(isWholeJpeg(tc.In), tc.Want, tc.Name);
});

test('retryWait doubles up to its limit', () => {
  assert.deepEqual([1, 2, 3, 4, 9].map((n) => retryWait(n, 1500, 10_000)), [1500, 3000, 6000, 10_000, 10_000]);
});

test('fadeOpacity runs from 0 to 1 and stays there', () => {
  assert.deepEqual([-5, 0, 50, 200, 900].map((ms) => fadeOpacity(ms, 200)), [0, 0, 0.25, 1, 1]);
});

test('loadPicture refuses a bad status and a cut file, and asks for a fresh copy when told', async (t) => {
  const asked: (RequestCache | undefined)[] = [];
  let answer = new Response(null, { status: 503 });
  t.mock.method(globalThis, 'fetch', async (_url: string, init?: RequestInit) => {
    asked.push(init?.cache);
    return answer;
  });
  await assert.rejects(loadPicture('/a.jpg'), /status 503/);
  answer = new Response(earth.slice(0, 5000));
  await assert.rejects(loadPicture('/a.jpg', { fresh: true }), /cut off at 5000 bytes/);
  assert.deepEqual(asked, ['default', 'reload']);
});
