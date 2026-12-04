// The stage a curated scene plays on: the map with the scene's ground, the overlay drawn inside
// the map's own render so pieces and ground share one camera, the narration, and the controls.
// Everything on screen is a pure function of scene time, so it scrubs. Ported from the
// Gettysburg study pages. URL switches: ?ch= picks a chapter by id, ?t= starts at a time,
// ?mode= story, top, or tilt, ?off= turns parts off (ov, terrain, period), ?autoplay=0 skips
// the start button, ?fps=1 shows frame times at the end. ?gate=1 hands the screen gate a handle
// on window.__scene. Three ?off= values exist only as the gate's failing controls: exag reads the
// overlay's heights unexaggerated, fastproj puts back the per-point projection, and layout turns
// off the ranked label layout.

import { useCallback, useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';

import 'maplibre-gl/dist/maplibre-gl.css';

import { OVERLAY_BAND, OVERLAY_DONATE_CLEARANCE, OVERLAY_HOME_CLEARANCE } from '../../../lib/overlayChrome';

import { drawFrame, newFrameState } from './draw';
import type { FrameState, Hotspot } from './draw';
import { camAt, tiltWeight } from './engine';
import type { CamMode } from './engine';
import { addPeriodLayers, applyTerrain, groundStyle, TERRAIN_EXAGGERATION, WARM_WASH } from './ground';
import type { PeriodBundle } from './ground';
import { makeProjector } from './project';
import type { Project } from './project';
import { Narration } from './sound';
import type { Chapter, ClipInfo, Scene } from './types';

/** SceneStageProps holds the battle to play and how to leave. */
interface SceneStageProps {
  /** battleId names the battle whose scene plays. */
  battleId: string;
  /** onClose leaves the stage. */
  onClose: () => void;
}

/** Frame times kept while ?fps=1 is on, split by whether the ground is tilted. */
interface FpsLog {
  top: number[];
  tilt: number[];
  draw: number[];
  slow: number;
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
}

const MODES: { id: CamMode; label: string }[] = [
  { id: 'story', label: 'Story camera' },
  { id: 'top', label: 'Overhead' },
  { id: 'tilt', label: 'Tilted' },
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
function fpsReport(f: FpsLog, map: maplibregl.Map): string {
  const line = (a: number[]) => `median ${pct(a, 0.5).toFixed(1)} ms, 95th ${pct(a, 0.95).toFixed(1)} ms (${a.length} frames)`;
  return [
    `Overhead: ${line(f.top)}`,
    `3D tilted: ${line(f.tilt)}`,
    `Overlay draw: ${line(f.draw)}`,
    `Frames over a second: ${f.slow}`,
    `Pixel ratio: device ${devicePixelRatio}, map ${map.getPixelRatio()}`,
    `Screen ${innerWidth} x ${innerHeight}`,
  ].join('\n');
}

/** SceneStage plays a battle's curated scene, one chapter at a time. */
export default function SceneStage({ battleId, onClose }: SceneStageProps) {
  const [{ q, off, t: t0, mode: mode0 }] = useState(readSwitches);
  const mapEl = useRef<HTMLDivElement>(null);
  const cvEl = useRef<HTMLCanvasElement>(null);
  const scrubEl = useRef<HTMLInputElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const narrRef = useRef<Narration | null>(null);
  const projRef = useRef<Project | null>(null);
  const [loop0] = useState<Loop>(() => ({
    t: t0,
    playing: false,
    rate: 1,
    mode: mode0,
    follow: true,
    last: 0,
    holdUntil: 0,
    ready: false,
    hot: [],
    fs: newFrameState(),
  }));
  const loop = useRef(loop0);
  const fps = useRef<FpsLog>({ top: [], tilt: [], draw: [], slow: 0 });

  const [scene, setScene] = useState<Scene | null>(null);
  const [manifest, setManifest] = useState<Record<string, ClipInfo> | null>(null);
  const [period, setPeriod] = useState<PeriodBundle | null>(null);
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

  const chapter: Chapter | null = scene ? scene.chapters[chIdx] ?? null : null;
  const chRef = useRef<Chapter | null>(null);
  useEffect(() => {
    chRef.current = chapter;
  }, [chapter]);

  const setPlaying = useCallback((v: boolean) => {
    loop.current.playing = v;
    if (v) loop.current.follow = true;
    setPlayingState(v);
  }, []);

  // Load the scene, its audio manifest, and its period ground.
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const r = await fetch(`/api/battles/${encodeURIComponent(battleId)}/scene`);
        if (!r.ok) throw new Error(r.status === 404 ? 'This battle has no scene yet.' : `The scene did not load (${r.status}).`);
        const sc = (await r.json()) as Scene;
        const base = `/scenes/${battleId}`;
        const [m, p] = await Promise.all([
          fetch(`${base}/audio.json`).then((x) => (x.ok ? x.json() : null)).catch(() => null),
          sc.ground.period ? fetch(`${base}/${sc.ground.period}`).then((x) => (x.ok ? x.json() : null)).catch(() => null) : null,
        ]);
        if (!live) return;
        const want = q.get('ch');
        const i = want ? sc.chapters.findIndex((c) => c.id === want) : -1;
        setChIdx(i >= 0 ? i : 0);
        setManifest(m as Record<string, ClipInfo> | null);
        setPeriod(p as PeriodBundle | null);
        setScene(sc);
      } catch (e) {
        if (live) setError(e instanceof Error ? e.message : 'The scene did not load.');
      }
    })();
    return () => {
      live = false;
    };
  }, [battleId, q]);

  // Build the map once the scene is in. The overlay draws in the map's render.
  useEffect(() => {
    if (!scene || !mapEl.current || !cvEl.current) return;
    const ch0 = scene.chapters[0];
    const L = loop.current;
    const v0 = camAt(chRef.current ?? ch0, L.t, L.mode, mapEl.current.clientWidth);
    const map = new maplibregl.Map({
      container: mapEl.current,
      center: v0.c,
      zoom: v0.z,
      pitch: v0.p,
      bearing: v0.b,
      maxPitch: 70,
      attributionControl: false,
      fadeDuration: 0,
      style: groundStyle(scene.ground),
      pixelRatio: devicePixelRatio || 1,
    });
    mapRef.current = map;
    const fast = makeProjector(map, off.has('exag') ? 1 / TERRAIN_EXAGGERATION : 1);
    const stop = fast.stop;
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
    map.on('load', () => {
      if (period && !off.has('period')) addPeriodLayers(map, period);
      applyTerrain(map, L.mode === 'top' || off.has('terrain'));
      map.once('idle', () => {
        L.ready = true;
        setLoading(false);
        if (q.get('autoplay') !== '0') setAskStart(true);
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
      const d0 = performance.now();
      // Labels keep clear of the corner pills the app holds over every overlay, the back
      // button, and the chapter list.
      const chrome: [number, number, number, number][] = [
        [0, 0, OVERLAY_HOME_CLEARANCE, OVERLAY_BAND],
        [W - OVERLAY_DONATE_CLEARANCE, 0, W, OVERLAY_BAND],
        [0, OVERLAY_BAND, 170, OVERLAY_BAND + 44 * (scene.chapters.length + 1)],
      ];
      L.hot = drawFrame({ g, width: W, height: H, project, scene, chapter: ch, t: L.t, chrome }, L.fs);
      L.fs.labels.snap = false;
      if (L.playing) fps.current.draw.push(performance.now() - d0);
    });
    const unfollow = () => {
      L.follow = false;
    };
    map.on('dragstart', unfollow);
    map.on('wheel', unfollow);
    const hit = (x: number, y: number) => L.hot.find((h) => x >= h.x0 && x <= h.x1 && y >= h.y0 && y <= h.y1);
    map.on('click', (e) => {
      const h = hit(e.point.x, e.point.y);
      if (h) window.open(h.link, '_blank', 'noopener');
    });
    map.on('mousemove', (e) => setPointer(!!hit(e.point.x, e.point.y)));
    return () => {
      ro.disconnect();
      stop();
      map.remove();
      mapRef.current = null;
      L.ready = false;
    };
  }, [scene, period, off, q]);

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
      if (was?.isUnlocked) n.unlock();
      n.soundOn = was ? was.soundOn : true;
      was?.stop();
      narrRef.current = n;
      setSilent(n.silent);
    });
    return () => {
      live = false;
    };
  }, [chapter, battleId, manifest]);

  useEffect(() => () => narrRef.current?.stop(), []);

  // The scrub bar's range arrives with the chapter, so its value is set once the range exists.
  useEffect(() => {
    if (chapter && scrubEl.current) scrubEl.current.value = String(Math.round(loop.current.t));
  }, [chapter]);

  // The frame loop: advance time, stop at each hold, follow the camera, keep the voice in step.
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
      const moving = L.ready && L.playing && now >= L.holdUntil;
      if (moving && dt >= 1000) fps.current.slow++;
      if (moving && dt > 0 && dt < 1000) (tiltWeight(ch, L.t, L.mode) > 0.01 ? fps.current.tilt : fps.current.top).push(dt);
      if (moving) {
        const before = L.t;
        L.t = Math.min(ch.endMs, L.t + dt * L.rate);
        for (const h of ch.holds ?? []) {
          if (before < h.t && L.t >= h.t) {
            L.t = h.t + 1;
            L.holdUntil = now + h.ms;
          }
        }
        if (L.t >= ch.endMs) {
          setPlaying(false);
          if (q.get('fps') && !fpsText) setFpsText(fpsReport(fps.current, map));
        }
        if (scrubEl.current) scrubEl.current.value = String(Math.round(L.t));
      }
      if (L.follow) {
        const v = camAt(ch, L.t, L.mode, map.getContainer().clientWidth);
        map.jumpTo({ center: v.c, zoom: v.z, pitch: v.p, bearing: v.b });
      }
      if (L.ready) map.triggerRepaint();
      const n = narrRef.current;
      if (n) L.t = n.sync(ch.sentences, L.t, moving ? dt * L.rate : 0, L.playing, L.rate, ch.endMs);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [scene, setPlaying, q, fpsText]);

  const unlock = () => {
    const n = narrRef.current;
    if (n && !n.isUnlocked) {
      n.unlock();
      setSoundOn(n.soundOn);
    }
  };

  const jump = (t: number) => {
    const L = loop.current;
    L.t = t;
    L.follow = true;
    L.fs.labels.snap = true;
    if (scrubEl.current) scrubEl.current.value = String(Math.round(t));
  };

  const pickChapter = (i: number) => {
    setPlaying(false);
    setChIdx(i);
    loop.current.fs = newFrameState();
    jump(0);
  };

  const pickMode = (m: CamMode) => {
    const L = loop.current;
    L.mode = m;
    L.follow = true;
    setModeState(m);
    if (mapRef.current && L.ready) applyTerrain(mapRef.current, m === 'top' || off.has('terrain'));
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

  // The screen gate's handle, only with ?gate=1.
  const gate = useRef({ jump, pickMode, setPlaying });
  useEffect(() => {
    gate.current = { jump, pickMode, setPlaying };
  });
  useEffect(() => {
    if (!q.get('gate')) return;
    const w = window as unknown as { __scene?: unknown };
    w.__scene = {
      map: () => mapRef.current,
      project: (lon: number, lat: number) => projRef.current?.(lon, lat),
      jump: (t: number) => gate.current.jump(t),
      mode: (m: CamMode) => gate.current.pickMode(m),
      play: (v: boolean) => gate.current.setPlaying(v),
      t: () => loop.current.t,
      labels: () => loop.current.fs.labels.drawn,
      draws: () => fps.current.draw,
      ready: () => loop.current.ready,
    };
    return () => {
      delete w.__scene;
    };
  }, [q]);

  const btn = 'h-10 min-w-[44px] shrink-0 whitespace-nowrap rounded-full border px-3.5 text-sm';
  const idle = `${btn} border-[#39404d] bg-[#161a22] text-[#efe4c8]`;
  const on = `${btn} border-[#efe4c8] bg-[#efe4c8] text-[#0b0e14]`;

  if (error) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-[#0a0e1a] text-[#efe4c8]">
        <p>{error}</p>
        <button type="button" className={idle} onClick={onClose}>Back</button>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 overflow-hidden bg-[#0a0e1a] text-[#efe4c8]"
      data-scene-stage
      data-ready={!loading}
      onPointerDownCapture={unlock}
    >
      <div className="absolute inset-x-0 top-0 bottom-[calc(108px+env(safe-area-inset-bottom))] sm:bottom-16">
        {/* Inline position: MapLibre's own sheet sets its container to relative, which beats a class. */}
        <div ref={mapEl} style={{ position: 'absolute', inset: 0, cursor: pointer ? 'pointer' : undefined }} />
        <div className="pointer-events-none absolute inset-0" style={{ background: WARM_WASH, mixBlendMode: 'soft-light' }} />
        {/* The studies draw their text with the browser's own smoothing; the app's antialiased thins it. */}
        <canvas ref={cvEl} className="pointer-events-none absolute inset-0 h-full w-full subpixel-antialiased" />
        {scene && (
          <div
            className="pointer-events-none absolute right-2.5 max-w-[60%] text-right text-[10px] text-[#efe4c8]/60 sm:max-w-[420px] sm:text-[11px]"
            style={{ top: OVERLAY_BAND }}
          >
            {scene.ground.credit}
            {silent ? ' Some narration is muted because its text changed.' : ''}
          </div>
        )}
        <button
          type="button"
          onClick={onClose}
          style={{ top: OVERLAY_BAND }}
          className="absolute left-3 z-30 rounded-lg border border-[#c9a24a]/60 bg-[#0a0c10]/80 px-3 py-2 text-sm font-semibold text-[#f4f1e8]"
        >
          &larr; Back
        </button>
        {scene && scene.chapters.length > 1 && (
          <div className="absolute left-3 z-30 flex flex-col gap-1.5" style={{ top: OVERLAY_BAND + 48 }}>
            {scene.chapters.map((c, i) => (
              <button key={c.id} type="button" onClick={() => pickChapter(i)} className={`${i === chIdx ? on : idle} h-8 text-xs`}>
                {c.title}
              </button>
            ))}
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
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3.5 bg-[#0a0e1a] text-[15px]">
            <div>{scene ? `Loading the ground for ${chapter?.title ?? 'the battle'}` : 'Loading the scene'}</div>
            <div className="relative h-[3px] w-[180px] overflow-hidden rounded-sm bg-[#efe4c8]/15">
              <div className="absolute inset-y-0 w-2/5 rounded-sm bg-[#efe4c8]" style={{ animation: 'loading-sliver 1.1s ease-in-out infinite' }} />
            </div>
          </div>
        )}
        {fpsText && (
          <div className="absolute left-1/2 top-[40%] z-20 max-w-[96vw] -translate-x-1/2 -translate-y-1/2 whitespace-pre rounded-xl bg-[#0a0c10]/90 px-5 py-4 text-[min(18px,3.6vw)] font-semibold leading-normal">
            {fpsText}
          </div>
        )}
      </div>
      <div className="absolute inset-x-0 bottom-0 flex h-[calc(108px+env(safe-area-inset-bottom))] flex-wrap content-center items-center gap-2 border-t border-[#1f2430] bg-[#0b0e14] px-2.5 pb-[calc(8px+env(safe-area-inset-bottom))] pt-2 sm:h-16 sm:flex-nowrap sm:gap-2.5 sm:px-3.5 sm:py-0">
        <button type="button" className={idle} onClick={togglePlay}>{playing ? 'Pause' : 'Play'}</button>
        <button
          type="button"
          className={idle}
          onClick={() => {
            const r = rate === 1 ? 0.5 : 1;
            loop.current.rate = r;
            setRateState(r);
          }}
        >
          {rate === 1 ? '1x' : '1/2x'}
        </button>
        <button type="button" className={soundOn ? on : idle} aria-pressed={soundOn} onClick={toggleSound}>Sound</button>
        <input
          ref={scrubEl}
          type="range"
          min={0}
          max={chapter?.endMs ?? 0}
          step={33}
          defaultValue={t0}
          aria-label="Scrub"
          className="min-w-0 flex-1 accent-[#efe4c8]"
          onInput={(e) => {
            setPlaying(false);
            jump(Number((e.target as HTMLInputElement).value));
          }}
        />
        <div className="flex basis-full sm:contents">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => pickMode(m.id)}
              className={`${mode === m.id ? on : idle} flex-1 rounded-none first:rounded-l-full last:rounded-r-full sm:flex-none sm:rounded-full sm:first:rounded-full sm:last:rounded-full`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
