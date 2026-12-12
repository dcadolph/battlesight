// Tests for the narration player: a sentence reached late still starts from its first word, a
// speaking clip is never skipped forward to catch the picture, and a jump still seeks.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { textHash } from '../../../audio/clips.ts';
import { Narration } from './sound.ts';
import type { Sentence } from './types.ts';

// FakeAudio stands in for an audio element: play starts it at once, and tick advances it.
class FakeAudio {
  src: string;
  preload = '';
  muted = false;
  paused = true;
  ended = false;
  currentTime = 0;
  playbackRate = 1;
  readyState = 4;
  duration: number;
  constructor(src: string) {
    this.src = src;
    this.duration = FakeAudio.lengths[src] ?? 3;
    FakeAudio.made.push(this);
  }
  play(): Promise<void> {
    this.paused = false;
    // A browser may hold a muted play's promise until data arrives, or never settle it.
    if (this.muted && FakeAudio.hangMuted) return new Promise(() => {});
    return Promise.resolve();
  }
  pause(): void {
    this.paused = true;
  }
  load(): void {}
  tick(s: number): void {
    if (this.paused || this.ended) return;
    this.currentTime += s;
    if (this.currentTime >= this.duration) {
      this.currentTime = this.duration;
      this.ended = true;
      this.paused = true;
    }
  }
  static hangMuted = false;
  static lengths: Record<string, number> = {};
  static made: FakeAudio[] = [];
}

const settle = () => new Promise((r) => setTimeout(r, 0));

async function narration(sentences: Sentence[], lengths: number[]): Promise<{ n: Narration; audio: FakeAudio[] }> {
  FakeAudio.made = [];
  FakeAudio.lengths = Object.fromEntries(sentences.map((s, i) => [`/b/${s.clip}`, lengths[i]]));
  (globalThis as unknown as { Audio: unknown }).Audio = FakeAudio;
  (globalThis as unknown as { fetch: unknown }).fetch = () => Promise.resolve({ ok: false });
  const manifest = Object.fromEntries(await Promise.all(sentences.map(async (s) => [s.clip!, { ms: 0, textHash: await textHash(s.text) }])));
  const n = await Narration.load(sentences, '/b', manifest);
  n.unlock();
  await settle();
  return { n, audio: FakeAudio.made };
}

const SENTENCES: Sentence[] = [
  { at: 0, text: 'The first sentence.', clip: 'n0.m4a' },
  { at: 3000, text: 'The second sentence.', clip: 'n1.m4a' },
];

test('a sentence reached late still starts from its first word', async () => {
  // The first clip runs 2.5 s past its slot, longer than the slack, so the old player started
  // the second clip partway in.
  const { n, audio } = await narration(SENTENCES, [5.5, 3]);
  let t = 0;
  const step = 100;
  let started = -1;
  for (let k = 0; k < 120; k++) {
    t = n.sync(SENTENCES, t, step, true, 1, 60000);
    await settle();
    if (started < 0 && !audio[1].paused) started = audio[1].currentTime;
    audio.forEach((a) => a.tick(step / 1000));
    t += step;
  }
  assert.equal(started, 0);
});

test('a speaking clip is never skipped forward to catch the picture', async () => {
  const { n, audio } = await narration(SENTENCES, [2, 3]);
  n.sync(SENTENCES, 0, 100, true, 1, 60000);
  await settle();
  // The picture runs ahead by steps no larger than a frame, but the voice is slow to start.
  let t = 0;
  for (let k = 0; k < 40; k++) {
    t += 100;
    n.sync(SENTENCES, t, 100, true, 1, 60000);
    await settle();
  }
  assert.equal(audio[0].currentTime, 0);
});

test('a jump into a sentence still seeks its clip', async () => {
  const { n, audio } = await narration(SENTENCES, [3, 6]);
  n.sync(SENTENCES, 0, 100, true, 1, 60000);
  await settle();
  n.sync(SENTENCES, 7000, 100, true, 1, 60000);
  await settle();
  assert.ok(Math.abs(audio[1].currentTime - 4) < 0.1, `currentTime ${audio[1].currentTime}`);
});

test('a sentence speaks even when the unlock muted play never settles', async () => {
  FakeAudio.hangMuted = true;
  try {
    const { n, audio } = await narration(SENTENCES, [2, 3]);
    let t = 0;
    let heard = false;
    for (let k = 0; k < 40; k++) {
      t = n.sync(SENTENCES, t, 100, true, 1, 60000);
      await settle();
      if (!audio[1].paused && !audio[1].muted) heard = true;
      audio.forEach((a) => a.tick(0.1));
      t += 100;
    }
    assert.ok(heard, 'the second sentence never played with sound');
    assert.equal(audio[0].muted, false);
  } finally {
    FakeAudio.hangMuted = false;
  }
});
