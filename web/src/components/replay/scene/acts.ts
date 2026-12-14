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
  /** titles holds each chapter title that fits inside its own span, clear of its act's label. */
  titles: { i: number; x: number }[];
}

/** RAIL_LABEL_GAP is the room between an act's label and the title after it, in px. */
export const RAIL_LABEL_GAP = 6;

/** railLabels lays out the rail's labels. An act's label sits over its whole group, so it shows
 * whenever the group is wide enough even when no chapter title fits. A title shows only inside its
 * own chapter's span, after its act's label. actW and titleW measure a label's width in px. */
export function railLabels(groups: RailGroup[], segs: RailSpan[], actW: (text: string) => number, titleW: (i: number) => number): RailLabels {
  const out: RailLabels = { acts: [], titles: [] };
  const clear = new Map<string, number>();
  for (const g of groups) {
    const w = actW(g.day);
    if (g.day && w <= g.x1 - g.x0) {
      out.acts.push({ text: g.day, x: g.x0 });
      clear.set(g.day, g.x0 + w + RAIL_LABEL_GAP);
    }
  }
  for (const s of segs) {
    const x = Math.max(s.x0, clear.get(s.day) ?? s.x0);
    if (x + titleW(s.i) <= s.x1) out.titles.push({ i: s.i, x });
  }
  return out;
}
