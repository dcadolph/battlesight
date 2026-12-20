// The stage loop's seek path: a jump to a scene time, and a stop the gate set for a stretch of
// play. Pure, so the stage and its tests share it.

/** Seekable is the part of the stage's loop a jump moves. */
export interface Seekable {
  /** t is the scene time in ms. */
  t: number;
  /** follow is true while the camera follows the chapter's views. */
  follow: boolean;
  /** stopAt pauses play when scene time reaches it, or is null with no stop set. */
  stopAt: number | null;
}

/** seek moves the loop to scene time t, and the camera follows again. A stop set for the play
 * before the jump is dropped, so the next frame never pulls time back to it. */
export function seek(L: Seekable, t: number): void {
  L.t = t;
  L.follow = true;
  L.stopAt = null;
}

/** reachStop holds scene time at a stop it has reached, clears the stop, and reports whether it
 * did, so the stage can pause. */
export function reachStop(L: Seekable): boolean {
  if (L.stopAt === null || L.t < L.stopAt) return false;
  L.t = L.stopAt;
  L.stopAt = null;
  return true;
}
