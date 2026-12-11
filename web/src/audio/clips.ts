// clips: the replay narrator's pre-rendered voice, one clip a phase. A battle's clips sit in
// one folder under NARRATION_AUDIO_BASE beside a manifest that records each clip's length,
// the SHA-256 of the narration it speaks, and where each sentence starts and ends. A clip
// plays only when its hash matches the phase's narration as the page has it, so a phase whose
// text changed after the clip was rendered falls back to the browser's voice and wrong audio
// never plays. One audio element serves every phase, so the tap that unlocks it once unlocks
// every clip after it.

import { NARRATION_TAIL_MS, sentenceAt, splitSentences } from './pacing.ts';

// NARRATION_AUDIO_BASE is where the clip folders are served from: the public Tigris bucket on
// the site's Fly account. Its CORS rule admits the site's own origins and local dev only.
export const NARRATION_AUDIO_BASE = 'https://battlesight-audio.fly.storage.tigris.dev/audio/';

// MANIFEST_WAIT_MS is how long the manifest fetch may take before the battle counts as having
// no clips.
const MANIFEST_WAIT_MS = 4000;

// Span is one sentence's place in a clip, [startMs, endMs].
export type Span = [number, number];

// ManifestClip is one phase's entry in a battle's clip manifest.
export interface ManifestClip {
  // file is the clip's file name inside the battle's folder.
  file: string;
  // ms is the clip's length.
  ms: number;
  // textHash is the SHA-256 of the narration the clip speaks, in hex.
  textHash: string;
  // spans are the sentences' places in the clip, in splitSentences order, or empty when the
  // split did not match the rendered speech.
  spans: Span[];
}

// ClipManifest is a battle's parsed clip manifest, by phase index.
export type ClipManifest = Map<number, ManifestClip>;

// PhaseClip is a clip cleared to play for one phase.
export interface PhaseClip {
  // url is where the clip is fetched from.
  url: string;
  // ms is the clip's length.
  ms: number;
  // spans are the sentences' places in the clip, or empty to pace captions by the estimate.
  spans: Span[];
}

// SAFE_FILE is a plain file name with no folder part.
const SAFE_FILE = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

// HEX_HASH is a SHA-256 in lowercase hex.
const HEX_HASH = /^[0-9a-f]{64}$/;

// textHash returns the SHA-256 of a text in hex, as the audio manifests record it.
export async function textHash(text: string): Promise<string> {
  const sum = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(sum)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// parseSpans returns a clip's sentence spans, or null when any span is malformed or out of
// order or runs past the clip.
function parseSpans(raw: unknown, ms: number): Span[] | null {
  if (!Array.isArray(raw)) return null;
  const out: Span[] = [];
  let last = 0;
  for (const s of raw) {
    if (!Array.isArray(s) || s.length !== 2) return null;
    const [a, b] = s as unknown[];
    if (typeof a !== 'number' || typeof b !== 'number' || !Number.isFinite(a) || !Number.isFinite(b)) return null;
    if (a < last || b < a || b > ms) return null;
    out.push([a, b]);
    last = a;
  }
  return out;
}

// parseClipManifest validates a fetched manifest and returns its phases. Entries that are
// malformed are dropped, so their phases fall back to the browser's voice. It returns null
// when the manifest itself is not one.
export function parseClipManifest(raw: unknown): ClipManifest | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const phases = (raw as { phases?: unknown }).phases;
  if (typeof phases !== 'object' || phases === null || Array.isArray(phases)) return null;
  const out: ClipManifest = new Map();
  for (const [key, v] of Object.entries(phases)) {
    if (!/^\d+$/.test(key) || typeof v !== 'object' || v === null) continue;
    const e = v as Record<string, unknown>;
    const { file, ms, textHash: hash } = e;
    if (typeof file !== 'string' || !SAFE_FILE.test(file)) continue;
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) continue;
    if (typeof hash !== 'string' || !HEX_HASH.test(hash)) continue;
    const spans = parseSpans(e.sentences ?? [], ms);
    if (!spans) continue;
    out.set(Number(key), { file, ms, textHash: hash, spans });
  }
  return out;
}

// verifyClips returns, for each phase's narration, the clip cleared to play for it, or null.
// A clip is cleared only when the SHA-256 of the phase's narration matches the manifest's
// hash. Spans whose count differs from the narration's sentences are dropped, so captions
// then pace by the estimate within the clip.
export async function verifyClips(manifest: ClipManifest, folder: string, texts: (string | undefined)[]): Promise<(PhaseClip | null)[]> {
  return Promise.all(texts.map(async (text, i) => {
    const m = manifest.get(i);
    if (!m || !text) return null;
    if ((await textHash(text)) !== m.textHash) return null;
    const spans = m.spans.length === splitSentences(text).length ? m.spans : [];
    return { url: `${folder}${m.file}`, ms: m.ms, spans };
  }));
}

// clipFolder returns the folder a battle's clips are served from.
export function clipFolder(battleId: string, base: string = NARRATION_AUDIO_BASE): string {
  const root = base.endsWith('/') ? base : `${base}/`;
  return `${root}${encodeURIComponent(battleId)}/`;
}

// loadPhaseClips fetches a battle's clip manifest and returns the clip cleared for each
// phase. A missing, slow, or malformed manifest means no clips.
export async function loadPhaseClips(battleId: string, texts: (string | undefined)[], base: string = NARRATION_AUDIO_BASE): Promise<(PhaseClip | null)[]> {
  const none = texts.map(() => null);
  const folder = clipFolder(battleId, base);
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), MANIFEST_WAIT_MS);
  try {
    const r = await fetch(`${folder}manifest.json`, { signal: abort.signal });
    if (!r.ok) return none;
    const manifest = parseClipManifest(await r.json());
    return manifest ? await verifyClips(manifest, folder, texts) : none;
  } catch {
    return none;
  } finally {
    clearTimeout(timer);
  }
}

// clipSentenceAt returns which sentence a clip speaks at atMs: the last sentence whose span
// has started, so a gap between sentences keeps the one just spoken. Without spans the
// sentences pace by the spoken estimate stretched over the clip.
export function clipSentenceAt(clip: Pick<PhaseClip, 'ms' | 'spans'>, sentences: string[], atMs: number): number {
  if (clip.spans.length === 0) return sentenceAt(sentences, atMs, clip.ms + NARRATION_TAIL_MS);
  let idx = 0;
  for (let i = 0; i < clip.spans.length; i++) {
    if (atMs >= clip.spans[i][0]) idx = i;
    else break;
  }
  return idx;
}

// ClipEvents are the callbacks of one played clip.
export interface ClipEvents {
  // onSentence fires when the clip reaches a new sentence, with its index.
  onSentence?: (index: number) => void;
  // onDone fires when the clip ends.
  onDone?: () => void;
  // onRefused fires when the browser refuses to play before the page has had a click.
  onRefused?: () => void;
  // onFailed fires when the clip cannot load or play, with the time it had reached in ms.
  onFailed?: (atMs: number) => void;
}

let player: HTMLAudioElement | null = null;
// clipGeneration numbers each played clip. Events from an earlier one are ignored.
let clipGeneration = 0;
// unlocked is true once a tap has let the player sound.
let unlocked = false;
// watch is the frame loop that follows the playing clip's sentences.
let watch = 0;

// audioElement returns the one audio element every clip plays through.
function audioElement(): HTMLAudioElement {
  if (!player) {
    player = new Audio();
    player.preload = 'auto';
  }
  return player;
}

// clipsSupported reports whether the browser can play clips.
export function clipsSupported(): boolean {
  return typeof Audio !== 'undefined';
}

// unlockClips lets the player sound later. Some browsers let an audio element play only
// after a play call made inside a tap, so call it from the first one. It plays the clip
// given, muted, and stops it at once, unless a real play started meanwhile.
export function unlockClips(url: string | undefined): void {
  if (unlocked || !clipsSupported() || !url) return;
  unlocked = true;
  const a = audioElement();
  if (a.src) return;
  const gen = clipGeneration;
  a.src = url;
  a.muted = true;
  a.play()
    .then(() => {
      if (gen !== clipGeneration) return;
      a.pause();
      a.currentTime = 0;
    })
    .catch(() => {})
    .finally(() => {
      if (gen === clipGeneration) a.muted = false;
    });
}

// playClip plays a clip from fromMs at the rate given, after stopping any clip before it,
// and reports each sentence it reaches through sentenceOf.
export function playClip(url: string, fromMs: number, rate: number, sentenceOf: (atMs: number) => number, events: ClipEvents): void {
  stopClip();
  if (!clipsSupported()) {
    events.onFailed?.(fromMs);
    return;
  }
  const gen = clipGeneration;
  const a = audioElement();
  const live = () => gen === clipGeneration;
  let shown = -1;
  const follow = () => {
    if (!live()) return;
    const i = sentenceOf(a.currentTime * 1000);
    if (i !== shown) {
      shown = i;
      events.onSentence?.(i);
    }
    watch = requestAnimationFrame(follow);
  };
  a.onended = () => {
    if (!live()) return;
    cancelAnimationFrame(watch);
    events.onDone?.();
  };
  a.onerror = () => {
    if (!live()) return;
    const at = a.currentTime * 1000;
    stopClip();
    events.onFailed?.(at);
  };
  a.muted = false;
  if (a.src !== new URL(url, document.baseURI).href) a.src = url;
  a.defaultPlaybackRate = rate;
  a.playbackRate = rate;
  a.currentTime = fromMs / 1000;
  const p = a.play();
  // A clip told to start is reported on its first sentence at once, before it sounds.
  if (live()) {
    shown = sentenceOf(fromMs);
    events.onSentence?.(shown);
  }
  watch = requestAnimationFrame(follow);
  p.catch((e: unknown) => {
    if (!live()) return;
    const at = a.currentTime * 1000;
    stopClip();
    if (e instanceof DOMException && e.name === 'NotAllowedError') events.onRefused?.();
    else if (!(e instanceof DOMException && e.name === 'AbortError')) events.onFailed?.(at);
  });
}

// setClipRate changes the playing clip's rate in place.
export function setClipRate(rate: number): void {
  if (!player) return;
  player.defaultPlaybackRate = rate;
  player.playbackRate = rate;
}

// stopClip stops the playing clip and returns the time it had reached, in ms.
export function stopClip(): number {
  clipGeneration++;
  if (typeof cancelAnimationFrame !== 'undefined') cancelAnimationFrame(watch);
  if (!player) return 0;
  const at = player.currentTime * 1000;
  player.onended = null;
  player.onerror = null;
  if (!player.paused) player.pause();
  return at;
}
