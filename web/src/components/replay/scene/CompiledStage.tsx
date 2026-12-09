// The stage a compiled replay plays on: the same lit ground and overlay as a curated scene, laid
// inside the replay's own frame, which keeps the header, the captions, the browser voice, the
// phase clock, the transport, and the Globe switch. Scene time comes from the phase clock. The
// ground is fitted from the frame's own terrain tiles once they load, and the auto camera is
// built for the stage's size, clear of the stage's own controls. A grid replay says "Schematic positions" and never tilts.
// URL switches: ?region=marks draws movements as wakes and intent lines in place of ribbons,
// ?gate=1 hands the checks a handle on window.__scene. Five ?off= values exist only as the
// checks' failing controls: schematic lets a grid replay tilt, relief sets the tilt's relief
// floor to 0, layout turns off the ranked label layout, ranks gives every unit name one rank, and
// leads gives no key name a leader line.

import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';

import 'maplibre-gl/dist/maplibre-gl.css';

import { clearPadding, stagePadding } from '../stage';
import type { StagePadding, StageRect } from '../stage';
import { autoCamera, withCamera } from './compile';
import type { AutoFrame, CompiledScene } from './compile';
import { drawCompiled, newCompiledFrameState, phaseAt } from './draw-compiled';
import type { CompiledFrameState, RegionStyle } from './draw-compiled';
import { camAt, frameOf, pieceAt, tiltWeight } from './engine';
import type { CamMode } from './engine';
import { applyTerrain, compiledStyle, fitGround, heightStats, readHeights, placeWater, reliefExpr, TERRAIN_EXAGGERATION, WARM_WASH } from './ground';
import type { FittedGround, GeoBox, HeightField } from './ground';
import { makeProjector } from './project';
import type { Project } from './project';
import type { Chapter } from './types';

/** CompiledStageProps holds the compiled scene and the clock that drives it. */
interface CompiledStageProps {
  /** scene is the replay compiled to a scene. */
  scene: CompiledScene;
  /** timeOf returns the scene time the phase clock is at. */
  timeOf: () => number;
  /** playing is true while the replay plays. Play hands the camera back from the viewer. */
  playing: boolean;
  /** phaseIdx is the phase shown. A new phase hands the camera back from the viewer. */
  phaseIdx: number;
  /** reducedMotion plays the camera's overhead rig with terrain off. */
  reducedMotion: boolean;
  /** onOffMap hears the names that found no room on the stage, once they hold for a moment. */
  onOffMap?: (names: OffMapName[]) => void;
}

/** OffMapName is a unit shown on the stage whose name found no room there. */
export interface OffMapName {
  /** side is the unit's side id. */
  side: string;
  /** name is the name the stage would draw. */
  name: string;
}

type Box = [number, number, number, number];

// FLAT_FRAMES is how many playing frames the flat fallback watches, and FLAT_MS the median
// frame time over which the visit plays overhead with terrain off.
const FLAT_FRAMES = 120;
const FLAT_MS = 50;
// FLY_MS is how long the camera flies from one battle's ground to the next in a war walk.
const FLY_MS = 2200;
// RELIEF_MIN_SAMPLES is the fewest samples of the wide read a box needs before its relief is
// taken from it. A box with fewer, narrow enough to tilt, reads its own tiles.
const RELIEF_MIN_SAMPLES = 400;
// RELIEF_READ_M is the widest box, in meters, that reads its own tiles for its relief.
const RELIEF_READ_M = 45000;
// CHROME_EVERY is how many frames pass between measures of the chrome labels keep clear of.
const CHROME_EVERY = 20;
// OFF_SETTLE is how many frames the list of names with no room holds before the page hears it.
const OFF_SETTLE = 30;

/** Everything the frame loop reads and writes, kept out of React so a frame never rerenders. */
interface Loop {
  scene: CompiledScene;
  chapter: Chapter | null;
  frames: AutoFrame[];
  /** tilts is true when any frame of the camera tilts, so terrain is wanted. */
  tilts: boolean;
  t: number;
  /** hold pins scene time for the checks, or is null. */
  hold: number | null;
  /** snapLeft counts the frames at the held time still drawn with the final label layout. */
  snapLeft: number;
  follow: boolean;
  mode: CamMode;
  ready: boolean;
  flat: boolean;
  firstFrames: number[];
  last: number;
  count: number;
  playing: boolean;
  heights: HeightField | null;
  /** relief caches each work frame's relief by its box, and pending counts reads in flight. */
  relief: Map<string, number | null>;
  pending: number;
  fs: CompiledFrameState;
  /** pad is the clear space the camera was built with, or null before it is built. */
  pad: StagePadding | null;
  chrome: Box[];
  draws: number[];
  dts: number[];
  /** offKey is the unplaced list last drawn, offRun how many frames it has held, and offSent the
   * list last handed to onOffMap. */
  offKey: string;
  offRun: number;
  offSent: string;
}

/** wideBox returns the scene's box grown by half its span on each side, the ground the fit reads. */
function wideBox(scene: CompiledScene): GeoBox {
  const [w, s, e, n] = scene.compiled.box;
  const dx = Math.max(e - w, 0.02) * 0.5, dy = Math.max(n - s, 0.02) * 0.5;
  return [w - dx, Math.max(-84, s - dy), e + dx, Math.min(84, n + dy)];
}

/** CompiledStage plays a compiled replay on the lit ground under the replay's own frame. */
export default function CompiledStage({ scene, timeOf, playing, phaseIdx, reducedMotion, onOffMap }: CompiledStageProps) {
  const [{ off, style, gate }] = useState(() => {
    const q = new URLSearchParams(window.location.search);
    return {
      off: new Set((q.get('off') ?? '').split(',').filter(Boolean)),
      style: (q.get('region') === 'marks' ? 'marks' : 'ribbons') as RegionStyle,
      gate: !!q.get('gate'),
    };
  });
  const mapEl = useRef<HTMLDivElement>(null);
  const cvEl = useRef<HTMLCanvasElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const projRef = useRef<Project | null>(null);
  const timeRef = useRef(timeOf);
  const offMapRef = useRef(onOffMap);
  const [loop0] = useState<Loop>(() => ({
    scene, chapter: null, frames: [], tilts: false, t: 0, hold: null, snapLeft: 0, follow: true, mode: 'story', ready: false,
    flat: false, firstFrames: [], last: 0, count: 0, playing, heights: null, relief: new Map(), pending: 0, fs: newCompiledFrameState(), pad: null, chrome: [], draws: [], dts: [], offKey: '', offRun: 0, offSent: '',
  }));
  const loop = useRef(loop0);
  const [ground, setGround] = useState<FittedGround | null>(null);
  const [loading, setLoading] = useState(true);
  const schematic = scene.compiled.positions === 'grid';

  useEffect(() => {
    timeRef.current = timeOf;
  }, [timeOf]);
  useEffect(() => {
    offMapRef.current = onOffMap;
  }, [onOffMap]);
  // A stage that leaves takes its list with it.
  useEffect(() => () => offMapRef.current?.([]), []);
  useEffect(() => {
    loop.current.playing = playing;
    if (playing) loop.current.follow = true;
  }, [playing]);
  useEffect(() => {
    loop.current.follow = true;
  }, [phaseIdx]);

  // camModeOf returns the camera a frame uses: overhead for reduced motion and a flat visit.
  const camModeOf = (L: Loop): CamMode => ((L.flat || reducedMotion) && L.mode === 'story' ? 'top' : L.mode);

  // setTerrain sets the mesh only where the camera can tilt: never overhead, never for a camera
  // that holds no tilted frame, and never for reduced motion or a flat visit.
  const setTerrainRef = useRef(() => {});
  useEffect(() => {
    setTerrainRef.current = () => {
      const L = loop.current, map = mapRef.current;
      if (!map || !L.ready) return;
      const m = camModeOf(L);
      applyTerrain(map, m === 'top' || !L.tilts || (L.mode === 'story' && (L.flat || reducedMotion)));
    };
  });

  // rebuildCamera builds the auto camera for the stage's size and the heights read so far.
  const rebuildRef = useRef(() => {});
  useEffect(() => {
    rebuildRef.current = () => {
      const L = loop.current, el = mapEl.current;
      if (!el) return;
      const scene0 = L.scene;
      const relief = (box: GeoBox) => {
        const key = box.map((v) => v.toFixed(4)).join(',');
        if (L.relief.has(key)) return L.relief.get(key)!;
        if (!L.heights) return null;
        const st = heightStats(L.heights, box);
        if (st.n >= RELIEF_MIN_SAMPLES) {
          L.relief.set(key, st.high - st.low);
          return st.high - st.low;
        }
        const wideM = (box[2] - box[0]) * 111320 * Math.cos((((box[1] + box[3]) / 2) * Math.PI) / 180);
        if (scene0.compiled.positions !== 'coords' || wideM > RELIEF_READ_M) return null;
        L.relief.set(key, null);
        L.pending++;
        readHeights(box, 4).catch(() => null).then((h) => {
          L.pending--;
          if (L.scene !== scene0) return;
          const s2 = h ? heightStats(h, box) : null;
          L.relief.set(key, s2 && s2.n >= RELIEF_MIN_SAMPLES / 4 ? s2.high - s2.low : null);
          rebuildRef.current();
        });
        return null;
      };
      const W = el.clientWidth, H = el.clientHeight;
      L.pad = clearPadding(stagePadding(W, H), W, H, measureClear(el));
      const { camera, frames } = autoCamera(L.scene, {
        width: W, height: H, pad: L.pad, relief, exaggeration: TERRAIN_EXAGGERATION,
        reliefFloor: off.has('relief') ? 0 : undefined, gridTilts: off.has('schematic'),
      });
      L.chapter = withCamera(L.scene, camera);
      L.frames = frames;
      L.tilts = frames.some((fr) => fr.tilt);
      setTerrainRef.current();
    };
  });

  // Fit the ground for each scene from its own terrain, then build or retune the map.
  useEffect(() => {
    let live = true;
    const L = loop.current;
    L.scene = scene;
    L.relief = new Map();
    L.fs = newCompiledFrameState();
    L.fs.labels.layout = !off.has('layout');
    L.fs.ranks = !off.has('ranks');
    L.fs.leads = !off.has('leads');
    (async () => {
      const box = wideBox(scene);
      const heights = await readHeights(box).catch(() => null);
      if (!live) return;
      L.heights = heights;
      const g = fitGround(heights ? heightStats(heights, box) : null, scene.compiled.naval);
      rebuildRef.current();
      const map = mapRef.current;
      if (map && L.ready && L.chapter) {
        map.setPaintProperty('tint', 'color-relief-color', reliefExpr(g));
        placeWater(map, g);
        const v = camAt(L.chapter, L.hold ?? timeRef.current(), camModeOf(L), map.getContainer().clientWidth);
        L.follow = false;
        map.once('moveend', () => {
          L.follow = true;
        });
        map.flyTo({ center: v.c, zoom: v.z, pitch: v.p, bearing: v.b, duration: reducedMotion ? 0 : FLY_MS, essential: true });
      }
      setGround(g);
    })();
    return () => {
      live = false;
    };
    // camModeOf reads the loop only, and reducedMotion is read once per hop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene]);

  // Build the map once the first ground is fitted. The overlay draws in the map's render.
  const built = !!ground;
  useEffect(() => {
    if (!built || !ground || !mapEl.current || !cvEl.current || mapRef.current) return;
    const L = loop.current;
    if (!L.chapter) rebuildRef.current();
    const v0 = L.chapter ? camAt(L.chapter, timeRef.current(), camModeOf(L), mapEl.current.clientWidth) : { c: [0, 0] as [number, number], z: 3, p: 0, b: 0 };
    const map = new maplibregl.Map({
      container: mapEl.current,
      center: v0.c, zoom: v0.z, pitch: v0.p, bearing: v0.b,
      maxPitch: 70, attributionControl: false, fadeDuration: 0,
      style: compiledStyle(ground), pixelRatio: devicePixelRatio || 1,
    });
    mapRef.current = map;
    const fast = makeProjector(map);
    projRef.current = fast.project;
    const cv = cvEl.current, g = cv.getContext('2d')!;
    let W = 0, H = 0;
    // resize sizes the overlay, the map, and the camera to the stage. MapLibre drops the first
    // size its own observer reports, so a stage that changes size just after the map is built,
    // as it does when a pause brings the side panel back, would keep the map at its old size and
    // the frame off its center. The map is resized here on every change.
    const resize = () => {
      const r = cv.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
      W = r.width;
      H = r.height;
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      map.resize();
      rebuildRef.current();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(cv);
    map.on('load', () => {
      L.ready = true;
      setTerrainRef.current();
      map.once('idle', () => setLoading(false));
    });
    map.on('render', () => {
      if (!L.ready || !L.chapter) return;
      const d0 = performance.now();
      // A held frame snaps its labels once the camera is at the held time, for two frames, as
      // ground names take the layout a frame late.
      const snap = L.snapLeft > 0 && L.hold !== null && L.t === L.hold;
      L.fs.labels.snap = snap;
      drawCompiled({ g, width: W, height: H, project: fast.project, scene: L.scene, chapter: L.chapter, t: L.t, chrome: L.chrome, style }, L.fs);
      L.fs.labels.snap = false;
      if (snap) L.snapLeft--;
      const key = L.fs.labels.unplaced.join('|');
      if (key === L.offKey) L.offRun++;
      else {
        L.offKey = key;
        L.offRun = 0;
      }
      if (L.offRun === OFF_SETTLE && key !== L.offSent) {
        L.offSent = key;
        const byId = new Map(L.chapter.pieces.map((p) => [p.id, p]));
        offMapRef.current?.(L.fs.labels.unplaced.flatMap((id) => {
          const p = byId.get(id);
          return p ? [{ side: p.side, name: p.name }] : [];
        }));
      }
      if (L.playing && gate) L.draws.push(performance.now() - d0);
    });
    const unfollow = () => {
      L.follow = false;
    };
    map.on('dragstart', unfollow);
    map.on('wheel', unfollow);
    return () => {
      ro.disconnect();
      fast.stop();
      map.remove();
      mapRef.current = null;
      L.ready = false;
    };
    // The map is built once; later grounds retune its paint.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [built]);

  // The frame loop: read the clock, follow the camera, and repaint.
  useEffect(() => {
    let raf = 0;
    const L = loop.current;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const map = mapRef.current;
      if (!map || !L.ready || !L.chapter) return;
      const dt = L.last ? now - L.last : 0;
      L.last = now;
      L.t = L.hold ?? timeRef.current();
      if (L.playing && dt > 0) {
        if (gate && dt < 1000) L.dts.push(dt);
        if (!L.flat && L.firstFrames.length < FLAT_FRAMES) {
          L.firstFrames.push(dt);
          if (L.firstFrames.length === FLAT_FRAMES) {
            const s = [...L.firstFrames].sort((a, b) => a - b);
            if (s[FLAT_FRAMES >> 1] > FLAT_MS) {
              L.flat = true;
              setTerrainRef.current();
            }
          }
        }
      }
      if (L.follow) {
        const v = camAt(L.chapter, L.t, camModeOf(L), map.getContainer().clientWidth);
        map.jumpTo({ center: v.c, zoom: v.z, pitch: v.p, bearing: v.b });
      }
      if (L.count++ % CHROME_EVERY === 0) L.chrome = measureChrome(cvEl.current);
      map.triggerRepaint();
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
    // camModeOf reads the loop and reducedMotion, which a frame reads fresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gate]);

  // The checks' handle, only with ?gate=1.
  useEffect(() => {
    if (!gate) return;
    const w = window as unknown as { __scene?: unknown };
    const L = loop.current;
    const offset = () => {
      const r = cvEl.current?.getBoundingClientRect();
      return r ? [r.left, r.top, r.width, r.height] : [0, 0, 0, 0];
    };
    w.__scene = {
      compiled: true,
      ready: () => L.ready && L.pending === 0 && !!L.chapter && !!mapRef.current?.loaded(),
      positions: () => L.scene.compiled.positions,
      ground: () => ground,
      phases: () => L.scene.compiled.phases,
      skipped: () => L.scene.compiled.skipped,
      frames: () => L.frames,
      tilts: () => L.tilts,
      t: () => L.t,
      hold: (t: number | null, snap = false) => {
        L.hold = t;
        L.follow = true;
        if (snap) L.snapLeft = 2;
      },
      phase: () => phaseAt(L.scene, L.t),
      drawn: () => L.fs.drawn,
      unplaced: () => L.fs.labels.unplaced,
      leads: () => {
        const [x, y] = offset();
        return L.fs.labels.leads.map((l) => ({
          id: l.id,
          line: l.line.map(([px, py]) => [px + x, py + y]),
          box: [l.box[0] + x, l.box[1] + y, l.box[2] + x, l.box[3] + y],
        }));
      },
      pieceNames: () => (L.chapter?.pieces ?? []).map((p) => ({ id: p.id, name: p.name, side: p.side })),
      ribbons: () => L.scene.compiled.ribbons.map((r) => ({ name: r.name ?? null, t0: r.t0, end: r.end })),
      expect: (i: number) => L.scene.compiled.phases[i]?.pieces ?? [],
      mode: (m: CamMode) => {
        L.mode = m;
        L.follow = true;
        setTerrainRef.current();
      },
      pitch: () => mapRef.current?.getPitch() ?? -1,
      bearing: () => mapRef.current?.getBearing() ?? 0,
      terrain: () => !!mapRef.current?.getTerrain(),
      tiltWeight: () => (L.chapter ? tiltWeight(L.chapter, L.t, camModeOf(L)) : 0),
      flat: () => L.flat,
      labels: () => {
        const [x, y] = offset(), places = new Set((L.chapter?.places ?? []).map((p) => p.text));
        return L.fs.labels.drawn.map((l) => ({
          text: l.text,
          box: [l.box[0] + x, l.box[1] + y, l.box[2] + x, l.box[3] + y],
          color: places.has(l.text) ? 'rgb(239, 228, 200)' : 'rgb(255, 255, 255)',
        }));
      },
      project: (lon: number, lat: number) => {
        const p = projRef.current?.(lon, lat), [x, y] = offset();
        return p ? [p[0] + x, p[1] + y] : null;
      },
      rect: () => offset(),
      pad: () => {
        const [, , cw, ch] = offset();
        return L.pad ?? stagePadding(cw, ch);
      },
      piecesAt: (t: number) => {
        const ch = L.chapter;
        if (!ch) return [];
        const f = frameOf(L.scene);
        return ch.pieces.map((p) => {
          const st = pieceAt(f, ch, p, t);
          return { id: p.id, lat: st.lat, lon: st.lon, alpha: st.alpha };
        });
      },
      draws: () => L.draws,
      dts: () => L.dts,
      resetTimes: () => {
        L.draws = [];
        L.dts = [];
      },
    };
    return () => {
      delete w.__scene;
    };
    // camModeOf reads the loop only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gate, ground]);

  return (
    <div className="absolute inset-0 overflow-hidden bg-[#0a0e1a]" data-compiled-stage={scene.compiled.positions} data-ready={!loading}>
      {/* Inline position: MapLibre's own sheet sets its container to relative, which beats a class. */}
      <div ref={mapEl} style={{ position: 'absolute', inset: 0 }} />
      <div className="pointer-events-none absolute inset-0" style={{ background: WARM_WASH, mixBlendMode: 'soft-light' }} />
      <canvas ref={cvEl} className="pointer-events-none absolute inset-0 h-full w-full subpixel-antialiased" />
      {schematic && (
        <div
          data-chrome=""
          data-frame-clear=""
          data-schematic
          className="pointer-events-none absolute right-2 top-2 z-10 rounded-full border border-amber-400/40 bg-[#0a0c10]/80 px-2.5 py-1 text-[11px] font-semibold text-amber-200/90"
          title="This replay places its units on a schematic grid, laid over the battle's real ground."
        >
          Schematic positions
        </div>
      )}
      {loading && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-[#0a0e1a] text-[14px] text-[#efe4c8]">
          <div>Loading the ground</div>
          <div className="relative h-[3px] w-[160px] overflow-hidden rounded-sm bg-[#efe4c8]/15">
            <div className="absolute inset-y-0 w-2/5 rounded-sm bg-[#efe4c8]" style={{ animation: 'loading-sliver 1.1s ease-in-out infinite' }} />
          </div>
        </div>
      )}
      {/* The map credit keeps a row of its own: one line along the bottom on a phone, under
          the view toggle, and above the floating transport bar and toggle when sideways. */}
      <div data-chrome="" data-frame-clear="" className="absolute bottom-2 right-2 z-10 px-2 py-0.5 rounded text-[9px] uppercase tracking-wider text-slate-300/70 pointer-events-none whitespace-nowrap max-sm:left-2 max-sm:text-right max-sm:normal-case max-sm:tracking-normal max-sm:text-[8.5px] [@media(max-height:500px)_and_(orientation:landscape)]:bottom-[118px] [@media(max-height:500px)_and_(orientation:landscape)]:left-1 [@media(max-height:500px)_and_(orientation:landscape)]:right-auto">
        &copy; OpenStreetMap contributors . OpenFreeMap . Mapzen terrain . MapLibre
      </div>
    </div>
  );
}

/** measureClear returns the boxes, in the stage's px, of the stage's own controls the camera
 * frames clear of, the elements marked data-frame-clear. Captions and the side panel are not
 * marked, so a new caption line never moves the camera. */
function measureClear(stage: HTMLElement): StageRect[] {
  const c = stage.getBoundingClientRect();
  const out: StageRect[] = [];
  document.querySelectorAll('[data-frame-clear]').forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0 || getComputedStyle(el).visibility === 'hidden') return;
    out.push([r.left - c.left, r.top - c.top, r.right - c.left, r.bottom - c.top]);
  });
  return out;
}

/** measureChrome returns the boxes, in canvas px, of every element marked data-chrome over the
 * canvas, plus bands past its top and bottom edges so no label is cut there. */
function measureChrome(cv: HTMLCanvasElement | null): Box[] {
  if (!cv) return [];
  const c = cv.getBoundingClientRect();
  const boxes: Box[] = [[-1e4, -1e4, 1e4, 0], [-1e4, c.height, 1e4, c.height + 1e4]];
  document.querySelectorAll('[data-chrome]').forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0 || getComputedStyle(el).visibility === 'hidden') return;
    const b: Box = [r.left - c.left, r.top - c.top, r.right - c.left, r.bottom - c.top];
    if (b[2] > 0 && b[0] < c.width && b[3] > 0 && b[1] < c.height) boxes.push(b);
  });
  return boxes;
}
