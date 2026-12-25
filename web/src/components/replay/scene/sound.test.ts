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
  playbackRate = 1;
  readyState = 4;
  duration: number;
  private at = 0;
  // starved is true for a clip that runs dry: it was played muted and stopped, with no seek since.
  private starved = false;
  constructor(src: string) {
    this.src = src;
    this.duration = FakeAudio.lengths[src] ?? 3;
    FakeAudio.made.push(this);
  }
  get currentTime(): number {
    return this.at;
  }
  set currentTime(s: number) {
    // A seek to where the clip already is does nothing, as in Chrome.
    if (s !== this.at) this.starved = false;
    this.at = s;
  }
  play(): Promise<void> {
    // A stuck clip takes the play call and never starts.
    if (FakeAudio.stuck) return Promise.resolve();
    this.paused = false;
    if (this.muted && FakeAudio.starves) this.starved = true;
    // A browser may hold a muted play's promise until data arrives, or never settle it.
    if (this.muted && FakeAudio.hangMuted) return new Promise(() => {});
    return Promise.resolve();
  }
  pause(): void {
    this.paused = true;
  }
  load(): void {}
  tick(s: number): void {
    if (this.paused || this.ended || this.starved) return;
    this.at += s;
    if (this.at >= this.duration) {
      this.at = this.duration;
      this.ended = true;
      this.paused = true;
    }
  }
  static hangMuted = false;
  static stuck = false;
  static starves = false;
  static lengths: Record<string, number> = {};
  static made: FakeAudio[] = [];
}

const settle = () => new Promise((r) => setTimeout(r, 0));

async function narration(sentences: Sentence[], lengths: number[], words: (number[] | undefined)[] = []): Promise<{ n: Narration; audio: FakeAudio[] }> {
  FakeAudio.made = [];
  FakeAudio.lengths = Object.fromEntries(sentences.map((s, i) => [`/b/${s.clip}`, lengths[i]]));
  (globalThis as unknown as { Audio: unknown }).Audio = FakeAudio;
  (globalThis as unknown as { fetch: unknown }).fetch = () => Promise.resolve({ ok: false });
  const manifest = Object.fromEntries(await Promise.all(sentences.map(async (s, i) => [s.clip!, { ms: 0, textHash: await textHash(s.text), words: words[i] }])));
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
  assert.ok(started >= 0 && started < 0.05, `started ${started}`);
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
  assert.ok(audio[0].currentTime < 0.05, `currentTime ${audio[0].currentTime}`);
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

test('every sentence is heard to its end though the unlock leaves its clip starved', async () => {
  FakeAudio.starves = true;
  try {
    const { n, audio } = await narration(SENTENCES, [2, 3]);
    let t = 0;
    for (let k = 0; k < 80; k++) {
      t = n.sync(SENTENCES, t, 100, true, 1, 60000);
      await settle();
      audio.forEach((a) => a.tick(0.1));
      t += 100;
    }
    assert.deepEqual(audio.map((a) => a.ended), [true, true]);
  } finally {
    FakeAudio.starves = false;
  }
});

// RUGER_STEUART is the stretch of Culp's Hill, Morning from Ruger's sentence to the last one, with
// its clips' real lengths in seconds.
const RUGER_STEUART: Sentence[] = [
  { at: 83400, text: 'Their division commander, Thomas Ruger, wrote.', clip: 'n9.m4a' },
  { at: 92600, text: "Late in the morning, Steuart's brigade charged.", clip: 'n10.m4a' },
  { at: 99800, text: 'It was the last charge.', clip: 'n11.m4a' },
];
const RUGER_STEUART_S = [8.149, 6.187, 9.579];
const END = 112979;

/** Frame is what one frame of play showed: the picture's time and the clips speaking. */
interface Frame {
  /** t is the scene time the stage drew. */
  t: number;
  /** speaking holds the index of each clip playing, with where it is in seconds. */
  speaking: [number, number][];
}

/** frames steps the stage's loop as it plays: time moves by a frame, the narration eases it, and
 * the clips run. It returns each frame and the time it stopped at. */
async function frames(n: Narration, audio: FakeAudio[], from: number, until: number, step: number, playing = true): Promise<{ seen: Frame[]; t: number }> {
  const seen: Frame[] = [];
  let t = from;
  while (playing ? t < until : seen.length < until) {
    if (playing) t = Math.min(END, t + step);
    t = n.sync(RUGER_STEUART, t, playing ? step : 0, playing, 1, END);
    await settle();
    seen.push({ t, speaking: audio.flatMap((a, i): [number, number][] => (a.paused ? [] : [[i, a.currentTime]])) });
    audio.forEach((a) => a.tick(playing ? step / 1000 : 0));
  }
  return { seen, t };
}

test('plain play from the middle of Ruger to the end speaks each sentence whole, in order, as the stage shows it', async () => {
  const { n, audio } = await narration(RUGER_STEUART, RUGER_STEUART_S);
  const { seen } = await frames(n, audio, 88000, 104000, 20);
  for (let k = 1; k < seen.length; k++) assert.ok(seen[k].t >= seen[k - 1].t, `time ran back at frame ${k}`);
  // Steuart's clip and the last one start from their first words, each within a frame of the
  // stage reaching its sentence.
  for (const i of [1, 2]) {
    const k = seen.findIndex((f) => f.speaking.some(([j]) => j === i));
    assert.ok(k >= 0, `clip ${i} never spoke`);
    assert.ok(seen[k].t >= RUGER_STEUART[i].at && seen[k].t < RUGER_STEUART[i].at + 100, `clip ${i} started at ${seen[k].t}`);
    assert.ok(seen[k].speaking.find(([j]) => j === i)![1] < 0.05, `clip ${i} started past its first word`);
  }
  // Never two clips at once.
  assert.ok(seen.every((f) => f.speaking.length <= 1));
});

test('after a jump while paused, play speaks from where the stage is and never trails into the next sentence', async () => {
  const { n, audio } = await narration(RUGER_STEUART, RUGER_STEUART_S);
  // Play into the middle of Ruger, pause, jump to the middle of Steuart's charge, wait, and play.
  const played = await frames(n, audio, 84000, 88000, 20);
  await frames(n, audio, played.t, 5, 0, false);
  await frames(n, audio, 96200, 30, 0, false);
  const { seen } = await frames(n, audio, 96200, 104000, 20);
  const first = seen.find((f) => f.speaking.length)!;
  assert.deepEqual(first.speaking.map(([i]) => i), [1], 'the first clip to speak is Steuart\'s');
  assert.ok(Math.abs(first.speaking[0][1] - (first.t - 92600) / 1000) < 0.1, `Steuart's clip began at ${first.speaking[0][1]} s with the stage at ${first.t}`);
  // Once the stage shows the last sentence, Steuart's clip is done.
  const late = seen.filter((f) => f.t >= RUGER_STEUART[2].at + 100 && f.speaking.some(([i]) => i < 2));
  assert.equal(late.length, 0, `an earlier clip spoke over the last sentence for ${late.length} frames`);
});

test('a jump while playing lets go of the sentence before it', async () => {
  const { n, audio } = await narration(RUGER_STEUART, RUGER_STEUART_S);
  // Ruger is still speaking when the stage jumps to just inside Steuart's charge.
  const played = await frames(n, audio, 84000, 88000, 20);
  assert.ok(!audio[0].paused);
  const { seen } = await frames(n, audio, 93000, 93400, 20);
  assert.ok(played.t < 93000);
  assert.ok(seen.every((f) => !f.speaking.some(([i]) => i === 0)), 'Ruger kept speaking after the jump');
  assert.ok(seen.some((f) => f.speaking.some(([i]) => i === 1)), 'Steuart never spoke after the jump');
});

// STEUART_WORDS are word starts in ms for Steuart's clip. The playhead 3.6 s in falls inside the
// word that starts at 3.42 s.
const STEUART_WORDS = [0, 380, 800, 1250, 1700, 2150, 2600, 3050, 3420, 3900, 4400, 5000, 5600];

test('after a jump, a clip with word times starts at the word under the playhead, and the picture holds until the voice reaches it', async () => {
  const { n, audio } = await narration(RUGER_STEUART, RUGER_STEUART_S, [undefined, STEUART_WORDS]);
  const played = await frames(n, audio, 84000, 88000, 20);
  await frames(n, audio, played.t, 5, 0, false);
  await frames(n, audio, 96200, 30, 0, false);
  const { seen } = await frames(n, audio, 96200, 99000, 20);
  const k = seen.findIndex((f) => f.speaking.length);
  assert.deepEqual(seen[k].speaking.map(([i]) => i), [1]);
  assert.equal(seen[k].speaking[0][1], 3.42, 'the voice opens at the start of the word');
  // The picture holds at the jump while the voice speaks the 0.18 s up to it, then plays on.
  const held = seen.filter((f) => f.t === seen[k].t);
  assert.ok(held.length >= 8 && held.length <= 11, `the picture held ${held.length} frames`);
  for (let j = 1; j < seen.length; j++) assert.ok(seen[j].t >= seen[j - 1].t, `time ran back at frame ${j}`);
  const after = seen[k + held.length];
  const voice = after.speaking.find(([i]) => i === 1)![1];
  assert.ok(Math.abs(RUGER_STEUART[1].at + voice * 1000 - after.t) < 60, `voice ${voice} s, picture ${after.t}`);
});

test('after a jump, a clip without word times starts where the picture is, with no hold', async () => {
  const { n, audio } = await narration(RUGER_STEUART, RUGER_STEUART_S);
  await frames(n, audio, 96200, 30, 0, false);
  const { seen } = await frames(n, audio, 96200, 97000, 20);
  const k = seen.findIndex((f) => f.speaking.length);
  assert.ok(Math.abs(seen[k].speaking[0][1] - (seen[k].t - 92600) / 1000) < 0.001);
  assert.ok(seen[k + 1].t > seen[k].t, 'the picture held');
});

test('a voice that never starts holds the picture no longer than its gap and the slack', async () => {
  FakeAudio.stuck = true;
  try {
    const { n, audio } = await narration(RUGER_STEUART, RUGER_STEUART_S, [undefined, STEUART_WORDS]);
    await frames(n, audio, 96200, 30, 0, false);
    const { seen } = await frames(n, audio, 96200, 97500, 20);
    const held = seen.filter((f) => f.t === seen[0].t).length;
    // 180 ms of gap and 500 ms of slack is 34 frames of 20 ms.
    assert.ok(held <= 35, `the picture held ${held} frames`);
    assert.ok(seen.at(-1)!.t >= 97500);
  } finally {
    FakeAudio.stuck = false;
  }
});
