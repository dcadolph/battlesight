/// <reference types="node" />
// Tests for the narrator's clip manifest, its hash gate, and the sentence a clip is on. Run
// with Node's own runner, which strips the types: node --test web/src/audio/clips.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { NARRATION_AUDIO_BASE, clipFolder, clipSentenceAt, parseClipManifest, textHash, verifyClips } from './clips.ts';
import { sentenceAt, splitSentences } from './pacing.ts';

// NARRATION is a phase narration of three sentences.
const NARRATION = 'Allied troops land at dawn. Gen. Bradley watches from the cruiser. By noon the beach holds.';

// SPANS are NARRATION's three sentences in a clip 9000 ms long.
const SPANS = [[0, 2500], [2850, 6000], [6350, 9000]];

// manifestFor returns a raw manifest with one phase entry for phase 0.
async function manifestFor(text: string, extra: Record<string, unknown> = {}): Promise<unknown> {
  return {
    voice: 'am_onyx',
    speed: 1,
    model: 'kokoro-v1.0',
    phases: { 0: { file: 'p00.m4a', ms: 9000, textHash: await textHash(text), sentences: SPANS, ...extra } },
  };
}

test('textHash is the SHA-256 of the UTF-8 text in lowercase hex', async () => {
  assert.equal(await textHash('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(await textHash('é'), '4a99557e4033c3539de2eb65472017cad5f9557f7a0625a09f1c3f6e2ba69c4c');
});

test('parseClipManifest keeps well formed phases', async () => {
  const m = parseClipManifest(await manifestFor(NARRATION));
  assert.ok(m);
  assert.equal(m.size, 1);
  const p = m.get(0);
  assert.ok(p);
  assert.equal(p.file, 'p00.m4a');
  assert.equal(p.ms, 9000);
  assert.deepEqual(p.spans, SPANS);
});

test('parseClipManifest refuses what is not a manifest', () => {
  for (const raw of [null, undefined, 'x', 7, [], {}, { phases: [] }, { phases: 'x' }, { phases: null }]) {
    assert.equal(parseClipManifest(raw), null, JSON.stringify(raw));
  }
  assert.equal(parseClipManifest({ phases: {} })?.size, 0);
});

test('parseClipManifest drops malformed phase entries', async () => {
  const hash = await textHash(NARRATION);
  const good = { file: 'p00.m4a', ms: 9000, textHash: hash, sentences: SPANS };
  const bad: Record<string, unknown>[] = [
    { ...good, file: '../p00.m4a' },
    { ...good, file: 'a/p00.m4a' },
    { ...good, file: '.p00.m4a' },
    { ...good, file: 7 },
    { ...good, ms: 0 },
    { ...good, ms: -5 },
    { ...good, ms: '9000' },
    { ...good, textHash: hash.slice(1) },
    { ...good, textHash: hash.toUpperCase() },
    { ...good, sentences: 'x' },
    { ...good, sentences: [[0]] },
    { ...good, sentences: [[0, 'x']] },
    { ...good, sentences: [[3000, 2000]] },
    { ...good, sentences: [[5000, 6000], [0, 1000]] },
    { ...good, sentences: [[0, 9500]] },
  ];
  for (const entry of bad) {
    const m = parseClipManifest({ phases: { 0: entry, 1: good, x: good } });
    assert.ok(m);
    assert.equal(m.has(0), false, JSON.stringify(entry));
    assert.equal(m.has(1), true);
    assert.equal(m.size, 1);
  }
  const noSpans = parseClipManifest({ phases: { 0: { ...good, sentences: undefined } } });
  assert.deepEqual(noSpans?.get(0)?.spans, []);
});

test('verifyClips clears a clip whose hash matches the narration', async () => {
  const m = parseClipManifest(await manifestFor(NARRATION));
  assert.ok(m);
  const got = await verifyClips(m, clipFolder('normandy-1944'), [NARRATION, 'No clip here.']);
  assert.deepEqual(got, [{ url: `${NARRATION_AUDIO_BASE}normandy-1944/p00.m4a`, ms: 9000, spans: SPANS }, null]);
});

test('verifyClips returns no clip for a changed text', async () => {
  const m = parseClipManifest(await manifestFor(NARRATION));
  assert.ok(m);
  const changed = NARRATION.replace('dawn', 'Dawn');
  assert.deepEqual(await verifyClips(m, '/audio/x/', [changed]), [null]);
  assert.deepEqual(await verifyClips(m, '/audio/x/', [`${NARRATION} `]), [null]);
  assert.deepEqual(await verifyClips(m, '/audio/x/', [undefined]), [null]);
});

test('verifyClips drops spans that do not match the sentence split', async () => {
  assert.equal(splitSentences(NARRATION).length, 3);
  const m = parseClipManifest(await manifestFor(NARRATION, { sentences: [[0, 4000], [4400, 9000]] }));
  assert.ok(m);
  const [c] = await verifyClips(m, '/audio/x/', [NARRATION]);
  assert.ok(c);
  assert.deepEqual(c.spans, []);
});

test('clipFolder joins the base, battle, and a trailing slash', () => {
  assert.equal(clipFolder('normandy-1944'), `${NARRATION_AUDIO_BASE}normandy-1944/`);
  assert.equal(clipFolder('normandy-1944', '/audio/'), '/audio/normandy-1944/');
  assert.equal(clipFolder('a b', 'https://cdn.example/clips'), 'https://cdn.example/clips/a%20b/');
});

test('clipSentenceAt follows the spans, and a gap keeps the sentence just spoken', () => {
  const clip = { ms: 9000, spans: SPANS as [number, number][] };
  const sentences = splitSentences(NARRATION);
  const cases: [number, number][] = [
    [0, 0], [2499, 0], [2600, 0], [2849, 0], [2850, 1], [5999, 1], [6200, 1], [6350, 2], [9000, 2], [12000, 2],
  ];
  for (const [ms, want] of cases) assert.equal(clipSentenceAt(clip, sentences, ms), want, `at ${ms}`);
  const late = { ms: 9000, spans: [[200, 2500], [2850, 9000]] as [number, number][] };
  assert.equal(clipSentenceAt(late, ['a', 'b'], 0), 0);
});

test('clipSentenceAt without spans paces by the estimate within the clip', () => {
  const sentences = splitSentences(NARRATION);
  const clip = { ms: 9000, spans: [] as [number, number][] };
  for (const ms of [0, 1000, 3000, 5000, 7000, 8999, 9500]) {
    assert.equal(clipSentenceAt(clip, sentences, ms), sentenceAt(sentences, ms, 9000 + 1000), `at ${ms}`);
  }
  assert.equal(clipSentenceAt(clip, sentences, 0), 0);
  assert.equal(clipSentenceAt(clip, sentences, 8999), 2);
});
