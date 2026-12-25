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
   * the playing chapter's title when there is room for it. w is the width the playing title is cut
   * to with an ellipsis, when it does not fit whole. */
  titles: { i: number; x: number; w?: number }[];
}

/** RAIL_LABEL_GAP is the room between an act's label and the title after it, in px. */
export const RAIL_LABEL_GAP = 6;

/** RAIL_OVERRUN is how far past the rail's end a title pushed right by a day's label may run, in px.
 * It stays inside the clear room between the rail and the camera buttons. */
export const RAIL_OVERRUN = 10;

/** FRAME_ACTS are the acts that frame a battle rather than mark one of its days. Their labels give
 * way to the playing chapter's title, whichever act the chapter is in. */
const FRAME_ACTS = new Set(['Before', 'After']);

/** shownWidth is how much of a title's text, in px, shows when it is cut to room px: its longest start
 * that fits with the ellipsis after it, as the browser cuts it. measure gives a text's width in px. */
export function shownWidth(title: string, room: number, measure: (text: string) => number): number {
  let n = title.length;
  while (n > 0 && measure(`${title.slice(0, n)}\u2026`) > room) n--;
  return n > 0 ? measure(title.slice(0, n)) : 0;
}

/** playingTitle places the playing chapter's title, w px wide, between the act labels that keep their
 * place, which it never touches. base is its own spot, after its act's label. It stays there when it
 * fits, and otherwise moves the least that lets it show whole. With no whole place it is cut with an
 * ellipsis, and when less than half would show it is left off, as null. lo is the first px free after
 * the kept label before it, and next is where the kept label after it starts, undefined when the
 * rail's end comes first. shown gives how much of the title's text, in px, a cut to some room
 * leaves. */
function playingTitle(base: number, w: number, lo: number, next: number | undefined, width: number, shown: (room: number) => number): { x: number; w?: number } | null {
  const end = next === undefined ? width + RAIL_OVERRUN : next - RAIL_LABEL_GAP;
  const x = Math.max(lo, Math.min(base, (next === undefined ? width : end) - w));
  if (x + w <= end) return { x };
  const room = end - lo;
  return shown(room) >= w / 2 ? { x: lo, w: room } : null;
}

/** railLabels lays out the rail's labels. An act's label sits over its whole group, so it shows
 * whenever the group is wide enough even when no chapter title fits. A title shows only inside its
 * own chapter's span, after its act's label. The playing chapter's title may leave its span, as
 * playingTitle places it. Its own act's label, the labels of Before and After, and the other titles
 * give way to it. The other days' labels never do. When every chapter is on one day, that day's label
 * tells none apart, and it is left off where it would keep a chapter's name from showing. actW and
 * titleW measure a label's width in px, shownW measures the text a title keeps when cut to some room,
 * and playing is the playing chapter's index, -1 for none. */
export function railLabels(groups: RailGroup[], segs: RailSpan[], actW: (text: string) => number, titleW: (i: number) => number, shownW: (i: number, room: number) => number, playing = -1, width = Infinity): RailLabels {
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
  const spot = (s: RailSpan) => Math.max(s.x0, clear.get(s.day) ?? s.x0);
  // Where a title must end to stay in its span and clear of the next chapter's title.
  const end = (s: RailSpan, k: number) => Math.min(s.x1, (segs[k + 1]?.x0 ?? Infinity) - RAIL_LABEL_GAP);
  const crowded = (s: RailSpan, k: number) => s.x0 + titleW(s.i) <= end(s, k) && spot(s) + titleW(s.i) > end(s, k);
  if (groups.length === 1 && segs.some(crowded)) {
    acts.length = 0;
    clear.clear();
  }
  // The playing title's place and the room it takes, so every other label keeps clear of it.
  const ps = segs.find((s) => s.i === playing);
  const keeps = (a: { text: string }) => a.text !== ps?.day && !FRAME_ACTS.has(a.text);
  let own: [number, number] | null = null;
  if (ps) {
    const before = acts.filter((a) => keeps(a) && a.x <= ps.x0).pop(), after = acts.find((a) => keeps(a) && a.x > ps.x0);
    const w = titleW(ps.i);
    const at = playingTitle(spot(ps), w, before ? before.x1 + RAIL_LABEL_GAP : 0, after?.x, width, (room) => shownW(ps.i, room));
    if (at) {
      own = [at.x - RAIL_LABEL_GAP, at.x + (at.w ?? w) + RAIL_LABEL_GAP];
      out.titles.push({ i: ps.i, ...at });
    }
  }
  const free = (x0: number, x1: number) => !own || x1 <= own[0] || x0 >= own[1];
  for (const a of acts) if (keeps(a) || free(a.x, a.x1)) out.acts.push({ text: a.text, x: a.x });
  for (const s of segs) {
    const x = spot(s), x1 = x + titleW(s.i);
    if (s !== ps && x1 <= s.x1 && free(x, x1)) out.titles.push({ i: s.i, x });
  }
  out.titles.sort((a, b) => a.i - b.i);
  return out;
}

/** nextLabel splits the end card's next button's words into a lead that may wrap and a tail that
 * keeps the date joined to the title's last word, so the date never wraps alone. */
export function nextLabel(title: string, day: string): { lead: string; tail: string } {
  const t = title.trim(), cut = t.lastIndexOf(' ');
  return { lead: `Next: ${t.slice(0, cut + 1)}`, tail: `${t.slice(cut + 1)} · ${day}` };
}
