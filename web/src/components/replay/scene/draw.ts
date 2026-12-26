// The overlay a scene is drawn on: held lines, ground fixtures and names, guns, intents, wakes,
// bodies, smoke, salvos, marks, the ranked label layout, the edge light, the title, and the
// caption.
// Ported from the two Gettysburg studies. Every chapter-specific flourish there is a rule here,
// keyed only to the scene's data and its times, so the same code draws any curated scene.

import { cutLine, inView } from './behind';
import { bodyPoints, firesBack, firingAt, firingGap, frontPoint } from './body';
import type { Outline } from './body';
import { CAMP_KIND } from './camps';
import { cardAlpha, cardEnd, cardFrames, cardShift } from './card';
import { EDGE_COVER_MS, edgesFor, edgeSteps, edgeToward, edgeWordAlpha, nextEdgeSpot, shareEdges } from './compass';
import type { Edge, EdgeName, EdgeSpot } from './compass';
import { drawChart } from './draw-chart';
import { drawCamps, drawCities, drawRuins, nameCamps } from './draw-camps';
import { drawHeldLines } from './draw-held';
import { heldInk, type HeldRun, heldView } from './held';
import { HIDDEN, isSaid, SAID_PLACE_RANK, SAID_RANK, SAID_TOWN_RANK, UNIT_RANK, WORKS_RANK } from './lookahead';
import type { Cand, PlanItem } from './lookahead';
import { drawFigure } from './draw-loose';
import { drawLook } from './draw-looks';
import { drawFigures, drawMass, figuresAt, holdsName, MASS_EDGE, MASS_NAME_INK, nameBehind } from './draw-mass';
import { drawRibbon, nameUnder, ribbonInk, type RibbonLook } from './draw-ribbon';
import { drawLeaks } from './draw-leak';
import { drawMiddle } from './draw-ring';
import { drawTrail } from './draw-trail';
import { drawDot } from './draw-dot';
import { dustOver, layDust, veilDust } from './draw-dust';
import { layWashes } from './draw-wash';
import { clipLine, drawKitEffects, drawKitMovers, drawKitWorks } from './draw-kit';
import type { JoinedMarks, KitFrame } from './draw-kit';
import { alphaAt, clamp, frameOf, groundOf, gunNow, gunsAt, hash, io, keepsName, lerp, litAt, pieceAt, seg, sentenceAt, spring, toLatLon, toXY, windowAlpha } from './engine';
import type { Frame, PieceAt } from './engine';
import { NAME_HALO, nameHalo } from './ground';
import { isKit, kitSize } from './kit';
import { bandSpots, behindSpots, besideShift, boxSpots, cornerSpots, coveredShare, groupLead, handedFrom, inFrame, inPoly, labelTries, LEAD_HOLD_MS, leadLine, leadSpots, lineGap, markSpots, namedOn, type NameSpot, nearestOn, OWN_SHARE, OWN_SHARE_LIVE, pathHitsBox, PLACE_SPOTS, placeSpots, ptsBox, readsOwn, RETURN_MS, sameSpot, segHitsBox, segHitsPoly, segsCross, shownShift, type Stand, STAND_PX, standOf, struck, takeSpot, tipLine, trimLine, type UnitMark, wholeNames, wideOr } from './leads';
import { lookOutline } from './looks';
import { FRAYED, looseAt } from './loose';
import { massAt, massPoints } from './mass';
import { musketDots } from './musket';
import type { TitleLines } from './acts';
import { badgeAt, markStands, nameParts, personInView } from './people';
import type { Project } from './project';
import { gravesPerStone, isPlot, plotAt, plotFarAlpha, plotGrowth, plotScaleAlpha, raisedStones, stoneRows, wedgeOutline } from './plots';
import { placePlotNames, turnAlpha } from './plotnames';
import type { PlotNames } from './plotnames';
import { middleOf, outlineOf, type RibbonAt, ribbonAt, SLICES } from './ribbon';
import { faceOf, ringAt, seatOf, type Seat } from './ring';
import { rallyAt, routColors } from './rout';
import { cameFrom, inWindows, nameSide, ownsName, routeAt, routeShown, routeTowns, sideOrder } from './route';
import type { NameSide } from './route';
import { placesIn, saidIn } from './said';
import type { LaidMass } from './seam';
import { trailAt } from './trail';
import { TENT, TENT_PX, tentsAlpha, TENTS_KIND, tentSpots, tentsUp } from './tents';
import { linePart, postsAlong, trackRing } from './track';
import type { Chapter, Fixture, GroundName, LatLon, Mark, Piece, Rig, Scene, Sentence } from './types';

/** A tappable spot on the overlay: a person link on a mark or in the caption. */
export interface Hotspot {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  name: string;
  link: string;
}

/** Everything one frame is drawn with. */
export interface DrawInput {
  g: CanvasRenderingContext2D;
  width: number;
  height: number;
  project: Project;
  scene: Scene;
  chapter: Chapter;
  t: number;
  /** Screen boxes labels keep clear of, such as panels over the stage. */
  chrome?: [number, number, number, number][];
  /** bearing is the camera's compass heading in degrees, which places the east and west words. */
  bearing?: number;
  /** card holds the lines the title card draws around the title. Absent, it draws the kicker. */
  card?: TitleLines;
  /** views gives the camera at any time of the chapter, which the title card's height is picked
   * from. key names what the views depend on beside the chapter and the time. */
  views?: { key: string; at: (t: number) => Rig };
  /** veiled is true while a change of ground covers the map: only the title card and the caption
   * draw, so nothing stands on the bare veil. */
  veiled?: boolean;
}

type Pt = [number, number];
type Box = [number, number, number, number];
interface LabelOpts {
  size?: number;
  serif?: boolean;
  caps?: boolean;
  italic?: boolean;
  rot?: number;
  fill?: string;
  alpha?: number;
  /** alts are further spots, as vertical shifts, tried with their own neighbor lines when the first spot's are taken. */
  alts?: number[];
  /** avoid keeps the label off the bodies, as place names are. */
  avoid?: boolean;
  /** owner names the piece a unit's name belongs to: the name keeps off every other unit's body. */
  owner?: string;
  /** fits says which boxes the label may take at all, so a town's name never stands by another. */
  fits?: (b: Box) => boolean;
  /** spots, when given, are the only places tried, each as a shift from x and y and an
   * alignment: -1 sets the label's right edge on the spot, 1 its left edge, 0 its center. */
  spots?: [number, number, number][];
  /** usual is how many of the spots are the label's usual ones. The look ahead takes one past them
   * only over hiding the name. */
  usual?: number;
  /** offPaths has the look ahead keep the name off the dashed routes while it has a spot clear of
   * them, and lets one run through it when it has none. */
  offPaths?: boolean;
  /** clear keeps a place name off the held lines while it has a spot off them on its own side, and
   * lets it lie under one when it has none. plain is how many of its spots it may take while no held
   * line runs through its own, which opens the rest. */
  clear?: { plain: number };
  /** names holds the held line a line's name belongs to and every other one drawn. The name stands
   * nearest its own, and a place name in the way of its only such spot gives way. foes are the ones
   * of rest the other side holds. */
  names?: { own: Pt[][]; rest: Pt[][]; foes: Pt[][] };
  /** soft lets the label lie on a unit in the first of its spots clear of the chrome and every
   * other label, when no spot or line keeps it off them all, so it is never dropped for units. */
  soft?: boolean;
  /** keep is the room in px round the label that an ordinary name stays out of. */
  keep?: number;
  /** gone fades the label out where it last stood and gives its room to others. */
  gone?: boolean;
  /** slides holds the spots a name set along a line may take, best first, as shifts from x and y.
   * A name with them keeps off the units too, and holds the one it has while that stays clear. */
  slides?: Pt[];
  /** id names what the label belongs to, so a label with no room is listed in unplaced. */
  id?: string;
  /** as is the label this one takes over from, as its id and words, so it keeps that one's place. */
  as?: string;
  /** group ties the lines of one name together: each keeps its own place, and they show or fade
   * as one, so half a name never shows. */
  group?: string;
  /** lead, when given, holds further spots tried after spots, each drawn with a thin line back to
   * x and y that starts from px out, so a key name with no room beside its piece still shows. With
   * body set, the line runs to the nearest point of the unit's own mark instead, or to the nearest of
   * tips where a bent body gives them. */
  lead?: { spots: [number, number, number][]; from: number; body?: boolean; tips?: Pt[] };
  /** arms are the points a name for several batteries belongs to, the first of them first: a short
   * line runs from the name to each. The first always draws, and another only where it has room. */
  arms?: Pt[];
  /** tie is the point a ground name's words belong to when they stand away from it: a short line
   * runs back to it and ends in a dot. */
  tie?: Pt;
  /** was holds the words a label is changing from and how far the change has gone, 0 to 1. The new
   * words come up over the old in the same place, and the label holds room for the wider. */
  was?: { text: string; u: number };
  /** inside sets a unit's name on its own body, at the point given and nowhere else: dark words with
   * no pill, on a soft halo of the body's color, which this holds. */
  inside?: string;
}
export interface Queued {
  key: string;
  text: string;
  x: number;
  y: number;
  o: LabelOpts;
  ground: boolean;
  i: number;
  rank: number;
  s?: Shown;
  ok?: boolean;
  /** arms are the points of o.arms whose lines have room this frame. */
  arms?: Pt[];
}
/** Shown is a label as last drawn: its spot, how strongly it shows, whether it stands off on a
 * leader line, and, for a place name that gave way, that it is out and since when it had room. */
interface Shown extends NameSpot {
  v: number;
  lead?: boolean;
  out?: boolean;
  room?: number;
  /** view is the camera's view the name settled in, which it keeps its spot for. */
  view?: number;
  /** lost is since when a planned name has not had its planned spot. */
  lost?: number;
  /** slide is which of its slides a name set along a line holds. */
  slide?: number;
  /** faint marks a name that was too faint to see last frame. */
  faint?: boolean;
  /** last is when the name was last laid out, so one that was away since is told from one that stayed. */
  last?: number;
}

/** LONG_NAME_RANK is the rank of a name set along a ridge, road, or stream in a chapter with held
 * lines, under the lines' own names, since the lines are what the words are about. */
const LONG_NAME_RANK = 0.8;
/** LEAD_LONG_NAME_RANK is the rank of such a name while a sentence says it or the chapter is called by
 * it: over every place name no sentence says, and under the units. */
const LEAD_LONG_NAME_RANK = 1.9;
/** SLIDE_SHARES are how far along its line a leading long name may stand, 0 to 1, and SLIDE_OFFS_PX how
 * far to either side of it. */
const SLIDE_SHARES = [0.5, 0.35, 0.65, 0.2, 0.8, 0.08, 0.92];
const SLIDE_OFFS_PX = [0, 15, -15, 28, -28];
/** EVENT_RANK is the rank of what a mark says, over every name. */
const EVENT_RANK = 3;
/** FALLEN_ROOM_PX is the room round the words for an officer killed or wounded, which ordinary names
 * stay out of while the words show. */
const FALLEN_ROOM_PX = 12;
/** PLACE_RANK is a place name's rank while no sentence says it, under every other name's. */
const PLACE_RANK = 1;
/** PLACE_FADE_MS is how long a place name takes to come or go at the ends of its windows. */
const PLACE_FADE_MS = 300;
/** isPlace reports whether a rank is a place name's, which keeps off every unit. */
const isPlace = (rank: number): boolean => rank <= PLACE_RANK || rank === SAID_PLACE_RANK;
/** FAINT is how strongly a name must show before it takes a place among the others. */
const FAINT = 0.02;
/** LOST_MS is how long a planned name waits for its spot before it looks for another. */
const LOST_MS = 500;

const SERIF = '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif';
const SANS = '-apple-system, Inter, Arial, sans-serif';
// EDGE_WORD_A is the east and west words' strength at full, kept low so they read as a quiet aid.
const EDGE_WORD_A = 0.62;
/** TITLE_MARGIN is the least room left at each side of the opening title, and TITLE_GAP the
 * room between the chrome above it and the title's top, in px. */
const TITLE_MARGIN = 14;
const TITLE_GAP = 14;
/** ARMOR_SMOKE_CLEAR_PX is the least room in px between a tank's picture and its smoke's edge. */
const ARMOR_SMOKE_CLEAR_PX = 14;
const BLUE = '#3f7de8';
const PHONE_PX = 520;

/** Labels never collide. Each frame they are queued and laid out once by rank: events, then unit
 * names, then place names. A label that would overlap one already placed tries one line up,
 * then one line down, else fades out. A label keeps the spot it holds while the spot stays free, and
 * slides to a new one, so no name hops as the camera moves. Ground labels use the previous frame's
 * layout. */
export class LabelLayer {
  protected queue: Queued[] = [];
  /** guide returns the spots the look ahead planned for a name now, best first, or nothing for a
   * name it did not plan. */
  guide: ((key: string) => number[] | undefined) | null = null;
  /** view is the camera's view now, in a chapter with held lines. A name keeps its spot while the
   * view lasts, and looks for one clear of the held lines as the camera moves. */
  view: { i: number; moving: boolean } | null = null;
  private seen = new Map<string, Shown>();
  private clock = 0;
  /** snap shows the final layout at once, for a jump or a still. */
  snap = false;
  ground = false;
  /** layout is off only in the label sweep's control, which places every label as it lands. */
  layout = true;
  /** owned is off only in the label sweep's body control, which lets a unit's name land on
   * another unit's body. */
  owned = true;
  /** visible holds last frame's upright labels shown at over a sixth of full strength, with the
   * piece each names, for the label sweep's body and title card rules. */
  visible: { text: string; box: Box; owner?: string; id?: string; rank: number; line: boolean }[] = [];
  /** marks holds last frame's unit marks, for the count of names that stand nearer another unit. */
  marks: UnitMark[] = [];
  /** bodies holds last frame's unit bodies with the piece each belongs to, for the label sweep. */
  bodies: { owner: string; poly: Pt[] }[] = [];
  /** drawn holds last frame's upright labels shown at over half strength, for the label sweep. */
  drawn: { text: string; box: Box }[] = [];
  /** shown holds the boxes of every label last frame showed at all, which the edge words keep off. */
  shown: Box[] = [];
  /** unplaced holds the ids of last frame's labels that found no room, so none drops in silence. */
  unplaced: string[] = [];
  /** leads holds last frame's leader lines shown at over half strength, with their labels' boxes. */
  leads: { id: string; line: [Pt, Pt]; box: Box }[] = [];

  /** add queues a label and draws it at once if it belongs to the ground. */
  add(d: Drawer, text: string, x: number, y: number, o: LabelOpts, rank: number): void {
    // Two labels may read the same, as a company's craft and the company do, so each is known by
    // what it belongs to and holds its own spot.
    const name = o.as ?? `${o.id ?? o.owner ?? ''}|${text}`, n = this.queue.filter((q) => q.key.startsWith(`${name}#`)).length, key = `${name}#${n}`;
    this.queue.push({ key, text, x, y, o, ground: this.ground, i: this.queue.length, rank });
    if (this.ground) {
      // A label faded out keeps its last offset, so it is not drawn at all, as in flush.
      const s = this.seen.get(key), a = (o.alpha ?? 1) * (s ? s.v : 1);
      const [sx, sy] = s ? shownShift(s, performance.now()) : [0, 0];
      const lx = x + (o.spots || o.slides ? sx : 0);
      if (a > 0.01 && o.tie) drawTie(d, o.tie, d.labelBox(text, lx, y + sy, o), a);
      if (a > 0.01) d.drawLabel(text, lx, y + sy, { ...o, alpha: a });
    }
  }

  /** flush lays out the queue against the chrome, the bodies, and the long thin marks in bands,
   * then draws what is not ground. A label keeps off a band, but a leader line may cross one. */
  flush(d: Drawer, chrome: Box[], bodies: Pt[][], bands: Pt[][] = []): void {
    const now = performance.now(), prev = this.clock, step = prev ? Math.min(1, (now - prev) / 180) : 1;
    this.clock = now;
    // A name with a planned spot goes before others of its rank, so none takes its place.
    const plans = new Map(this.queue.map((q) => [q, this.guide && planned(q) ? this.guide(q.key) : undefined]));
    const sure = (q: Queued) => q.o.inside ? -1 : ((plans.get(q)?.[0] ?? HIDDEN) >= 0 ? 0 : 1);
    const items = this.queue.splice(0).sort((a, b) => b.rank - a.rank || sure(a) - sure(b) || a.i - b.i);
    // gaps holds the way from each unit to its name where no line shows it, which no other name may cut.
    const placed: Box[] = [...chrome], lines: [Pt, Pt][] = [], gaps: [Pt, Pt][] = [], rooms: Box[] = [];
    const found: Laid[] = [];
    const hit = (b: Box) => placed.some((c) => Math.min(b[2], c[2]) - Math.max(b[0], c[0]) > 0 && Math.min(b[3], c[3]) - Math.max(b[1], c[1]) > 0);
    for (const q of items) {
      let dy = 0, dx = 0, ok = true, lead = false, slid: number | undefined;
      const before = placed.length;
      if (q.o.gone) {
        ok = false;
      } else if (!this.layout) {
        ok = true;
      } else if (q.o.inside) {
        const b = d.labelBox(q.text, q.x, q.y, q.o);
        ok = !hit(b);
        if (ok) placed.push(b);
      } else if (q.o.rot !== undefined && (q.o.alpha ?? 1) > FAINT) {
        const r = d.labelBox(q.text, q.x, q.y, q.o), hw = (r[2] - r[0]) / 2, hh = (r[3] - r[1]) / 2;
        const cs = Math.cos(q.o.rot), sn = Math.sin(q.o.rot);
        const polyAt = (mx: number, my: number) => [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([u, v]) => [q.x + mx + u * cs - v * sn, q.y + my + u * sn + v * cs] as Pt);
        const fits = (p: Pt[]) => p.every(([x]) => x >= 0 && x <= d.W) && !placed.some((c) => rectHitsPoly(c, p));
        const slides = q.o.slides, had = this.seen.get(q.key);
        if (slides) {
          // Seen from along the name, its own room is an upright box and the units are what turns.
          const onUnit = ([mx, my]: Pt) => [...bodies, ...bands].some((p) => rectHitsPoly([-hw, -hh, hw, hh], p.map(([x, y]) => {
            const u = x - q.x - mx, v = y - q.y - my;
            return [u * cs + v * sn, v * cs - u * sn] as Pt;
          })));
          const free = (i: number) => { const p = polyAt(...slides[i]); return p.every(([, y]) => y >= 0 && y <= d.H) && fits(p) && !onUnit(slides[i]); };
          const held = !this.snap && had && had.v > 0.01 ? had.slide : undefined;
          const at = held !== undefined && held < slides.length && free(held) ? held : slides.findIndex((_, i) => free(i));
          ok = at >= 0;
          if (ok) [dx, dy] = slides[slid = at];
        } else {
          // No dashed route runs through a name set along the ground either, but one a sentence says.
          const p = polyAt(0, 0);
          ok = fits(p) && !d.paths.some((run) => run.some((c, i) => i > 0 && segHitsPoly(run[i - 1], c, p)));
        }
        // Its upright bounds hold the room, so nothing laid after it lands on it.
        if (ok) placed.push(ptsBox(polyAt(dx, dy)));
      } else if ((q.o.alpha ?? 1) > FAINT) {
        const raw = d.labelBox(q.text, q.x, q.y, q.o), lh = raw[3] - raw[1] + 3;
        if (!q.o.serif) dx = raw[0] < 4 ? 4 - raw[0] : raw[2] > d.W - 4 ? d.W - 4 - raw[2] : 0;
        // A serif name, such as a town's, never slides along the edge: one the edge cuts tries its
        // other spots, if it has any, and else gives way.
        const b0: Box = [raw[0] + dx, raw[1], raw[2] + dx, raw[3]], edgeCut = (b: Box) => !!q.o.serif && (b[0] < 0 || b[2] > d.W);
        // A label that touches chrome, such as a panel laid over the stage, may slide off it
        // sideways by up to half its width, so it still sits over its piece. Ground labels
        // are drawn before the layout and keep their x.
        const slides = (b: Box): number[] => {
          if (q.o.serif || q.ground) return [0];
          const out: number[] = [];
          for (const c of chrome) {
            if (Math.min(b[2], c[2]) - Math.max(b[0], c[0]) <= 0 || Math.min(b[3], c[3]) - Math.max(b[1], c[1]) <= 0) continue;
            out.push(c[0] - 4 - b[2], c[2] + 4 - b[0]);
          }
          return [0, ...out.filter((sx) => Math.abs(sx) <= (b[2] - b[0]) / 2 && b[0] + sx >= 4 && b[2] + sx <= d.W - 4)];
        };
        ok = false;
        const owner = this.owned ? q.o.owner : undefined;
        const onOther = (b: Box) => owner !== undefined && bodies.some((p) => { const o = d.ownerOf.get(p); return o !== undefined && o !== owner && rectHitsPoly(b, p); });
        const mineOwn = owner === undefined ? [] : bodies.filter((p) => d.ownerOf.get(p) === owner);
        const hides = (b: Box) => mineOwn.length > 0 && coveredShare(b, mineOwn) > OWN_SHARE_LIVE;
        const ordinary = q.rank < EVENT_RANK && !isSaid(q.rank);
        const open = (b: Box) => !edgeCut(b) && (q.o.fits?.(b) ?? true) && !hit(b) && !(ordinary && rooms.some((c) => boxesMeet(b, c))) && !lines.some(([a, c]) => segHitsBox(a, c, b));
        // A name with no line stands nearest its own unit, off the other side's marks, and with no
        // other name between. On a line it need only keep off the other side's marks.
        const unit = unitOf(q), names = placed.length > chrome.length;
        const stand = (b: Box) => (unit === undefined ? null : standOf(b, unit, d.marks));
        const reads = (b: Box, s: Stand | null) => readsOwn(s, LIVE_STAND_PX) &&
          !(q.rank >= UNIT_RANK && gaps.some(([a, c]) => segHitsBox(a, c, b))) &&
          !(s && names && s.own > 0 && placed.slice(chrome.length).some((c) => segHitsBox(s.gap[0], s.gap[1], c)));
        let signs = q.ground ? d.signs : [];
        const free = (b: Box) => open(b) && !onOther(b) && !hides(b) && !signs.some((c) => boxesMeet(b, c)) && !((isPlace(q.rank) || q.o.avoid) && (bodies.some((p) => rectHitsPoly(b, p)) || bands.some((p) => rectHitsPoly(b, p)))) && !(q.o.names && d.works.some((p) => rectHitsPoly(b, p)));
        // The spot the label holds is tried first, so it moves only when that spot is taken. One on a
        // leader line goes back beside its piece once the line has stood a while.
        const was = this.snap ? undefined : this.seen.get(q.key), held = was && was.v > 0.01 && !was.out ? was : undefined;
        const holds = (mx: number, my: number) => !!held && sameSpot(held, mx, my);
        // firm is a place name that settled in this view, which holds its spot, line or no line.
        const tidy = q.o.clear && d.held.length ? (b: Box) => free(b) && !struck(raw, b, d.held, d.heldGap) : null;
        const firm = !!held && !!this.view && !this.view.moving && held.view === this.view.i;
        const plain = q.o.clear?.plain, near = tidy && struck(raw, raw, d.held, d.heldGap) ? undefined : plain;
        const any = () => true;
        const trySpots = (fits: (b: Box) => boolean, may: (mx: number, my: number) => boolean, count?: number) => {
          const w = raw[2] - raw[0], cx = (raw[0] + raw[2]) / 2, cy = (raw[1] + raw[3]) / 2;
          for (const [sx, sy, al] of (q.o.spots ?? []).slice(0, count)) {
            const mx = q.x + sx + (al * w) / 2 - cx, my = q.y + sy - cy;
            const b1: Box = [raw[0] + mx, raw[1] + my, raw[2] + mx, raw[3] + my];
            const ex = q.o.serif ? 0 : b1[0] < 4 ? 4 - b1[0] : b1[2] > d.W - 4 ? d.W - 4 - b1[2] : 0;
            for (const sl of slides([b1[0] + ex, b1[1], b1[2] + ex, b1[3]])) {
              const b: Box = [b1[0] + ex + sl, b1[1], b1[2] + ex + sl, b1[3]];
              if (!may(mx + ex + sl, my) || !fits(b)) continue;
              const s = stand(b);
              if (reads(b, s)) {
                placed.push(b);
                if (s && s.own > 0) gaps.push(s.gap);
                dx = mx + ex + sl;
                dy = my;
                ok = true;
                return;
              }
            }
          }
        };
        // A leader line stays on the screen and off the chrome, every label, every other line, and
        // every piece but its own.
        const tryLeads = (may: (mx: number, my: number) => boolean, anywhere = false) => {
          if (!q.o.lead) return;
          const w = raw[2] - raw[0], cx = (raw[0] + raw[2]) / 2, cy = (raw[1] + raw[3]) / 2, at: Pt = [q.x, q.y];
          for (const [sx, sy, al] of q.o.lead.spots) {
            const mx = q.x + sx + (al * w) / 2 - cx, my = q.y + sy - cy;
            const b: Box = [raw[0] + mx, raw[1] + my, raw[2] + mx, raw[3] + my];
            if (!may(mx, my) || b[0] < 4 || b[2] > d.W - 4 || !free(b)) continue;
            if (!anywhere && stand(b)?.onEnemy) continue;
            const l = leadOf(d, q, b);
            if (!l || !leadClear(d, at, l, placed, lines, bodies, owner)) continue;
            placed.push(b);
            lines.push(l);
            dx = mx;
            dy = my;
            lead = true;
            ok = true;
            return;
          }
        };
        const plan = plans.get(q);
        // A place name clear of the lines keeps its spot when the sentence comes to say it.
        if (tidy && firm) trySpots(tidy, holds);
        const lined = q.o.names;
        const mine = (b: Box) => !lined || nearestLine(b, lined);
        const tryPlan = () => { for (const id of plan ?? []) {
          const c = plan![0] !== HIDDEN && id >= 0 && !ok ? spotAt(d, q, id, chrome) : null;
          if (!c || edgeCut(c.box) || !(q.o.soft ? open(c.box) : free(c.box))) continue;
          const s = stand(c.box);
          if (c.line ? s?.onEnemy && q.rank !== SAID_RANK : !reads(c.box, s)) continue;
          if (c.line && !leadClear(d, [q.x, q.y], c.line, placed, lines, bodies, owner)) continue;
          placed.push(c.box);
          if (c.line) lines.push(c.line);
          else if (s && s.own > 0) gaps.push(s.gap);
          dx = c.dx; dy = c.dy; lead = !!c.line; ok = true;
        } };
        // A line's name with no spot takes one from a place name no sentence says, which gives way
        // while it shows.
        const overPlaces = (place: () => void) => {
          const soft = found.filter((l) => l.box && l.q.rank <= PLACE_RANK), kept = placed.slice();
          placed.splice(0, placed.length, ...kept.filter((b) => !soft.some((l) => l.box === b)));
          place();
          const own = ok ? placed[placed.length - 1] : null;
          const gone = soft.filter((l) => own && boxesMeet(l.box!, own));
          for (const l of gone) giveWay(l, this.seen.get(l.q.key));
          placed.splice(0, placed.length, ...kept.filter((b) => !gone.some((l) => l.box === b)), ...(own ? [own] : []));
        };
        tryPlan();
        if (!ok && lined && plan) overPlaces(tryPlan);
        const seenAs = this.seen.get(q.key);
        if (seenAs) seenAs.lost = plan && !ok ? seenAs.lost ?? now : undefined;
        // A name the plan lets go stays only while its last spot does. One whose planned spot is taken
        // waits a little before it looks for another by itself. One the sentence says never waits.
        const wait = !!plan && !ok && !isSaid(q.rank) && (plan[0] === HIDDEN || (!this.snap && !!seenAs && now - seenAs.lost! < LOST_MS));
        if (!ok && held?.lead && now - held.at < LEAD_HOLD_MS) tryLeads(holds);
        if (!ok && tidy && held && !firm) trySpots(tidy, holds, near);
        if (!ok && held && !held.lead && (!tidy || firm)) trySpots(free, holds, firm ? undefined : plain);
        if (!ok && tidy && !wait) trySpots(tidy, any, near);
        if (!ok && tidy && held) trySpots(free, holds, plain);
        // A line's name stands nearest its own line.
        if (!ok && lined && !wait) trySpots((b) => free(b) && mine(b), any);
        if (!ok && lined && !wait) overPlaces(() => trySpots((b) => free(b) && mine(b), any));
        if (!ok && !wait) trySpots(free, any, plain);
        // A unit's name first looks for a spot off its own body; labelTries gives the order.
        const onOwn = (b: Box) => owner !== undefined && bodies.some((p) => d.ownerOf.get(p) === owner && rectHitsPoly(b, p));
        const tries = q.o.spots ? [] : q.o.group ? [{ dy: 0, strict: false }] : labelTries(q.o.alts ?? [], lh, owner !== undefined);
        const base = dx, order = [...tries.filter((x) => held && (x.strict || owner === undefined)).map((x) => ({ ...x, may: holds })), ...(wait ? [] : tries.map((x) => ({ ...x, may: any })))];
        // A spot over a battery waits until no line has room either.
        const onGun = (b: Box) => owner !== undefined && bodies.some((p) => d.guns.has(p) && rectHitsPoly(b, p));
        const tryShifts = (guns: boolean) => { for (const { dy: dd, strict, may } of order) {
          if (ok) break;
          const b1: Box = [b0[0], b0[1] + dd, b0[2], b0[3] + dd];
          for (const sx of slides(b1)) {
            const b: Box = [b1[0] + sx, b1[1], b1[2] + sx, b1[3]];
            if (!may(base + sx, dd) || !free(b) || (strict && onOwn(b)) || (!guns && onGun(b))) continue;
            const s = stand(b);
            if (reads(b, s)) {
              placed.push(b);
              if (s && s.own > 0) gaps.push(s.gap);
              dy = dd;
              dx = base + sx;
              ok = true;
              break;
            }
          }
        } };
        tryShifts(false);
        if (!ok && held?.lead) tryLeads(holds);
        if (!ok && !wait) tryLeads(any);
        tryShifts(true);
        // A name the sentence says takes the nearest line it can get, even over the other side's.
        if (!ok && q.rank === SAID_RANK) tryLeads(any, true);
        // A ground name with no room off the rings and badges may lie under one, as one with no room
        // off a held line may.
        if (!ok && !wait && signs.length) {
          signs = [];
          trySpots(free, holds);
          if (!ok) trySpots(free, any, plain);
          tryShifts(true);
        }
        if (!ok && q.o.soft && held) trySpots(open, holds);
        if (!ok && !wait && q.o.soft) trySpots(open, any);
        if (ok && q.o.arms) {
          const b: Box = [raw[0] + dx, raw[1] + dy, raw[2] + dx, raw[3] + dy];
          q.arms = q.o.arms.filter((p, i) => {
            const l = leadLine(p, b, ARM_FROM_PX);
            if (!l || (i > 0 && !leadClear(d, p, l, placed.filter((c) => c.some((v, k) => v !== b[k])), lines, bodies))) return false;
            lines.push(l);
            return true;
          });
        }
      }
      if (ok && q.o.keep && placed.length > before) rooms.push(grown(placed[placed.length - 1], q.o.keep));
      // A place name that gave way comes back only once its room has stayed clear, so it does not
      // blink as units pass over it.
      const s = this.seen.get(q.key);
      if (s && q.o.serif && !this.snap) {
        if (!ok) {
          s.out = true;
          s.room = undefined;
        } else if (s.out) {
          s.room ??= now;
          if (now - s.room < RETURN_MS) ok = false;
          else s.out = false;
        }
      } else if (s) s.out = false;
      found.push({ q, ok, dy, dx, lead, slid, box: q.o.clear && placed.length > before ? placed[placed.length - 1] : undefined });
    }
    const whole = wholeNames(found.map((l) => ({ ok: l.ok, group: l.q.o.group })));
    for (const [i, { q, dy, dx, lead, slid }] of found.entries()) {
      const ok = whole[i];
      // A name too faint to see is not laid out and stands on its own point, and one that was away keeps its
      // spot from before. Either takes its first spot at once, so it is never seen to slide out from there,
      // and does not show there while it has none.
      const s: Shown = this.seen.get(q.key) ?? { v: ok ? 1 : 0, dy, dx, at: -Infinity, gx: 0, gy: 0 }, fresh = !!s.faint || s.last !== prev, showing = !this.snap && s.v > 0.01 && !fresh;
      s.faint = (q.o.alpha ?? 1) <= FAINT;
      s.last = now;
      s.v = this.snap || (fresh && !ok) ? (ok ? 1 : 0) : s.v + Math.max(-step, Math.min(step, (ok ? 1 : 0) - s.v));
      if (ok) {
        takeSpot(s, dx, dy, now, showing);
        if (this.snap) s.gx = s.gy = 0;
        s.lead = lead;
        s.slide = slid;
        if (this.view && !this.view.moving) s.view = this.view.i;
      }
      this.seen.set(q.key, s);
      q.s = s;
      q.ok = ok;
    }
    this.unplaced = items.filter((q) => q.o.id && !q.o.gone && !q.ok && (q.o.alpha ?? 1) > FAINT).map((q) => q.o.id!);
    this.drawn = [];
    this.leads = [];
    this.shown = [];
    this.visible = [];
    this.marks = d.marks;
    this.bodies = bodies.flatMap((poly) => { const owner = d.ownerOf.get(poly); return owner === undefined ? [] : [{ owner, poly }]; });
    for (const q of items.sort((a, b) => a.i - b.i)) {
      const la = (q.o.alpha ?? 1) * (q.s?.v ?? 0), [sx, sy] = q.s ? shownShift(q.s, now) : [0, 0], x = q.x + sx, y = q.y + sy;
      if (q.s && la > 0.01) this.shown.push(d.labelBox(q.text, x, y, q.o));
      // Ground names lie under the units, so a unit on the place would hide the dot. It then draws
      // again, over the unit.
      const tie = q.ground && la > 0.01 ? q.o.tie : undefined, e = TIE_DOT_PX + 1;
      if (tie && bodies.some((p) => rectHitsPoly([tie[0] - e, tie[1] - e, tie[0] + e, tie[1] + e], p))) drawTie(d, tie, d.labelBox(q.text, x, y, q.o), la);
      const nb = d.labelBox(q.text, x, y, q.o), placedLine = !!q.s?.lead, own = !q.ground && !q.o.arms && q.o.lead && la > 0.01 && (placedLine || q.o.lead.body) ? leadOf(d, q, nb) : null;
      // A name beside its unit but well off it gets a line too, which comes in as the gap grows.
      const reach = placedLine || !own ? 1 : seg(Math.hypot(own[1][0] - own[0][0], own[1][1] - own[0][1]), FAR_NAME_PX, FAR_NAME_PX + 6);
      const line = own && reach > 0 && (placedLine || !bodies.some((p) => d.ownerOf.get(p) !== q.o.owner && segHitsPoly(own[0], own[1], p))) ? own : null;
      for (const l of line ? [line] : la > 0.01 ? (q.arms ?? []).map((p) => leadLine(p, nb, ARM_FROM_PX)) : []) {
        if (!l) continue;
        const [[ax, ay], [bx, by]] = l, g = d.g;
        g.save(); g.globalAlpha = la * reach; g.lineCap = 'round'; g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by);
        g.lineWidth = 3; g.strokeStyle = 'rgba(10,14,26,0.6)'; g.stroke(); g.lineWidth = 1.2; g.strokeStyle = 'rgba(255,255,255,0.85)'; g.stroke(); g.restore();
        const id = q.o.id ?? q.o.owner;
        if (la * reach > 0.5 && id) this.leads.push({ id, line: l, box: nb });
      }
      if (!q.ground && q.s && q.s.v > 0.01) d.drawLabel(q.text, x, y, { ...q.o, alpha: (q.o.alpha ?? 1) * q.s.v });
      if (q.s && q.o.rot === undefined && (q.o.alpha ?? 1) * q.s.v > 0.5) this.drawn.push({ text: wordsNow(q), box: d.labelBox(q.text, x, y, q.o) });
      if (q.s && q.o.rot === undefined && (q.o.alpha ?? 1) * q.s.v > 0.16) this.visible.push({ text: wordsNow(q), box: d.labelBox(q.text, x, y, q.o), owner: q.o.owner, id: q.o.id, rank: q.rank, line: placedLine && !!line });
    }
  }
}

/** Laid is a label as one frame's layout leaves it: whether it found room, how far it is shifted, and,
 * for a place name, the box it took or waits to come back to. */
interface Laid {
  q: Queued;
  ok: boolean;
  dy: number;
  dx: number;
  lead?: boolean;
  /** slid is which of its slides a name set along a line took. */
  slid?: number;
  box?: Box;
}

/** giveWay takes a laid place name off, to come back once its room has stayed clear. */
function giveWay(l: Laid, s?: Shown): void {
  l.ok = false;
  if (s) {
    s.out = true;
    s.room = undefined;
  }
}

/** wordsNow returns the words a label mostly shows: its own, or those it is changing from. */
function wordsNow(q: Queued): string {
  return q.o.was && q.o.was.u < 0.5 ? q.o.was.text : q.text;
}

/** planned reports whether the look ahead sets a label's spot: an upright event or unit name, a held
 * line's name, or a route town's or a spoken place's while it ranks with them. */
function planned(q: Queued): boolean {
  return !q.o.inside && (q.rank >= UNIT_RANK || !!q.o.names) && (!q.ground || !!q.o.spots || q.rank === SAID_PLACE_RANK) && q.o.rot === undefined && q.o.group === undefined;
}

/** LIVE_STAND_PX is the slack a shown name has before it reads as a nearer unit's. It is over the
 * plan's, so a name does not leave its planned spot for a hair between two steps. */
const LIVE_STAND_PX = 2;

/** FAR_NAME_PX is how long the line from a unit to a name beside it would be before it is drawn, so a
 * name well off its unit still reads as its own. */
const FAR_NAME_PX = 18;

/** nearestLine reports whether a line's name in a box stands nearer its own line than any other. */
function nearestLine(b: Box, { own, rest }: { own: Pt[][]; rest: Pt[][] }): boolean {
  const gap = (ls: Pt[][]) => Math.min(...ls.map((l) => lineGap(b, l)));
  return !rest.length || gap(own) < gap(rest);
}

/** crosses reports whether a leader line crosses a held line. */
function crosses([a, b]: [Pt, Pt], l: Pt[]): boolean {
  return l.some((p, i) => i > 0 && segsCross(a, b, l[i - 1], p));
}

/** unitOf returns the unit a label names, or undefined for an event's or a place's. */
function unitOf(q: Queued): string | undefined {
  return q.ground || q.rank < UNIT_RANK || q.rank > SAID_RANK ? undefined : q.o.owner ?? q.o.id;
}

/** leadOf returns the line from a label's box back to its piece, or null when it is too close. */
function leadOf(d: Drawer, q: Queued, b: Box): [Pt, Pt] | null {
  const own = q.o.owner ?? q.o.id, s = q.o.lead?.body && own !== undefined ? standOf(b, own, d.marks) : null;
  if (!s) return q.o.lead?.body ? null : leadLine([q.x, q.y], b, q.o.lead?.from ?? 0);
  const near = trimLine(s.gap), tips = q.o.lead?.tips;
  return near && tips ? tipLine(tips, b, near) : near;
}

/** LEAD_ID and TRY_ID are where the ids of leader spots and of line shifts start. SLIDE_ID is added
 * for the same spot slid left off the chrome, and twice that for right. */
const LEAD_ID = 100;
const TRY_ID = 200;
const SLIDE_ID = 1000;

/** spotAt returns the place a label's numbered spot has now, or null when it has no such spot. */
function spotAt(d: Drawer, q: Queued, id: number, chrome: Box[]): Omit<Cand, 'cost'> | null {
  const slide = Math.floor(id / SLIDE_ID), n = id % SLIDE_ID, raw = d.labelBox(q.text, q.x, q.y, q.o);
  const w = raw[2] - raw[0], cx = (raw[0] + raw[2]) / 2, cy = (raw[1] + raw[3]) / 2;
  let dx = 0, dy = 0;
  if (n >= TRY_ID) {
    const lh = raw[3] - raw[1] + 3, t = labelTries(q.o.alts ?? [], lh, q.o.owner !== undefined).filter((x) => !x.strict)[n - TRY_ID];
    if (!t || q.o.spots) return null;
    dy = t.dy;
  } else {
    const s = n >= LEAD_ID ? q.o.lead?.spots[n - LEAD_ID] : q.o.spots?.[n];
    if (!s) return null;
    dx = q.x + s[0] + (s[2] * w) / 2 - cx;
    dy = q.y + s[1] - cy;
  }
  const lead = n >= LEAD_ID && n < TRY_ID;
  if (!q.o.serif && !lead) dx += raw[0] + dx < 4 ? 4 - raw[0] - dx : raw[2] + dx > d.W - 4 ? d.W - 4 - raw[2] - dx : 0;
  const at = (x: number): Box => [raw[0] + x, raw[1] + dy, raw[2] + x, raw[3] + dy];
  if (slide) {
    if (q.o.serif || lead) return null;
    const b = at(dx), c = chrome.find((k) => Math.min(b[2], k[2]) > Math.max(b[0], k[0]) && Math.min(b[3], k[3]) > Math.max(b[1], k[1]));
    const sx = !c ? 0 : slide === 1 ? c[0] - 4 - b[2] : c[2] + 4 - b[0];
    if (Math.abs(sx) > w / 2 || b[0] + sx < 4 || b[2] + sx > d.W - 4) return null;
    dx += sx;
  }
  const box = at(dx);
  if (!lead) return { id, dx, dy, box };
  const line = leadOf(d, q, box);
  return line && box[0] >= 4 && box[2] <= d.W - 4 ? { id, dx, dy, box, line } : null;
}

/** leadClear reports whether a leader line stays on the screen and off every label, every other
 * line, and every piece but its own. A battery that stands on the unit's own body is no bar to it. */
function leadClear(d: Drawer, at: Pt, [a, c]: [Pt, Pt], placed: Box[], lines: [Pt, Pt][], bodies: Pt[][], owner?: string): boolean {
  const mine = owner === undefined ? [] : bodies.filter((p) => d.ownerOf.get(p) === owner);
  const aboard = (p: Pt[]) => d.guns.has(p) && mine.some((o) => rectHitsPoly(ptsBox(p), o));
  return [a, c].every(([x, y]) => x >= 0 && x <= d.W && y >= 0 && y <= d.H) && !placed.some((b) => segHitsBox(a, c, b)) &&
    !lines.some(([e, f]) => segsCross(a, c, e, f)) && !bodies.some((p) => !(owner !== undefined ? d.ownerOf.get(p) === owner : inPoly(at, p)) && segHitsPoly(a, c, p) && !aboard(p));
}

/** PLAN_ROOM_PX is the room a planned spot likes to keep from what it must not touch, so what moves
 * between two steps does not take it. TIGHT_COST is what a spot with less room costs. */
const PLAN_ROOM_PX = 2;
const TIGHT_COST = 0.2;
/** GUN_COST is what a unit's name costs over a battery, more than a line does, so it stands off. */
const GUN_COST = 0.5;
/** LAST_COST is what a spot past a name's usual ones costs, more than a spot with less room does. */
const LAST_COST = 0.3;
/** PATH_COST is what a second with a dashed route through it costs a town's name: more than a spot
 * past its usual ones does, and less than one over a unit does. */
const PATH_COST = 0.4;

/** STRUCK_COST is what a place name's spot under a held line costs, more than any clear one does and
 * less than hiding, so the name shows either way. STRUCK_MORE is what one lined end to end costs over
 * that, so with no clear spot the name takes the one a line runs through least. */
const STRUCK_COST = 0.6;
const STRUCK_MORE = 0.2;

/** struckCost returns what a spot costs for how much of it a held line runs through. */
const struckCost = (share: number): number => (share > 0 ? STRUCK_COST + STRUCK_MORE * share : 0);

/** FOE_COST is what a second costs a name that stands close to the other side's unit, or nearer it
 * than its own on a line, up to FOE_MOST with its other costs. FAR_LINE_COST is what one nearer
 * another line costs a held line's name, and OVER_PLACE_COST what one over a place name does. All cost
 * less than hiding. */
const FOE_COST = 0.4;
/** FOE_TOUCH_COST is what one within FOE_TOUCH_PX of that unit costs over FOE_COST, or of another's
 * guns, since it reads as their own name. */
const FOE_TOUCH_COST = 0.6;
const FOE_TOUCH_PX = 6;
const FOE_MOST = 0.9;
const FAR_LINE_COST = 0.4;
const OVER_PLACE_COST = 0.5;
/** CROSS_LINE_COST is what one struck by another line, or nearer the other side's than its own,
 * costs a held line's name over FAR_LINE_COST. FOE_LINE_COST is what one on a line the other side
 * holds, or with its leader line over one, costs a unit's name. */
const CROSS_LINE_COST = 0.4;
const FOE_LINE_COST = 0.8;
/** SAID_FOE_MOST is FOE_MOST for a name the sentence says, whose hiding costs more, so it moves off
 * the other side's ground sooner. */
const SAID_FOE_MOST = 2;

/** SIGN_COST is what a second under a ring or a badge costs a name in the look ahead: over a move
 * within a few seconds, and under hiding it. */
const SIGN_COST = 0.5;

/** boxesMeet reports whether two boxes overlap. */
function boxesMeet(b: Box, c: Box): boolean {
  return Math.min(b[2], c[2]) > Math.max(b[0], c[0]) && Math.min(b[3], c[3]) > Math.max(b[1], c[1]);
}

/** boxAround returns the box r px around a point. */
function boxAround(x: number, y: number, r: number): Box {
  return [x - r, y - r, x + r, y + r];
}

/** grown returns a box r px wider on every side. */
function grown(b: Box, r: number): Box {
  return [b[0] - r, b[1] - r, b[2] + r, b[3] + r];
}

/** ownBox returns the box a label has at its own point. */
function ownBox(d: Drawer, q: Queued): Box {
  return d.labelBox(q.text, q.x, q.y, q.o);
}

/** PlanLayer lists each name's open spots in place of laying the names out, for the look ahead. */
export class PlanLayer extends LabelLayer {
  /** open holds the last frame's names and the spots open to each. */
  open = new Map<string, PlanItem>();

  override flush(d: Drawer, chrome: Box[], bodies: Pt[][], bands: Pt[][] = []): void {
    this.open = new Map();
    const e = PLAN_ROOM_PX, hits = (b: Box, c: Box) => Math.min(b[2], c[2]) > Math.max(b[0], c[0]) && Math.min(b[3], c[3]) > Math.max(b[1], c[1]);
    const queue = this.queue.splice(0), places = queue.filter((q) => q.rank === PLACE_RANK && q.o.rot === undefined && (q.o.alpha ?? 1) > FAINT).map((q) => ownBox(d, q));
    for (const q of queue) {
      if (!planned(q) || q.o.gone || (q.o.alpha ?? 1) <= FAINT) continue;
      const cands: Cand[] = [], owner = q.o.owner, near = isPlace(q.rank) || !!q.o.avoid;
      const mineOwn = owner === undefined ? [] : bodies.filter((p) => d.ownerOf.get(p) === owner);
      const otherGuns = owner === undefined ? [] : bodies.filter((p) => d.guns.has(p) && d.ownerOf.get(p) !== owner);
      const unit = unitOf(q), side = unit === undefined ? undefined : d.marks.find((m) => m.id === unit)?.side;
      const foeLines = side === undefined ? [] : d.heldBy.filter((l) => l.side !== side).map((l) => l.pts);
      const tries = q.o.spots ? 0 : labelTries(q.o.alts ?? [], 1, owner !== undefined).filter((x) => !x.strict).length;
      const ids = [...(q.o.spots ?? []).map((_, k) => k), ...(q.o.lead?.spots ?? []).map((_, k) => LEAD_ID + k), ...Array.from({ length: tries }, (_, k) => TRY_ID + k)];
      ids.forEach((id, order) => {
        const c0 = spotAt(d, q, id, chrome);
        if (!c0) return;
        const slid = chrome.some((c) => hits(c0.box, c)) && !c0.line;
        for (const c of slid ? [spotAt(d, q, id + SLIDE_ID, chrome), spotAt(d, q, id + 2 * SLIDE_ID, chrome)] : [c0]) {
          if (!c) continue;
          const b = c.box, r: Box = [b[0] - e, b[1] - e, b[2] + e, b[3] + e];
          if (q.o.serif && (b[0] < 0 || b[2] > d.W)) continue;
          if (q.o.fits && !q.o.fits(b)) continue;
          if (chrome.some((k) => hits(b, k))) continue;
          if (mineOwn.length && coveredShare(b, mineOwn) > OWN_SHARE) continue;
          const onAny = (x: Box) => (owner !== undefined && bodies.some((p) => { const o = d.ownerOf.get(p); return o !== undefined && o !== owner && rectHitsPoly(x, p); })) ||
            (near && (bodies.some((p) => rectHitsPoly(x, p)) || bands.some((p) => rectHitsPoly(x, p)))) || (!!q.o.names && d.works.some((p) => rectHitsPoly(x, p)));
          const tight = onAny(r), over = tight && onAny(b);
          if (over && (!q.o.soft || c.line)) continue;
          if (c.line && !leadClear(d, [q.x, q.y], c.line, chrome, [], bodies, owner)) continue;
          const s = unit === undefined ? null : standOf(b, unit, d.marks);
          if (c.line ? s?.onEnemy && q.rank !== SAID_RANK : !readsOwn(s)) continue;
          if (!c.line && s && s.own > 0) c.gap = s.gap;
          const shaky = c.line ? !!s?.onEnemy : !readsOwn(s, STAND_PX - PLAN_ROOM_PX) && s!.other < Infinity;
          const own = mineOwn.some((p) => rectHitsPoly(b, p));
          const byGuns = (x: Box) => owner !== undefined && otherGuns.some((p) => rectHitsPoly(grown(x, FOE_TOUCH_PX), p));
          const gun = owner !== undefined && bodies.some((p) => d.guns.has(p) && rectHitsPoly(b, p));
          const cost = order * 0.002 + (q.o.usual !== undefined && order >= q.o.usual ? LAST_COST : 0) + (q.o.offPaths && pathHitsBox(d.paths, b) ? PATH_COST : 0) + (gun ? GUN_COST : 0) + (q.o.clear ? struckCost(struck(ownBox(d, q), b, d.held, d.heldGap)) : 0) + (q.ground && d.signs.some((k) => boxesMeet(b, k)) ? SIGN_COST : 0) + (over || (c.line && shaky) ? 0.5 : tight || shaky ? TIGHT_COST : 0) + (own ? 0.15 : 0) + (c.line ? 0.12 : 0) + (q.o.names && !nearestLine(b, q.o.names) ? FAR_LINE_COST : 0) + (q.o.names && (q.o.names.rest.some((l) => lineGap(b, l) === 0) || !nearestLine(b, { own: q.o.names.own, rest: q.o.names.foes })) ? CROSS_LINE_COST : 0) + (q.o.names && places.some((k) => boxesMeet(b, k)) ? OVER_PLACE_COST : 0) + (slid ? 0.05 : 0);
          // Standing by the other side, on its line, or on a ring never costs a name more than hiding
          // it would.
          const bad = (s && s.foe < Infinity ? FOE_COST + (s.foe < FOE_TOUCH_PX ? FOE_TOUCH_COST : 0) : 0) + (foeLines.some((l) => lineGap(b, l) === 0 || (!!c.line && crosses(c.line, l))) ? FOE_LINE_COST : 0) + (unit !== undefined && d.signs.some((k) => boxesMeet(b, k)) ? SIGN_COST : 0) + (byGuns(b) ? FOE_TOUCH_COST : 0);
          const most = isSaid(q.rank) ? SAID_FOE_MOST : FOE_MOST;
          cands.push({ ...c, cost: cost + Math.min(bad, Math.max(0, most - cost)), room: q.o.keep ? grown(b, q.o.keep) : undefined });
        }
      });
      this.open.set(q.key, { rank: q.rank, i: q.i, cands });
    }
  }
}

/** seatCaption sets the caption's box for the input's own time, which drawFrame reads a frame
 * behind. */
export function seatCaption(input: DrawInput, fs: FrameState): void {
  const { chapter: ch } = input, d = new Drawer(input.g, input.width, input.height, input.project, frameOf(input.scene, ch));
  fs.captionBox = drawCaption(d, ch, input.t, new Map((ch.marks ?? []).map((m) => [m.id, m]))).box;
}

/** rectHitsPoly reports whether a label box touches a screen outline. */
function rectHitsPoly(b: Box, pts: Pt[]): boolean {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  if (x1 < b[0] || x0 > b[2] || y1 < b[1] || y0 > b[3]) return false;
  const inside = (px: number, py: number) => {
    let c = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  if (inside((b[0] + b[2]) / 2, (b[1] + b[3]) / 2) || inside(b[0], b[1]) || inside(b[2], b[3])) return true;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [ax, ay] = pts[j], [bx, by] = pts[i];
    let t0 = 0, t1 = 1, ok = true;
    for (const [p, q] of [[ax - bx, ax - b[0]], [bx - ax, b[2] - ax], [ay - by, ay - b[1]], [by - ay, b[3] - ay]]) {
      if (p === 0) {
        if (q < 0) { ok = false; break; }
        continue;
      }
      const r = q / p;
      if (p < 0) {
        if (r > t1) { ok = false; break; }
        t0 = Math.max(t0, r);
      } else {
        if (r < t0) { ok = false; break; }
        t1 = Math.min(t1, r);
      }
    }
    if (ok) return true;
  }
  return false;
}

/** Drawer holds one frame's canvas, size, and projection, and the drawing primitives. */
export class Drawer {
  readonly g: CanvasRenderingContext2D;
  readonly W: number;
  readonly H: number;
  readonly f: Frame;
  readonly phone: boolean;
  /** Pixels per meter near the middle of the screen. */
  ppm = 0.2;
  /** halo is the width in px and the strength of the dark round a ground name. */
  halo: [number, number] = NAME_HALO;
  readonly outlines: Pt[][] = [];
  /** owner names the unit whose body is being drawn, and ownerOf the unit each body outline
   * belongs to, so a unit's name keeps off every body but its own. */
  owner: string | undefined;
  readonly ownerOf = new WeakMap<Pt[], string>();
  /** guns holds the outlines that are batteries, which a unit's name keeps off while it can. */
  readonly guns = new WeakSet<Pt[]>();
  /** lines holds the outlines of long thin marks, such as obstacle bands, that labels keep off
   * but leader lines may cross. */
  readonly lines: Pt[][] = [];
  /** works holds the outlines of breastworks, which draw over a held line's name, so it keeps off them. */
  readonly works: Pt[][] = [];
  /** paths holds the dashed routes drawn now, on the screen. */
  paths: Pt[][] = [];
  /** held holds the held lines of the camera's whole view, on the screen now, and heldGap the room in
   * px a place name keeps from the middle of one. */
  held: Pt[][] = [];
  heldGap = 0;
  /** heldBy is held with the side that holds each line. */
  heldBy: HeldRun[] = [];
  /** signs holds the boxes of the marks drawn over the ground: a fall's ring and a person's badge. A
   * ground name stands off them while it has another spot. */
  readonly signs: Box[] = [];
  /** marks holds what each unit draws, and names each unit's name by its id. */
  readonly marks: UnitMark[] = [];
  names = new Map<string, string | undefined>();
  /** strokes holds the works drawn as lines, such as walls and wire, which the edge words keep off. */
  readonly strokes: Pt[][] = [];
  private readonly project: Project;

  constructor(g: CanvasRenderingContext2D, W: number, H: number, project: Project, f: Frame) {
    this.g = g;
    this.W = W;
    this.H = H;
    this.project = project;
    this.f = f;
    this.phone = W < PHONE_PX;
  }

  /** P projects frame meters to the screen. */
  P(x: number, y: number): Pt {
    const [lat, lon] = toLatLon(this.f, x, y);
    return this.project(lon, lat);
  }

  /** onto returns a drawer on the same canvas for things that do not stand on the ground, placed by project
   * at ppm pixels a meter. */
  onto(project: Project, ppm: number): Drawer {
    const d = new Drawer(this.g, this.W, this.H, project, this.f);
    d.ppm = ppm;
    return d;
  }

  /** PG projects a point to the screen. */
  PG(p: LatLon): Pt {
    return this.project(p[1], p[0]);
  }

  /** cut projects a line of frame points and returns the runs of it in front of the camera. */
  cut(pts: Pt[], closed = false): Pt[][] {
    return cutLine(pts, (p) => this.P(p[0], p[1]), this.H, closed);
  }

  /** cutG projects a line of places and returns the runs of it in front of the camera. */
  cutG(pts: LatLon[], closed = false): Pt[][] {
    return this.cut(pts.map((p) => toXY(this.f, p)), closed);
  }

  /** ring projects a closed outline, cut where it passes behind the camera, and is empty when all
   * of it does. */
  ring(pts: Pt[]): Pt[] {
    return this.cut(pts, true)[0] ?? [];
  }

  /** mark notes what a unit draws at a strength, so a name stands nearest its own unit. */
  mark(id: string, side: string, pts: Pt[], alpha: number, kind: { open?: boolean; thing?: boolean } = {}): void {
    if (pts.length && alpha > 0.02) this.marks.push({ id, name: this.names.get(id), side, pts, box: ptsBox(pts), faint: alpha <= 0.3, ...kind });
  }

  /** measure sets the pixels per meter from 200 m across the given frame point, and leaves it as it
   * is when that ground is behind the camera. */
  measure(at: Pt): void {
    const a = this.P(at[0] - 100, at[1]), b = this.P(at[0] + 100, at[1]);
    if (!inView(a, this.H) || !inView(b, this.H)) return;
    this.ppm = Math.hypot(b[0] - a[0], b[1] - a[1]) / 200 || this.ppm;
  }

  /** poly traces frame points as a path. */
  poly(pts: Pt[], close = true): void {
    this.trace(this.cut(pts, close), close);
  }

  /** trace traces runs of screen points as one path. */
  trace(runs: Pt[][], close = false): void {
    const g = this.g;
    g.beginPath();
    for (const r of runs) {
      r.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      if (close) g.closePath();
    }
  }

  /** note keeps a body's outline on screen, for the labels to stand by and keep off. by is the outline
   * they stand by, where it is not the one drawn. */
  note(ring: Pt[], side: string, alpha: number, by?: Pt[]): void {
    const o = alpha > 0.02 ? this.ring(ring) : [];
    if (this.owner !== undefined) this.mark(this.owner, side, by && o.length ? this.ring(by) : o, alpha);
    if (alpha > 0.3) {
      if (o.length) this.outlines.push(o);
      if (this.owner !== undefined) this.ownerOf.set(o, this.owner);
    }
  }

  /** fillBody fills an outline with its side's stroke, or the stroke given, and a soft shadow. */
  fillBody(pts: Outline, fill: string, alpha: number, dashed: boolean, side: string, stroke?: string): void {
    const g = this.g, ring = [...pts.front, ...pts.rear.slice().reverse()];
    this.note(ring, side, alpha);
    g.save();
    g.globalAlpha = alpha;
    this.poly(ring);
    g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 7; g.shadowOffsetX = 3; g.shadowOffsetY = 3.5;
    g.fillStyle = fill; g.fill(); g.shadowColor = 'transparent';
    g.lineJoin = 'round'; g.lineWidth = 2.2; g.strokeStyle = stroke ?? (side === 'u' ? '#0d1b3d' : '#2a0b08');
    if (dashed) g.setLineDash([5, 4]);
    g.stroke();
    g.restore();
  }

  /** light strokes a body's whole edge bright, with a glow about it, at a strength from 0 to 1. */
  light(pts: Outline, a: number): void {
    if (a > 0.01) this.glow(this.cut([...pts.front, ...pts.rear.slice().reverse()], true), a);
  }

  /** glow strokes screen outlines the same way. */
  glow(rings: Pt[][], a: number): void {
    if (a <= 0.01) return;
    const g = this.g;
    g.save(); g.globalAlpha = a; g.lineJoin = 'round';
    this.trace(rings, true);
    g.shadowColor = `rgba(${LIT_EDGE},0.9)`; g.shadowBlur = 9; g.strokeStyle = `rgb(${LIT_EDGE})`; g.lineWidth = LIT_EDGE_PX[this.phone ? 1 : 0];
    g.stroke();
    g.restore();
  }

  /** edge strokes an open line of frame points. */
  edge(pts: Pt[], color: string, w: number): void {
    const g = this.g;
    g.save(); g.strokeStyle = color; g.lineWidth = w; g.lineJoin = 'round';
    this.poly(pts, false); g.stroke(); g.restore();
  }

  /** smoke draws a soft puff of radius rM meters. */
  smoke(x: number, y: number, rM: number, a: number): void {
    if (a <= 0) return;
    const g = this.g, [sx, sy] = this.P(x, y), R = Math.max(6, rM * this.ppm);
    const gr = g.createRadialGradient(sx, sy, 0, sx, sy, R);
    gr.addColorStop(0, `rgba(244,241,232,${a})`); gr.addColorStop(0.6, `rgba(232,228,216,${a * 0.6})`); gr.addColorStop(1, 'rgba(232,228,216,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(sx, sy, R, 0, 7); g.fill();
  }

  /** labelFont sets the label font and returns the text as drawn and its size. */
  private labelFont(text: string, o: LabelOpts): [string, number] {
    const g = this.g, fs = (o.size ?? 13) * (this.phone ? 0.9 : 1);
    if (o.serif) {
      g.font = `${o.italic ? 'italic ' : ''}${fs}px ${SERIF}`;
      g.letterSpacing = o.caps ? '0.16em' : '0.06em';
      return [o.caps ? text.toUpperCase() : text, fs];
    }
    g.font = `600 ${fs}px ${SANS}`;
    g.letterSpacing = '0px';
    return [text, fs];
  }

  /** labelBox returns a label's screen box. */
  labelBox(text: string, x: number, y: number, o: LabelOpts): Box {
    const g = this.g;
    g.save();
    const [s, fs] = this.labelFont(text, o), tw = Math.max(g.measureText(s).width, o.was ? g.measureText(o.was.text).width : 0);
    g.restore();
    if (o.serif) return [x - tw / 2 - 5, y - fs * 0.95 - 2, x + tw / 2 + 5, y + fs * 0.35 + 2];
    return [x - tw / 2 - 6, y - fs / 2 - 4, x + tw / 2 + 6, y + fs / 2 + 4];
  }

  /** drawLabel draws a serif ground name or a sans tag on a dark pill. */
  drawLabel(text: string, x: number, y: number, o: LabelOpts): void {
    const g = this.g;
    g.save(); g.globalAlpha = o.alpha ?? 1; g.translate(x, y);
    if (o.rot) g.rotate(o.rot);
    const [s, fs] = this.labelFont(text, o);
    if (o.serif) {
      const [wide, dark] = this.halo;
      g.textAlign = 'center'; g.lineWidth = wide; g.strokeStyle = `rgba(14,20,13,${dark})`; g.fillStyle = o.fill ?? 'rgba(239,228,200,0.92)';
      g.lineJoin = 'round'; g.strokeText(s, 0, 0); g.fillText(s, 0, 0);
    } else if (o.inside) {
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
      // The body's own color, laid wide and faint and then close and full, clears its grain softly.
      g.strokeStyle = o.inside;
      for (const [w, a] of INSIDE_CLEAR) { g.globalAlpha = (o.alpha ?? 1) * a; g.lineWidth = w; g.strokeText(s, 0, 0.5); }
      g.globalAlpha = o.alpha ?? 1; g.fillStyle = MASS_NAME_INK; g.fillText(s, 0, 0.5);
    } else {
      const u = o.was?.u ?? 1, w = lerp(o.was ? g.measureText(o.was.text).width : 0, g.measureText(s).width, u) + 12, h = fs + 8;
      g.fillStyle = 'rgba(10,14,26,0.8)'; g.beginPath(); g.roundRect(-w / 2, -h / 2, w, h, 4); g.fill();
      g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
      const a = g.globalAlpha;
      if (o.was && u < 1) { g.globalAlpha = a * (1 - u); g.fillText(o.was.text, 0, 0.5); }
      if (u > 0) { g.globalAlpha = a * u; g.fillText(s, 0, 0.5); }
    }
    g.restore();
  }
}

/** INSIDE_CLEAR is the width in px and the strength of each stroke that clears the grain behind a name
 * set inside a body, from the faint outer one to the full inner one. */
const INSIDE_CLEAR: [number, number][] = [[17, 0.25], [13, 0.4], [9, 0.6], [5, 0.9]];

/** TIE_DOT_PX is the size of the dot a tied name's line ends in. */
const TIE_DOT_PX = 2.6;

/** drawTie draws the short line from a place to its name's words, with a dot on the place. */
function drawTie(d: Drawer, at: Pt, box: Box, alpha: number): void {
  const g = d.g, line = leadLine(at, box, 0);
  g.save(); g.globalAlpha = alpha; g.lineCap = 'round';
  for (const [w, style] of [[3, 'rgba(14,20,13,0.7)'], [1.2, 'rgba(239,228,200,0.9)']] as const) {
    if (line) { g.beginPath(); g.moveTo(...at); g.lineTo(...line[1]); g.lineWidth = w; g.strokeStyle = style; g.stroke(); }
    g.beginPath(); g.arc(at[0], at[1], TIE_DOT_PX + (w > 2 ? 1 : 0), 0, 7); g.fillStyle = style; g.fill();
  }
  g.restore();
}

/** upright turns a text angle so the text never reads upside down. */
function upright(a: number): number {
  while (a > Math.PI / 2) a -= Math.PI;
  while (a < -Math.PI / 2) a += Math.PI;
  return a;
}

/** wallOf returns the wall fixture, if the chapter has one. */
function wallOf(ch: Chapter): Fixture | undefined {
  return ch.fixtures?.find((fx) => fx.kind === 'wall' && fx.line && fx.line.length > 1);
}

/** nearLine reports the distance in meters from a point to a polyline in frame meters. */
function nearLine(p: Pt, line: Pt[]): number {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1], [bx, by] = line[i], dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
    const u = l > 0 ? clamp(((p[0] - ax) * dx + (p[1] - ay) * dy) / l) : 0;
    best = Math.min(best, Math.hypot(p[0] - ax - u * dx, p[1] - ay - u * dy));
  }
  return best;
}

/** LABEL_LINE_PX is the room from one line of a fixture's name to the next. It holds a line's box
 * whole, so the lines never crowd each other out. */
const LABEL_LINE_PX = 19;

/** TRACK is the fixture kind of a dirt track cut into the ground. TRACK_HALF_M is half its width in
 * meters, and TRACK_HALF_PX the least that draws as, on a desk and on a phone. */
const TRACK = 'track';
const TRACK_HALF_M = 4;
const TRACK_HALF_PX: [number, number] = [3.4, 2.8];

/** drawTrack draws the first share of a dirt track as turned earth: a dark bank at each uneven
 * edge and a brown bed. */
function drawTrack(d: Drawer, line: Pt[], share: number): void {
  const g = d.g, half = Math.max(TRACK_HALF_M, TRACK_HALF_PX[d.phone ? 1 : 0] / Math.max(d.ppm, 1e-9));
  g.save(); g.lineJoin = 'round';
  for (const [h, style] of [[half * 1.5, 'rgba(44,29,14,0.75)'], [half, '#9a6a3c'], [half * 0.35, 'rgba(196,150,98,0.55)']] as [number, string][]) {
    const ring = trackRing(line, share, h);
    if (!ring.length) break;
    g.fillStyle = style; d.poly(ring); g.fill();
  }
  g.restore();
}

/** TRENCH_INK is a trench's earth as r, g, b. It brightens to twice that while a sentence speaks of
 * it. */
const TRENCH_INK = [92, 74, 48];
/** LIT_EDGE is the bright edge of a lit body as r, g, b, and LIT_EDGE_PX its width on a desk and on a
 * phone. */
const LIT_EDGE = '255,240,196';
const LIT_EDGE_PX: [number, number] = [3, 1.9];

/** ROAD is the fixture kind of a road of the day lit over the ground's own, and ROAD_PX how wide it
 * draws. */
const ROAD = 'road';
const ROAD_PX = 2.4;

/** drawRoads lights each road from its far end in, in the warm cream of the ground's roads, which the
 * night dims and these are not. They share one path, so roads that share a street are no brighter. */
function drawRoads(d: Drawer, ch: Chapter, t: number, f: Frame): void {
  const g = d.g, runs = (ch.fixtures ?? []).filter((fx) => fx.kind === ROAD).flatMap((fx) => {
    const part = linePart((fx.line ?? []).map((p) => toXY(f, p)), fx.laid ? io(seg(t, fx.laid[0], fx.laid[1])) : 1);
    return part.length ? d.cut(part) : [];
  });
  if (!runs.length) return;
  g.save(); g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = ROAD_PX; g.strokeStyle = '#d9c48e';
  d.trace(runs); g.stroke(); g.restore();
}

/** FENCE is the fixture kind of a fence the men had to cross. FENCE_PX is how wide its rail draws and
 * how big a post is, at rest and lit, FENCE_POST_M how far apart the posts stand, which is ours, and
 * FENCE_POST_GAP_PX the least room between two of them on the screen: any closer and only the rail draws. */
const FENCE = 'fence';
const FENCE_PX: [number, number] = [1.1, 1.8];
const FENCE_POST_M = 24;
const FENCE_POST_GAP_PX = 4;

/** drawFences draws each fence as a pale rail with posts over a dark edge, brighter while a sentence
 * speaks of it. */
function drawFences(d: Drawer, ch: Chapter, t: number, f: Frame): void {
  const g = d.g;
  for (const fx of ch.fixtures ?? []) {
    if (fx.kind !== FENCE) continue;
    const line = (fx.line ?? []).map((p) => toXY(f, p)), lit = litAt(fx.lit, t, ch.endMs), px = lerp(FENCE_PX[0], FENCE_PX[1], lit), runs = d.cut(line);
    g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
    for (const [more, style] of [[2, `rgba(20,14,8,${lerp(0.4, 0.75, lit)})`], [0, `rgba(${LIT_EDGE},${lerp(0.5, 1, lit)})`]] as [number, string][]) {
      g.lineWidth = px + more; g.strokeStyle = style; d.trace(runs); g.stroke();
      if (FENCE_POST_M * d.ppm < FENCE_POST_GAP_PX) continue;
      g.fillStyle = style;
      for (const [x, y] of postsAlong(line, FENCE_POST_M).map((p) => d.P(p[0], p[1]))) {
        if (!inView([x, y], d.H)) continue;
        g.beginPath(); g.arc(x, y, px + more / 2, 0, 7); g.fill();
      }
    }
    g.restore();
  }
}

/** TRAIL is the fixture kind of a way people took over open ground, TRAIL_PX how wide its dashes draw,
 * and TRAIL_DASH_PX their length and the ground between them. */
const TRAIL = 'trail';
const TRAIL_PX = 2;
const TRAIL_DASH_PX = [9, 7];

/** drawTrails traces each trail from its first point to its last as a pale dashed line with a dark
 * edge, which fades once it is gone. */
function drawTrails(d: Drawer, ch: Chapter, t: number, f: Frame): void {
  const g = d.g;
  for (const fx of ch.fixtures ?? []) {
    const alpha = fx.gone ? 1 - seg(t, fx.gone[0], fx.gone[1]) : 1;
    if (fx.kind !== TRAIL || alpha <= 0) continue;
    const part = linePart((fx.line ?? []).map((p) => toXY(f, p)), fx.laid ? seg(t, fx.laid[0], fx.laid[1]) : 1);
    if (!part.length) continue;
    g.save(); g.globalAlpha = alpha; g.lineCap = 'round'; g.lineJoin = 'round'; g.setLineDash(TRAIL_DASH_PX);
    for (const [more, style] of [[2, 'rgba(20,14,8,0.6)'], [0, 'rgba(250,236,214,0.92)']] as [number, string][]) {
      g.lineWidth = TRAIL_PX + more; g.strokeStyle = style; d.trace(d.cut(part)); g.stroke();
    }
    g.restore();
  }
}

/** drawTents draws each camp's tents, the first share of them while they go up. A name on the ground
 * keeps off them. */
function drawTents(d: Drawer, ch: Chapter, t: number, f: Frame): void {
  const show = tentsAlpha(d.ppm), px = TENT_PX[d.phone ? 1 : 0], g = d.g;
  if (show <= 0) return;
  g.save(); g.globalAlpha = show; g.fillStyle = TENT;
  for (const fx of ch.fixtures ?? []) {
    if (fx.kind !== TENTS_KIND || !fx.at) continue;
    const c = toXY(f, fx.at), all = tentSpots(d.ppm, px);
    const up = tentsUp(fx, t, all.length);
    for (const [e, n] of all.slice(0, up)) {
      const [x, y] = d.P(c[0] + e, c[1] + n);
      g.beginPath(); g.moveTo(x, y - px / 2); g.lineTo(x + px / 2, y + px / 2); g.lineTo(x - px / 2, y + px / 2); g.closePath(); g.fill();
      d.outlines.push([[x - px / 2, y - px / 2], [x + px / 2, y - px / 2], [x + px / 2, y + px / 2], [x - px / 2, y + px / 2]]);
    }
  }
  g.restore();
}

/** drawGround draws place names, ground names, and fixtures. Its labels lay out a frame behind. */
export function drawGround(d: Drawer, L: LabelLayer, ch: Chapter, t: number, f: Frame): void {
  const g = d.g;
  L.ground = true;
  const said = placesIn(ch)[sentenceAt(ch.sentences, t)];
  // A track goes down first, so every name on the ground reads over it.
  for (const fx of ch.fixtures ?? []) if (fx.kind === TRACK) drawTrack(d, (fx.line ?? []).map((p) => toXY(f, p)), fx.laid ? seg(t, fx.laid[0], fx.laid[1]) : 1);
  drawRoads(d, ch, t, f);
  drawFences(d, ch, t, f);
  drawTrails(d, ch, t, f);
  drawTents(d, ch, t, f);
  for (const p of ch.places ?? []) {
    if (p.wideLabel && d.phone) continue;
    const at = d.PG(wideOr(p, d.phone)), [x, y] = p.words ? d.PG(p.words) : at;
    const alpha = windowAlpha(p.labels, t, PLACE_FADE_MS, ch.endMs);
    if (alpha <= 0 || !(x > -80 && x < d.W + 80 && y > -20 && y < d.H + 20)) continue;
    // Out of view, a place that asks for an edge word has only that, never its name on the map too.
    if (p.edge && edgeToward(at, d.W, d.H)) continue;
    const o: LabelOpts = { serif: true, caps: true, size: p.size, alpha, tie: p.words && at }, spoken = !!said?.has(p.text);
    if (spoken || (!p.words && L.view)) Object.assign(o, placeRoom(d, p.text, o, spoken));
    L.add(d, p.text, p.beside ? x + besideShift(d.labelBox(p.text, 0, 0, o), d.phone) : x, y, o, spoken ? SAID_PLACE_RANK : PLACE_RANK);
  }
  for (const n of ch.names ?? []) {
    const alpha = windowAlpha(n.labels, t, PLACE_FADE_MS, ch.endMs);
    if (alpha <= 0) continue;
    const a = d.PG(n.a), b = d.PG(n.b), [x, y] = d.PG(n.at ?? [(n.a[0] + n.b[0]) / 2, (n.a[1] + n.b[1]) / 2]);
    const lead = n.text === ch.title || !!said?.has(n.text), rot = upright(Math.atan2(b[1] - a[1], b[0] - a[0]));
    const road = n.kind !== 'ridge', fill = n.kind === 'river' ? (n.size ? 'rgba(218,237,248,0.98)' : 'rgba(178,210,228,0.9)') : road ? 'rgba(232,214,170,0.82)' : undefined;
    L.add(d, n.text, x, y, { serif: true, italic: true, size: n.size ?? (road ? 12 : 15), alpha, rot, fill, slides: lead ? slidesOf(d, n, [x, y], rot) : undefined }, lead ? LEAD_LONG_NAME_RANK : L.view ? LONG_NAME_RANK : PLACE_RANK);
  }
  const contact = ch.holds?.[0]?.t;
  for (const fx of ch.fixtures ?? []) {
    const la = windowAlpha(fx.labels, t, 1, ch.endMs);
    const line = (fx.line ?? []).map((p) => toXY(f, p));
    if (fx.kind === 'house' && fx.at) {
      const [x, y] = d.PG(fx.at);
      g.save(); g.translate(x, y); g.fillStyle = '#efe4c8'; g.strokeStyle = '#1a1c12'; g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(-7, 6); g.lineTo(-7, -1); g.lineTo(0, -7); g.lineTo(7, -1); g.lineTo(7, 6); g.closePath(); g.fill(); g.stroke(); g.restore();
      // A ground label never covers a house, its own included.
      d.outlines.push([[x - 7, y - 7], [x + 7, y - 7], [x + 7, y + 6], [x - 7, y + 6]]);
      if (fx.label && la > 0) L.add(d, fx.label, x, y + 18, { serif: true, caps: true, size: 10.5, alpha: la, alts: [-34] }, 1);
    } else if (fx.kind === 'trench' && line.length > 1) {
      const lit = litAt(fx.lit, t, ch.endMs);
      g.save(); g.lineJoin = 'round'; g.lineCap = 'round';
      g.strokeStyle = '#120e08'; g.lineWidth = Math.max(6, 22 * d.ppm); d.poly(line, false); g.stroke();
      g.strokeStyle = `rgb(${TRENCH_INK.map((c) => Math.round(c * (1 + lit))).join(',')})`; g.lineWidth = Math.max(3, 12 * d.ppm); d.poly(line, false); g.stroke();
      g.strokeStyle = `rgba(226,211,168,${lerp(0.55, 1, lit)})`; g.lineWidth = lerp(1, 1.6, lit); g.setLineDash([2, 4]); d.poly(line, false); g.stroke();
      g.restore();
      const half = Math.max(3, 11 * d.ppm);
      for (const run of d.cut(line)) for (let i = 1; i < run.length; i++) {
        const [ax, ay] = run[i - 1], [bx, by] = run[i], n = Math.hypot(bx - ax, by - ay) || 1, nx = (-(by - ay) / n) * half, ny = ((bx - ax) / n) * half;
        d.works.push([[ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny], [ax - nx, ay - ny]]);
      }
      const apart = placeNameLines(d, fx)[0];
      if (apart && la > 0) {
        const tie = nearestOn([apart.x, apart.y], line.map((p) => d.P(p[0], p[1])));
        L.add(d, apart.text, apart.x, apart.y, { ...PLACE_NAME, id: fx.id, alpha: la, avoid: true, spots: [[0, 0, 0]], tie }, WORKS_RANK);
      } else if (fx.label && la > 0) {
        const m = line[Math.min(1, line.length - 1)], [x, y] = d.P(m[0] + 45, m[1] + 62);
        L.add(d, fx.label, x, y, { serif: true, caps: true, size: 10.5, alpha: la }, 1);
      }
    } else if (fx.kind === 'wall' && line.length > 1) {
      const flash = contact !== undefined && t >= contact ? Math.max(0, 1 - (t - contact) / 380) : 0;
      g.save(); g.lineJoin = 'miter';
      g.strokeStyle = 'rgba(63,125,232,0.3)'; g.lineWidth = 10; g.filter = 'blur(3px)'; d.poly(line, false); g.stroke(); g.filter = 'none';
      g.strokeStyle = '#14160f'; g.lineWidth = 6; d.poly(line, false); g.stroke();
      g.strokeStyle = '#e3dbc6'; g.lineWidth = 3.4; d.poly(line, false); g.stroke();
      g.strokeStyle = '#14160f'; g.lineWidth = 3.4; g.setLineDash([1.2, 5]); d.poly(line, false); g.stroke(); g.setLineDash([]);
      if (flash > 0) { g.strokeStyle = `rgba(255,255,255,${flash})`; g.lineWidth = 6 + 8 * flash; d.poly(line.slice(0, 3), false); g.stroke(); }
      g.restore();
      if (fx.label && la > 0) {
        const [x, y] = d.P(line[0][0] - 30, line[0][1] - 10);
        L.add(d, fx.label, x, y + 14, { serif: true, caps: true, size: 10.5, alpha: la }, 1);
      }
    } else if (fx.kind === 'copse' && fx.at) {
      const c = toXY(f, fx.at);
      for (let i = 0; i < 6; i++) {
        const [x, y] = d.P(c[0] + (hash(i) - 0.5) * 50, c[1] + (hash(i + 9) - 0.5) * 40), r = Math.max(4, 11 * d.ppm);
        g.fillStyle = '#0b1810'; g.beginPath(); g.arc(x + 1.5, y + 2, r, 0, 7); g.fill();
        g.fillStyle = i % 2 ? '#2f5a34' : '#3d6b3f'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
      }
      if (fx.label && la > 0) {
        const [x, y] = d.P(c[0] + 70, c[1] + 10);
        L.add(d, fx.label, x + 34, y, { serif: true, caps: true, size: 10.5, alpha: la }, 1);
      }
    } else if (!isPlot(fx) && fx.kind !== CAMP_KIND && fx.at && fx.label && la > 0) {
      const lines = placeNameLines(d, fx);
      const o: LabelOpts = { ...PLACE_NAME, alpha: la, group: lines.length > 1 ? fx.id : undefined };
      const spoken = fx.kind === 'label' && lines.length === 1 && !!said?.has(fx.label);
      if (spoken || (L.view && fx.kind === 'label' && lines.length === 1)) Object.assign(o, placeRoom(d, fx.label, o, spoken));
      for (const l of lines) L.add(d, l.text, l.x, l.y, o, spoken ? SAID_PLACE_RANK : PLACE_RANK);
    }
  }
  L.ground = false;
}

/** slidesOf returns the shifts from its own place a name set along a ridge, road, or stream may take:
 * its own place first, then places on and beside the line, best first. */
function slidesOf(d: Drawer, n: GroundName, [x, y]: Pt, rot: number): Pt[] {
  const nx = -Math.sin(rot), ny = Math.cos(rot), beside = (px: number, py: number) => SLIDE_OFFS_PX.map((o): Pt => [px + nx * o, py + ny * o]);
  return [...beside(0, 0), ...SLIDE_SHARES.flatMap((u) => {
    const [px, py] = d.PG([lerp(n.a[0], n.b[0], u), lerp(n.a[1], n.b[1], u)]);
    return beside(px - x, py - y);
  })];
}

/** placeRoom returns the spots a place name may take. One the sentence says takes any of them. Any
 * other takes its usual ones, and those beside it only to stand clear of a held line. */
function placeRoom(d: Drawer, text: string, o: LabelOpts, spoken: boolean): Pick<LabelOpts, 'spots' | 'usual' | 'clear'> {
  const b = d.labelBox(text, 0, 0, o), spots = placeSpots((b[1] + b[3]) / 2, b[3] - b[1] + 3);
  return { spots, usual: PLACE_SPOTS, clear: { plain: spoken ? spots.length : PLACE_SPOTS } };
}

/** PLACE_NAME is how a labeled place's name is set. */
const PLACE_NAME: LabelOpts = { serif: true, caps: true, size: 10.5 };

/** placeNameLines returns the lines of a labeled place's name and the middle of each. */
function placeNameLines(d: Drawer, fx: Fixture): { text: string; x: number; y: number }[] {
  const at = d.phone ? fx.at : fx.wideAt ?? fx.at;
  if (!at || !fx.label) return [];
  const [x, y] = d.PG(at), lines = fx.label.split('\n');
  return lines.map((text, i) => ({ text, x, y: y + (i - (lines.length - 1) / 2) * LABEL_LINE_PX }));
}

/** PLOT_NAME is how a section's name is set, and PLOT_NAME_FADE_MS how long it takes to fade. */
const PLOT_NAME: LabelOpts = { serif: true, caps: true, size: 9.5 };
const PLOT_NAME_FADE_MS = 300;
/** PLOT_NAME_RANK sets section names over other place names, since each must show. */
const PLOT_NAME_RANK = 1.2;

/** drawPlots draws a cemetery's sections: each one's ground, its graves as faint outlines, a pale
 * headstone where one is raised, and the names, clear of the other places named. From too far off to
 * tell the rows apart, each is a pale shape, whiter over the rows that have their stones. */
function drawPlots(d: Drawer, L: LabelLayer, ch: Chapter, t: number, chrome: Box[], fs: FrameState): void {
  const plots = (ch.fixtures ?? []).filter(isPlot).filter((fx) => plotAt(fx, t).laid > 0);
  if (!plots.length) return;
  // The scale across the rings' center. A tilted shot foreshortens the way into the screen.
  const [clat, clon] = plots[0].wedge.center, step = 20, [x, y] = d.PG([clat, clon]);
  const [ex, ey] = d.PG([clat, clon + step / (111320 * Math.cos((clat * Math.PI) / 180))]), [nx, ny] = d.PG([clat + step / 111320, clon]);
  const ppm = Math.max(Math.hypot(ex - x, ey - y), Math.hypot(nx - x, ny - y)) / step;
  const show = plotScaleAlpha(ppm), far = plotFarAlpha(ppm), grow = plotGrowth(Math.max(...plots.map((fx) => fx.wedge.r[1])), ppm);
  const g = d.g, per = gravesPerStone(ppm);
  // A stone for several graves takes the room of about two, so it still reads as a stone.
  const w = Math.max(1, (per > 1 ? 1.35 : 0.5) * ppm), h = Math.max(1.6, (per > 1 ? 2.1 : 1.15) * ppm);
  const lots = plots.map((fx) => {
    const wedge = { ...fx.wedge, r: fx.wedge.r.map((r) => r * grow) as [number, number] };
    return { fx, wedge, st: plotAt(fx, t), rings: d.cutG(wedgeOutline(wedge), true) };
  });
  g.save(); g.lineJoin = 'round';
  // The dark edge of every section goes down before any fill, so none darkens the one beside it.
  if (far > 0) {
    for (const { st, rings } of lots) { g.globalAlpha = st.laid * far; d.trace(rings, true); g.strokeStyle = 'rgba(18,24,14,0.85)'; g.lineWidth = 3; g.stroke(); }
    for (const { st, wedge, rings } of lots) {
      g.globalAlpha = st.laid * far;
      d.trace(rings, true); g.fillStyle = '#b9b294'; g.fill();
      if (st.share > 0) { d.trace(d.cutG(wedgeOutline(wedge, st.share), true), true); g.fillStyle = '#f8f3e4'; g.fill(); }
    }
  }
  for (const { fx, st, rings } of lots) {
    d.outlines.push(...rings);
    if (show <= 0) continue;
    g.globalAlpha = st.laid * show;
    d.trace(rings, true); g.fillStyle = 'rgba(38,52,30,0.5)'; g.fill();
    g.strokeStyle = 'rgba(236,226,198,0.5)'; g.lineWidth = 1; g.stroke();
    const raised = raisedStones(fx, st.share, per), up = new Path2D(), shade = new Path2D(), open = new Path2D();
    for (const row of stoneRows(fx, per)) {
      const line = row.line.map((p) => d.PG(p)), last = line.length - 1;
      if (!line.every((p) => inView(p, d.H))) continue;
      for (let i = 0; i < row.stones; i++) {
        const u = ((i + 0.5) / row.stones) * last, k = Math.min(last - 1, Math.floor(u)), v = u - k;
        const sx = lerp(line[k][0], line[k + 1][0], v) - w / 2, sy = lerp(line[k][1], line[k + 1][1], v) - h;
        if (row.first + i >= raised) { open.rect(sx, sy, w, h); continue; }
        shade.rect(sx + w * 0.35, sy + h * 0.2, w, h * 0.9);
        up.rect(sx, sy, w, h);
      }
    }
    g.strokeStyle = 'rgba(236,226,198,0.4)'; g.lineWidth = 0.5; g.stroke(open);
    g.fillStyle = 'rgba(12,16,10,0.55)'; g.fill(shade);
    g.fillStyle = '#f4eedd'; g.fill(up);
  }
  g.restore();

  const win = plots[0].labels?.find(([from, to]) => t >= from && t <= to);
  const size = (fx: Fixture): [number, number] => { const b = d.labelBox(fx.label ?? '', 0, 0, PLOT_NAME); return [b[2] - b[0], b[3] - b[1]]; };
  // A name is drawn from its baseline, which sits under the middle of its box.
  const flat = d.labelBox('', 0, 0, PLOT_NAME), drop = -(flat[1] + flat[3]) / 2;
  const titles = (ch.fixtures ?? []).filter((fx) => fx.kind === 'label' && windowAlpha(fx.labels, t, 1, ch.endMs) > 0);
  const blocked = [...chrome, ...titles.flatMap((fx) => placeNameLines(d, fx).map((l) => d.labelBox(l.text, l.x, l.y, PLACE_NAME)))];
  // The search for room is slow, so it runs again only when the camera or what the names keep off moves.
  const key = win ? [d.W, d.H, plots.length, x, y, ex, ey, nx, ny, ...blocked.flat()].map(Math.round).join() : '';
  if (win && fs.plotNames?.key !== key) {
    fs.plotNames = { key, placed: placePlotNames(plots, (lon, lat) => d.PG([lat, lon]), [d.W, d.H], blocked, size) };
  }
  const placed = win ? fs.plotNames?.placed : undefined;
  const spots = new Map(placed?.names.map((n) => [n.id, n]));
  // Every name is queued each frame, a hidden one at no strength, so names alike keep their order.
  for (const fx of plots) {
    const n = spots.get(fx.id), al = n && win ? show * turnAlpha(n.turn, placed!.turns, win[0], win[1], t, PLOT_NAME_FADE_MS) : 0;
    const [ax, ay] = n?.at ?? [0, 0];
    if (n?.lead && al > 0) {
      const [[lx, ly], [mx, my]] = n.lead;
      g.save(); g.globalAlpha = al; g.lineCap = 'round';
      g.beginPath(); g.moveTo(lx, ly); g.lineTo(mx, my);
      g.lineWidth = 2.6; g.strokeStyle = 'rgba(14,20,13,0.6)'; g.stroke(); g.lineWidth = 0.9; g.strokeStyle = 'rgba(239,228,200,0.9)'; g.stroke();
      g.beginPath(); g.arc(lx, ly, 2, 0, 7); g.fillStyle = '#efe4c8'; g.fill();
      g.restore();
    }
    L.add(d, fx.label ?? '', ax, ay + drop, { ...PLOT_NAME, id: fx.id, alpha: al, spots: [[0, 0, 0]] }, PLOT_NAME_RANK);
  }
}

/** ROUTE_DASH is the dash of a march route's path between towns, which is drawn by us. */
const ROUTE_DASH = [9, 6];

/** sideInk returns a side's color as r, g, b: the scene's own color for the side, or the line
 * era's blue and red. */
function sideInk(scene: Scene, side: string): [number, number, number] {
  const c = scene.sides[side]?.color;
  if (c && /^#[0-9a-f]{6}$/i.test(c)) return [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as [number, number, number];
  return side === 'u' ? [63, 125, 232] : [220, 74, 60];
}

/** LINE_RED and LINE_DULL are the red of the line eras, steady and wavering. */
const LINE_RED: [number, number, number] = [220, 74, 60], LINE_DULL: [number, number, number] = [168, 88, 78];

/** lineInk returns the fill of a body on the second side: the line eras' red, or on a scene where
 * no side is the Union the side's own color. Each dulls as the body wavers. */
function lineInk(scene: Scene, side: string, waver: number): number[] {
  const own = scene.sides.u ? LINE_RED : sideInk(scene, side), dull = scene.sides.u ? LINE_DULL : own.map((c) => c * 0.77);
  return own.map((c, i) => Math.round(lerp(c, dull[i], waver)));
}

/** MUSKET_PX is a musket dot's radius on a desk and on a phone, in px. */
const MUSKET_PX: [number, number] = [2.1, 1.7];

/** drawMusket draws each musket fire's dots in flight: small dots crossing both ways between the
 * two engaged bodies, or only from the piece when the fire is one way, each body's in its side's
 * color on a dark casing, only while both show. */
function drawMusket(d: Drawer, scene: Scene, ch: Chapter, states: Map<string, PieceAt>, t: number): void {
  const g = d.g, r = MUSKET_PX[d.phone ? 1 : 0];
  (ch.effects ?? []).forEach((e, n) => {
    if (e.kind !== 'fire' || e.weapon !== 'musket' || !e.piece || !e.target) return;
    const p = ch.pieces.find((q) => q.id === e.piece), q = ch.pieces.find((x) => x.id === e.target);
    const sp = p && states.get(p.id), sq = q && states.get(q.id);
    if (!p || !q || !sp || !sq) return;
    const al = Math.min(sp.alpha, sq.alpha);
    if (al < 0.05) return;
    for (const dot of musketDots(e.from, e.ms, n, e.oneWay === true, t)) {
      const [from, to, side] = dot.back ? [sq, sp, q.side] : [sp, sq, p.side];
      const a = frontPoint(from, dot.out, 2), b = frontPoint(to, dot.land, 0);
      const [x, y] = d.P(lerp(a[0], b[0], dot.u), lerp(a[1], b[1], dot.u));
      const fade = al * Math.min(1, dot.u / 0.12, (1 - dot.u) / 0.12);
      const [cr, cg, cb] = sideInk(scene, side);
      g.fillStyle = `rgba(10,14,26,${0.55 * fade})`;
      g.beginPath(); g.arc(x, y, r + 1, 0, 7); g.fill();
      g.fillStyle = `rgba(${cr},${cg},${cb},${fade})`;
      g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
  });
}

/** TOWN_RANK is a route town's name's rank: over a place name, so a town a row dates keeps its
 * name where a nearby place would take the room, and under a unit's name. While the sentence says
 * it, it takes SAID_TOWN_RANK, over the units said, since they have more spots. Inside a town's
 * priority windows it takes TOWN_FIRST_RANK, over route and unit names, said or not, and under
 * events. */
const TOWN_RANK = 1.5;
const TOWN_FIRST_RANK = 2.7;

/** TOWN_ROOM_PX is the room from a town's point to the near edge of its name's box, just past the
 * dot and its ring. */
const TOWN_ROOM_PX = 7;

/** ROUTE_LINE_PX is how far a route's name moves for a line of room. */
const ROUTE_LINE_PX = 24;

/** ROUTE_NUDGE_PX is how far down or up a route's name moves beside its head, to clear a town's name
 * just over or under it. */
const ROUTE_NUDGE_PX = 6;
/** ROUTE_NEAR are the short lines a route's name tries last: how far past the head's own spots the name
 * stands, and how far above level, in px. */
const ROUTE_NEAR = [[8, 20], [20, 15], [20, 12], [20, 9]];

/** RENAME_MS is how long a route's name takes to change to its next. */
const RENAME_MS = 700;

/** drawRoutes draws each march route as a headed ribbon: the path between reached towns dashed
 * and lighter, since it is ours, each reached town a solid dot, since a row places it, and a
 * solid head whose tip is the column's place, pointing the way it goes, with the route's name
 * beside it. Every town's name lies on the ground from the start, once however many routes meet
 * it and however often one comes back to it. A bare route has no town names and no dots. */
function drawRoutes(d: Drawer, L: LabelLayer, scene: Scene, ch: Chapter, t: number): void {
  const g = d.g, wide = d.phone ? 4 : 5, routes = ch.routes ?? [], now = sentenceAt(ch.sentences, t);
  const said = saidIn(ch)[now], saidTowns = placesIn(ch)[now];
  const ats = routes.map((r) => routeAt(r, t));
  // The town each head rests on, if any: the last one reached, while the head has not left it.
  const rests = ats.map((at) => (at.head && at.path.length === at.reached ? at.reached - 1 : -1));
  const towns = routeTowns(routes), dots = towns.map((w) => d.PG(w.at)), cuts = ats.map((at) => d.cutG(at.path));
  // What a town's name must stand clear of: every other point, or for a town the sentence says only
  // those with a dot or a name drawn now, so an empty spot on the ground never hides it.
  const lit = routes.map((r) => alphaAt(r, t) > 0.02), dotted = towns.map((w) => w.stops.some(([ri, i]) => lit[ri] && i < ats[ri].reached));
  d.paths = cuts.flatMap((c, i) => (lit[i] ? c : []));
  const shown = (ch.places ?? []).filter((p) => windowAlpha(p.labels, t, PLACE_FADE_MS, ch.endMs) > 0);
  for (const [ti, w] of towns.entries()) {
    const [x, y] = dots[ti], o = { serif: true, caps: true };
    const side = nameSide([x, y], w.legs.map((p) => d.PG(p)), w.stops.some(([ri, i]) => rests[ri] === i));
    const box = d.labelBox(w.name, x, y, o), half = (box[2] - box[0]) / 2, mid = (box[1] + box[3]) / 2 - y;
    const anchor = (s: NameSide): Pt => (s === 'above' ? [x, y - TOWN_ROOM_PX - (box[3] - y)] : s === 'below' ? [x, y + TOWN_ROOM_PX + (y - box[1])] : [x + (s === 'right' ? 1 : -1) * (half + TOWN_ROOM_PX), y - mid]);
    // The preferred side first, one line up and one line down as any label tries, then the other
    // sides in sideOrder's order. Each spot is a shift from the town's own point, so the name stays
    // where it is when a column that comes to rest there changes the side it would rather take. The
    // layout takes the first that the edge does not cut and nothing else takes. Last it tries each
    // corner. A spot on its own dot, or as near another town's, is never taken.
    const [lx, ly] = anchor(side), lh = box[3] - box[1] + 3;
    const spot = ([px, py]: Pt): [number, number, number] => [px - x, py - y + mid, 0];
    const spots = [spot([lx, ly]), spot([lx, ly - lh]), spot([lx, ly + lh]), ...sideOrder(side).slice(1).map((s) => spot(anchor(s)))], usual = spots.length;
    for (const v of ['above', 'below'] as const) for (const h of [1, -1]) spots.push(spot([x + h * half, anchor(v)[1]]));
    const first = inWindows(w.priority, t), spoken = !!saidTowns?.has(w.name);
    const others = [...dots.filter((_, i) => i !== ti && (!spoken || dotted[i])), ...(spoken ? shown : ch.places ?? []).filter((p) => p.text !== w.name).map((p) => d.PG(p.at))];
    // A dashed route never runs through a name that is neither said nor put first. One that is keeps
    // off them while it can, and shows either way.
    const fits = (b: Box) => ownsName(b, [x, y], others) && (first || spoken || !pathHitsBox(d.paths, b));
    L.ground = true;
    L.add(d, w.name, x, y, { ...o, spots, usual, fits, offPaths: true, avoid: true, soft: first || spoken }, first ? TOWN_FIRST_RANK : spoken ? SAID_TOWN_RANK : TOWN_RANK);
    L.ground = false;
  }
  routes.forEach((r, ri) => {
    const at = ats[ri];
    if (!at.head || (r.bare && !routeShown(r, t))) return;
    const [cr, cg, cb] = sideInk(scene, r.side), light = (k: number) => Math.round(k + (255 - k) * 0.35);
    const ra = alphaAt(r, t);
    g.save(); g.globalAlpha = ra; g.lineCap = 'butt'; g.lineJoin = 'round'; g.setLineDash(ROUTE_DASH);
    g.strokeStyle = 'rgba(10,14,26,0.55)'; g.lineWidth = wide + 3;
    const path = cuts[ri];
    d.trace(path); g.stroke();
    for (const run of path) d.mark('route-' + r.id, r.side, run, 1, { open: true });
    g.strokeStyle = `rgba(${light(cr)},${light(cg)},${light(cb)},0.85)`; g.lineWidth = wide;
    g.stroke();
    g.restore();
    const [hx, hy] = d.PG(at.head);
    const from = cameFrom(at.path.map((p) => d.PG(p)), [hx, hy], 0.5);
    const a = from ? Math.atan2(hy - from[1], hx - from[0]) : -Math.PI / 2;
    const s = d.phone ? 12 : 15;
    g.save(); g.globalAlpha = ra; g.translate(hx, hy); g.rotate(a);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(-s * 1.1, s * 0.55); g.lineTo(-s * 0.85, 0); g.lineTo(-s * 1.1, -s * 0.55); g.closePath();
    g.fillStyle = `rgb(${cr},${cg},${cb})`; g.strokeStyle = '#0a0e1a'; g.lineWidth = 1.8; g.lineJoin = 'round';
    g.fill(); g.stroke();
    g.restore();
    // The head's box, from its tip back along the way it came, which labels keep off.
    const bx = hx - Math.cos(a) * s * 0.55, by = hy - Math.sin(a) * s * 0.55;
    const tip: Pt[] = [[bx - s * 0.7, by - s * 0.7], [bx + s * 0.7, by - s * 0.7], [bx + s * 0.7, by + s * 0.7], [bx - s * 0.7, by + s * 0.7]];
    d.outlines.push(tip);
    d.mark('route-' + r.id, r.side, tip, 1);
    for (let i = 0; i < at.reached && !r.bare; i++) {
      const [x, y] = d.PG(r.towns[i].at);
      g.fillStyle = `rgb(${cr},${cg},${cb})`; g.strokeStyle = '#0a0e1a'; g.lineWidth = 1.6;
      g.beginPath(); g.arc(x, y, d.phone ? 4.5 : 5.5, 0, 7); g.fill(); g.stroke();
      d.outlines.push([[x - 6, y - 6], [x + 6, y - 6], [x + 6, y + 6], [x - 6, y + 6]]);
    }
    // The route's name lies below the head, and below the dot when the head rests on a town, so
    // it clears a town name set beside the dot. With no room there it goes above or beside the
    // head, then beside it and a little down or up, and last farther out on a short line, so
    // columns that meet each keep a name. A head off the stage gets no name, so none is pinned to
    // the edge away from its column. A route with name windows shows it only inside them.
    // A bare route's name stands one pixel farther, since the plan would count it too near its own line.
    const na = windowAlpha(r.named, t, 500, ch.endMs);
    if (r.name && na > 0.02 && hx >= 0 && hx <= d.W && hy >= 0 && hy <= d.H) {
      const gap = s + (r.bare ? 9 : 8), low = (rests[ri] >= 0 ? Math.max(0, hy - by) : 0) + gap, side = s + 6;
      const spots: [number, number, number][] = [[0, low, 0], [0, -gap, 0], [side, 0, 1], [-side, 0, -1], [0, low + ROUTE_LINE_PX, 0], [0, -gap - ROUTE_LINE_PX, 0], ...[ROUTE_NUDGE_PX, -ROUTE_NUDGE_PX].flatMap((v): [number, number, number][] => [[side, v, 1], [-side, v, -1]])];
      // Towns can box a head in, so last a short line runs a little above level between their names.
      const near = ROUTE_NEAR.flatMap(([out, up]) => [1, -1].map((h): [number, number, number] => [h * (gap + out), -up, h]));
      // The name keeps off every town's dot and arrowhead, its own too, so it never hides the column
      // it names or seems to name another. A route that changes its name is one label from the start, so the change never moves it.
      const to = r.renamed, was = to && { text: r.name, u: io(seg(t, to.t, to.t + RENAME_MS)) }, spoken = [r.name, to?.name].some((n) => n && said?.has(n));
      // With no town names round it, a bare route's name has room to keep off its own dashes.
      const fits = r.bare ? (b: Box) => !path.some((run) => run.some((c, i) => i > 0 && segHitsBox(run[i - 1], c, b))) : undefined;
      L.add(d, to?.name ?? r.name, bx, by, { id: 'route-' + r.id, alpha: na, spots, fits, lead: { spots: [...leadSpots(gap), ...near], from: s }, was, avoid: true, soft: spoken }, spoken ? SAID_RANK : UNIT_RANK);
    }
  });
}

/** GUN_TAKE_MS is how long a taken battery takes to turn to the taking side's color. */
const GUN_TAKE_MS = 600;

/** GUN_MARK starts the mark id of a battery, so none meets a piece's. */
const GUN_MARK = 'gun-';

/** gunInk returns a battery's color as r, g, b for its side. */
function gunInk(side: string): [number, number, number] {
  return side === 'u' ? [63, 125, 232] : [220, 74, 60];
}

/** drawGuns draws each battery as four pieces across its facing, in its side's color, and a taken
 * battery turns to the taking side's color over a short fade. One with a come window comes in
 * across it, and one with a gone window leaves across it. One that loses a gun draws three after.
 * One a group names is marked, so the name finds it. */
function drawGuns(d: Drawer, ch: Chapter, f: Frame, t: number, card: { box: Box; alpha: number } | null): void {
  const g = d.g, grouped = new Set((ch.groups ?? []).flatMap((gr) => gr.guns ?? []));
  for (const gun of ch.guns ?? []) {
    const now = gunNow(gun, t);
    const own = gunInk(gun.side), u = gun.taken ? io(seg(t, gun.taken.t, gun.taken.t + GUN_TAKE_MS)) : 0;
    const to = gun.taken ? gunInk(gun.taken.side) : own, ink = `rgb(${own.map((c, i) => Math.round(lerp(c, to[i], u))).join(',')})`;
    const p = toXY(f, now.at), facing = (gun.face * Math.PI) / 180;
    const c = d.P(p[0], p[1]), l = d.P(p[0] - Math.sin(facing) * 18, p[1] + Math.cos(facing) * 18);
    const lx = l[0] - c[0], ly = l[1] - c[1];
    const xs = [c[0] - lx * 1.5, c[0] + lx * 1.5], ys = [c[1] - ly * 1.5, c[1] + ly * 1.5];
    const x0 = Math.min(...xs) - 9, x1 = Math.max(...xs) + 9, y0 = Math.min(...ys) - 9, y1 = Math.max(...ys) + 9;
    // A battery under the title card gives way while the card shows, as the map labels do.
    const under = card && x1 > card.box[0] && x0 < card.box[2] && y1 > card.box[1] && y0 < card.box[3];
    const ga = (under ? 1 - card.alpha : 1) * now.alpha;
    if (ga <= 0.01) continue;
    const ring: Pt[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    d.outlines.push(ring);
    d.guns.add(ring);
    if (grouped.has(gun.id)) d.mark(GUN_MARK + gun.id, gun.side, ring, ga);
    g.save(); g.globalAlpha *= ga;
    for (const [i, show] of gunsAt(gun, t).entries()) {
      if (show <= 0.01) continue;
      const k = i - 1.5;
      g.save(); g.globalAlpha *= show; g.translate(c[0] + lx * k, c[1] + ly * k); g.rotate(Math.atan2(ly, lx));
      g.fillStyle = '#111'; g.fillRect(-3.5, -4.5, 7, 9);
      g.fillStyle = ink; g.fillRect(-2.5, -3.5, 5, 7);
      // The barrel points the way the battery faces, which is down once the pieces are turned in line.
      g.fillStyle = '#eee'; g.fillRect(-1, 3, 2, 4);
      g.restore();
    }
    g.restore();
  }
}

/** FELL_RING_PX is the radius of the ring a fall's mark keeps once its pulse is done: the pulse's
 * own radius 200 ms in, so the ring it settles into is the one it shows then. */
const FELL_RING_PX = 6 + 200 / 14;

/** BESIDE_RING_PX is the room between a fall's ring and a label beside it, past the badge there. */
const BESIDE_RING_PX = 10;

/** HIGHWATER_CLEAR_PX is how far right of its mark the high water mark's name starts, past the bar
 * the mark stands on and a badge beside it. */
const HIGHWATER_CLEAR_PX = 26;
/** BADGE_PX is the radius of a person's badge on a wide screen and on a phone. */
const BADGE_PX = [7, 8];

/** drawMarkSymbol draws a standing mark: a bar with a ring that pulses once as it appears. A fall's
 * mark keeps a ring after the pulse, so the bar reads as a mark long after its label goes. */
function drawMarkSymbol(d: Drawer, x: number, y: number, age: number, ring: boolean, alpha = 1): void {
  const g = d.g;
  g.save(); g.globalAlpha = alpha;
  if (age < 420) { g.strokeStyle = `rgba(255,255,255,${1 - age / 420})`; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 6 + age / 14, 0, 7); g.stroke(); }
  const held = ring ? seg(age, 200, 600) : 0;
  if (held > 0) {
    g.save(); g.globalAlpha = held * alpha; g.beginPath(); g.arc(x, y, FELL_RING_PX, 0, 7);
    g.strokeStyle = 'rgba(21,23,28,0.55)'; g.lineWidth = 3.6; g.stroke();
    g.strokeStyle = '#f4f1e8'; g.lineWidth = 1.6; g.stroke(); g.restore();
  }
  g.translate(x, y); g.lineCap = 'round'; g.strokeStyle = '#15171c'; g.lineWidth = 5; g.beginPath(); g.moveTo(0, -9); g.lineTo(0, 9); g.stroke();
  g.strokeStyle = '#f4f1e8'; g.lineWidth = 2.4; g.stroke(); g.restore();
}

/** drawFlag draws a flag on its staff, fallen by the share fall. */
function drawFlag(d: Drawer, x: number, y: number, fall: number, alpha: number, cloth: string, edge: string): void {
  const g = d.g;
  g.save(); g.globalAlpha = alpha; g.translate(x, y); g.rotate(io(fall) * (Math.PI / 2));
  g.strokeStyle = '#15171c'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -18); g.stroke();
  g.fillStyle = cloth; g.fillRect(0, -18, 11, 7); g.strokeStyle = edge; g.strokeRect(0, -18, 11, 7); g.restore();
}

/** drawPersonBadge draws the round badge that opens a person's page, and returns its hotspot. */
function drawPersonBadge(d: Drawer, x: number, y: number, alpha: number, m: Mark): Hotspot {
  const g = d.g, r = BADGE_PX[d.phone ? 1 : 0];
  g.save(); g.globalAlpha = alpha;
  g.fillStyle = '#f4f1e8'; g.strokeStyle = '#15171c'; g.lineWidth = 1.6;
  g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.stroke();
  g.fillStyle = '#15171c'; g.font = `italic 700 ${r * 1.5}px ${SERIF}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('i', x, y + 0.5);
  g.restore();
  const hit = Math.max(r, 12);
  return { x0: x - hit, y0: y - hit, x1: x + hit, y1: y + hit, name: m.person!.name, link: m.person!.link };
}

/** CREDIT_FS is the type size of a caption's credit on a desk and on a phone, and CREDIT_INK its muted
 * gray. CREDIT_LEAD is the room it takes over its own type. */
const CREDIT_FS: [number, number] = [13, 11];
const CREDIT_INK = '#a3abb8';
const CREDIT_LEAD = 6;

/** Caption is a sentence laid out in its panel: its lines, type size, the credit's type size or 0 with
 * no credit, and the panel's box. */
interface Caption {
  lines: string[];
  fs: number;
  credit: number;
  box: Box;
}

/** layoutCaption breaks a sentence into the caption panel's lines, with room under them for its
 * credit. */
function layoutCaption(d: Drawer, { text, credit }: Pick<Sentence, 'text' | 'credit'>): Caption {
  const g = d.g, fs = d.phone ? 14 : 18, maxW = Math.min(d.W - 24, 780);
  g.font = `${fs}px ${SANS}`; g.letterSpacing = '0px';
  const lines: string[] = [];
  let line = '';
  for (const w of text.split(' ')) {
    if (g.measureText(line + ' ' + w).width > maxW - 36 && line) { lines.push(line); line = w; } else line = line ? line + ' ' + w : w;
  }
  lines.push(line);
  const small = credit ? CREDIT_FS[d.phone ? 1 : 0] : 0;
  const bh = lines.length * (fs + 6) + 20 + (small ? small + CREDIT_LEAD : 0), by = d.H - bh - 16;
  return { lines, fs, credit: small, box: [(d.W - maxW) / 2, by, (d.W + maxW) / 2, by + bh] };
}

/** drawCaption draws the sentence in a panel at the foot of the stage, and under it, small, whose
 * words it gives. Words a sentence ref names are underlined and returned as hotspots. */
function drawCaption(d: Drawer, ch: Chapter, t: number, marks: Map<string, Mark>): { box: Box | null; hot: Hotspot[] } {
  const i = sentenceAt(ch.sentences, t);
  if (i < 0 || t >= ch.endMs - 1500) return { box: null, hot: [] };
  const s = ch.sentences[i], g = d.g, { lines, fs, credit, box } = layoutCaption(d, s), [bx, by] = box, bh = box[3] - by;
  g.fillStyle = 'rgba(10,14,26,0.84)'; g.beginPath(); g.roundRect(bx, by, box[2] - bx, bh, 10); g.fill();
  g.fillStyle = '#efe4c8'; g.fillRect(bx, by + 8, 3, bh - 16);
  g.fillStyle = '#fff'; g.textAlign = 'center';
  const hot: Hotspot[] = [];
  lines.forEach((l, k) => {
    const y = by + 10 + fs + k * (fs + 6);
    g.fillText(l, d.W / 2, y);
    const left = d.W / 2 - g.measureText(l).width / 2;
    for (const ref of s.refs ?? []) {
      const part = nameParts(lines, ref.text).find((n) => n.line === k), p = ref.person ?? (ref.mark ? marks.get(ref.mark)?.person : undefined);
      if (!part || !p) continue;
      const x0 = left + g.measureText(l.slice(0, part.from)).width, x1 = x0 + g.measureText(l.slice(part.from, part.to)).width;
      g.fillRect(x0, y + 3, x1 - x0, 1.5);
      hot.push({ x0, y0: y - fs, x1, y1: y + 6, name: p.name, link: p.link });
    }
  });
  if (s.credit) {
    g.font = `${credit}px ${SANS}`; g.fillStyle = CREDIT_INK;
    g.fillText(s.credit, d.W / 2, by + 10 + lines.length * (fs + 6) + credit + CREDIT_LEAD / 2);
  }
  return { box, hot };
}

/** Labels that persist across frames, one layer per stage. */
export interface FrameState {
  labels: LabelLayer;
  /** The caption's box last frame, which labels keep clear of. */
  captionBox: Box | null;
  /** The title card's box and strength last frame, or null with no card, for the label sweep. */
  card: { box: Box; alpha: number } | null;
  /** cardShift holds how far the title card moved off its usual height, with the chapter and the
   * layout it was picked for, so it is picked once and the card never jumps. */
  cardShift: { ch: Chapter; key: string; dy: number } | null;
  /** keepCard is off only in the label sweep's card control, which lets labels lie under the
   * title card. */
  keepCard: boolean;
  /** Where a cemetery's section names stood last frame, and the view they were laid out for. */
  plotNames: { key: string; placed: PlotNames } | null;
  /** edgeSpots holds where each edge word stood last frame, by word and edge, and edgeClock when
   * that frame drew. */
  edgeSpots: Map<string, EdgeSpot>;
  edgeClock: number;
  /** joined keeps how strongly each mark that stands for several works shows. */
  joined: JoinedMarks;
}

/** newFrameState returns the state a stage keeps between frames. */
export function newFrameState(): FrameState {
  return { labels: new LabelLayer(), captionBox: null, card: null, cardShift: null, keepCard: true, plotNames: null, edgeSpots: new Map(), edgeClock: 0, joined: { shown: new Map(), clock: 0 } };
}

/** ARM_FROM_PX is how far from a battery's middle its line to a shared name starts, and ARM_ROOM_PX
 * how much farther out such a name stands, so each line has a length that reads. */
const ARM_FROM_PX = 8;
const ARM_ROOM_PX = 12;

/** INTENT_OUT_MS is how long a planned line and its label take to leave. */
const INTENT_OUT_MS = 800;

/** nameIntent queues a planned line's label beside the part of the line in frame, near its middle
 * first and then toward either end, above or below it. */
function nameIntent(d: Drawer, L: LabelLayer, text: string, [a, z]: [Pt, Pt], alpha: number): void {
  const mid: Pt = [(a[0] + z[0]) / 2, (a[1] + z[1]) / 2], half = d.labelBox(text, 0, 0, PLACE_NAME)[2];
  const slope = Math.abs(z[0] - a[0]) > 1 ? Math.abs((z[1] - a[1]) / (z[0] - a[0])) : Infinity;
  // A label set over or under a sloped line stands off by the line's rise across half its width,
  // and one set beside a steep line by a little room.
  const off = Math.min(half * slope, Math.hypot(z[0] - a[0], z[1] - a[1]) / 2) + 16;
  const spots = [0.5, 0.35, 0.65, 0.2, 0.8].flatMap((u): [number, number, number][] => {
    const x = a[0] + (z[0] - a[0]) * u - mid[0], y = a[1] + (z[1] - a[1]) * u - mid[1];
    return slope > 1 ? [[x + 10, y, 1], [x - 10, y, -1]] : [[x, y - off, 0], [x, y + off, 0]];
  });
  L.add(d, text, mid[0], mid[1], { ...PLACE_NAME, alpha, avoid: true, spots }, 1.4);
}

/** nameGroups queues the name of each group of pieces and batteries beside the box around them, at
 * full strength while any of them shows. Their marks take the group's name, so it stands nearest them. */
function nameGroups(d: Drawer, L: LabelLayer, ch: Chapter, t: number, said: Set<string> | undefined, panels: Box[]): void {
  for (const gr of ch.groups ?? []) {
    if (!namedOn(gr, d.phone)) continue;
    const alpha = windowAlpha(gr.named, t, 500, ch.endMs), id = 'group-' + gr.id, was = handedFrom(ch.groups ?? [], gr, t);
    const ids = new Set([...(gr.pieces ?? []), ...(gr.guns ?? []).map((x) => GUN_MARK + x)]);
    const own = alpha > 0.02 ? d.marks.filter((m) => ids.has(m.id)) : [];
    if (!own.length) continue;
    const at = own.map((m) => m.id);
    for (const m of own) { m.id = id; m.name = gr.name; m.faint = false; }
    const b = ptsBox(own.flatMap((m) => m.pts)), x = (b[0] + b[2]) / 2, y = (b[1] + b[3]) / 2;
    const seen = own.some((m) => inFrame([(m.box[0] + m.box[2]) / 2, (m.box[1] + m.box[3]) / 2], d.W, d.H, panels));
    // A name for batteries runs a line to each, in the order the group lists them.
    const arms = (gr.guns ?? []).flatMap((q) => own.filter((_, i) => at[i] === GUN_MARK + q)).map((m): Pt => [(m.box[0] + m.box[2]) / 2, (m.box[1] + m.box[3]) / 2]);
    // Beside them comes first, where the lines do not run into each other.
    const near = arms.length ? boxSpots(b, ARM_ROOM_PX) : boxSpots(b), spots = arms.length ? [near[2], near[3], ...near.filter((_, i) => i !== 2 && i !== 3)] : near;
    // The sentence is about these guns, so their name shows even where it must take a corner or lie on
    // a tent.
    const spoken = !!said?.has(gr.name), sure = spoken && arms.length > 0;
    if (sure) spots.push(...cornerSpots(b));
    L.add(d, gr.name, x, y, { id, as: `group-${was.id}|${was.name}`, alpha, avoid: true, soft: sure, gone: !seen, arms: arms.length ? arms : undefined, spots, lead: groupLead(b, gr.near) }, spoken ? SAID_RANK : UNIT_RANK);
  }
}

/** drawFrame draws one frame of a chapter at scene time t and returns the person hotspots. */
export function drawFrame(input: DrawInput, fs: FrameState): Hotspot[] {
  const { g, width: W, height: H, project, scene, chapter: ch, t } = input;
  const f = frameOf(scene, ch);
  const d = new Drawer(g, W, H, project, f);
  d.names = new Map([...ch.pieces.map((p) => [p.id, p.name] as const), ...(ch.routes ?? []).map((r) => ['route-' + r.id, r.name] as const)]);
  const L = fs.labels;
  const hot: Hotspot[] = [];
  g.clearRect(0, 0, W, H);

  if (input.veiled) {
    const ta = cardAlpha(ch, t);
    if (ta > 0) drawTitleCard(d, layoutTitleCard(d, input, fs), ta);
    const cap = drawCaption(d, ch, t, new Map((ch.marks ?? []).map((m) => [m.id, m])));
    fs.captionBox = cap.box;
    fs.card = null;
    return cap.hot;
  }

  const states = new Map<string, PieceAt>();
  ch.pieces.forEach((p) => states.set(p.id, pieceAt(f, ch, p, t)));
  const idx = new Map(ch.pieces.map((p, i) => [p.id, i]));
  const shown = ch.pieces.filter((p) => states.get(p.id)!.alpha > 0.01);
  const centre = shown.length ? shown.reduce<Pt>((a, p) => [a[0] + states.get(p.id)!.x / shown.length, a[1] + states.get(p.id)!.y / shown.length], [0, 0]) : ([0, 0] as Pt);
  d.measure(centre);
  d.halo = nameHalo(!!groundOf(scene, ch).quietFar, d.ppm);
  const view = heldView(f, ch, t);
  L.view = view;
  d.heldBy = (view?.lines ?? []).flatMap((l) => d.cut(l.pts).map((pts) => ({ side: l.side, pts })));
  d.held = d.heldBy.map((l) => l.pts);
  d.heldGap = heldInk(d.ppm).casing / 2 + 1;
  // A loose group far off stands wider than its ground, and its name and its box go by that.
  for (const p of ch.pieces) if (p.figures) states.set(p.id, figuresAt(d, states.get(p.id)!));
  // A ribbon stands where its front bends, not at its own place, and a body with a look of its own where
  // that look draws it.
  const shapes = new Map<string, { at?: RibbonAt; body: Outline; seat?: Seat }>(), ring = ringAt(f, ch.ring, ch.pieces, t);
  for (const p of ch.pieces) {
    const at = p.kind === 'ribbon' ? ribbonAt(f, p, t) : undefined, body = at ? outlineOf(p, at, d) : lookOutline(p, states.get(p.id)!, d);
    if (!body) continue;
    const seat = ring && seatOf(p, body, ch.ring!, ring, d, t);
    if (seat) {
      shapes.set(p.id, { at: at && { ...at, faces: { front: 1, left: 0, right: 0 } }, body: seat.body, seat });
      states.set(p.id, middleOf(f, seat.body, { ...states.get(p.id)!, face: faceOf(seat.body) }));
      continue;
    }
    shapes.set(p.id, { at, body });
    states.set(p.id, middleOf(f, body, states.get(p.id)!));
  }
  layWashes(d, ch, t, (side) => sideInk(scene, side));
  const dust = dustOver(d, ch, f, t);
  if (dust) layDust(d, dust);
  drawHeldLines(d, L, ch, t, f, states, (side) => sideInk(scene, side));
  const inkOf = (side: string) => ribbonInk(scene.sides[side], sideInk(scene, side), false);
  drawCamps(d, ch, t, f, inkOf);
  drawRuins(d, ch);
  drawCities(d, ch, t, inkOf);
  drawGround(d, L, ch, t, f);
  // Edge light: dim the ground a little away from the middle, under every piece and
  // label, so a unit near the edge keeps its contrast.
  const vg = g.createRadialGradient(W * 0.5, H * 0.45, Math.min(W, H) * 0.32, W * 0.5, H * 0.45, Math.max(W, H) * 0.85);
  vg.addColorStop(0, 'rgba(10,14,26,0)'); vg.addColorStop(1, 'rgba(10,14,26,0.5)'); g.fillStyle = vg; g.fillRect(0, 0, W, H);
  drawPlots(d, L, ch, t, [...(input.chrome ?? []), ...(fs.captionBox ? [fs.captionBox] : [])], fs);
  drawRoutes(d, L, scene, ch, t);
  const kit: KitFrame = { d, L, scene, ch, f, t, states, chrome: input.chrome ?? [], joined: fs.joined };
  drawKitWorks(kit);

  const brokenAt = (p: Piece) => p.states?.find((s) => s.kind === 'broken')?.from;

  // Intents: where an attack means to go. Each draws out over 800 ms and leaves whole, with its
  // label, over the last INTENT_OUT_MS.
  for (const it of ch.intents ?? []) {
    const p = ch.pieces.find((q) => q.id === it.piece);
    if (!p) continue;
    const gi = io(seg(t, it.from, it.from + 800)), al = it.until >= ch.endMs ? 1 : 1 - seg(t, it.until - INTENT_OUT_MS, it.until);
    if (gi <= 0 || al <= 0) continue;
    const s = toXY(f, [p.keys[0].lat, p.keys[0].lon]), goal = toXY(f, it.to), br = brokenAt(p);
    g.save(); g.globalAlpha = al; g.setLineDash([7, 7]); g.lineWidth = 2; g.strokeStyle = `rgba(250,236,214,${br !== undefined && t > br ? 0.35 : 0.6})`;
    const runs = d.cut([s, [lerp(s[0], goal[0], gi), lerp(s[1], goal[1], gi)]]);
    d.trace(runs); g.stroke(); g.restore();
    const seen = it.label && runs.length ? clipLine([runs[0][0], runs[0][1]], W, H) : null;
    if (seen) nameIntent(d, L, it.label!, seen, gi * al);
  }

  // Wakes: where a body has walked from its first key, widest at the body. A body that marches
  // also leaves streaks, men walking, dashed once it breaks.
  for (const p of ch.pieces) {
    if (!p.wake || isKit(p.kind)) continue;
    const st = states.get(p.id)!, k0 = p.keys[0], s = toXY(f, [k0.lat, k0.lon]);
    const a = (st.face * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
    const hx = st.x - (st.depth / 2) * ca, hy = st.y - (st.depth / 2) * sa;
    // A deep body's rear lies far behind its place before it has stepped off, and its trail fades with it.
    const deep = shapes.has(p.id);
    if (Math.hypot(hx - s[0], hy - s[1]) < 40 || (deep && Math.hypot(st.x - s[0], st.y - s[1]) < st.depth / 2 + 40)) continue;
    const br = brokenAt(p), wa = (br !== undefined && t > br ? lerp(0.34, 0.13, seg(t, br, br + 1500)) : 0.34) * (deep ? st.alpha : 1);
    const [walked] = d.cut([s, [hx, hy]]);
    if (!walked) continue;
    const [a0, a1] = walked, gr = g.createLinearGradient(a0[0], a0[1], a1[0], a1[1]), rgb = p.kind === 'mass' || shapes.has(p.id) ? sideInk(scene, p.side).join(',') : routColors(p.side).wake;
    gr.addColorStop(0, `rgba(${rgb},0)`); gr.addColorStop(0.3, `rgba(${rgb},${wa * 0.45})`); gr.addColorStop(1, `rgba(${rgb},${wa})`);
    const dx = hx - s[0], dy = hy - s[1], len = Math.hypot(dx, dy), nx = -dy / len, ny = dx / len, L0 = k0.len;
    g.fillStyle = gr;
    d.poly([[s[0] + nx * L0 / 2, s[1] + ny * L0 / 2], [hx - sa * st.len / 2, hy + ca * st.len / 2], [hx + sa * st.len / 2, hy - ca * st.len / 2], [s[0] - nx * L0 / 2, s[1] - ny * L0 / 2]]);
    g.fill();
    if (p.keys.some((k) => k.ease === 'march')) {
      g.save(); g.strokeStyle = gr; g.lineCap = 'round';
      const i = idx.get(p.id)!;
      for (let k = 0; k < 9; k++) {
        const fr = (k / 8 - 0.5) * 0.9, r = hash(k + i * 13);
        g.lineWidth = 0.8 + r * 1.6;
        if (br !== undefined && t > br) g.setLineDash([3 + r * 5, 5 + r * 7]);
        d.poly([[s[0] + nx * L0 * fr, s[1] + ny * L0 * fr], [hx - sa * st.len * fr, hy + ca * st.len * fr]], false); g.stroke();
      }
      g.restore();
    }
  }

  // Trails: the way a body has just walked, with every turn it took.
  for (const p of ch.pieces) {
    if (p.trail) drawTrail(d, trailAt(f, p.keys, p.trail, t), ribbonInk(scene.sides[p.side], sideInk(scene, p.side), false).second);
  }

  // The title over the wide shot, until the first camera move ends its fade.
  const ta = cardAlpha(ch, t);
  const card = ta > 0 ? layoutTitleCard(d, input, fs) : null;

  // Gunfire: smoke drifting ahead of a battery on its schedule.
  const gunSmoke = new Map<string, number>();
  for (const e of ch.effects ?? []) {
    if (e.kind !== 'gunfire') continue;
    const gun = ch.guns?.find((q) => q.id === e.gun);
    if (!gun) continue;
    const gp = toXY(f, gun.at), fa = (gun.face * Math.PI) / 180, k = ch.guns!.indexOf(gun), n0 = gunSmoke.get(gun.id) ?? 0;
    for (let i = 0; i < e.count; i++) {
      const age = t - (e.from + i * e.every), life = 2600;
      if (age < 0 || age > life) continue;
      const u = age / life, side = (hash(n0 + i + k * 9) - 0.5) * 30, ahead = 25 + u * 30;
      d.smoke(gp[0] + Math.cos(fa) * ahead - Math.sin(fa) * side, gp[1] + Math.sin(fa) * ahead + Math.cos(fa) * side, 18 + u * 34, 0.5 * (1 - u));
    }
    gunSmoke.set(gun.id, n0 + e.count);
  }

  // Lines that fight at a wall take the hit at the hold, dent where a small enemy body pushes
  // through, and snap back when the enemy breaks.
  const wall = wallOf(ch), wallLine = wall ? wall.line!.map((p) => toXY(f, p)) : [];
  const atWall = (p: Piece) => {
    const fight = p.states?.find((s) => s.kind === 'fight');
    if (!wall || !fight) return false;
    // Any point along the line within reach of the wall counts, not only the line's middle.
    const st = pieceAt(f, ch, p, fight.from), a = (st.face * Math.PI) / 180;
    for (let u = -0.5; u <= 0.5; u += 0.05) {
      if (nearLine([st.x - u * st.len * Math.sin(a), st.y + u * st.len * Math.cos(a)], wallLine) < Math.max(80, st.depth)) return true;
    }
    return false;
  };
  const hold = ch.holds?.[0]?.t;
  const enemyBreak = (p: Piece) => {
    let b = Infinity;
    for (const q of ch.pieces) if (q.side !== p.side) { const x = brokenAt(q); if (x !== undefined) b = Math.min(b, x); }
    return b;
  };

  // Stragglers leave the rear of a wavering line.
  const stragglers = ch.pieces.filter((p) => p.states?.some((s) => s.kind === 'waver' && s.stragglers));
  stragglers.forEach((p, i) => {
    const w = p.states!.find((s) => s.kind === 'waver' && s.stragglers)!;
    for (let k = 0; k < 30; k++) {
      const born = w.from + k * 520 + i * 170, age = t - born;
      if (age < 0 || age > 4200) continue;
      const s0 = pieceAt(f, ch, p, born), u = hash(k * 3 + i) - 0.5, a = (s0.face * Math.PI) / 180, back = s0.depth / 2 + (age / 1000) * 22;
      const [px, py] = d.P(s0.x - Math.cos(a) * back - Math.sin(a) * u * s0.len, s0.y - Math.sin(a) * back + Math.cos(a) * u * s0.len);
      g.fillStyle = p.kind === 'mass' || shapes.has(p.id) ? `rgba(${sideInk(scene, p.side).join(',')},${0.85 * (1 - age / 4200)})` : p.side === 'u' ? `rgba(63,125,232,${0.85 * (1 - age / 4200)})` : `rgba(196,70,56,${0.85 * (1 - age / 4200)})`;
      g.beginPath(); g.arc(px, py, d.phone ? 1.8 : 2.4, 0, 7); g.fill();
    }
  });

  // The bodies. The side that attacks (its pieces carry intents) draws over the side that holds.
  // Era kit pieces draw by their own rules after the line era's bodies.
  const attacks = new Set((ch.intents ?? []).map((it) => ch.pieces.find((q) => q.id === it.piece)?.side));
  const line = ch.pieces.filter((q) => !isKit(q.kind)), masses: LaidMass[] = [];
  for (const p of [...line.filter((q) => !attacks.has(q.side)), ...line.filter((q) => attacks.has(q.side))]) {
    const st = states.get(p.id)!, al = st.alpha, k = idx.get(p.id)!;
    d.owner = p.id;
    if (al <= 0.01) continue;
    const fight = p.states?.find((s) => s.kind === 'fight' && t >= s.from && t < s.to);
    if (p.sized === 'figure') {
      drawFigure(d, st, p.side, { ink: sideInk(scene, p.side), edge: MASS_EDGE, alpha: al });
      continue;
    }
    // A body that has re-formed after breaking flashes its front once: the rally.
    const rally = rallyAt(p, ch.endMs, t), lit = litAt(p.lit, t, ch.endMs);
    if (p.figures) {
      const c = Math.cos((st.face * Math.PI) / 180), s = Math.sin((st.face * Math.PI) / 180);
      const at = (u: number, v: number): Pt => [st.x + v * st.depth * c - u * st.len * s, st.y + v * st.depth * s + u * st.len * c];
      d.note([at(-0.5, 0.5), at(0.5, 0.5), at(0.5, -0.5), at(-0.5, -0.5)], p.side, al);
      drawFigures(d, st, massAt(f, p, st, t), p.figures, { ink: sideInk(scene, p.side), alpha: al, soft: false, seed: k, over: masses, loose: 0, foes: [] });
      continue;
    }
    if (p.kind === 'mass') {
      const m = massAt(f, p, st, t), pts = massPoints(ch, p, st, m, t, k), loose = looseAt(p, t);
      // People spread over the ground leave room for a name among them, so they do not keep it off.
      // Names stand by the front with no lobe up, so one that lifts for a second never moves a name.
      const ringOf = (o: Outline): Pt[] => [...o.front, ...o.rear.slice().reverse()];
      if (loose < FRAYED) d.note(ringOf(pts), p.side, al, m.pin > 0 ? ringOf(massPoints(ch, p, st, m, t, k, false)) : undefined);
      const foes = loose > 0 ? line.filter((q) => q.side !== p.side && q.kind !== 'mass').map((q) => { const s = states.get(q.id)!; return { ...s, hold: s.alpha }; }) : [];
      drawMass(d, pts, st, m, { ink: st.surrendered ? [196, 190, 182] : sideInk(scene, p.side), alpha: st.broken ? al * 0.85 : al, soft: !!p.soft, seed: k, over: masses, loose, foes }, t);
      if (rally > 0) d.edge(pts.front, `rgba(255,255,255,${al * rally})`, 3);
      continue;
    }
    const shape = shapes.get(p.id);
    if (shape) {
      const look: RibbonLook = { ink: ribbonInk(scene.sides[p.side], sideInk(scene, p.side), !!st.surrendered), alpha: st.broken ? al * 0.85 : al, seed: k, turned: shape.seat?.turned, closed: !!shape.seat, line: shape.seat ? ring!.come : 0 };
      d.note([...shape.body.front, ...shape.body.rear.slice().reverse()], p.side, al);
      if (ring && shape.seat?.middle) drawMiddle(d, p, ring, shape.body, look, t);
      else if (shape.at) { drawRibbon(d, p, shape.at, shape.body, look, t); d.light(shape.body, al * lit); } else drawLook(d, p, shape.body, look, t, lit, { pieces: ch.pieces, states });
      if (rally > 0 && (shape.at || p.look === 'troops')) d.edge(shape.body.front, `rgba(255,255,255,${al * rally})`, 3);
      continue;
    }
    if (p.side === 'u' && !st.broken && !st.surrendered) {
      let back: ((u: number) => [number, number]) | undefined;
      let snap = 0;
      if (atWall(p)) {
        const recoil = hold !== undefined && t >= hold ? 10 * (t - hold < 80 ? (t - hold) / 80 : 1 - spring(seg(t, hold + 80, hold + 420))) : 0;
        const eb = enemyBreak(p);
        let dent = 0, dentAt = 0;
        for (const q of ch.pieces) {
          if (q.side === p.side || q.keys.length < 2 || q.keys[0].len > 100) continue;
          const last = q.keys[q.keys.length - 1], lp = toXY(f, [last.lat, last.lon]);
          const a = (st.face * Math.PI) / 180, along = -(lp[0] - st.x) * Math.sin(a) + (lp[1] - st.y) * Math.cos(a);
          // The dent spreads 45 m either way, so a line whose end lies near the break bends too.
          if (Math.abs(along) > st.len / 2 + 135 || nearLine(lp, wallLine) > 120) continue;
          dent = 38 * io(seg(t, q.keys[0].t, last.t)) * (1 - (t >= eb ? spring(seg(t, eb, eb + 520)) : 0));
          dentAt = along / st.len;
        }
        back = (u) => {
          const dd = dent * Math.exp(-Math.pow(((u - dentAt) * st.len) / 45, 2));
          return [recoil + dd, recoil + 0.7 * dd];
        };
        snap = t > eb + 200 ? Math.max(0, 1 - (t - eb - 200) / 500) : 0;
      }
      const pts = bodyPoints(ch, p, st, t, k, -0.5, 0.5, back);
      const horse = p.kind === 'horse';
      d.fillBody({ front: pts.front, rear: pts.rear }, horse ? 'rgba(120,160,240,0.9)' : BLUE, al, horse, 'u');
      d.edge(pts.front, `rgba(207,224,255,${0.85 * al})`, horse ? 1 : 1.4);
      if (fight) d.edge(fight.firing ? bodyPoints(ch, p, st, t, k, ...fight.firing).front : pts.front, `rgba(255,232,170,${al * (0.5 + 0.3 * Math.sin(t / 60 + k))})`, 2.2);
      if (fight?.both) d.edge(pts.rear, `rgba(255,232,170,${al * (0.5 + 0.3 * Math.sin(t / 60 + k + 2))})`, 2.2);
      if (snap > 0) d.edge(pts.front, `rgba(255,255,255,${snap})`, 3);
      d.light(pts, al * lit);
      if (rally > 0) d.edge(pts.front, `rgba(255,255,255,${al * rally})`, 3);
      continue;
    }
    // Either side breaks and surrenders the same way, in its own colors.
    const rout = routColors(p.side);
    if (st.surrendered) {
      d.fillBody(bodyPoints(ch, p, st, t, k), 'rgb(196,190,182)', al, true, p.side);
    } else if (st.broken && st.shards > 1) {
      // The broken body splits along its line; the keyed rectangle carries the pieces back.
      const br = brokenAt(p)!, from = pieceAt(f, ch, p, br), back = Math.hypot(st.x - from.x, st.y - from.y);
      const n = st.shards, gap = 0.06, w = (1 - gap * (n - 1)) / n;
      for (let s = 0; s < n; s++) {
        const u0 = -0.5 + s * (w + gap), u1 = u0 + w;
        const sh: PieceAt = { ...st, waver: 1, depth: st.depth * 0.8, y: st.y + (hash(s + k * 5) - 0.5) * back * 0.25, face: st.face + (((hash(s * 11 + k) - 0.5) * 0.28 * seg(t, br, br + 900)) * 180) / Math.PI };
        d.fillBody(bodyPoints(ch, p, sh, t, k, u0, u1), rout.broken, al * lerp(1, 0.6, seg(t, br, br + 1200)), true, p.side);
      }
    } else if (st.broken) {
      d.fillBody(bodyPoints(ch, p, st, t, k), rout.broken, al * 0.85, true, p.side);
    } else {
      // A side with a color of its own is drawn in it, dulled while it wavers.
      const fill = `rgb(${lineInk(scene, p.side, st.waver).join(',')})`;
      const pts = bodyPoints(ch, p, st, t, k);
      d.fillBody(pts, fill, al, false, 'c');
      d.edge(pts.front, `rgba(255,217,210,${0.8 * al})`, 1.2);
      d.light(pts, al * lit);
      if (fight) d.edge(fight.firing ? bodyPoints(ch, p, st, t, k, ...fight.firing).front : pts.front, `rgba(255,232,170,${al * (0.5 + 0.3 * Math.sin(t / 60 + k))})`, 2.2);
      if (fight?.both) d.edge(pts.rear, `rgba(255,232,170,${al * (0.5 + 0.3 * Math.sin(t / 60 + k + 2))})`, 2.2);
      if (rally > 0) d.edge(pts.front, `rgba(255,255,255,${al * rally})`, 3);
    }
  }
  d.owner = undefined;
  const held = ring && ch.pieces.find((q) => q.id === ch.ring!.middle.piece);
  if (held) drawLeaks(d, ch.ring!, ring, ribbonInk(scene.sides[held.side], sideInk(scene, held.side), false), t);

  // A battery stands on top of any body it overlaps, so no bar hides it.
  drawGuns(d, ch, f, t, card ? { box: card.box, alpha: ta } : null);
  drawKitMovers(kit);

  // Salvos: a fan of canister from the battery, then the bite and the smoke.
  for (const e of ch.effects ?? []) {
    if (e.kind !== 'salvo') continue;
    const age = t - e.t;
    if (age < 0 || age > 2200) continue;
    const p = ch.pieces.find((q) => q.id === e.piece), gun = ch.guns?.find((q) => q.id === e.gun);
    if (!p || !gun) continue;
    const st = states.get(p.id)!, gp = toXY(f, gun.at), a = (st.face * Math.PI) / 180, lat = (e.u - 0.5) * st.len;
    const tx = st.x + Math.cos(a) * st.depth / 2 - Math.sin(a) * lat, ty = st.y + Math.sin(a) * st.depth / 2 + Math.cos(a) * lat;
    if (age < 260) {
      d.poly([gp, [tx - Math.sin(a) * 40, ty + Math.cos(a) * 40], [tx + Math.sin(a) * 40, ty - Math.cos(a) * 40]]);
      g.fillStyle = `rgba(255,244,214,${0.45 * (1 - age / 260)})`; g.fill();
    }
    const u = age / 2200, fa = (gun.face * Math.PI) / 180, ahead = 20 + u * 40, side = u * 50 + (hash(e.t) - 0.5) * 30;
    d.smoke(gp[0] + Math.cos(fa) * ahead + Math.sin(fa) * side, gp[1] + Math.sin(fa) * ahead - Math.cos(fa) * side, 24 + u * 50, 0.6 * (1 - u));
  }

  // Musketry: smoke along each engaged front away from a wall, carbines thinner than rifles. Of
  // the kit, companies, works, and armor fire this way.
  ch.pieces.forEach((p, n) => {
    // A mass, a ribbon, and a body with a look of its own fight hand to hand, so only the fire its scene
    // cites raises smoke.
    if (atWall(p) || p.kind === 'mass' || shapes.has(p.id) || p.kind === 'craft' || p.kind === 'warship' || p.kind === 'obstacles') return;
    const horse = p.kind === 'horse';
    for (const s of p.states ?? []) {
      if (s.kind !== 'fight') continue;
      const gap = firingGap(s, horse ? 520 : 300);
      for (let i = 0; s.from + i * gap < s.to; i++) {
        const born = s.from + i * gap, age = t - born, life = 2400;
        if (age < 0 || age > life) continue;
        const st = pieceAt(f, ch, p, born), u = age / life;
        // A tank drawn larger than life fires from its picture's edge, and its smoke's whole puff
        // stands ARMOR_SMOKE_CLEAR_PX off the picture, so the smoke does not bury it.
        const rM = (horse ? 10 : 16) + u * (horse ? 16 : 26);
        const edge = p.kind === 'armor' ? Math.max(0, kitSize('armor', st.len, st.depth, d.ppm, d.phone).px / 2 / d.ppm - st.depth / 2) + Math.max(rM, 6 / d.ppm) + ARMOR_SMOKE_CLEAR_PX / d.ppm : 0;
        const pt = frontPoint(firesBack(s, i) ? { ...st, face: st.face + 180 } : st, firingAt(s, hash(i * 3 + n * 17)), 8 + u * 14 + edge);
        d.smoke(pt[0], pt[1], rM, (horse ? 0.3 : 0.42) * (1 - u) * states.get(p.id)!.alpha);
      }
    }
  });

  // Contact smoke along a wall while the lines there fight: few, large, soft.
  const wallFights = ch.pieces.filter(atWall).flatMap((p) => p.states!.filter((s) => s.kind === 'fight'));
  if (wallFights.length && wallLine.length > 1) {
    const from = Math.min(...wallFights.map((s) => s.from)), to = Math.max(...wallFights.map((s) => s.to));
    for (let i = 0; i < 18; i++) {
      const born = i < 7 ? from + i * 90 : from + 600 + (i - 7) * 850, age = t - born, life = i < 7 ? 3400 : 2700;
      if (age < 0 || age > life || born > to - 500) continue;
      const u = age / life, a = wallLine[0], b = wallLine[wallLine.length - 1], h = hash(i * 5);
      d.smoke(lerp(a[0], b[0], h) + u * 50, lerp(a[1], b[1], h) + u * 40, (i < 7 ? 45 : 32) + u * 60, (i < 7 ? 0.6 : 0.42) * (1 - u));
    }
  }

  if (dust) veilDust(d, dust, ch.pieces, states);
  drawMusket(d, scene, ch, states, t);
  drawKitEffects(kit);

  // Marks. A mark's symbol rests on its cited place. A mark that rides a piece carries that
  // piece's flag, which falls at the event. Every mark about a person carries its badge, to the
  // chapter's end or, when it says so, to its label's last window.
  const marks = new Map((ch.marks ?? []).map((m) => [m.id, m]));
  const panels: Box[] = [...(input.chrome ?? []), ...(fs.captionBox ? [fs.captionBox] : [])];
  // A person's name shows only while they are in the frame.
  const unseen = (m: Mark, at: Pt) => !!m.person && !personInView(at, W, H, panels);
  // What a mark says goes beside its spot and off every unit, on a line back to it if need be.
  const besideMark = (m: Mark, x: number, up: number, over: boolean): LabelOpts =>
    ({ avoid: true, soft: !m.labelClear, spots: markSpots(x, 2 * d.labelBox(m.label!, 0, 0, {})[2], W, up, over), id: m.id, lead: { spots: leadSpots(14), from: 12 } });
  for (const m of ch.marks ?? []) {
    const rider = m.piece ? ch.pieces.find((p) => p.id === m.piece) : undefined;
    const [mx, my] = d.PG(m.at);
    if (m.kind === 'dot') drawDot(d, m, [mx, my], sideInk(scene, m.side ?? ''), t);
    const la = windowAlpha(m.labels, t, 300, ch.endMs), keep = m.person && (m.kind === 'fell' || m.kind === 'wounded') ? FALLEN_ROOM_PX : undefined;
    const badge = m.person && t >= m.t ? badgeAt(m, [mx, my], [d.phone ? 14 : 12, -12], rider && states.get(rider.id), (x, y) => d.P(x, y)) : undefined;
    if (rider) {
      const st = states.get(rider.id)!, [sx, sy] = d.P(st.x, st.y);
      if (st.alpha > 0.01 && (m.kind === 'fell' || m.kind === 'surrendered')) {
        const at = m.kind === 'surrendered' ? rider.states?.find((s) => s.kind === 'surrendered')?.from ?? m.t : m.t;
        const red = m.kind === 'surrendered';
        drawFlag(d, sx, sy, seg(t, at, at + 600), st.alpha, red ? '#c8473a' : '#f4f1e8', red ? '#f4f1e8' : '#15171c');
      }
      // His name keeps off his own badge wherever the layout moves it.
      const fits = badge && ((b: Box) => !boxesMeet(b, boxAround(badge[0], badge[1], BADGE_PX[d.phone ? 1 : 0])));
      if (m.label && la > 0) L.add(d, m.label, sx, sy, { alpha: la * (m.kind === 'captured' || (m.kind === 'fell' && t >= m.t) ? 1 : st.alpha), gone: unseen(m, [sx, sy]), ...besideMark(m, sx, m.kind === 'fell' ? 30 : 34, true), keep, fits }, EVENT_RANK);
    } else if (t >= m.t && (m.kind === 'fell' || m.kind === 'highwater') && markStands(m, t) > 0) {
      drawMarkSymbol(d, mx, my, t - m.t, m.kind === 'fell', markStands(m, t));
      d.signs.push(boxAround(mx, my, m.kind === 'fell' ? FELL_RING_PX : BADGE_PX[d.phone ? 1 : 0]));
      if (m.label && la > 0) {
        const hwm = m.kind === 'highwater';
        const o: LabelOpts = { serif: true, caps: true, size: 11.5, alpha: la * seg(t - m.t, 300, 600), gone: unseen(m, [mx, my]), keep };
        // The mark stands on a line, so its name starts clear of the line's bar and any badge there.
        const ly = hwm ? my : my - 24, half = d.labelBox(m.label, 0, 0, o)[2];
        const lx = hwm ? mx + HIGHWATER_CLEAR_PX + half : mx + offBadges(d, d.labelBox(m.label, mx, ly, o), (ch.marks ?? []).filter((k) => k !== m && k.person && !k.piece));
        // Over a unit's bar the words cannot be read, so they go beside the ring where that is clear.
        const beside = mx + FELL_RING_PX + BESIDE_RING_PX + half, onBar = (x: number, y: number) => d.outlines.some((q) => rectHitsPoly(d.labelBox(m.label!, x, y, o), q));
        const aside = !hwm && onBar(lx, ly) && beside + half < W && !onBar(beside, my);
        L.add(d, m.label, aside ? beside : lx, aside ? my : ly, o, EVENT_RANK);
      }
    } else if (m.label && la > 0) {
      L.add(d, m.label, mx, my, { alpha: la, gone: unseen(m, [mx, my]), ...besideMark(m, mx, 34, !!m.labelOver), keep }, EVENT_RANK);
    }
    // A badge that ends with its label fades out over the last 400 ms of the last window.
    const last = m.badgeEnds && m.labels?.length ? Math.max(...m.labels.map((w) => w[1])) : Infinity;
    if (badge && t < last) {
      const [bx, by] = badge;
      hot.push(drawPersonBadge(d, bx, by, seg(t, m.t, m.t + 400) * (1 - seg(t, last - 400, last)), m));
      d.signs.push(boxAround(bx, by, BADGE_PX[d.phone ? 1 : 0]));
    }
  }

  // Unit names inside their windows, behind each body. One the sentence says goes before the rest.
  const said = saidIn(ch)[sentenceAt(ch.sentences, t)];
  for (const p of line) {
    if (!p.name) continue;
    const st = states.get(p.id)!, al = st.alpha * windowAlpha(p.named ?? [], t, 500, ch.endMs);
    if (al <= 0.02 || !keepsName(p, t)) continue;
    const a = (st.face * Math.PI) / 180, back = st.depth / 2 + 46, bend = shapes.get(p.id), tag = p.kind === 'mass' || bend ? d.labelBox(p.name, 0, 0, {}) : null;
    const [x, y] = tag ? (bend ? nameUnder(d, bend.body, st, tag[2] - tag[0], tag[3] - tag[1]) : nameBehind(d, st, tag[2] - tag[0], tag[3] - tag[1])) : d.P(st.x - Math.cos(a) * back, st.y - Math.sin(a) * back);
    // With no room behind the body, or another unit nearer, it stands farther off on a short line.
    const mid = d.P(st.x, st.y);
    // A mass big enough on screen holds its name in its middle. A smaller one is named as a line is.
    if (p.kind === 'mass' && !p.figures && holdsName(d, st, d.labelBox(p.name, mid[0], mid[1], {}))) {
      const ink = `rgba(${(st.surrendered ? [196, 190, 182] : sideInk(scene, p.side)).join(',')},1)`;
      L.add(d, p.name, mid[0], mid[1], { alpha: al, owner: p.id, id: `${p.id}-inside`, gone: !inFrame(mid, W, H, panels), inside: ink }, said?.has(p.name) ? SAID_RANK : UNIT_RANK);
      continue;
    }
    const hx = (Math.sin(a) * st.len) / 2, hy = (-Math.cos(a) * st.len) / 2;
    const spots = bandSpots(d.P(st.x - hx, st.y - hy), d.P(st.x + hx, st.y + hy), [x, y], (st.depth * d.ppm) / 2, [x, y]), tips = bend && [bend.body.front, bend.body.rear].map((side) => d.P(...side[SLICES / 2]));
    if (tips && tag) {
      const wide = tag[2] - tag[0], behind = behindSpots(tips[0], tips[1], wide, W, [x, y]);
      // With no room beside a ring, the body on its side is named under its lower end, clear of the others.
      if (bend?.seat?.turned) {
        const low = bend.body.rear.map((q) => d.P(...q)).reduce((m, q) => (q[1] > m[1] ? q : m));
        behind.push(...behindSpots([low[0], low[1] - 1], low, wide, W, [x, y])); tips.push(low);
      }
      spots.unshift(...behind);
    }
    L.add(d, p.name, x, y, { alpha: al, owner: p.id, gone: !inFrame(mid, W, H, panels), lead: { spots, from: 0, body: true, tips } }, said?.has(p.name) ? SAID_RANK : UNIT_RANK);
  }

  nameGroups(d, L, ch, t, said, panels);
  nameCamps(d, L, ch, t, f, said, panels);

  // While the title shows, the labels under it give way, so no place or unit name prints through
  // it.
  fs.card = card ? { box: card.box, alpha: ta } : null;
  const chrome: Box[] = [...(input.chrome ?? [])];
  if (fs.captionBox) chrome.push(fs.captionBox);
  if (card && fs.keepCard && ta > 0.05) chrome.push(card.box);
  const bodies = d.outlines.splice(0), bands = d.lines.splice(0);
  L.flush(d, chrome, bodies, bands);

  if (card) drawTitleCard(d, card, ta);
  if (input.bearing !== undefined) drawEdgeWords(d, ch, t, input.bearing, [...chrome, ...L.shown], [...bodies, ...bands], fs);
  for (const n of drawChart(d, ch, t, inkOf)) L.visible.push({ ...n, rank: SAID_RANK, line: false });
  const cap = drawCaption(d, ch, t, marks);
  fs.captionBox = cap.box;
  return [...hot, ...cap.hot];
}

/** capsFit returns the font size and letter spacing that fit a line of small capitals in room
 * px: the wide spacing first, then the narrow, then a smaller size. */
function capsFit(g: CanvasRenderingContext2D, text: string, px: number, room: number): [number, number] {
  const width = (size: number, spacing: number) => {
    g.font = `600 ${size}px ${SANS}`; g.letterSpacing = `${spacing}em`;
    return g.measureText(text).width;
  };
  const spacing = width(px, 0.28) > room ? 0.12 : 0.28;
  const w = width(px, spacing);
  g.letterSpacing = '0px';
  return [w > room ? Math.max(8, Math.floor((px * room) / w)) : px, spacing];
}

/** CARD_PAD is the room in px kept clear around the title card's lines, which labels give way to. */
const CARD_PAD = 10;

/** TitleCard holds the title card's lines laid out: each line's text, font, letter spacing, and
 * baseline, and the box the stack covers. */
interface TitleCard {
  /** rows holds each line to draw, the top line dimmer than the rest. */
  rows: { text: string; font: string; spacing: number; y: number; dim: boolean }[];
  /** box is the screen box the lines cover, with a margin. */
  box: Box;
}

/** layoutTitleCard lays out the title over the wide shot with its lines: the battle's name and
 * dates above on the opening card, the day card above when the chapter opens an act, and the
 * kicker under it otherwise. Every line shrinks to fit the screen less a margin. The stack sits
 * below any chrome over its span, such as the ground credit, so it never prints on other text, and
 * moves off its usual height when a unit would stand under it there. */
function layoutTitleCard(d: Drawer, input: DrawInput, fs: FrameState): TitleCard {
  const g = d.g, W = d.W, H = d.H, ch = input.chapter, chromeBoxes = input.chrome ?? [];
  const lines: TitleLines = input.card ?? { top: null, day: null, kicker: ch.kicker || null };
  g.save();
  const room = W - 2 * TITLE_MARGIN;
  const fit = (font: (px: number) => string, text: string, px: number, min: number) => {
    g.font = font(px);
    const w = g.measureText(text).width;
    return w > room ? Math.max(min, Math.floor((px * room) / w)) : px;
  };
  const serif = (px: number) => `${px}px ${SERIF}`, italic = (px: number) => `italic ${px}px ${SERIF}`;
  const titlePx = fit(serif, ch.title, d.phone ? 30 : 50, 18);
  const dayPx = lines.day ? fit(italic, lines.day, Math.round(titlePx * 0.46), 11) : 0;
  const caps = (text: string | null) => (text ? text.toUpperCase() : null);
  const top = caps(lines.top), kicker = caps(lines.kicker);
  const capsPx = d.phone ? 11 : 13;
  const [topPx, topSp] = top ? capsFit(g, top, capsPx, room) : [0, 0];
  const [kickPx, kickSp] = kicker ? capsFit(g, kicker, capsPx, room) : [0, 0];
  const widths: number[] = [];
  const measure = (font: string, spacing: number, text: string | null) => {
    if (!text) return;
    g.font = font; g.letterSpacing = `${spacing}em`;
    widths.push(g.measureText(text).width);
    g.letterSpacing = '0px';
  };
  measure(serif(titlePx), 0, ch.title);
  measure(italic(dayPx), 0, lines.day);
  measure(`600 ${topPx}px ${SANS}`, topSp, top);
  measure(`600 ${kickPx}px ${SANS}`, kickSp, kicker);
  g.restore();
  const half = Math.min(room, Math.max(...widths)) / 2;
  // up is how far the stack reaches above the title's baseline.
  let up = titlePx;
  const dayY = lines.day ? -up - Math.round(titlePx * 0.2) : 0;
  if (lines.day) up = -dayY + dayPx;
  const topY = top ? -up - Math.round(capsPx * 0.9) : 0;
  if (top) up = -topY + topPx;
  const over = chromeBoxes.filter((b) => b[1] > -1000 && b[3] > 0 && b[2] > W / 2 - half && b[0] < W / 2 + half);
  const clear = over.filter((b) => b[3] < H * 0.5).reduce((m, b) => Math.max(m, b[3]), 0);
  // The title's drop under its baseline, and the kicker's below that.
  const ky = Math.round((30 * titlePx) / (d.phone ? 30 : 50));
  const down = kicker ? ky + Math.round(kickPx * 0.3) : Math.round(titlePx * 0.25);
  const usual = Math.max(H * 0.24 + up - titlePx, clear + up + TITLE_GAP);
  const boxAt = (y: number): Box => [W / 2 - half - CARD_PAD, y - up - CARD_PAD, W / 2 + half + CARD_PAD, y + down + CARD_PAD];
  let dy = 0;
  if (input.views) {
    // The foot of the card's room is the top of the tallest caption said while it shows, or any
    // chrome over its span above that.
    const end = cardEnd(ch), foot = Math.min(H, ...over.filter((b) => b[1] >= H * 0.5).map((b) => b[1]),
      ...ch.sentences.filter((s) => s.at < end).map((s) => layoutCaption(d, s).box[1])) - TITLE_GAP;
    const key = [W, H, usual, up, down, half, clear, foot, input.views.key].join('|');
    if (fs.cardShift?.ch !== ch || fs.cardShift.key !== key) {
      const shift = cardShift(boxAt(usual), clear + TITLE_GAP - CARD_PAD, foot, cardFrames(ch, d.f, input.views.at, W, H, d.phone));
      fs.cardShift = { ch, key, dy: shift };
    }
    dy = fs.cardShift.dy;
  }
  const ty = usual + dy;
  const rows: TitleCard['rows'] = [{ text: ch.title, font: serif(titlePx), spacing: 0, y: ty, dim: false }];
  if (lines.day) rows.push({ text: lines.day, font: italic(dayPx), spacing: 0, y: ty + dayY, dim: false });
  if (top) rows.push({ text: top, font: `600 ${topPx}px ${SANS}`, spacing: topSp, y: ty + topY, dim: true });
  if (kicker) rows.push({ text: kicker, font: `600 ${kickPx}px ${SANS}`, spacing: kickSp, y: ty + ky, dim: false });
  return { rows, box: boxAt(ty) };
}

/** drawTitleCard draws a laid out title card over a dim wash at the given strength. */
function drawTitleCard(d: Drawer, card: TitleCard, alpha: number): void {
  const g = d.g;
  g.save(); g.globalAlpha = alpha; g.textAlign = 'center';
  g.fillStyle = 'rgba(10,14,26,0.35)'; g.fillRect(0, 0, d.W, d.H);
  g.fillStyle = '#f4f1e8';
  g.shadowColor = 'rgba(0,0,0,0.85)'; g.shadowBlur = 16;
  for (const r of card.rows) {
    g.globalAlpha = alpha * (r.dim ? 0.75 : 1);
    g.font = r.font; g.letterSpacing = `${r.spacing}em`;
    g.fillText(r.text, d.W / 2, r.y);
  }
  g.restore();
}

/** EDGE_CLEAR_PX is the room in px an edge word keeps from any unit or work, so it has gone before
 * one reaches it. */
const EDGE_CLEAR_PX = 8;

/** NOT_HIS_PX is the room kept between another person's badge and the start of a label, which would
 * else read as that person's. */
const NOT_HIS_PX = 18;

/** offBadges returns how far right a mark's label in box b moves so it does not start at the badge
 * of any of others, by up to half its width. */
function offBadges(d: Drawer, b: Box, others: Mark[]): number {
  let by = 0;
  for (const m of others) {
    const [x, y] = d.PG(m.at), r = BADGE_PX[d.phone ? 1 : 0], c = boxAround(x + (d.phone ? 14 : 12), y - 12, r);
    if (c[1] < b[3] && c[3] > b[1] && c[0] < b[0] && c[2] + NOT_HIS_PX > b[0]) by = Math.max(by, c[2] + NOT_HIS_PX - b[0]);
  }
  return Math.min(by, (b[2] - b[0]) / 2);
}

/** EDGE_ARROWS point an edge word at a place past that edge. */
const EDGE_ARROWS: Record<Edge, string> = { left: '\u2190', right: '\u2192', top: '\u2191', bottom: '\u2193' };

/** drawEdgeWords writes a faint WEST and EAST at the screen edges they lie toward while a sentence
 * names either, and the name of a place that asks for it while a sentence says it and it is out of
 * view, in the caption's type at low emphasis. On a phone, places past one edge share one word. Each
 * tries spots along its edge, at the bottom in three rows down toward it, and stands at the first
 * clear of the chrome, every label, each other, and every unit and work in bodies. West and east
 * share a row wherever one is clear for both. The whole word goes while anything covers part of it. */
function drawEdgeWords(d: Drawer, ch: Chapter, t: number, bearing: number, keep: Box[], bodies: Pt[][], fs: FrameState): void {
  const now = performance.now(), sides = edgesFor(bearing), said = placesIn(ch), dirs = edgeWordAlpha(ch.sentences, t);
  const list: { word: string; edge: Edge; a: number }[] = dirs > 0.01 ? [{ word: 'WEST', edge: sides.west, a: dirs }, { word: 'EAST', edge: sides.east, a: dirs }] : [];
  const out = (ch.places ?? []).flatMap((p): EdgeName[] => {
    const a = p.edge ? edgeWordAlpha(ch.sentences, t, (i) => said[i].has(p.text)) : 0, edge = a > 0.01 ? edgeToward(d.PG(p.at), d.W, d.H) : null;
    return edge ? [{ name: p.text.toUpperCase(), edge, a }] : [];
  });
  for (const { name, edge, a } of d.phone ? shareEdges(out) : out) {
    list.push({ word: edge === 'left' ? `${EDGE_ARROWS.left} ${name}` : `${name} ${EDGE_ARROWS[edge]}`, edge, a });
  }
  const step = fs.labels.snap || !fs.edgeClock ? 1 : Math.min(1, (now - fs.edgeClock) / EDGE_COVER_MS);
  fs.edgeClock = now;
  if (!list.length) {
    fs.edgeSpots.clear();
    return;
  }
  const g = d.g, px = d.phone ? 11 : 12, pad = d.phone ? 10 : 16;
  g.save();
  g.font = `600 ${px}px ${SANS}`;
  g.letterSpacing = '0.32em';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const words = list.map(({ word, edge, a }) => {
    const w = g.measureText(word).width, h = px + 6;
    const steps = edgeSteps(edge).map((k) => k * (h + 10));
    const spots: Pt[] = edge === 'left' || edge === 'right'
      ? steps.map((s) => [edge === 'left' ? pad + w / 2 : d.W - pad - w / 2, d.H * 0.42 + s])
      : (edge === 'top' ? [0] : [0, 1, 2]).flatMap((row) => steps.map((s): Pt => [d.W / 2 + s * 2.5, edge === 'top' ? d.H * 0.2 : d.H * 0.66 + row * (h + 10)]));
    const boxes = spots.map(([x, y]): Box => [x - w / 2 - 4, y - h / 2, x + w / 2 + 4, y + h / 2]);
    const clear = boxes.map((b) => {
      const e = EDGE_CLEAR_PX, r: Box = [b[0] - e, b[1] - e, b[2] + e, b[3] + e];
      return b[0] >= 0 && b[2] <= d.W && b[1] >= 0 && b[3] <= d.H && !keep.some((c) => boxesMeet(b, c)) &&
        !bodies.some((p) => rectHitsPoly(r, p)) && !d.strokes.some((p) => p.some((q, i) => i > 0 && segHitsBox(p[i - 1], q, r)));
    });
    return { word, a, key: `${word}|${edge}`, spots, boxes, clear };
  });
  const both = dirs > 0.01 ? words[0].clear.map((c, i) => c && words[1].clear[i]) : [];
  // A jump lays the words out afresh.
  if (fs.labels.snap) fs.edgeSpots.clear();
  const taken: Box[] = [];
  for (const [i, { word, a, key, spots, boxes, clear }] of words.entries()) {
    const free = (i < 2 && both.includes(true) ? both : clear).map((c, k) => c && !taken.some((b) => boxesMeet(b, boxes[k])));
    const at = nextEdgeSpot(fs.edgeSpots.get(key) ?? { spot: -1, show: 0 }, free, step);
    fs.edgeSpots.set(key, at);
    if (at.spot < 0 || at.show <= 0) continue;
    taken.push(boxes[at.spot]);
    g.globalAlpha = a * at.show * EDGE_WORD_A;
    g.shadowColor = 'rgba(0,0,0,0.85)';
    g.shadowBlur = 4;
    g.fillStyle = '#efe4c8';
    g.fillText(word, ...spots[at.spot]);
  }
  g.restore();
}
