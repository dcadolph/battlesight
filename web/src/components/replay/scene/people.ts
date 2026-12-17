// The people a chapter names, for the people panel. Pure, so the stage and its tests share it.

import type { Chapter } from './types';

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

/** spokenAt returns the names of the people the sentence playing at t names by its refs, in the
 * order it names them, or none before the first sentence. */
export function spokenAt(ch: Pick<Chapter, 'marks' | 'sentences'>, t: number): string[] {
  let s: Chapter['sentences'][number] | undefined;
  for (const x of ch.sentences) if (t >= x.at) s = x;
  if (!s) return [];
  const marks = new Map((ch.marks ?? []).map((m) => [m.id, m]));
  const out: string[] = [];
  for (const r of s.refs ?? []) {
    const p = r.person ?? (r.mark ? marks.get(r.mark)?.person : undefined);
    if (p && !out.includes(p.name)) out.push(p.name);
  }
  return out;
}

/** scrollToShow returns the scroll that shows the rows from top to bottom, in the list's scroll
 * space, in a panel height tall now scrolled to scroll. It moves as little as it can, and when the
 * rows do not all fit it shows their top. */
export function scrollToShow(scroll: number, height: number, top: number, bottom: number): number {
  if (bottom - top > height) return top;
  if (top < scroll) return top;
  if (bottom > scroll + height) return bottom - height;
  return scroll;
}
