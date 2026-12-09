// Names on the compiled stage: the short name a piece shows, which unit names a phase's narration
// speaks, and which move names are drawn. Pure, so the stage and the Node checks share it.

import { splitLabel } from '../labels.ts';

// MOVE_WORDS is the most words a drawn move name may hold, as the four-word label limit says.
export const MOVE_WORDS = 4;
// MOVES_AT_ONCE is the most move names a phase draws.
export const MOVES_AT_ONCE = 2;

// EXPAND spells out the short forms unit labels use, so "72nd Mech Bde" meets "72nd Mechanized
// Brigade" in the narration.
const EXPAND: Record<string, string> = {
  bde: 'brigade', bdes: 'brigade', brig: 'brigade', div: 'division', divs: 'division', mech: 'mechanized', mechd: 'mechanized',
  inf: 'infantry', gds: 'guard', gd: 'guard', bn: 'battalion', bns: 'battalion', regt: 'regiment', rgt: 'regiment',
  arty: 'artillery', art: 'artillery', cav: 'cavalry', pz: 'panzer', mot: 'motorized', armd: 'armored', armoured: 'armored',
  abn: 'airborne', tk: 'tank', sqn: 'squadron', bty: 'battery', coy: 'company', hq: 'headquarters', gen: 'general',
  lt: 'lieutenant', col: 'colonel', maj: 'major', capt: 'captain', adm: 'admiral', st: 'saint', mt: 'mount', ft: 'fort',
  grp: 'group', gp: 'group', sgt: 'sergeant', usmc: 'marine', mar: 'marine', amph: 'amphibious', defence: 'defense',
};

// ORDINALS turns spelled ordinals into the digit forms labels use.
const ORDINALS: Record<string, string> = {
  first: '1st', second: '2nd', third: '3rd', fourth: '4th', fifth: '5th', sixth: '6th', seventh: '7th', eighth: '8th',
  ninth: '9th', tenth: '10th', eleventh: '11th', twelfth: '12th', thirteenth: '13th', fourteenth: '14th', fifteenth: '15th',
  sixteenth: '16th', seventeenth: '17th', eighteenth: '18th', nineteenth: '19th', twentieth: '20th',
};

// GENERIC are the words that say what kind of body a unit is, not which one. A name left with
// none of its own words is not distinct enough to match on its own.
const GENERIC = new Set([
  'army', 'corp', 'corps', 'division', 'brigade', 'regiment', 'battalion', 'company', 'battery', 'group', 'fleet', 'squadron',
  'force', 'troop', 'unit', 'infantry', 'cavalry', 'artillery', 'guard', 'wing', 'column', 'detachment', 'reserve', 'main',
  'body', 'line', 'the', 'of', 'and', 'a', 'an', 'at', 'on', 'in', 'to', 'from', 'his', 'her', 'their',
]);

// NOTE_COMMON are capitalized words a note may start with that are not names.
const NOTE_COMMON = new Set(['the', 'a', 'an', 'and', 'with', 'under', 'at', 'in', 'on', 'from', 'to', 'of', 'by']);

/** tokens returns a text's words, lowercased, possessives cut, short forms spelled out, spelled
 * ordinals as digits, and a plural's last "s" dropped so "Soviets" meets "Soviet". */
export function tokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[’']s\b/g, '')
    .replace(/[’']/g, '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((w) => ORDINALS[w] ?? EXPAND[w] ?? w)
    .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));
}

/** hasRun reports whether need occurs in hay as an unbroken run of words. */
export function hasRun(hay: string[], need: string[]): boolean {
  if (!need.length || need.length > hay.length) return false;
  outer: for (let i = 0; i + need.length <= hay.length; i++) {
    for (let k = 0; k < need.length; k++) if (hay[i + k] !== need[k]) continue outer;
    return true;
  }
  return false;
}

/** core returns a name's own words, without the words that only say what kind of body it is. */
function core(ws: string[]): string[] {
  return ws.filter((w) => !GENERIC.has(w));
}

/** isOrdinal reports whether a word is a number with or without an ordinal ending. */
function isOrdinal(w: string): boolean {
  return /^\d+(st|nd|rd|th)?$/.test(w);
}

/** shortName returns the name a piece shows: the label without its parenthesized note. */
export function shortName(label: string): string {
  return splitLabel(label).name;
}

/** spokenUnit reports whether a unit's label is spoken in a phase's title and narration: its
 * short name whole, its own words whole when they hold more than a number, or a proper name in
 * its note, such as a commander. */
export function spokenUnit(label: string, text: string): boolean {
  const { name, note } = splitLabel(label);
  const hay = tokens(text), nt = tokens(name);
  if (hasRun(hay, nt)) return true;
  const own = core(nt);
  if (own.length && own.length < nt.length && own.some((w) => !isOrdinal(w)) && hasRun(hay, own)) return true;
  for (const w of note.split(/[^A-Za-zÀ-ÿ'’-]+/)) {
    if (w.length < 3 || w[0] !== w[0].toUpperCase() || w[0] === w[0].toLowerCase() || NOTE_COMMON.has(w.toLowerCase())) continue;
    const t = tokens(w);
    if (t.length && !GENERIC.has(t[0]) && hasRun(hay, t)) return true;
  }
  return false;
}

/** MoveVerdict says whether a move's label is drawn, and why not when it is not. */
export type MoveVerdict = 'drawn' | 'none' | 'long' | 'echo' | 'unspoken';

/** moveVerdict sorts a move's label: drawn when it holds four words or fewer, is not a unit's
 * name with a word added, and the phase's title or narration speaks it. A label with capitals
 * after its first word is spoken when each capitalized word is. Otherwise most of its words must
 * be, and its first word too. */
export function moveVerdict(label: string | undefined, unitNames: string[], text: string): MoveVerdict {
  const raw = (label ?? '').trim();
  if (!raw) return 'none';
  if (raw.split(/\s+/).length > MOVE_WORDS) return 'long';
  const lt = tokens(raw);
  for (const n of unitNames) {
    const own = core(tokens(n));
    if (own.length && hasRun(lt, own) && lt.length - own.length <= 1) return 'echo';
  }
  const hay = new Set(tokens(text));
  const words = raw.split(/\s+/);
  const caps = words.filter((w, i) => /^[A-ZÀ-Ý]/.test(w) && (i > 0 || words.length === 1 || /^[A-ZÀ-Ý]/.test(words[1] ?? '')));
  const named = (ws: string[]) => ws.flatMap((w) => tokens(w)).filter((w) => !GENERIC.has(w));
  if (caps.length) return named(caps).every((w) => hay.has(w)) ? 'drawn' : 'unspoken';
  const all = named(words), first = tokens(words[0])[0];
  if (!all.length || !first || !hay.has(first)) return 'unspoken';
  return all.filter((w) => hay.has(w)).length * 2 >= all.length ? 'drawn' : 'unspoken';
}
