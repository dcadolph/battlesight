// The markers that tell the viewer which day it is: the chip's clock, the rail's act labels, and
// the lines of a chapter's title card. Pure, so the stage, the overlay, and the checks share them.

import type { Chapter, Scene } from './types';

/** actOf returns the act a chapter is grouped under on the rail: its act, or its day when the
 * scene names no acts. */
export function actOf(ch: Pick<Chapter, 'act' | 'day'>): string {
  return ch.act || ch.day;
}

/** chipText returns the chip's words at scene time t: the latest clock label at or before t, or
 * the chapter's day before the first label and when it has none. */
export function chipText(ch: Pick<Chapter, 'clock' | 'day'>, t: number): string {
  let text = ch.day;
  for (const c of ch.clock ?? []) {
    if (c.at > t) break;
    text = c.text;
  }
  return text;
}

/** dayCard returns the day card of the act chapter i opens, or null when the chapter before it is
 * in the same act or the act has no card. The scene's first chapter opens its act. */
export function dayCard(scene: Pick<Scene, 'acts' | 'chapters'>, i: number): string | null {
  const ch = scene.chapters[i];
  if (!ch?.act) return null;
  if (i > 0 && scene.chapters[i - 1]?.act === ch.act) return null;
  return scene.acts?.find((a) => a.name === ch.act)?.card || null;
}

/** TitleLines holds the lines a chapter's title card draws around its title. */
export interface TitleLines {
  /** top is the whole battle's name and dates, on the scene's opening card only. */
  top: string | null;
  /** day is the day card, above the title, when the chapter opens an act. */
  day: string | null;
  /** kicker is the line under the title, left off when the day card says the date. */
  kicker: string | null;
}

/** titleLines returns the lines chapter i's title card draws. The opening card carries the span,
 * after the battle's name when one is known. */
export function titleLines(scene: Pick<Scene, 'acts' | 'chapters' | 'span'>, i: number, name?: string): TitleLines {
  const ch = scene.chapters[i];
  const span = scene.span?.trim();
  const top = i === 0 && span ? (name ? `${name} · ${span}` : span) : null;
  const day = dayCard(scene, i);
  return { top, day, kicker: day ? null : ch?.kicker || null };
}

/** RailGroup is one act's span on the rail, as railLayout gives it. */
export interface RailGroup {
  day: string;
  x0: number;
  x1: number;
}

/** RailSpan is one chapter's span on the rail, as railLayout gives it. */
export interface RailSpan {
  i: number;
  day: string;
  x0: number;
  x1: number;
}

/** RailLabels says which rail labels to draw and where, in px from the rail's left edge. */
export interface RailLabels {
  /** acts holds each act's label that fits inside its group, drawn at the group's left. */
  acts: { text: string; x: number }[];
  /** titles holds each chapter title that fits inside its own span, clear of its act's label, and
   * the playing chapter's title. w is the width the playing title is cut to with an ellipsis, when
   * a landmark's label stops it short. */
  titles: { i: number; x: number; w?: number }[];
}

/** RAIL_LABEL_GAP is the room between an act's label and the title after it, in px. */
export const RAIL_LABEL_GAP = 6;

/** RAIL_OVERRUN is how far past the rail's end a title pushed right by a day's label may run, in px.
 * It stays inside the clear room between the rail and the camera buttons. */
export const RAIL_OVERRUN = 10;

/** FRAME_ACTS are the acts that frame a battle rather than mark one of its days. Their labels give
 * way to the playing chapter's title as a chapter's title does. */
const FRAME_ACTS = new Set(['Before', 'After']);

/** railLabels lays out the rail's labels. An act's label sits over its whole group, so it shows
 * whenever the group is wide enough even when no chapter title fits. A title shows only inside its
 * own chapter's span, after its act's label. The playing chapter's title always shows, after its
 * act's label, running past its own span when it needs the room and kept inside the rail's width.
 * The labels of the days are landmarks for seeking: the title stops short of one after
 * it with an ellipsis, starts after one before it, and only its own act's label gives way to it. Every other label in its way gives way. actW and
 * titleW measure a label's width in px, and playing is the playing chapter's index, -1 for none. */
export function railLabels(groups: RailGroup[], segs: RailSpan[], actW: (text: string) => number, titleW: (i: number) => number, playing = -1, width = Infinity): RailLabels {
  const out: RailLabels = { acts: [], titles: [] };
  const clear = new Map<string, number>();
  const acts: { text: string; x: number; x1: number }[] = [];
  for (const g of groups) {
    const w = actW(g.day);
    if (g.day && w <= g.x1 - g.x0) {
      acts.push({ text: g.day, x: g.x0, x1: g.x0 + w });
      clear.set(g.day, g.x0 + w + RAIL_LABEL_GAP);
    }
  }
  // The playing title's place and the room it takes, so every other label keeps clear of it.
  const ps = segs.find((s) => s.i === playing);
  let own: [number, number] | null = null, cut: number | undefined;
  const landmark = (a: { text: string }) => !!ps && a.text !== ps.day && !FRAME_ACTS.has(a.text);
  if (ps) {
    let w = titleW(ps.i);
    let x = Math.max(0, Math.min(Math.max(ps.x0, clear.get(ps.day) ?? ps.x0), width - w));
    // Held back from the rail's end, the title may meet the label of a day before it.
    const before = acts.filter((a) => landmark(a) && a.x <= x && a.x1 + RAIL_LABEL_GAP > x).pop();
    if (before) {
      x = before.x1 + RAIL_LABEL_GAP;
      if (x + w > width + RAIL_OVERRUN) w = cut = Math.max(0, width + RAIL_OVERRUN - x);
    }
    const stop = acts.find((a) => landmark(a) && a.x > x && a.x < x + w + RAIL_LABEL_GAP);
    if (stop) w = cut = Math.max(0, stop.x - RAIL_LABEL_GAP - x);
    own = [x - RAIL_LABEL_GAP, x + w + RAIL_LABEL_GAP];
  }
  const free = (x0: number, x1: number) => !own || x1 <= own[0] || x0 >= own[1];
  for (const a of acts) if (landmark(a) || free(a.x, a.x1)) out.acts.push({ text: a.text, x: a.x });
  for (const s of segs) {
    const x = Math.max(s.x0, clear.get(s.day) ?? s.x0);
    if (s === ps && own) out.titles.push(cut === undefined ? { i: s.i, x: own[0] + RAIL_LABEL_GAP } : { i: s.i, x: own[0] + RAIL_LABEL_GAP, w: cut });
    else if (x + titleW(s.i) <= s.x1 && free(x, x + titleW(s.i))) out.titles.push({ i: s.i, x });
  }
  return out;
}

/** nextLabel splits the end card's next button's words into a lead that may wrap and a tail that
 * keeps the date joined to the title's last word, so the date never wraps alone. */
export function nextLabel(title: string, day: string): { lead: string; tail: string } {
  const t = title.trim(), cut = t.lastIndexOf(' ');
  return { lead: `Next: ${t.slice(0, cut + 1)}`, tail: `${t.slice(cut + 1)} · ${day}` };
}
