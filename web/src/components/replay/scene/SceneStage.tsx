// The stage a curated scene plays on: the map with the scene's ground, the overlay drawn inside
// the map's own render so pieces and ground share one camera, the narration, and the frame
// around it: a top row with the chapter, the side panel of people the chapter has named, and a
// bottom bar: one raised panel holding the play, speed, and sound buttons, the chapter rail, which
// is also the scrub bar, and the camera's segmented control. One quiet line off the map credits
// the sources: in a strip above the stage beside the chapter pill on phone and tablet, and at the
// top of the side panel on desk. Nothing but the scale and compass sits over the stage's top, so
// every camera frames the space left below the chrome.
// Everything on screen is a pure function of scene time, so it scrubs. Ported from the
// Gettysburg study pages. URL switches: ?ch= picks a chapter by id, ?t= starts at a time,
// ?mode= story, top, or tilt, ?off= turns parts off (ov, terrain, period), ?autoplay=0 skips
// the start button, ?fps=1 measures frames and shows the readout at the end, ?slow=1 forces the
// flat fallback. ?gate=1 hands the screen gate a handle
// on window.__scene. ?off=kit hides the era kit's pieces and effects, so the kit gate can read
// the ground under them. Eleven ?off= values exist only as the gates' failing controls: exag
// reads the overlay's heights unexaggerated, fastproj puts back the per-point projection, layout
// turns off the ranked label layout, pure adds an effect that keeps state between frames, rows
// forces the phone's control rows into one, fallback raises the flat fallback's 50 ms to 10,000,
// kitsame draws armor with the landing craft's picture, two kinds with one mark, floor drops the
// terrain mesh's floor below sea level, so a tilted view can show past the ground's edge, follow
// stops the people panel scrolling to the person just named, nightfloor dims past the night
// look's floor and over the pieces and labels as well as the ground, and nightease snaps the night
// look from step to step. ?off=night turns the night look off.

import type { CSSProperties } from 'react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';

import 'maplibre-gl/dist/maplibre-gl.css';

import CloseButton from '../../CloseButton';
import { useMediaQuery } from '../../../hooks/useIsPhone';
import { OVERLAY_BAND, OVERLAY_HOME_CLEARANCE, OVERLAY_RIGHT_INSET } from '../../../lib/overlayChrome';
import { SCENE_BAR_PHONE, SCENE_ROW } from '../../../lib/phoneLayout';

import { drawFrame, newFrameState } from './draw';
import { kitDrawn, kitSwitch, loadKitArt, onKitArt } from './draw-kit';
import type { FrameState, Hotspot } from './draw';
import { camAt, groundOf, openingBearing, stageFit, tiltWeight } from './engine';
import type { CamMode } from './engine';
import { namedPeople, scrollToShow, spokenAt } from './people';
import type { Named } from './people';
import { reachStop, seek } from './seek';
import FarCard from './FarCard';
import { addPeriodLayers, applyTerrain, CRAG_SOURCE, evenGround, groundKey, groundStyle, redrawGround, TERRAIN_EXAGGERATION, WARM_WASH } from './ground';
import type { PeriodBundle } from './ground';
import { registerGrass } from './grass';
import { GroundAhead } from './groundahead';
import { cragURL, registerMender, mendedURL } from './heights';
import { makeProjector, seatCamera } from './project';
import { Rehearsal } from './rehearse';
import type { Project } from './project';
import { actOf, chipText, nextLabel, railLabels, shownWidth, titleLines } from './acts';
import { darkAt, NIGHT_FADE_MS, nightFilter, shadeAt } from './night';
import type { TitleLines } from './acts';
import { CreditLine, PauseGlyph, PlayGlyph, SpeakerGlyph } from './chrome';
import { escapeCloses } from './keys';
import { clock, railLayout, railPlace, railX } from './rail';
import type { RailLayout } from './rail';
import { keepCompanies } from './ribbon';
import { routeNote } from './route';
import { Narration } from './sound';
import { docHearable, docLink, docShown } from './document';
import { nextWarLead } from './nextwar';
import type { Chapter, ClipInfo, Rig, Scene, SceneGround } from './types';
import type { NextBattle } from '../../../types/battle';
import { textHash } from '../../../audio/clips';

/** SceneStageProps holds the battle to play, where to open, and how to leave. */
interface SceneStageProps {
  /** battleId names the battle whose scene plays. */
  battleId: string;
  /** chapter is the id of the chapter to open at. A ?ch= switch wins over it. */
  chapter?: string | null;
  /** onChapter hears the open chapter's id whenever it changes, so a link can carry it. */
  onChapter?: (id: string) => void;
  /** onClose leaves the stage. */
  onClose: () => void;
  /** walk plays the scene inside a war walk: its decisive chapter, at once, with no end card. */
  walk?: boolean;
  /** onEnded hears that a walk's chapter has finished, so the walk can move on. */
  onEnded?: () => void;
  /** name is the battle's name, shown with the scene's span in the top bar and on the opening card. */
  name?: string;
  /** onNextBattle opens another battle, the one the end card offers next in the same war. */
  onNextBattle?: (id: string) => void;
}

/** Frame times kept only while ?fps=1 is on, split by whether the ground is tilted. */
interface FpsLog {
  top: number[];
  tilt: number[];
  draw: number[];
  /** render holds the map's whole render per frame, the overlay inside it. */
  render: number[];
  /** slow counts playing frames over a second once the first sentence has started. */
  slow: number;
}

// FLAT_FRAMES is how many playing frames the flat fallback watches, and FLAT_MS the median
// frame time over which the visit plays flat.
const FLAT_FRAMES = 120;
const FLAT_MS = 50;

type Box = [number, number, number, number];

/** camMode returns the camera a frame uses: the chosen one, except that a flat visit plays the
 * Story camera's overhead rig. */
function camMode(L: { flat: boolean; mode: CamMode }): CamMode {
  return L.flat && L.mode === 'story' ? 'top' : L.mode;
}

/** SCALE_ROOM_PX is the width the scale and its label may grow to. */
const SCALE_ROOM_PX = 112;

/** viewAt returns the camera for the loop's time and mode at a map width, fitted to the stage left
 * below the top bar and the strip. */
function viewAt(ch: Chapter, L: { t: number; flat: boolean; mode: CamMode; fit: number }, widthPx: number): Rig {
  const v = camAt(ch, L.t, camMode(L), widthPx);
  return { ...v, z: v.z + L.fit };
}

/** Everything the frame loop reads and writes, kept out of React so a frame never rerenders. */
interface Loop {
  t: number;
  playing: boolean;
  rate: number;
  mode: CamMode;
  follow: boolean;
  last: number;
  holdUntil: number;
  ready: boolean;
  hot: Hotspot[];
  fs: FrameState;
  /** chrome holds the screen boxes, in canvas px, that labels keep clear of. */
  chrome: Box[];
  planChrome: Box[];
  /** stopAt pauses play when scene time reaches it. Only the gate sets it. */
  stopAt: number | null;
  /** carry is the play time summed across frames, read only by the pure control. */
  carry: number;
  /** rec takes the next frame's draw list, for the gate's scrub check. */
  rec: ((list: string[]) => void) | null;
  /** fit is the zoom added to every view so it fits the stage below the top bar and strip. */
  fit: number;
  /** zoom is the zoom the scale bar was last set for. */
  zoom: number;
  /** bearing is the camera bearing the compass was last turned for. */
  bearing: number;
  /** flat is true once the visit plays flat: the Story camera overhead with terrain off. */
  flat: boolean;
  /** firstFrames holds the first playing frame times, which decide the flat fallback. */
  firstFrames: number[];
  /** projections counts map.project calls while terrain is on, read by the gate. */
  projections: number;
  /** ground is the key of the ground the map's style is built from. */
  ground: string;
  /** groundStep is the zoom step the map's kept ground tiles were last drawn at. */
  groundStep: number;
  /** ahead loads the ground the camera is about to show. */
  ahead: GroundAhead;
  /** swapping is true from a change of chapter until the new view's tiles are in. Scene time
   * holds and the veil covers the map while it is. */
  swapping: boolean;
  /** swaps counts changes of chapter, so a late event from an earlier change is ignored. */
  swaps: number;
  /** shown is the id of the chapter the map last changed to. */
  shown: string;
  /** hold is the timer that lifts the veil after SWAP_HOLD_MS, 0 when none is set. */
  hold: number;
  /** dark is how far the map's canvas was last dimmed for the night look, -1 before the first
   * frame of a map. */
  dark: number;
}

/** SWAP_FADE_MS is how long the veil over a change of chapter takes to lift, at least the 300 ms
 * a cut from a title card to the map takes. */
const SWAP_FADE_MS = 400;

/** NO_FLOOR_BRIGHTNESS is how bright the nightfloor control leaves the whole stage at full
 * night, far past the night look's floor. */
const NO_FLOOR_BRIGHTNESS = 0.15;

/** dimGround sets the night look on the map's own canvas, so only the ground and its water dim
 * and the overlay draws over them undimmed. The nightfloor control instead dims the overlay too,
 * past the floor. */
function dimGround(map: maplibregl.Map, overlay: HTMLCanvasElement | null, dark: number, noFloor: boolean, warm: boolean): void {
  if (!noFloor) {
    map.getCanvas().style.filter = nightFilter(dark, warm);
    return;
  }
  const f = dark > 0 ? `brightness(${(1 - (1 - NO_FLOOR_BRIGHTNESS) * Math.min(1, dark)).toFixed(3)})` : 'none';
  map.getCanvas().style.filter = f;
  if (overlay) overlay.style.filter = f;
}

/** SWAP_HOLD_MS is the longest the veil holds for the new view's tiles, so a stalled tile can
 * never hang a change of chapter. */
const SWAP_HOLD_MS = 5000;

/** groundURL returns the address of a file in a battle's public folder, or undefined with none. */
function groundURL(battleId: string, file: string | undefined): string | undefined {
  return file ? `${window.location.origin}/scenes/${battleId}/${file}` : undefined;
}

/** styleFor returns the map style a ground is drawn with, its lights turned by turn degrees. Its
 * height tiles load through the mender, so a height outside the ground's range counts as missing. */
function styleFor(battleId: string, g: SceneGround, turn: number): maplibregl.StyleSpecification {
  const style = groundStyle(g, g.heights ? `${groundURL(battleId, g.heights)}/{z}/{x}/{y}.png` : undefined, groundURL(battleId, g.rivers), turn, groundURL(battleId, g.valley?.url));
  for (const [id, src] of Object.entries(style.sources)) {
    if (src.type === 'raster-dem' && src.tiles) src.tiles = src.tiles.map((t) => (g.crag && id === CRAG_SOURCE ? cragURL(t, g, g.crag) : mendedURL(t, g)));
  }
  return style;
}

/** periodFiles returns every period bundle a scene's grounds name, the scene's and its chapters'. */
function periodFiles(sc: Scene): string[] {
  const all = [sc.ground.period, ...sc.chapters.map((c) => c.ground?.period)].filter((p): p is string => !!p);
  return [...new Set(all)];
}

const MODES: { id: CamMode; label: string; short: string }[] = [
  { id: 'story', label: 'Story camera', short: 'Story' },
  { id: 'top', label: 'Overhead', short: 'Overhead' },
  { id: 'tilt', label: 'Tilted', short: 'Tilted' },
];

/** Switches holds the URL switches the stage reads once. */
interface Switches {
  q: URLSearchParams;
  off: Set<string>;
  t: number;
  mode: CamMode;
}

/** readSwitches reads the stage's URL switches. */
function readSwitches(): Switches {
  const q = new URLSearchParams(window.location.search);
  const m = q.get('mode');
  return {
    q,
    off: new Set((q.get('off') ?? '').split(',').filter(Boolean)),
    t: Number(q.get('t') ?? 0) || 0,
    mode: m === 'top' || m === 'tilt' ? m : 'story',
  };
}

/** pct returns the p share point of a list of numbers. */
function pct(a: number[], p: number): number {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
}

/** fpsReport returns the frame time summary as lines of text. */
function fpsReport(f: FpsLog, map: maplibregl.Map, flat: boolean): string {
  const line = (a: number[]) => `median ${pct(a, 0.5).toFixed(1)} ms, 95th ${pct(a, 0.95).toFixed(1)} ms (${a.length} frames)`;
  const tiles = performance.getEntriesByType('resource').filter((e) => e.name.includes('elevation-tiles-prod')) as PerformanceResourceTiming[];
  const bytes = tiles.reduce((s, e) => s + (e.transferSize || 0), 0);
  return [
    ...(flat ? ['Flat fallback'] : []),
    `Overhead: ${line(f.top)}`,
    `3D tilted: ${line(f.tilt)}`,
    `Overlay draw: ${line(f.draw)}`,
    `Map render: ${line(f.render)}`,
    `Frames over a second after the first sentence: ${f.slow}`,
    `Terrain tiles: ${tiles.length}, ${bytes ? `${Math.round(bytes / 1024)} KB` : 'bytes not reported'}`,
    `Pixel ratio: device ${devicePixelRatio}, map ${map.getPixelRatio()}`,
    `Screen ${innerWidth} x ${innerHeight}`,
  ].join('\n');
}

/** recorder returns the context wrapped so every call and every set is written to list, numbers
 * rounded to a tenth. The scrub check compares two frames by these lists. */
function recorder(g: CanvasRenderingContext2D, list: string[]): CanvasRenderingContext2D {
  const fmt = (v: unknown): string => (typeof v === 'number' ? String(Math.round(v * 10) / 10) : v instanceof CanvasGradient ? 'gradient' : String(v));
  return new Proxy(g, {
    get(target, key) {
      const v = Reflect.get(target, key, target);
      if (typeof v !== 'function') return v;
      return (...args: unknown[]) => {
        list.push(`${String(key)}(${args.map(fmt).join(',')})`);
        const r = (v as (...a: unknown[]) => unknown).apply(target, args);
        if (r instanceof CanvasGradient) {
          const add = r.addColorStop.bind(r);
          r.addColorStop = (o: number, c: string) => {
            list.push(`stop(${fmt(o)},${c})`);
            add(o, c);
          };
        }
        return r;
      };
    },
    set(target, key, v) {
      list.push(`${String(key)}=${fmt(v)}`);
      return Reflect.set(target, key, v, target);
    },
  });
}

// SANS is the chrome's type, used to measure rail labels before they are drawn.
const SANS = "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif";
let measureCtx: CanvasRenderingContext2D | null = null;

/** textWidth returns the width of text in px at the given CSS font. */
function textWidth(text: string, font: string): number {
  measureCtx ??= document.createElement('canvas').getContext('2d');
  if (!measureCtx) return text.length * 8;
  measureCtx.font = font;
  return measureCtx.measureText(text).width;
}

// CAPTION_ROOM is the height kept free above the stage's foot for the caption, in px: three
// lines of the phone caption, its padding, and its margin.
const CAPTION_ROOM = 104;

// CREDIT_ROOM is the height a sentence's credit adds to the caption on a phone, in px.
const CREDIT_ROOM = 17;

// SCALE_STEPS are the lengths the scale bar may show, in meters.
const SCALE_STEPS = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000];

/** scaleFor returns the scale bar's length in px and its text for a zoom at a latitude. */
function scaleFor(zoom: number, lat: number, maxPx: number): [number, string] {
  const mpp = (40075016.686 * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** zoom);
  let m = SCALE_STEPS[0];
  for (const s of SCALE_STEPS) if (s / mpp <= maxPx) m = s;
  return [m / mpp, m >= 1000 ? `${m / 1000} km` : `${m} m`];
}

/** PeopleList lists the people a chapter has named so far, each with a link to a biography. When
 * the story names someone new, the panel scrolls down to that name, the newest at the foot of the
 * list, and when a sentence names someone already listed, it scrolls just far enough to show
 * them, so a long list never hides a person just spoken. When a sentence's names do not all fit,
 * it shows the newest name, the one the sentence spoke last. spoken holds the names the playing
 * sentence speaks, in the order it speaks them, joined by a bar. follow false leaves the scroll
 * alone, which only the people gate's control asks. */
function PeopleList({ people, spoken, onOpen, follow }: { people: Named[]; spoken: string; onOpen: () => void; follow: boolean }) {
  const listEl = useRef<HTMLUListElement>(null);
  const seen = useRef(0);
  useEffect(() => {
    const panel = listEl.current?.closest<HTMLElement>('[data-people-panel]');
    if (follow && panel && people.length > seen.current) panel.scrollTop = panel.scrollHeight;
    seen.current = people.length;
    if (!follow || !panel || !listEl.current || !spoken) return;
    const p = panel.getBoundingClientRect();
    const rows = spoken.split('|').map((n) => listEl.current!.querySelector(`[data-person="${CSS.escape(n)}"]`)?.getBoundingClientRect()).filter((r): r is DOMRect => !!r);
    const at = (y: number) => y - p.top + panel.scrollTop;
    panel.scrollTop = scrollToShow(panel.scrollTop, panel.clientHeight, rows.map((r): [number, number] => [at(r.top), at(r.bottom)]));
  }, [people.length, spoken, follow]);
  if (!people.length) return <p className="text-[14px] leading-relaxed text-[#efe4c8]/60">No one named yet. People appear here as the story names them.</p>;
  return (
    <ul ref={listEl} className="flex flex-col gap-2">
      {people.map((m) => (
        <li key={m.name} data-person={m.name} className="flex items-center justify-between gap-3 rounded-lg border border-[#2a303c] bg-[#121722] px-3 py-2">
          <span className="min-w-0 text-[14px] font-semibold text-[#f4f1e8]">{m.name}</span>
          <a
            href={m.link}
            target="_blank"
            rel="noopener noreferrer"
            onClick={onOpen}
            className="inline-flex h-9 shrink-0 items-center rounded-full border border-[#c9a24a]/60 px-3 text-[13px] text-[#efe4c8] hover:bg-[#c9a24a]/15"
          >
            Biography &#8599;
          </a>
        </li>
      ))}
    </ul>
  );
}

/** SceneStage plays a battle's curated scene, one chapter at a time. */
/** WALK_OUTRO_MS is how long a walk's last frame holds before the walk moves on. */
const WALK_OUTRO_MS = 400;

/** NEXT_IN_S is how many seconds the end card counts down before the next chapter plays. */
const NEXT_IN_S = 5;

export default function SceneStage({ battleId, chapter: chapter0, onChapter, onClose, walk = false, onEnded, name, onNextBattle }: SceneStageProps) {
  const [{ q, off, t: t0, mode: mode0 }] = useState(readSwitches);
  const measuring = !!q.get('fps');
  const [want] = useState(() => q.get('ch') ?? chapter0 ?? null);
  const wide = useMediaQuery('(min-width: 1024px) and (min-height: 501px)');
  const rootEl = useRef<HTMLDivElement>(null);
  const mapEl = useRef<HTMLDivElement>(null);
  const cvEl = useRef<HTMLCanvasElement>(null);
  const railEl = useRef<HTMLDivElement>(null);
  const headEl = useRef<HTMLDivElement>(null);
  const fillEl = useRef<HTMLDivElement>(null);
  const timeEl = useRef<HTMLSpanElement>(null);
  const scaleBarEl = useRef<HTMLDivElement>(null);
  const scaleTextEl = useRef<HTMLSpanElement>(null);
  const compassEl = useRef<SVGGElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const narrRef = useRef<Narration | null>(null);
  const projRef = useRef<Project | null>(null);
  const lookRef = useRef<Rehearsal | null>(null);
  const [loop0] = useState<Loop>(() => ({
    t: t0,
    playing: false,
    rate: 1,
    mode: mode0,
    follow: true,
    ahead: new GroundAhead(),
    last: 0,
    holdUntil: 0,
    ready: false,
    hot: [],
    fs: newFrameState(),
    chrome: [], planChrome: [],
    stopAt: null,
    carry: 0,
    rec: null,
    fit: 0,
    zoom: -1,
    bearing: Number.NaN,
    flat: q.get('slow') === '1',
    firstFrames: [],
    projections: 0,
    ground: '',
    groundStep: NaN,
    swapping: false,
    swaps: 0,
    shown: '',
    hold: 0,
    dark: -1,
  }));
  const loop = useRef(loop0);
  const fps = useRef<FpsLog>({ top: [], tilt: [], draw: [], render: [], slow: 0 });

  const [scene, setScene] = useState<Scene | null>(null);
  const [manifest, setManifest] = useState<Record<string, ClipInfo> | null>(null);
  const [periods, setPeriods] = useState<Record<string, PeriodBundle> | null>(null);
  const [veil, setVeil] = useState(false);
  const [farOn, setFarOn] = useState(false);
  const [routeWords, setRouteWords] = useState<string | null>(null);
  const [docOn, setDocOn] = useState(false);
  // docHash is the open chapter's document text's hash, which its reading's manifest entry must match.
  const [docHash, setDocHash] = useState<{ text: string; hash: string } | null>(null);
  const [hearing, setHearing] = useState(false);
  const readingRef = useRef<HTMLAudioElement | null>(null);
  // nextInWar is the battle the end card offers after the last chapter, from the battle's record.
  const [nextInWar, setNextInWar] = useState<{ of: string; lead: string; battle: NextBattle } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chIdx, setChIdx] = useState(0);
  const [loading, setLoading] = useState(true);
  const [askStart, setAskStart] = useState(false);
  const [playing, setPlayingState] = useState(false);
  const [rate, setRateState] = useState(1);
  const [mode, setModeState] = useState<CamMode>(mode0);
  const [soundOn, setSoundOn] = useState(false);
  const [silent, setSilent] = useState(false);
  const [fpsText, setFpsText] = useState<string | null>(null);
  const [pointer, setPointer] = useState(false);
  const [ended, setEnded] = useState(false);
  // nextIn counts down to the next chapter after one plays to its end; null when nothing is due.
  const [nextIn, setNextIn] = useState<number | null>(null);
  const goNextRef = useRef<() => void>(() => {});
  const [named, setNamed] = useState(0);
  const [panelOpen, setPanelOpen] = useState(false);
  const [railW, setRailW] = useState(0);
  const [mapH, setMapH] = useState(0);
  const [chip, setChip] = useState('');

  const chapter: Chapter | null = scene ? scene.chapters[chIdx] ?? null : null;
  const chRef = useRef<Chapter | null>(null);
  const chIdxRef = useRef(0);
  useEffect(() => {
    chRef.current = chapter;
    chIdxRef.current = chIdx;
  }, [chapter, chIdx]);
  useEffect(() => {
    if (chapter) onChapter?.(chapter.id);
  }, [chapter, onChapter]);
  // The title card's lines for the open chapter: the span on the opening, the day card when it
  // opens an act, and the kicker otherwise.
  const cardRef = useRef<TitleLines | null>(null);
  useEffect(() => {
    cardRef.current = scene ? titleLines(scene, chIdx, name) : null;
  }, [scene, chIdx, name]);

  const rail: RailLayout | null = useMemo(
    () => (scene ? railLayout(scene.chapters.map((c) => ({ id: c.id, day: actOf(c), ms: c.endMs })), railW) : null),
    [scene, railW],
  );
  const railRef = useRef<RailLayout | null>(null);
  useEffect(() => {
    railRef.current = rail;
  }, [rail]);

  const everyone = useMemo(() => (chapter ? namedPeople(chapter) : []), [chapter]);
  const everyoneRef = useRef<Named[]>([]);
  useEffect(() => {
    everyoneRef.current = everyone;
  }, [everyone]);
  const people = useMemo(() => everyone.slice(0, named), [everyone, named]);

  // The document's reading plays only when its manifest entry recorded the same text.
  const doc = chapter?.document;
  useEffect(() => {
    if (!doc) return;
    let live = true;
    textHash(doc.text).then((hash) => {
      if (live) setDocHash({ text: doc.text, hash });
    });
    return () => {
      live = false;
    };
  }, [doc]);
  const hearable = docHearable(doc, manifest, doc && docHash?.text === doc.text ? docHash.hash : null);
  const docUrl = docLink(doc);

  // stopReading stops the document's reading and lets it go.
  const stopReading = useCallback(() => {
    const a = readingRef.current;
    readingRef.current = null;
    if (a) {
      a.pause();
      a.removeAttribute('src');
      a.load();
    }
    setHearing(false);
  }, []);
  // A reading ends with its chapter and with the stage.
  useEffect(() => stopReading, [chapter, stopReading]);

  // The battle's record names the next battle by date in its war, which the end card offers.
  useEffect(() => {
    if (walk || !onNextBattle) return;
    let live = true;
    fetch(`/api/battles/${battleId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { war?: string; warShort?: string; nextInWar?: NextBattle } | null) => {
        if (live && b?.war && b.nextInWar) setNextInWar({ of: battleId, lead: nextWarLead(b.war, b.warShort), battle: b.nextInWar });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [battleId, walk, onNextBattle]);
  const nextBattle = nextInWar?.of === battleId ? nextInWar : null;
  const [spoken, setSpoken] = useState('');

  // Escape leaves the scene as the close button does, unless the focus is in a text field or an
  // open popover such as the source credit has already used the press to close itself.
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement;
      const press = {
        key: e.key,
        handled: e.defaultPrevented,
        tag: el?.tagName ?? '',
        type: el?.getAttribute('type') ?? '',
        editable: el instanceof HTMLElement && el.isContentEditable,
      };
      if (!escapeCloses(press)) return;
      e.preventDefault();
      closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const setPlaying = useCallback((v: boolean) => {
    loop.current.playing = v;
    if (v) loop.current.follow = true;
    // The scene and the document's reading never speak at once.
    if (v && readingRef.current) stopReading();
    setPlayingState(v);
  }, [stopReading]);

  // startReading pauses the scene and plays the document's reading, from its start.
  const startReading = () => {
    if (!doc) return;
    setPlaying(false);
    stopReading();
    const a = new Audio(`/scenes/${battleId}/${doc.clip}`);
    readingRef.current = a;
    const done = () => {
      if (readingRef.current === a) stopReading();
    };
    a.onended = done;
    a.play().catch(done);
    setHearing(true);
  };

  // Load the scene, its audio manifest, and its period ground.
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const r = await fetch(`/api/battles/${encodeURIComponent(battleId)}/scene`);
        if (!r.ok) throw new Error(r.status === 404 ? 'This battle has no scene yet.' : `The scene did not load (${r.status}).`);
        const sc = (await r.json()) as Scene;
        // The server leaves an effect's start out when it is 0, so a missing start is 0.
        for (const c of sc.chapters) for (const e of c.effects ?? []) (e as { from?: number }).from ??= 0;
        keepCompanies(sc.chapters);
        const base = `/scenes/${battleId}`;
        const files = periodFiles(sc);
        const [m, ...ps] = await Promise.all([
          fetch(`${base}/audio.json`).then((x) => (x.ok ? x.json() : null)).catch(() => null),
          ...files.map((f) => fetch(`${base}/${f}`).then((x) => (x.ok ? x.json() : null)).catch(() => null)),
        ]);
        if (!live) return;
        const pick = walk ? sc.decisive ?? want : want;
        const i = pick ? sc.chapters.findIndex((c) => c.id === pick) : -1;
        const bundles: Record<string, PeriodBundle> = {};
        files.forEach((f, k) => {
          if (ps[k]) bundles[f] = ps[k] as PeriodBundle;
        });
        setChIdx(i >= 0 ? i : 0);
        chRef.current = sc.chapters[i >= 0 ? i : 0] ?? null;
        setManifest(m as Record<string, ClipInfo> | null);
        setPeriods(bundles);
        setScene(sc);
      } catch (e) {
        if (live) setError(e instanceof Error ? e.message : 'The scene did not load.');
      }
    })();
    return () => {
      live = false;
    };
  }, [battleId, want, walk]);

  // measureChrome takes the screen boxes labels keep clear of: every element of the frame marked
  // data-chrome that sits over the map. The home pill sits in the top bar, off the map.
  const measureChrome = useCallback(() => {
    const cv = cvEl.current, root = rootEl.current;
    if (!cv || !root) return;
    const c = cv.getBoundingClientRect();
    const boxes: Box[] = [];
    const add = (x0: number, y0: number, x1: number, y1: number) => {
      const b: Box = [x0 - c.left, y0 - c.top, x1 - c.left, y1 - c.top];
      if (b[2] > 0 && b[0] < c.width && b[3] > 0 && b[1] < c.height) boxes.push(b);
    };
    // The views were framed for a stage that ran to the screen's top on phone and tablet. The top
    // bar and the strip now take that height, so every view pulls back to fit what is left.
    const strip = root.querySelector('[data-strip]');
    loop.current.fit = strip ? stageFit(c.height, c.top - root.getBoundingClientRect().top, CAPTION_ROOM + (chRef.current?.sentences.some((s) => s.credit) ? CREDIT_ROOM : 0)) : 0;
    // Bands just past the top and bottom edges, so no label is cut there either.
    boxes.push([-1e4, -1e4, 1e4, 0], [-1e4, c.height, 1e4, c.height + 1e4]);
    root.querySelectorAll('[data-chrome]').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden') add(r.left, r.top, r.right, r.bottom);
    });
    loop.current.chrome = boxes;
    // The look ahead plans round the scale at its widest and the strip's whole row, so neither a
    // zoom nor a change of hour sets the names out again.
    const grown = root.querySelector('[data-scale]')?.getBoundingClientRect(), row = root.querySelector('[data-strip]')?.getBoundingClientRect();
    loop.current.planChrome = [...boxes.filter((b) => ![grown, row].some((r) => r && r.width > 0 && b[0] >= r.left - c.left - 1 && b[2] <= r.right - c.left + 1 && b[1] >= r.top - c.top - 1 && b[3] <= r.bottom - c.top + 1)),
      ...(grown && grown.width > 0 ? [[grown.left - c.left, grown.top - c.top, grown.left - c.left + SCALE_ROOM_PX, grown.bottom - c.top] as Box] : []),
      ...(row && row.width > 0 ? [[row.left - c.left, row.top - c.top, row.right - c.left, row.bottom - c.top] as Box] : [])];
  }, []);
  useLayoutEffect(measureChrome);

  // The rail's width, so chapters can be laid out as wide as they are long.
  useLayoutEffect(() => {
    const el = railEl.current, root = rootEl.current;
    if (!el || !root) return;
    const ro = new ResizeObserver(() => {
      setRailW(el.clientWidth);
      setMapH(mapEl.current?.clientHeight ?? 0);
      measureChrome();
    });
    ro.observe(el);
    ro.observe(root);
    return () => ro.disconnect();
  }, [scene, measureChrome]);

  // dressGround lays a ground's period layers and the terrain mesh on a map whose style has just
  // loaded.
  const dressGround = useCallback((map: maplibregl.Map, g: SceneGround) => {
    const bundle = g.period ? periods?.[g.period] : undefined;
    if (bundle && !off.has('period')) addPeriodLayers(map, bundle, `/scenes/${battleId}`, !!g.wide);
    applyTerrain(map, camMode(loop.current) === 'top' || off.has('terrain'), !off.has('floor'));
  }, [periods, off, battleId]);

  // Build the map once the scene is in, on the open chapter's ground. The overlay draws in the
  // map's render.
  useEffect(() => {
    if (!scene || !periods || !mapEl.current || !cvEl.current) return;
    const ch0 = chRef.current ?? scene.chapters[0];
    const g0 = groundOf(scene, ch0);
    const L = loop.current;
    L.ground = groundKey(g0, openingBearing(ch0));
    L.shown = ch0.id;
    const v0 = viewAt(ch0, L, mapEl.current.clientWidth);
    registerMender(maplibregl.addProtocol);
    registerGrass(maplibregl.addProtocol);
    const map = new maplibregl.Map({
      container: mapEl.current,
      center: v0.c,
      zoom: v0.z,
      pitch: v0.p,
      bearing: v0.b,
      maxPitch: 70,
      attributionControl: false,
      fadeDuration: 0,
      style: styleFor(battleId, g0, openingBearing(ch0)),
      pixelRatio: devicePixelRatio || 1,
    });
    mapRef.current = map;
    L.dark = -1;
    L.ahead = new GroundAhead();
    // The readout times the map's whole render each frame, the overlay inside it. MapLibre 5.24
    // renders through its own _render, called on the map, so wrapping it on the map times it.
    if (measuring) {
      const inner = map as unknown as { _render: (ts: number) => unknown };
      const render = inner._render.bind(map);
      inner._render = (ts) => {
        const a = performance.now(), r = render(ts);
        if (L.playing) fps.current.render.push(performance.now() - a);
        return r;
      };
    }
    // In development and under the gate, count map.project calls made while terrain is on. The
    // stage projects through its height grid there, so the count stays 0.
    if (import.meta.env.DEV || q.get('gate')) {
      const project = map.project.bind(map);
      map.project = (ll) => {
        if (map.getTerrain()) L.projections++;
        return project(ll);
      };
    }
    kitSwitch.off = off.has('kit');
    kitSwitch.same = off.has('kitsame');
    // A kit picture that arrives after a still frame draws that frame again.
    const offArt = onKitArt(() => map.triggerRepaint());
    const fast = makeProjector(map, off.has('exag') ? 1 / TERRAIN_EXAGGERATION : 1);
    const stop = fast.stop, look = new Rehearsal();
    lookRef.current = look;
    const project: Project = off.has('fastproj')
      ? (lon, lat) => {
          const p = map.project([lon, lat]);
          return [p.x, p.y];
        }
      : fast.project;
    projRef.current = project;
    const cv = cvEl.current, g = cv.getContext('2d')!;
    let W = 0, H = 0;
    const resize = () => {
      const r = cv.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
      W = r.width;
      H = r.height;
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(cv);
    evenGround(map);
    map.on('load', () => {
      dressGround(map, g0);
      map.once('idle', () => {
        L.ready = true;
        setLoading(false);
        if (walk) setPlaying(true);
        else if (q.get('autoplay') !== '0') setAskStart(true);
      });
    });
    map.on('render', () => {
      const ch = chRef.current;
      if (!L.ready || !ch) return;
      if (off.has('ov')) {
        g.clearRect(0, 0, W, H);
        return;
      }
      L.fs.labels.layout = !off.has('layout');
      L.fs.labels.owned = !off.has('owned');
      L.fs.keepCard = !off.has('card');
      const d0 = performance.now();
      const list: string[] | null = L.rec ? [] : null;
      const gg = list ? recorder(g, list) : g;
      // The card control leaves the title card at its usual height, whatever stands there.
      const views = off.has('cardmove') ? undefined : { key: `${camMode(L)}|${L.fit}`, at: (t: number) => viewAt(ch, { ...L, t }, map.getContainer().clientWidth) };
      if (views && L.follow && !L.swapping && !off.has('look')) {
        const boxes = L.planChrome.map((b) => b.map((v) => Math.round(v / 24)).join()).join(';');
        look.step([ch.id, W, H, views.key, !!map.getTerrain()].join('|'), boxes, { width: W, height: H, scene, chapter: ch, chrome: L.planChrome, card: cardRef.current ?? undefined, views }, fast.ahead);
        look.lead(L.fs.labels, L.t);
      } else L.fs.labels.guide = null;
      L.hot = drawFrame({ g: gg, width: W, height: H, project, scene, chapter: ch, t: L.t, chrome: L.chrome, bearing: map.getBearing(), card: cardRef.current ?? undefined, views, veiled: L.swapping }, L.fs);
      // The pure control: a puff that drifts with play time summed across frames, so a scrubbed
      // frame and a played one at the same time differ.
      if (off.has('pure')) {
        gg.fillStyle = 'rgba(244,241,232,0.6)';
        gg.beginPath();
        gg.arc((L.carry * 0.05) % W, H * 0.5, 14, 0, 7);
        gg.fill();
      }
      L.fs.labels.snap = false;
      if (list && L.rec) {
        L.rec(list);
        L.rec = null;
      }
      if (L.playing && measuring) fps.current.draw.push(performance.now() - d0);
    });
    const unfollow = () => {
      L.follow = false;
    };
    map.on('dragstart', unfollow);
    map.on('wheel', unfollow);
    const hit = (x: number, y: number) => L.hot.find((h) => x >= h.x0 && x <= h.x1 && y >= h.y0 && y <= h.y1);
    map.on('click', (e) => {
      const h = hit(e.point.x, e.point.y);
      if (!h) return;
      setPlaying(false);
      window.open(h.link, '_blank', 'noopener');
    });
    map.on('mousemove', (e) => setPointer(!!hit(e.point.x, e.point.y)));
    return () => {
      offArt();
      ro.disconnect();
      stop();
      map.remove();
      mapRef.current = null;
      L.ready = false;
      L.swapping = false;
    };
  }, [scene, periods, off, q, setPlaying, measuring, walk, battleId, dressGround]);

  // Every change of chapter, picked or played into, holds the veil over the map, and scene time
  // with it, until the new view's tiles are in, then the veil lifts over SWAP_FADE_MS. The camera
  // cuts to the new view under the veil, so the map's next render asks for its tiles. A chapter
  // on other ground changes the map's style behind its title card, never by an animated move.
  // Light changes only under a title card, and so does ground. The veil lifts after SWAP_HOLD_MS
  // whatever is still loading.
  useEffect(() => {
    const map = mapRef.current, L = loop.current;
    if (!scene || !chapter || !map || !L.ready) return;
    if (chapter.id === L.shown) return;
    L.shown = chapter.id;
    const g = groundOf(scene, chapter), turn = openingBearing(chapter), key = groundKey(g, turn);
    L.swapping = true;
    const token = ++L.swaps;
    const lift = () => {
      if (token !== L.swaps) return;
      window.clearTimeout(L.hold);
      L.hold = 0;
      L.swapping = false;
      setVeil(false);
    };
    setVeil(true);
    window.clearTimeout(L.hold);
    L.hold = window.setTimeout(lift, SWAP_HOLD_MS);
    const v = viewAt(chapter, L, map.getContainer().clientWidth);
    L.ahead.drop(map);
    map.jumpTo({ center: v.c, zoom: v.z, pitch: v.p, bearing: v.b });
    if (key === L.ground) {
      map.once('idle', lift);
      return;
    }
    L.ground = key;
    map.once('style.load', () => {
      if (token !== L.swaps) return;
      dressGround(map, g);
      map.once('idle', lift);
    });
    // A tilted map keeps its terrain mesh through setStyle and can draw it before the new style
    // has a projection, which throws. The veil is up, so the mesh goes until dressGround lays it
    // again.
    if (map.getTerrain()) map.setTerrain(null);
    map.setStyle(styleFor(battleId, g, turn), { diff: false });
  }, [scene, chapter, battleId, dressGround]);

  // Each chapter gets its own narration, and opens at its start with fresh labels.
  useEffect(() => {
    if (!chapter) return;
    let live = true;
    Narration.load(chapter.sentences, `/scenes/${battleId}`, manifest).then((n) => {
      if (!live) {
        n.stop();
        return;
      }
      const was = narrRef.current;
      if (was?.isUnlocked || walk) n.unlock();
      n.soundOn = was ? was.soundOn : true;
      was?.stop();
      narrRef.current = n;
      setSilent(n.silent);
    });
    return () => {
      live = false;
    };
  }, [chapter, battleId, manifest, walk]);

  // The end card counts down a second at a time, then the next chapter plays.
  useEffect(() => {
    if (nextIn === null) return;
    const id = setTimeout(() => {
      if (nextIn > 1) {
        setNextIn(nextIn - 1);
        return;
      }
      setNextIn(null);
      goNextRef.current();
    }, 1000);
    return () => clearTimeout(id);
  }, [nextIn]);

  // A walk moves on a moment after its chapter ends.
  useEffect(() => {
    if (!walk || !ended || !onEnded) return;
    const id = setTimeout(onEnded, WALK_OUTRO_MS);
    return () => clearTimeout(id);
  }, [walk, ended, onEnded]);

  useEffect(() => () => narrRef.current?.stop(), []);
  useEffect(() => {
    const L = loop.current;
    return () => window.clearTimeout(L.hold);
  }, []);

  // The frame loop: advance time, stop at each hold, follow the camera, keep the voice in step,
  // and move the rail's playhead and the scale bar.
  useEffect(() => {
    if (!scene) return;
    let raf = 0;
    const L = loop.current;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const ch = chRef.current, map = mapRef.current;
      if (!ch || !map) return;
      const dt = L.last ? now - L.last : 0;
      L.last = now;
      const moving = L.ready && L.playing && now >= L.holdUntil && !L.swapping;
      if (moving && measuring) {
        if (dt >= 1000 && L.t >= (ch.sentences[0]?.at ?? 0)) fps.current.slow++;
        if (dt > 0 && dt < 1000) (tiltWeight(ch, L.t, camMode(L)) > 0.01 ? fps.current.tilt : fps.current.top).push(dt);
      }
      // The flat fallback watches the first playing frames of the visit, then stops.
      if (moving && !L.flat && L.firstFrames.length < FLAT_FRAMES && dt > 0) {
        L.firstFrames.push(dt);
        if (L.firstFrames.length === FLAT_FRAMES && pct(L.firstFrames, 0.5) > (off.has('fallback') ? 10000 : FLAT_MS)) {
          L.flat = true;
          if (L.mode === 'story') applyTerrain(map, true);
        }
      }
      if (moving) {
        const before = L.t;
        L.carry += dt;
        L.t = Math.min(ch.endMs, L.t + dt * L.rate);
        for (const h of ch.holds ?? []) {
          if (before < h.t && L.t >= h.t) {
            L.t = h.t + 1;
            L.holdUntil = now + h.ms;
          }
        }
        if (L.t >= ch.endMs) {
          setPlaying(false);
          setEnded(true);
          // A chapter that plays to its end, not one scrubbed to, counts down to the next.
          if (!walk && q.get('autoplay') !== '0' && chIdxRef.current + 1 < scene.chapters.length) setNextIn(NEXT_IN_S);
          if (measuring && !fpsText) setFpsText(fpsReport(fps.current, map, L.flat));
        }
      }
      if (L.follow) {
        const v = viewAt(ch, L, map.getContainer().clientWidth);
        map.jumpTo({ center: v.c, zoom: v.z, pitch: v.p, bearing: v.b });
        seatCamera(map);
      }
      L.groundStep = redrawGround(map, L.groundStep);
      if (L.ready && !L.swapping && !off.has('ahead')) {
        const el = map.getContainer(), w = el.clientWidth;
        L.ahead.step(map, [ch.id, camMode(L), L.fit, w, el.clientHeight, !!map.getTerrain(), L.ground].join('|'), L.follow ? { at: (t) => viewAt(ch, { ...L, t }, w), t: L.t, end: ch.endMs } : null, ch.ground?.scale === 'continent');
      }
      if (L.ready) map.triggerRepaint();
      const n = narrRef.current;
      if (n) L.t = n.sync(ch.sentences, L.t, moving ? dt * L.rate : 0, L.playing && !L.swapping, L.rate, ch.endMs);
      if (reachStop(L)) setPlaying(false);
      const R = railRef.current;
      if (R && headEl.current && fillEl.current) {
        const x = railX(R, chIdxRef.current, L.t), seg = R.segs.find((s) => s.i === chIdxRef.current);
        headEl.current.style.transform = `translateX(${x}px)`;
        fillEl.current.style.left = `${seg ? seg.x0 : 0}px`;
        fillEl.current.style.width = `${Math.max(0, x - (seg ? seg.x0 : 0))}px`;
      }
      const sec = String(Math.round(L.t / 1000));
      if (railEl.current && railEl.current.getAttribute('aria-valuenow') !== sec) railEl.current.setAttribute('aria-valuenow', sec);
      const shown = `${clock(L.t)} / ${clock(ch.endMs)}`;
      if (timeEl.current && timeEl.current.textContent !== shown) timeEl.current.textContent = shown;
      setNamed(everyoneRef.current.filter((n) => L.t >= n.t).length);
      setSpoken(spokenAt(ch, L.t).join('|'));
      setChip(chipText(ch, L.t));
      // The night look: the ground dims by the chip's hour, read at the chapter's place, or by a
      // partly covered sun, whichever is darker.
      const fade = off.has('nightease') ? 0 : NIGHT_FADE_MS;
      const dark = off.has('night') ? 0 : Math.max(darkAt(ch, L.t, (ch.frame ?? scene.frame)[0], fade), shadeAt(ch, L.t, fade));
      if (dark !== L.dark) {
        L.dark = dark;
        dimGround(map, cvEl.current, dark, off.has('nightfloor'), !!groundOf(scene, ch).warmSun);
      }
      setFarOn(!!ch.far && L.t >= ch.far.from && L.t < ch.far.until);
      setRouteWords(routeNote(ch.routes, L.t));
      setDocOn(docShown(ch.document, L.t));
      const z = map.getZoom();
      if (Math.abs(z - L.zoom) > 0.002 && scaleBarEl.current && scaleTextEl.current) {
        L.zoom = z;
        const [px, text] = scaleFor(z, map.getCenter().lat, 96);
        scaleBarEl.current.style.width = `${px}px`;
        scaleTextEl.current.textContent = text;
        measureChrome();
      }
      // The compass's needle points north on the screen as the camera turns.
      const b = map.getBearing();
      if (!(Math.abs(b - L.bearing) <= 0.05) && compassEl.current) {
        L.bearing = b;
        compassEl.current.style.transform = `rotate(${-b}deg)`;
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [scene, setPlaying, fpsText, measureChrome, measuring, off, walk, q]);

  const unlock = () => {
    const n = narrRef.current;
    if (n && !n.isUnlocked) {
      n.unlock();
      setSoundOn(n.soundOn);
    }
  };

  const jump = (t: number) => {
    const L = loop.current;
    seek(L, t);
    L.fs.labels.snap = true;
    const ch = chRef.current;
    setEnded(!!ch && t >= ch.endMs);
    setNextIn(null);
  };

  const pickChapter = (i: number) => {
    if (!scene) return;
    setPlaying(false);
    // Another chapter veils the map at once, before the camera or the style changes under it. The
    // change of chapter's effect holds the veil until the new view's tiles are in.
    if (scene.chapters[i] && loop.current.ready && i !== chIdxRef.current) {
      loop.current.swapping = true;
      setVeil(true);
    }
    setChIdx(i);
    chRef.current = scene.chapters[i] ?? null;
    chIdxRef.current = i;
    loop.current.fs = newFrameState();
    jump(0);
  };

  // goNextRef is how the end card's countdown starts the next chapter.
  useEffect(() => {
    goNextRef.current = () => {
      pickChapter(chIdxRef.current + 1);
      setPlaying(true);
    };
  });

  const pickMode = (m: CamMode) => {
    const L = loop.current;
    L.mode = m;
    L.follow = true;
    setModeState(m);
    if (mapRef.current && L.ready) applyTerrain(mapRef.current, camMode(L) === 'top' || off.has('terrain'), !off.has('floor'));
  };

  const togglePlay = () => {
    const ch = chRef.current;
    if (ch && loop.current.t >= ch.endMs) jump(0);
    setPlaying(!loop.current.playing);
  };

  const toggleSound = () => {
    const n = narrRef.current;
    if (!n) return;
    if (!n.isUnlocked) n.unlock();
    else n.soundOn = !n.soundOn;
    setSoundOn(n.soundOn);
  };

  // railScrub sets the chapter and scene time from a place on the rail.
  const railScrub = (clientX: number) => {
    const el = railEl.current, R = railRef.current;
    if (!el || !R) return;
    const p = railPlace(R, clientX - el.getBoundingClientRect().left);
    setPlaying(false);
    if (p.i !== chIdxRef.current) pickChapter(p.i);
    jump(p.t);
  };

  // The screen gate's handle, only with ?gate=1.
  const gate = useRef({ jump, pickMode, setPlaying, pickChapter });
  useEffect(() => {
    gate.current = { jump, pickMode, setPlaying, pickChapter };
  });
  useEffect(() => {
    if (!q.get('gate')) return;
    const w = window as unknown as { __scene?: unknown };
    const L = loop.current;
    w.__scene = {
      map: () => mapRef.current,
      project: (lon: number, lat: number) => projRef.current?.(lon, lat),
      jump: (t: number) => gate.current.jump(t),
      mode: (m: CamMode) => gate.current.pickMode(m),
      play: (v: boolean) => gate.current.setPlaying(v),
      t: () => L.t,
      labels: () => L.fs.labels.drawn,
      look: () => lookRef.current?.cost,
      visible: () => L.fs.labels.visible,
      marks: () => L.fs.labels.marks,
      bodies: () => L.fs.labels.bodies,
      card: () => L.fs.card,
      draws: () => fps.current.draw,
      ready: () => L.ready,
      chapter: () => chRef.current?.id ?? null,
      playing: () => L.playing,
      sentence: () => {
        const ch = chRef.current;
        if (!ch) return -1;
        let k = -1;
        ch.sentences.forEach((s, i) => { if (L.t >= s.at) k = i; });
        return k;
      },
      playTo: (t: number) => {
        L.stopAt = t;
        gate.current.setPlaying(true);
      },
      drawList: () => new Promise<string[]>((res) => { L.rec = res; }),
      caption: () => L.fs.captionBox,
      chrome: () => L.chrome,
      flat: () => L.flat,
      swapping: () => L.swapping,
      ground: () => L.ground,
      pickChapter: (i: number) => gate.current.pickChapter(i),
      projections: () => L.projections,
      terrain: () => !!mapRef.current?.getTerrain(),
      pitch: () => mapRef.current?.getPitch() ?? -1,
      readout: () => fps.current,
      kit: () => kitDrawn.map((k) => ({ ...k, box: [...k.box] })),
      kitArt: () => loadKitArt(),
      dark: () => L.dark,
    };
    return () => {
      delete w.__scene;
    };
  }, [q]);

  const ghost = 'grid h-11 min-w-11 shrink-0 place-items-center rounded-full px-2 outline-none transition-colors hover:bg-white/[0.08] hover:text-[#efe4c8] focus-visible:ring-2 focus-visible:ring-[#f0d36a]/70';

  if (error) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-[#0a0e1a] text-[#efe4c8]">
        <p>{error}</p>
        <button type="button" className="h-10 rounded-full border border-[#39404d] bg-[#161a22] px-4 text-sm" onClick={onClose}>Back</button>
      </div>
    );
  }

  const next = scene && chIdx + 1 < scene.chapters.length ? scene.chapters[chIdx + 1] : null;
  // docLinks offers the document whole: a link to the copy the rows cite, and its reading.
  const docLinks = doc && (docUrl || hearable) && (
    <div data-ui data-chrome="" data-doc className="pointer-events-auto flex flex-wrap items-center justify-center gap-2">
      {docUrl && (
        <a
          href={docUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex h-9 items-center rounded-full border border-[#39404d] bg-[#0a0c10]/85 px-3 text-[12px] font-semibold text-[#efe4c8]"
        >
          {doc.read} &#8599;
        </a>
      )}
      {hearable && (
        <button
          type="button"
          aria-pressed={hearing}
          className={`flex h-9 items-center rounded-full border px-3 text-[12px] font-semibold ${hearing ? 'border-[#efe4c8] bg-[#efe4c8] text-[#0b0e14]' : 'border-[#39404d] bg-[#0a0c10]/85 text-[#efe4c8]'}`}
          onClick={hearing ? stopReading : startReading}
        >
          {hearing ? 'Stop the reading' : doc.hear}
        </button>
      )}
    </div>
  );
  const docUp = docOn && !ended && !!docLinks;
  const forceRow = off.has('rows');
  const phoneBar = `calc(${SCENE_BAR_PHONE}px + env(safe-area-inset-bottom))`;
  const railFont = `600 11px ${SANS}`, dayFont = `600 10px ${SANS}`;

  const title = chapter && (
    <div data-ui data-chrome={wide ? undefined : ''} className={wide ? 'flex min-w-0 items-baseline gap-3' : 'flex min-w-0 flex-col rounded-2xl border border-[#39404d] bg-[#0a0c10]/80 px-3 py-1'}>
      <h2 className={wide ? 'shrink-0 text-base font-semibold text-white' : 'text-[13px] font-semibold leading-tight text-white'}>{chapter.title}</h2>
      <span data-chip className={wide ? 'inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-full border border-[#39404d] bg-[#161a22] px-2 text-[11px] font-semibold text-[#efe4c8]' : 'truncate text-[11px] leading-tight text-[#efe4c8]/75'}>
        {chip || chapter.day}
      </span>
      {wide && <span data-span className="truncate text-xs text-[#efe4c8]/55">{scene?.span ? (name ? `${name} · ${scene.span}` : scene.span) : chapter.kicker}</span>}
    </div>
  );

  const creditText = scene ? `${groundOf(scene, chapter).credit}${chapter?.note ? ` ${chapter.note}` : ''}${silent ? ' Some narration is muted because its text changed.' : ''}` : '';

  const panelBody = chapter && (
    <>
      <div className="text-[10px] uppercase tracking-[0.18em] text-[#efe4c8]/50">{chapter.day}</div>
      <h3 className="mb-1 mt-1 text-lg font-semibold text-white">{chapter.title}</h3>
      <p className="mb-5 text-[14px] text-[#efe4c8]/65">{chapter.kicker}</p>
      <div className="mb-2 text-[10px] uppercase tracking-[0.18em] text-[#efe4c8]/50">People named so far</div>
      <PeopleList people={people} spoken={spoken} onOpen={() => setPlaying(false)} follow={!off.has('follow')} />
    </>
  );

  return (
    <div
      ref={rootEl}
      className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-[#0a0e1a] text-[#efe4c8]"
      data-scene-stage
      data-ready={!loading}
      onPointerDownCapture={unlock}
    >
      {wide && (
        <header
          data-top-bar
          className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-[#1f2430] bg-[#0b0e14]"
          style={{ paddingLeft: OVERLAY_HOME_CLEARANCE, paddingRight: OVERLAY_RIGHT_INSET }}
        >
          {title}
          <CloseButton onClick={onClose} label="Exit the scene" tone="elevated" />
        </header>
      )}
      {!wide && (
        <header
          data-top-bar
          className="flex shrink-0 items-center justify-end gap-2 bg-[#0b0e14]"
          style={{ height: OVERLAY_BAND, paddingLeft: OVERLAY_HOME_CLEARANCE, paddingRight: 12 }}
        >
          {scene && (
            <button
              type="button"
              data-ui
              data-chrome=""
              aria-expanded={panelOpen}
              onClick={() => setPanelOpen((v) => !v)}
              className={`h-11 shrink-0 whitespace-nowrap rounded-full border px-3 text-sm ${panelOpen ? 'border-[#efe4c8] bg-[#efe4c8] text-[#0b0e14]' : 'border-[#39404d] bg-[#0a0c10]/80 text-[#efe4c8]'}`}
            >
              People {people.length}
            </button>
          )}
          <div data-ui data-chrome="" className="shrink-0">
            <CloseButton onClick={onClose} label="Exit the scene" tone="elevated" large />
          </div>
        </header>
      )}
      {!wide && scene && (
        // The strip: the chapter pill on the left, never cut, and the sources line after it, which
        // gives way to the pill and ends in an ellipsis. It sits above the stage, not over it.
        <div data-strip className="relative z-40 flex shrink-0 items-center gap-3 border-b border-[#1f2430] bg-[#0b0e14] px-3 pb-2" style={{ textShadow: '0 1px 2px rgba(0,0,0,0.85)' }}>
          <div className="max-w-full shrink-0">{title}</div>
          <CreditLine text={creditText} onLayout={measureChrome} place="strip" />
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        <div data-scene-map className="relative min-w-0 flex-1">
          {/* Inline position: MapLibre's own sheet sets its container to relative, which beats a class. */}
          <div ref={mapEl} style={{ position: 'absolute', inset: 0, cursor: pointer ? 'pointer' : undefined }} />
          <div className="pointer-events-none absolute inset-0" style={{ background: WARM_WASH, mixBlendMode: 'soft-light' }} />
          {/* The veil covers a change of ground. The title card draws over it, on the canvas. */}
          <div
            data-ground-veil={veil ? 'on' : 'off'}
            className="pointer-events-none absolute inset-0 bg-[#0a0e1a]"
            style={{ opacity: veil ? 1 : 0, transition: `opacity ${veil ? 0 : SWAP_FADE_MS}ms ease-out` }}
          />
          {/* The studies draw their text with the browser's own smoothing; the app's antialiased thins it. */}
          <canvas ref={cvEl} className="pointer-events-none absolute inset-0 h-full w-full subpixel-antialiased" />
          {scene && (
            <div className="pointer-events-none absolute inset-x-3 top-2.5 z-30 flex flex-col gap-2">
              <div className="relative">
                {/* The scale bar and compass hold the stage's top left. */}
                <div data-scale-row className={`flex items-start justify-between gap-4 ${!wide && panelOpen ? 'invisible' : ''}`} style={{ textShadow: '0 1px 2px rgba(0,0,0,0.85)' }}>
                  <div data-ui data-chrome="" data-scale className="flex shrink-0 flex-col items-start gap-0.5 pt-0.5" aria-label="Scale">
                    {/* On a phone the document's buttons lie over the scale, so it goes while they are up. */}
                    <span ref={scaleTextEl} className={`text-[10px] font-semibold text-[#efe4c8]/85 sm:text-[11px] ${docUp && !wide ? 'invisible' : ''}`} />
                    <div ref={scaleBarEl} data-scale-bar className={`${docUp && !wide ? 'invisible' : ''} h-[5px] border-x-2 border-b-2 border-[#efe4c8]/85 shadow-[0_1px_2px_rgba(0,0,0,0.6)]`} style={{ width: 0 }} />
                    {/* The compass: a needle and its N, turned with the camera so the N marks north. */}
                    <svg width="32" height="32" viewBox="-16 -16 32 32" className="mt-1 opacity-85 drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]" role="img" aria-label="Compass">
                      <circle r="15" fill="rgba(10,14,26,0.45)" stroke="rgba(239,228,200,0.35)" strokeWidth="1" />
                      <g ref={compassEl} style={{ transformOrigin: '0 0' }}>
                        <path d="M0 -7 L2.6 0 L-2.6 0 Z" fill="#efe4c8" />
                        <path d="M0 7 L2.6 0 L-2.6 0 Z" fill="rgba(239,228,200,0.35)" />
                        <text x="0" y="-8.6" textAnchor="middle" fontSize="6.5" fontWeight="700" fill="#efe4c8">N</text>
                      </g>
                    </svg>
                  </div>
                </div>
                {chapter && (routeWords || (chapter.far && farOn) || docUp) && (
                  <div className={`absolute right-0 top-0 flex flex-col items-end gap-2 ${!wide && panelOpen ? 'invisible' : ''}`}>
                    {routeWords && (
                      <div data-ui data-chrome="" data-route-note className="rounded-full border border-[#39404d] bg-[#0a0c10]/80 px-2.5 py-1 text-[11px] font-semibold text-[#efe4c8]/85">
                        {routeWords}
                      </div>
                    )}
                    {chapter.far && farOn && <FarCard key={chapter.id} far={chapter.far} here={chapter.frame ?? scene.frame} compact={!wide} />}
                    {docUp && docLinks}
                  </div>
                )}
                {!wide && panelOpen && (
                  <div
                    data-ui
                    data-chrome=""
                    data-people-panel
                    className="pointer-events-auto absolute inset-x-0 top-0 overflow-y-auto rounded-xl border border-[#2a303c] bg-[#0c101c]/95 p-4"
                    style={{ maxHeight: Math.max(120, mapH - 20 - CAPTION_ROOM) }}
                  >
                    {panelBody}
                  </div>
                )}
              </div>
            </div>
          )}
          {ended && !walk && !loading && !askStart && chapter && (
            <div data-ui data-chrome="" data-end-card className="absolute bottom-4 left-1/2 z-30 flex w-[min(92%,420px)] -translate-x-1/2 flex-col items-center gap-2 rounded-2xl border border-[#2a303c] bg-[#0a0c10]/90 px-4 py-3 text-center">
              <div className="text-[13px] text-[#efe4c8]/80">{chapter.title} ends here.</div>
              {next && nextIn !== null && (
                <div className="text-[13px] text-[#efe4c8]/80">The next chapter plays in {nextIn}.</div>
              )}
              {next ? (
                <button
                  type="button"
                  className="min-h-11 w-full rounded-full bg-[#f0d36a] px-3 py-2 text-[14px] font-semibold text-[#1a1408]"
                  onClick={() => {
                    pickChapter(chIdx + 1);
                    setPlaying(true);
                  }}
                >
                  {(() => {
                    const { lead, tail } = nextLabel(next.title, next.day);
                    return <>{lead}<span data-next-tail className="whitespace-nowrap">{tail}</span></>;
                  })()}
                </button>
              ) : (
                <div className="flex w-full flex-col gap-2 sm:flex-row">
                  <button type="button" className="min-h-11 flex-1 rounded-full bg-[#f0d36a] px-3 py-2 text-[14px] font-semibold text-[#1a1408]" onClick={onClose}>
                    Back to the battle
                  </button>
                  {nextBattle && onNextBattle && (
                    <button
                      type="button"
                      data-next-in-war
                      className="min-h-11 flex-1 rounded-full border border-[#f0d36a]/70 bg-[#161a22] px-3 py-1.5 text-[#efe4c8]"
                      onClick={() => onNextBattle(nextBattle.battle.id)}
                    >
                      <span className="block text-[11px] text-[#efe4c8]/75">{nextBattle.lead}</span>
                      <span className="block text-[13px] font-semibold">{nextBattle.battle.name}</span>
                    </button>
                  )}
                </div>
              )}
              {docLinks}
              {nextIn !== null && (
                <button
                  type="button"
                  className="h-10 rounded-full border border-[#39404d] bg-[#161a22] px-4 text-sm"
                  onClick={() => setNextIn(null)}
                >
                  Stay here
                </button>
              )}
              <button
                type="button"
                className="h-10 rounded-full border border-[#39404d] bg-[#161a22] px-4 text-sm"
                onClick={() => {
                  jump(0);
                  setPlaying(true);
                }}
              >
                Watch again
              </button>
            </div>
          )}
          {askStart && !loading && (
            <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#06080c]/45">
              <button
                type="button"
                className="cursor-pointer rounded-full bg-[#f0d36a] px-7 py-4 text-xl font-semibold text-[#1a1408] shadow-[0_8px_30px_rgba(0,0,0,0.5)]"
                onClick={() => {
                  setAskStart(false);
                  unlock();
                  setPlaying(true);
                }}
              >
                &#9654;&nbsp; Play with sound
              </button>
            </div>
          )}
          {loading && (
            <div className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-3.5 bg-[#0a0e1a] text-[15px]">
              <div>{scene ? `Loading the ground for ${chapter?.title ?? 'the battle'}` : 'Loading the scene'}</div>
              <div className="relative h-[3px] w-[180px] overflow-hidden rounded-sm bg-[#efe4c8]/15">
                <div className="absolute inset-y-0 w-2/5 rounded-sm bg-[#efe4c8]" style={{ animation: 'loading-sliver 1.1s ease-in-out infinite' }} />
              </div>
            </div>
          )}
          {fpsText && (
            <div className="absolute left-1/2 top-[28%] z-20 max-w-[96vw] -translate-x-1/2 -translate-y-1/2 whitespace-pre rounded-xl bg-[#0a0c10]/90 px-5 py-4 text-[min(18px,3.6vw)] font-semibold leading-normal">
              {fpsText}
            </div>
          )}
        </div>
        {wide && (
          <aside data-people-panel className="w-[320px] shrink-0 overflow-y-auto border-l border-[#1f2430] bg-[#0c101c] p-5">
            {scene && (
              <div data-panel-sources className="mb-4 border-b border-[#1f2430] pb-3">
                <CreditLine text={creditText} onLayout={measureChrome} place="panel" />
              </div>
            )}
            {panelBody}
          </aside>
        )}
      </div>
      <div
        data-scene-bar
        className={`shrink-0 bg-[#0a0e1a] px-2 pb-[calc(8px+env(safe-area-inset-bottom))] pt-2 sm:flex sm:h-16 sm:min-h-0 sm:items-center sm:px-3 sm:py-1.5 ${forceRow ? '' : 'min-h-[var(--bar)]'}`}
        style={{ '--bar': phoneBar } as CSSProperties}
      >
        {/* One raised panel: the buttons, the rail, and the camera, in a row on a wide screen and
            with the rail above the rest on a phone. */}
        <div
          data-controls-panel
          className={`grid w-full items-center gap-x-1 gap-y-0.5 rounded-[24px] border border-white/[0.07] bg-[linear-gradient(180deg,rgba(31,36,47,0.97),rgba(17,20,28,0.97))] p-1 shadow-[0_8px_28px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.06)] sm:p-[3px] ${forceRow ? "grid-cols-[auto_minmax(0,1fr)_auto] [grid-template-areas:'btns_rail_cams']" : "grid-cols-[auto_minmax(0,1fr)] [grid-template-areas:'rail_rail'_'btns_cams'] sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:[grid-template-areas:'btns_rail_cams']"}`}
        >
          <div data-controls className="flex items-center gap-0.5 [grid-area:btns]">
            <button
              type="button"
              data-ui
              aria-label={playing ? 'Pause' : 'Play'}
              title={playing ? 'Pause' : 'Play'}
              className="group/play grid h-11 w-11 shrink-0 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-[#f0d36a]/70"
              onClick={togglePlay}
            >
              <span className="grid h-10 w-10 place-items-center rounded-full bg-[#efe4c8] text-[#0b0e14] shadow-[0_2px_10px_rgba(0,0,0,0.45)] transition-transform group-hover/play:scale-105 group-active/play:scale-95">
                {playing ? <PauseGlyph /> : <span className="ml-0.5 grid"><PlayGlyph /></span>}
              </span>
            </button>
            <button
              type="button"
              data-ui
              aria-label={rate === 1 ? 'Speed, normal' : 'Speed, half'}
              title="Speed"
              className={`${ghost} text-[13px] font-semibold tabular-nums ${rate === 1 ? 'text-[#efe4c8]/80' : 'text-[#f0d36a]'}`}
              onClick={() => {
                const r = rate === 1 ? 0.5 : 1;
                loop.current.rate = r;
                setRateState(r);
              }}
            >
              {rate === 1 ? '1×' : '½×'}
            </button>
            <button
              type="button"
              data-ui
              aria-label="Sound"
              aria-pressed={soundOn}
              title={soundOn ? 'Sound on' : 'Sound off'}
              className={`${ghost} ${soundOn ? 'text-[#efe4c8]/85' : 'text-[#efe4c8]/50'}`}
              onClick={toggleSound}
            >
              <SpeakerGlyph on={soundOn} />
            </button>
            <span ref={timeEl} aria-hidden="true" className="hidden whitespace-nowrap px-1.5 text-[12px] tabular-nums text-[#efe4c8]/60 sm:inline" style={{ fontFamily: SANS }} />
          </div>
          <div
            ref={railEl}
            role="slider"
            tabIndex={0}
            aria-label="Chapters and time"
            aria-valuemin={0}
            aria-valuemax={Math.round((chapter?.endMs ?? 0) / 1000)}
            aria-valuenow={0}
            aria-valuetext={chapter ? `${chip || chapter.day}, ${chapter.title}` : undefined}
            data-rail
            className={`group relative min-w-0 cursor-pointer touch-none select-none rounded-lg outline-none [grid-area:rail] focus-visible:ring-2 focus-visible:ring-[#f0d36a]/60 focus-visible:ring-offset-2 focus-visible:ring-offset-[#181c25] sm:mx-2 ${forceRow ? 'mx-2' : 'mx-3'}`}
            style={{ height: SCENE_ROW, minHeight: SCENE_ROW, maxHeight: SCENE_ROW }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              railScrub(e.clientX);
            }}
            onPointerMove={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) railScrub(e.clientX);
            }}
            onKeyDown={(e) => {
              const ch = chRef.current;
              if (!ch) return;
              const t = loop.current.t;
              const to = e.key === 'ArrowLeft' ? t - 2000 : e.key === 'ArrowRight' ? t + 2000 : e.key === 'Home' ? 0 : e.key === 'End' ? ch.endMs : null;
              if (to === null) return;
              e.preventDefault();
              setPlaying(false);
              jump(Math.max(0, Math.min(ch.endMs, to)));
            }}
          >
            {rail && scene && (() => {
              const labels = railLabels(
                rail.days,
                rail.segs,
                (act) => textWidth(act.toUpperCase(), dayFont) * 1.15,
                (i) => textWidth(scene.chapters[i].title, railFont) + 4,
                (i, room) => shownWidth(scene.chapters[i].title, room, (text) => textWidth(text, railFont)),
                chIdx,
                rail.width,
              );
              return (
                <>
                  {rail.segs.map((s) => (
                    <div key={s.id} data-rail-seg={s.id} className="pointer-events-none absolute inset-y-0" style={{ left: s.x0, width: s.x1 - s.x0 }}>
                      <div className={`absolute inset-x-0 top-[27px] h-1 rounded-full transition-[height,top] group-hover:top-[26px] group-hover:h-1.5 ${s.i === chIdx ? 'bg-white/25' : 'bg-white/[0.13]'}`} />
                    </div>
                  ))}
                  {labels.acts.map((a) => (
                    <span key={`act-${a.text}`} data-ui data-rail-act={a.text} className="pointer-events-none absolute top-[5px] whitespace-nowrap text-[10px] font-semibold uppercase leading-[14px] tracking-[0.1em] text-[#efe4c8]/45" style={{ left: a.x, fontFamily: SANS }}>
                      {a.text}
                    </span>
                  ))}
                  {labels.titles.map((l) => (
                    <span key={`title-${l.i}`} data-ui className={`pointer-events-none absolute top-[5px] whitespace-nowrap text-[11px] font-semibold leading-[14px] ${l.i === chIdx ? 'text-[#efe4c8]' : 'text-[#efe4c8]/55'}`} style={{ left: l.x, fontFamily: SANS, ...(l.w === undefined ? {} : { maxWidth: l.w, overflow: 'hidden', textOverflow: 'ellipsis' }) }}>
                      {scene.chapters[l.i].title}
                    </span>
                  ))}
                </>
              );
            })()}
            <div ref={fillEl} className="pointer-events-none absolute top-[27px] h-1 rounded-full bg-[#f0d36a] transition-[height,top] group-hover:top-[26px] group-hover:h-1.5" />
            <div ref={headEl} className="pointer-events-none absolute left-[-7px] top-[22px]">
              <div className="h-3.5 w-3.5 rounded-full bg-[#f7e9b0] shadow-[0_0_0_4px_rgba(240,211,106,0.22),0_1px_4px_rgba(0,0,0,0.7)] transition-transform group-hover:scale-125 group-focus-visible:scale-125" />
            </div>
          </div>
          <div role="group" aria-label="Camera" data-camera className="flex h-11 min-w-0 rounded-full bg-black/30 ring-1 ring-inset ring-white/[0.06] [grid-area:cams]">
            {MODES.map((m) => {
              const sel = mode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  data-ui
                  aria-pressed={sel}
                  aria-label={m.label}
                  onClick={() => pickMode(m.id)}
                  className="group/seg relative h-11 min-w-11 flex-auto whitespace-nowrap rounded-full px-2.5 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#f0d36a]/70 sm:flex-none sm:px-3 lg:px-3.5"
                >
                  <span className={`absolute inset-[3px] rounded-full transition-colors ${sel ? 'bg-[#efe4c8] shadow-[0_1px_6px_rgba(0,0,0,0.35)]' : 'group-hover/seg:bg-white/[0.07]'}`} />
                  <span className={`relative ${sel ? 'font-semibold text-[#0b0e14]' : 'font-medium text-[#efe4c8]/70 group-hover/seg:text-[#efe4c8]'}`}>
                    <span className="lg:hidden">{m.short}</span>
                    <span className="hidden lg:inline">{m.label}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
