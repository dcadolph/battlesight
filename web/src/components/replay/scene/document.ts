// The text a chapter quotes from, offered whole: when its link and button show, and whether its
// reading may play. Pure, so the stage and the tests share it. The Go checker's S21 holds the
// same: a clean https link, a window that runs forward, and a reading that speaks the text.

import type { ClipInfo, SceneDocument } from './types.ts';

/** docShown reports whether a document's link and button show at t. The end card shows them
 * again on its own. */
export function docShown(doc: SceneDocument | undefined, t: number): boolean {
  return !!doc && t >= doc.from && t < doc.until;
}

/** docLink returns the document's link when it is a clean https address, else null, so a bad
 * link is never offered. */
export function docLink(doc: SceneDocument | undefined): string | null {
  if (!doc) return null;
  try {
    const u = new URL(doc.url);
    return u.protocol === 'https:' && !/\s/.test(doc.url) ? doc.url : null;
  } catch {
    return null;
  }
}

/** docHearable reports whether a document's reading may play: its clip is in the manifest and
 * the manifest recorded the same text, given as its hash. */
export function docHearable(doc: SceneDocument | undefined, manifest: Record<string, ClipInfo> | null, hash: string | null): boolean {
  if (!doc || !manifest || !hash) return false;
  const info = manifest[doc.clip];
  return !!info && info.textHash === hash;
}
