// Narration: one clip a sentence, fetched whole when the chapter opens and played from memory,
// kept in step with scene time. Each sentence's clip starts from its first word the first time
// play reaches it, however late; it is seeked only after the viewer jumps. A jump holds until play
// next speaks, so a jump made while paused still starts the clip where the picture is, and a jump
// lets go of an earlier clip still speaking. Otherwise an earlier clip still speaking holds the
// next one back, and scene time eases toward the voice by at most a quarter of a frame's step, so
// the picture waits for a voice that runs behind instead of the voice skipping words to catch up.
// A clip with word times starts after a jump at the start of the word under the playhead, never
// mid-syllable, and the picture holds while the voice catches up to it. A clip whose text hash
// does not match the manifest never plays.

import { textHash } from '../../../audio/clips.ts';
import type { ClipInfo, Sentence } from './types.ts';

/** How far a clip may run past its own length, or the picture past it, before it is let go. */
const SLACK_S = 1.5;

/** How much play past the voice's gap the picture may hold for a voice started at a word's start,
 * so a clip slow to start never stops the picture for long. */
const HOLD_SLACK_MS = 500;

/** Where a clip's first word is sought, in seconds. The unlock plays every clip muted and stops it
 * at once. In Chrome a rewind to 0 of a clip still at 0 is skipped, and a clip started later from
 * there often runs dry after a tenth of a second and never sounds again. A seek to any other time
 * is always made, and it starts the clip's sound afresh. */
const FIRST_S = 0.001;

/** A clip, whether a play call on it is still settling, whether the unlock's muted play still
 * holds it, whether it has begun speaking since play last reached it, and the start of each of
 * its words in seconds, empty when it has no word times. */
interface Clip {
  audio: HTMLAudioElement;
  pending: boolean;
  priming: boolean;
  begun: boolean;
  words: number[];
  url?: string;
}

/** How far scene time may move in one step past the step itself before the move counts as a jump. */
const JUMP_S = 0.5;

/** Narration plays a chapter's clips against scene time. */
export class Narration {
  private clips: (Clip | null)[];
  private unlocked = false;
  private lastT: number | null = null;
  /** seeking is true from a jump until play next moves on from it, and while it holds, the clip
   * the picture is in starts where the picture is and no earlier clip holds it back. */
  private seeking = true;
  /** hold is the scene time the picture waits at while a voice started at a word's start catches
   * up to it, and how many ms of play it may still wait, or null with no hold. */
  private hold: { t: number; left: number } | null = null;
  soundOn = true;

  /** load returns the narration for these sentences, from the battle's public folder. A clip
   * whose spoken words do not match the manifest is left silent. */
  static async load(sentences: Sentence[], base: string, manifest: Record<string, ClipInfo> | null): Promise<Narration> {
    const ok = await Promise.all(sentences.map(async (s) => !!s.clip && !!manifest?.[s.clip] && manifest[s.clip].textHash === (await textHash(s.say ?? s.text))));
    return new Narration(sentences, base, ok, sentences.map((s) => (s.clip ? manifest?.[s.clip]?.words ?? [] : [])));
  }

  private constructor(sentences: Sentence[], base: string, ok: boolean[], words: number[][]) {
    this.clips = sentences.map((s, i) => {
      if (!ok[i] || !s.clip) return null;
      const audio = new Audio(`${base}/${s.clip}`);
      audio.preload = 'auto';
      const clip: Clip = { audio, pending: false, priming: false, begun: false, words: words[i].map((w) => w / 1000) };
      // Phones fetch a clip only when it plays, so a sentence could wait on the network. Fetch
      // each whole now and play it from memory.
      fetch(`${base}/${s.clip}`)
        .then((r) => (r.ok ? r.blob() : null))
        .then((b) => {
          if (b && audio.paused && !clip.pending && audio.currentTime === 0) {
            clip.url = URL.createObjectURL(b);
            audio.src = clip.url;
            audio.load();
          }
        })
        .catch(() => {});
      return clip;
    });
  }

  /** silent reports whether any clip was left silent for a text mismatch. */
  get silent(): boolean {
    return this.clips.some((c) => c === null);
  }

  /** unlock lets clips play. Browsers allow sound only after a tap, so call it on the first. */
  unlock(): void {
    if (this.unlocked) return;
    this.unlocked = true;
    for (const c of this.clips) {
      if (!c) continue;
      c.audio.muted = true;
      c.priming = true;
      // Rewind after the muted play, or the clip starts later past its first word. A sentence
      // that needs the clip first takes it over, and then the rewind leaves it alone.
      c.audio.play()
        .then(() => { if (c.priming) { c.audio.pause(); c.audio.currentTime = 0; } })
        .catch(() => {})
        .finally(() => { if (c.priming) { c.audio.muted = false; c.priming = false; } });
    }
  }

  /** isUnlocked reports whether sound may play. */
  get isUnlocked(): boolean {
    return this.unlocked;
  }

  /** stop pauses every clip and frees the fetched copies. */
  stop(): void {
    this.lastT = null;
    for (const c of this.clips) {
      if (!c) continue;
      c.begun = false;
      c.audio.pause();
      if (c.url) URL.revokeObjectURL(c.url);
    }
  }

  /** sync starts, holds, and seeks clips for scene time t, and returns t eased toward the voice. */
  sync(sentences: Sentence[], t: number, stepMs: number, playing: boolean, rate: number, endMs: number): number {
    let cur = -1;
    sentences.forEach((s, i) => { if (t >= s.at) cur = i; });
    // A jump (a scrub, a chapter change, a replay) lets clips be seeked and begin again.
    const jumped = this.lastT === null || Math.abs(t - this.lastT) > stepMs + JUMP_S * 1000;
    this.lastT = t;
    if (jumped) {
      this.clips.forEach((c) => { if (c) c.begun = false; });
      this.seeking = true;
      this.hold = null;
    }
    const seek = this.seeking;
    const on = this.soundOn && this.unlocked && playing;
    const off = (i: number) => (t - sentences[i].at) / 1000;
    const dur = (a: HTMLAudioElement) => a.duration || 30;
    // from returns where clip i starts for the picture now: the start of the word under the
    // playhead when the clip has word times, and there the picture holds until the voice reaches
    // it, or the playhead itself. A playhead past the clip's end starts its last word, with no hold.
    const from = (c: Clip, i: number): number => {
      const at = Math.min(off(i), dur(c.audio) - 0.05);
      let w = at;
      if (c.words.length) {
        w = 0;
        for (const s of c.words) if (s <= at) w = s;
      }
      if (w < at && at === off(i)) this.hold = { t, left: (at - w) * 1000 + HOLD_SLACK_MS };
      return w;
    };
    const busy = seek ? -1 : this.clips.findIndex((c, i) => !!c && i < cur && !c.audio.paused && !c.audio.ended && off(i) < dur(c.audio) + SLACK_S);
    this.clips.forEach((c, i) => {
      if (!c) return;
      const a = c.audio;
      const want = on && (busy >= 0 ? i === busy : i === cur && off(i) < dur(a) + SLACK_S);
      if (!want) {
        if (!a.paused) a.pause();
        // A sentence not reached yet begins from its first word when play reaches it.
        if (i > cur) c.begun = false;
        return;
      }
      if (a.playbackRate !== rate) a.playbackRate = rate;
      const o = off(i);
      if (c.priming) {
        // The unlock's muted play has not settled. Take the clip over rather than wait on it or
        // let it run on muted: stop it, unmute it, and start the sentence below.
        c.priming = false;
        if (!a.paused) a.pause();
        c.begun = false;
      }
      // A clip the sentence wants is never left muted.
      if (a.muted) a.muted = false;
      if (a.ended || a.paused) {
        if (a.ended && o >= dur(a) - 1) return;
        // A fresh clip that starts a little late starts from its first word and the picture eases
        // back to it. A clip still loading is never moved: moving it cancels its play.
        if (c.pending) return;
        if (!c.begun) {
          // Play reached this sentence: speak it whole, from its first word. After a jump into
          // the middle of a sentence, start where the picture is instead.
          const into = seek && o > SLACK_S ? from(c, i) : 0;
          if (a.readyState >= 1) a.currentTime = Math.max(FIRST_S, into);
          c.begun = true;
        } else if (seek && a.readyState >= 2 && Math.abs(a.currentTime - o) > 0.05) {
          a.currentTime = Math.max(0, from(c, i));
        }
        c.pending = true;
        a.play().catch(() => {}).finally(() => { c.pending = false; });
        return;
      }
      // A speaking clip moves only after a jump, never to catch up, which would skip words.
      if (seek && i === cur && !c.pending && Math.abs(a.currentTime - o) > SLACK_S) a.currentTime = Math.max(0, from(c, i));
    });
    // The jump is spent once play moves on from it: with no voice to start, or with the clip the
    // picture is in started.
    const here = cur >= 0 ? this.clips[cur] : null;
    if (playing && stepMs > 0 && (!on || !here || here.begun)) this.seeking = false;
    if (!on) this.hold = null;
    if (!on || cur < 0 || stepMs <= 0) return t;
    const c = this.clips[cur];
    if (!c) return t;
    const a = c.audio, o = off(cur);
    const heard = busy >= 0 || a.paused || a.currentTime < 0.05 ? 0 : a.currentTime;
    // The picture holds where it was while the voice, started at a word's start, catches up.
    if (this.hold) {
      this.hold.left -= stepMs;
      if (sentences[cur].at + heard * 1000 < this.hold.t && this.hold.left > 0) return this.hold.t;
      this.hold = null;
    }
    if (o >= dur(a) + SLACK_S || a.ended) return t;
    const err = heard - o;
    // A voice ahead by more than the slack is let go; a voice behind is always waited for.
    if (err > SLACK_S) return t;
    const lim = 0.25 * stepMs;
    return Math.min(endMs, t + Math.max(-lim, Math.min(lim, err * 1000 * 0.08)));
  }
}
