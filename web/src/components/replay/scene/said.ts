// Which units a sentence says by name. The stage gives those names their room first while the
// sentence is spoken. Pure, so the checks can test it.

import type { Chapter, PieceKind } from './types.ts';

/** Named is a unit as the rule reads it: its name on the stage and what kind of body it is. */
export interface Named {
  name: string;
  kind: PieceKind;
}

/** Word is one word of a sentence: its text without a possessive, whether it had one, whether it
 * starts with a capital, and whether punctuation follows it. */
interface Word {
  w: string;
  own: boolean;
  cap: boolean;
  stop: boolean;
}

const ONES = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth', 'thirteenth',
  'fourteenth', 'fifteenth', 'sixteenth', 'seventeenth', 'eighteenth', 'nineteenth'];
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

/** COMMANDS are bodies a commander's name alone does not say: Lee is not Lee's army. */
const COMMANDS = new Set(['army', 'line']);
/** GROUND are surnames that also end the names of places, such as Cemetery Hill. */
const GROUND = new Set(['Hill', 'Stone', 'Wood', 'Ford', 'Church', 'Rivers']);
/** WORKS are the nouns that say what a work is, before or after the place it guards. */
const WORKS = new Set(['strongpoint', 'pillbox', 'casemate', 'battery', 'bunker']);
/** WORK_NEAR is how many words may stand between a work's noun and its place. */
const WORK_NEAR = 4;
/** BODY_NEAR is how many words may stand between a commander and the body they lead. */
const BODY_NEAR = 3;

/** ordinal returns a number word as digits, so Twenty-seventh and 27th meet, and 2d and 2nd. Any
 * other word comes back as it is. */
function ordinal(w: string): string {
  const low = w.toLowerCase(), [ten, one] = low.split('-'), t = TENS.indexOf(ten);
  const n = one && t >= 0 ? (t + 2) * 10 + ONES.indexOf(one) + 1 : ONES.indexOf(low) + 1;
  if (n > 0 && (!one || ONES.includes(one))) return `${n}#`;
  const m = /^(\d+)(st|nd|rd|th|d)$/.exec(low);
  return m ? `${m[1]}#` : w;
}

/** wordsOf splits a text into words, with ordinals as digits. */
function wordsOf(text: string): Word[] {
  return [...text.matchAll(/([\p{L}\d]+(?:['’-][\p{L}\d]+)*)(['’]?)([^\p{L}\d]*)/gu)].map(([, raw, tick, gap]) => {
    const bare = raw.replace(/['’]s$/, ''), own = bare !== raw || (!!tick && raw.endsWith('s'));
    return { w: ordinal(bare), own, cap: /^[\p{Lu}\d]/u.test(raw), stop: /[^\s]/.test(gap) };
  });
}

/** runAt returns the index of every place a run of words stands in a sentence. A word with a
 * capital in the run needs one in the sentence, unless any is set. */
function runAt(ws: Word[], run: string[], any = false): number[] {
  const same = (a: string, b: string) => a === b || (any || b === b.toLowerCase() ? a.toLowerCase() === b.toLowerCase() : false);
  return ws.flatMap((_, i) => (i + run.length <= ws.length && run.every((r, k) => same(ws[i + k].w, r) && (k === run.length - 1 || !ws[i + k].stop)) ? [i] : []));
}

/** personAt returns where a sentence says a surname. A given name, as in Daniel Sickles, and the
 * end of a place's name, as in Cemetery Hill, are not it. */
function personAt(ws: Word[], name: string): number[] {
  const run = name.split(' ');
  return runAt(ws, run).filter((i) => {
    const last = ws[i + run.length - 1], next = ws[i + run.length], prev = ws[i - 1];
    if (last.own) return true;
    if (next?.cap && !last.stop) return false;
    return !(GROUND.has(name) && prev?.cap && !prev.stop);
  });
}

/** says reports whether a sentence says one unit's name. stage is every unit in the chapter, which
 * settles a company named without its regiment. */
function says(ws: Word[], { name, kind }: Named, stage: Named[]): boolean {
  const numbered = (i: number) => /#$/.test(ws[i]?.w ?? '');
  if (kind === 'warship') return runAt(ws, wordsOf(name).map((x) => x.w), true).length > 0 || ws.some((x) => x.w.toLowerCase() === `${name.toLowerCase()}s`);
  const part = /^(.+), (\S+)$/.exec(name);
  if (part) {
    const run = wordsOf(part[1]).map((x) => (/^(battalion|company)$/i.test(x.w) ? x.w.toLowerCase() : x.w)), of = ordinal(part[2]);
    const alone = stage.filter((s) => s.name.startsWith(`${part[1]}, `)).every((s) => s.name === name);
    if (runAt(ws, run).some((i) => {
      const k = i + run.length, whose = ws[k]?.w === 'of' && !ws[k - 1].stop ? ws[k + 1]?.w === 'the' ? ws[k + 2]?.w : ws[k + 1]?.w : undefined;
      return whose !== undefined && /#$/.test(whose) ? whose === of : alone && !ws[i - 1]?.own && !/^(their|its|his)$/i.test(ws[i - 1]?.w ?? '');
    })) return true;
    // The whole regiment, not one of its companies, says every battalion of it on the stage.
    return /battalion$/i.test(part[1]) && runAt(ws, [of, 'Infantry']).some((i) => ws[i - 2]?.w !== 'of');
  }
  const led = /^(.+?)(?:['’]s?) (.+)$/.exec(name);
  if (led && !COMMANDS.has(led[2])) return personAt(ws, led[1]).length > 0;
  if (led) {
    return runAt(ws, led[1].split(' ')).some((i) => {
      const near = ws.slice(i + led[1].split(' ').length).slice(0, BODY_NEAR), at = near.findIndex((x) => x.w === led[2]);
      return at >= 0 && (ws[i + led[1].split(' ').length - 1].own || near[at - 1]?.w === 'his');
    });
  }
  const run = wordsOf(name).map((x) => x.w);
  // A name in plain words, as in Two guns, has its capital only because it starts there.
  if (run.length > 1 && run.slice(1).every((r) => r === r.toLowerCase()) && !/#$/.test(run[0]) && runAt(ws, [run[0].toLowerCase(), ...run.slice(1)]).length > 0) return true;
  if (kind === 'strongpoint' && run.length === 2) {
    const noun = run.find((r) => WORKS.has(r.toLowerCase())), place = run.find((r) => r !== noun);
    if (noun && place) return runAt(ws, [noun], true).some((i) => runAt(ws, [place]).some((k) => Math.abs(k - i) <= WORK_NEAR && !ws.slice(Math.min(i, k), Math.max(i, k)).some((x) => x.stop)));
  }
  if (kind === 'strongpoint' || kind === 'obstacles') return runAt(ws, run, true).length > 0;
  if (run.length === 1 || /^(De|Von|Van) /.test(name)) return personAt(ws, name).length > 0;
  if (/^\S+ and \S+$/.test(name)) return name.split(' and ').some((n) => personAt(ws, n).length > 0);
  if (runAt(ws, run).length > 0) return true;
  // A numbered unit's own word with no number, as in the Maine line, says it too.
  if (!/#$/.test(run[0])) return false;
  const stem = run[1].replace(/s$/, ''), more = run.slice(2).filter((r) => r !== r.toLowerCase());
  return !/^(Corps|Division|Brigade|Regiment|Battalion|Army)$/.test(run[1]) && [stem, `${stem}s`].some((s) => runAt(ws, [s, ...more]).some((i) => !numbered(i - 1) && !ws[i - 1]?.own && !/^an?$/i.test(ws[i - 1]?.w ?? '')));
}

/** saidNames returns the names a sentence says, of the units on the stage. */
export function saidNames(text: string, stage: Named[]): Set<string> {
  const ws = wordsOf(text);
  return new Set(stage.filter((u) => u.name && says(ws, u, stage)).map((u) => u.name));
}

const chapters = new WeakMap<Chapter, Set<string>[]>(), grounds = new WeakMap<Chapter, Set<string>[]>();

/** saidIn returns the unit names each of a chapter's sentences says, worked out once. */
export function saidIn(ch: Chapter): Set<string>[] {
  let said = chapters.get(ch);
  if (!said) {
    const stage: Named[] = [...ch.pieces, ...[...(ch.groups ?? []).map((g) => g.name), ...(ch.routes ?? []).flatMap((r) => [r.name, r.renamed?.name ?? ''])].map((name) => ({ name, kind: 'foot' as const }))];
    chapters.set(ch, (said = ch.sentences.map((s) => saidNames(s.text, stage))));
  }
  return said;
}

/** placesIn returns the place, ridge, road, stream, labeled ground, and route town names each of a
 * chapter's sentences says, worked out once. */
export function placesIn(ch: Chapter): Set<string>[] {
  let said = grounds.get(ch);
  if (!said) {
    const texts = [...(ch.places ?? []).map((p) => p.text), ...(ch.names ?? []).map((n) => n.text), ...(ch.fixtures ?? []).flatMap((fx) => (fx.kind === 'label' && fx.label ? [fx.label] : [])), ...(ch.routes ?? []).flatMap((r) => r.towns.map((w) => w.name))];
    const names = [...new Set(texts)].map((text) => ({ text, run: wordsOf(text).map((x) => x.w) }));
    grounds.set(ch, (said = ch.sentences.map((s) => {
      const ws = wordsOf(s.text);
      return new Set(names.filter((n) => runAt(ws, n.run).length > 0).map((n) => n.text));
    })));
  }
  return said;
}
