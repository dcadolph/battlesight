// Narration: one clip a sentence, fetched whole when the chapter opens and played from memory,
// kept in step with scene time. Ported unchanged in behavior from the Gettysburg studies. A clip
// is seeked only when it starts or after a jump of over 1.5 s, an earlier clip still speaking
// holds the next one back, and scene time eases toward the voice by at most a quarter of a
// frame's step. A clip whose text hash does not match the manifest never plays.

import type { ClipInfo, Sentence } from './types';

/** How far a clip may run past its own length, or the picture past it, before it is let go. */
const SLACK_S = 1.5;

/** textHash returns the SHA-256 of a sentence's text in hex, as the audio manifest records it. */
export async function textHash(text: string): Promise<string> {
  const sum = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(sum)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** A clip and whether a play call on it is still settling. */
interface Clip {
  audio: HTMLAudioElement;
  pending: boolean;
  url?: string;
}

/** Narration plays a chapter's clips against scene time. */
export class Narration {
  private clips: (Clip | null)[];
  private unlocked = false;
  soundOn = true;

  /** load returns the narration for these sentences, from the battle's public folder. A clip
   * whose text does not match the manifest is left silent. */
  static async load(sentences: Sentence[], base: string, manifest: Record<string, ClipInfo> | null): Promise<Narration> {
    const ok = await Promise.all(sentences.map(async (s) => !!s.clip && !!manifest?.[s.clip] && manifest[s.clip].textHash === (await textHash(s.text))));
    return new Narration(sentences, base, ok);
  }

  private constructor(sentences: Sentence[], base: string, ok: boolean[]) {
    this.clips = sentences.map((s, i) => {
      if (!ok[i] || !s.clip) return null;
      const audio = new Audio(`${base}/${s.clip}`);
      audio.preload = 'auto';
      const clip: Clip = { audio, pending: false };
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
      // Rewind after the muted play, or the clip starts later past its first word.
      c.audio.play().then(() => { c.audio.pause(); c.audio.currentTime = 0; c.audio.muted = false; }).catch(() => { c.audio.muted = false; });
    }
  }

  /** isUnlocked reports whether sound may play. */
  get isUnlocked(): boolean {
    return this.unlocked;
  }

  /** stop pauses every clip and frees the fetched copies. */
  stop(): void {
    for (const c of this.clips) {
      if (!c) continue;
      c.audio.pause();
      if (c.url) URL.revokeObjectURL(c.url);
    }
  }

  /** sync starts, holds, and seeks clips for scene time t, and returns t eased toward the voice. */
  sync(sentences: Sentence[], t: number, stepMs: number, playing: boolean, rate: number, endMs: number): number {
    let cur = -1;
    sentences.forEach((s, i) => { if (t >= s.at) cur = i; });
    const on = this.soundOn && this.unlocked && playing;
    const off = (i: number) => (t - sentences[i].at) / 1000;
    const dur = (a: HTMLAudioElement) => a.duration || 30;
    const busy = this.clips.findIndex((c, i) => !!c && i < cur && !c.audio.paused && !c.audio.ended && off(i) < dur(c.audio) + SLACK_S);
    this.clips.forEach((c, i) => {
      if (!c) return;
      const a = c.audio;
      const want = on && (busy >= 0 ? i === busy : i === cur && off(i) < dur(a) + SLACK_S);
      if (!want) {
        if (!a.paused) a.pause();
        return;
      }
      if (a.playbackRate !== rate) a.playbackRate = rate;
      const o = off(i);
      if (a.ended || a.paused) {
        if (a.ended && o >= dur(a) - 1) return;
        // A fresh clip that starts a little late starts from its first word and the picture eases
        // back to it. A clip still loading is never moved: moving it cancels its play.
        if (c.pending) return;
        const fresh = a.currentTime === 0 && !a.ended && o < SLACK_S;
        if (!fresh && a.readyState >= 2 && Math.abs(a.currentTime - o) > 0.05) a.currentTime = Math.max(0, Math.min(o, dur(a) - 0.05));
        c.pending = true;
        a.play().catch(() => {}).finally(() => { c.pending = false; });
        return;
      }
      if (i === cur && !c.pending && Math.abs(a.currentTime - o) > SLACK_S) a.currentTime = Math.max(0, o);
    });
    if (!on || cur < 0 || stepMs <= 0) return t;
    const c = this.clips[cur];
    if (!c) return t;
    const a = c.audio, o = off(cur);
    if (o >= dur(a) + SLACK_S || a.ended) return t;
    const heard = busy >= 0 || a.paused || a.currentTime < 0.05 ? 0 : a.currentTime;
    const err = heard - o;
    if (Math.abs(err) > SLACK_S) return t;
    const lim = 0.25 * stepMs;
    return Math.min(endMs, t + Math.max(-lim, Math.min(lim, err * 1000 * 0.08)));
  }
}
