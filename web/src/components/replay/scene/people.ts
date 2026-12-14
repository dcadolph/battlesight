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
