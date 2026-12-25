// The people a chapter names, for the people panel. Pure, so the stage and its tests share it.

import type { PieceAt } from './engine';
import type { Chapter, Mark } from './types';

/** Named is a person a chapter names, with the time they are first named. */
export interface Named {
  /** name is the person's name as the panel lists it. */
  name: string;
  /** link is the person's biography. */
  link: string;
  /** t is the chapter time the person is first named. */
  t: number;
}

/** namedPeople returns everyone a chapter names, by a mark about them or by a ref in a sentence,
 * once each, in the order they are first named. A sentence that names a person, by a ref to them
 * or to a mark about them, names them when it starts, even when the mark comes later, so the
 * panel lists everyone the narration speaks. */
export function namedPeople(ch: Pick<Chapter, 'marks' | 'sentences'>): Named[] {
  const first = new Map<string, Named>();
  const add = (name: string, link: string, t: number) => {
    const n = first.get(name);
    if (!n || t < n.t) first.set(name, { name, link, t });
  };
  const marks = new Map((ch.marks ?? []).map((m) => [m.id, m]));
  for (const m of ch.marks ?? []) if (m.person) add(m.person.name, m.person.link, m.t);
  for (const s of ch.sentences) {
    for (const r of s.refs ?? []) {
      const p = r.person ?? (r.mark ? marks.get(r.mark)?.person : undefined);
      if (p) add(p.name, p.link, s.at);
    }
  }
  return [...first.values()].sort((a, b) => a.t - b.t);
}

/** spokenAt returns the names of the people the sentence playing at t names by its refs, once
 * each, in the order the sentence last speaks them, so the newest name comes last, or none before
 * the first sentence. */
export function spokenAt(ch: Pick<Chapter, 'marks' | 'sentences'>, t: number): string[] {
  let s: Chapter['sentences'][number] | undefined;
  for (const x of ch.sentences) if (t >= x.at) s = x;
  if (!s) return [];
  const marks = new Map((ch.marks ?? []).map((m) => [m.id, m]));
  const last = new Map<string, number>();
  for (const r of s.refs ?? []) {
    const p = r.person ?? (r.mark ? marks.get(r.mark)?.person : undefined);
    if (p) last.set(p.name, Math.max(last.get(p.name) ?? -1, s.text.indexOf(r.text)));
  }
  return [...last].sort((a, b) => a[1] - b[1]).map(([name]) => name);
}

/** PERSON_ROOM_PX is how far inside the frame a person's spot must stand for their name to show. */
export const PERSON_ROOM_PX = 28;

/** personInView reports whether a person's spot on screen stands in a frame w by h, clear of its
 * edges and under none of the panels laid over it, so no name stands at the edge for a person
 * nobody can see. */
export function personInView([x, y]: [number, number], w: number, h: number, panels: [number, number, number, number][]): boolean {
  const r = PERSON_ROOM_PX;
  if (x < r || y < r || x > w - r || y > h - r) return false;
  return !panels.some((b) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]);
}

/** Rows are the top and bottom of each row the playing sentence names, in the list's scroll space,
 * in the order the sentence speaks them, so the last is the newest name. */
export type Rows = [number, number][];

/** scrollToShow returns the scroll that shows rows in a panel height tall now scrolled to scroll.
 * It moves as little as it can. When the rows do not all fit, it shows the newest name, the one
 * the sentence spoke last, with as many of the other rows beside it as fit. */
export function scrollToShow(scroll: number, height: number, rows: Rows): number {
  if (!rows.length) return scroll;
  const top = Math.min(...rows.map((r) => r[0])), bottom = Math.max(...rows.map((r) => r[1]));
  if (bottom - top <= height) return fit(scroll, height, top, bottom);
  const [newTop, newBottom] = rows[rows.length - 1];
  if (newBottom >= bottom) return newBottom - height;
  if (newTop <= top) return newTop;
  return fit(scroll, height, newTop, newBottom);
}

/** fit returns the scroll nearest scroll that shows top to bottom in a panel height tall. */
function fit(scroll: number, height: number, top: number, bottom: number): number {
  if (top < scroll) return top;
  if (bottom > scroll + height) return bottom - height;
  return scroll;
}

/** NamePart is the piece of a name on one caption line: the line, and where the piece starts and
 * ends in it. */
export interface NamePart {
  line: number;
  from: number;
  to: number;
}

/** nameParts finds a name in a caption broken into lines at its spaces, one part for each line the
 * name runs over, so a name that breaks across two lines keeps its link on both. */
export function nameParts(lines: string[], name: string): NamePart[] {
  const at = lines.join(' ').indexOf(name), parts: NamePart[] = [];
  if (at < 0) return parts;
  let start = 0;
  lines.forEach((l, line) => {
    const from = Math.max(0, at - start), to = Math.min(l.length, at + name.length - start);
    if (from < to) parts.push({ line, from, to });
    start += l.length + 1;
  });
  return parts;
}

/** markStands returns how strongly a mark's symbol shows at t. A symbol stands to the chapter's end, but
 * one with windows and no label goes out over the last 400 ms of its last window. */
export function markStands(m: Pick<Mark, 'label' | 'labels'>, t: number): number {
  if (m.label || !m.labels?.length) return 1;
  const last = Math.max(...m.labels.map((w) => w[1]));
  return Math.min(1, Math.max(0, (last - t) / 400));
}

/** badgeAt returns the point a person's badge is drawn at. A commander's post that rides a piece is
 * the badge itself, over the piece, so it goes where he goes. Any other badge stands beside its
 * mark's own place by the offset, and a fall keeps its badge on the place it happened. */
export function badgeAt(m: Mark, own: [number, number], off: [number, number], rider: PieceAt | undefined, project: (x: number, y: number) => [number, number]): [number, number] {
  return m.kind === 'post' && rider ? project(rider.x, rider.y) : [own[0] + off[0], own[1] + off[1]];
}
