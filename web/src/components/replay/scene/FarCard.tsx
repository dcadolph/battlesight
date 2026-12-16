// The far place's corner card: what happened there, its date, and a small locator of the land
// between the map and the far place. A chapter shows it for its window, and an end card can show
// the film's one far place with the same card.

import { useEffect, useMemo, useState } from 'react';
import { feature } from 'topojson-client';
import type { Topology } from 'topojson-specification';
import type { FeatureCollection, Geometry } from 'geojson';

import { locate } from './far';
import type { Ring } from './far';
import type { FarPlace, LatLon } from './types';

/** LAND_URL is the world's land outline at 1:110m, Natural Earth's, public domain, from the same
 * outline set the globe draws its countries from (world-atlas 2.0.2), served with the app. */
const LAND_URL = '/land-110m.json';

/** LOCATOR_W and LOCATOR_H are the locator's size in px. */
const LOCATOR_W = 76;
const LOCATOR_H = 60;

let land: Promise<Ring[]> | null = null;

/** loadLand returns the land outline's rings, read once a page. A failed read gives no rings, and
 * the locator shows its two points alone. */
function loadLand(): Promise<Ring[]> {
  land ??= fetch(LAND_URL)
    .then((r) => r.json() as Promise<Topology>)
    .then((topo) => {
      const fc = feature(topo, topo.objects.land) as FeatureCollection<Geometry>;
      const rings: Ring[] = [];
      for (const f of fc.features) {
        const g = f.geometry;
        const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
        for (const p of polys) rings.push(p[0] as Ring);
      }
      return rings;
    })
    .catch(() => []);
  return land;
}

/** FarCardProps holds the far place and where the map is. */
interface FarCardProps {
  /** far is the place, its date, and what happened there. */
  far: Pick<FarPlace, 'text' | 'date' | 'at'>;
  /** here is the map's frame point, which the locator rings. */
  here: LatLon;
  /** compact draws the phone's smaller card. */
  compact?: boolean;
}

/** FarCard shows a far place in a corner: its date, its text, and a locator with a ring where the
 * map is and a lit dot at the far place. It fades in when it mounts. */
export default function FarCard({ far, here, compact = false }: FarCardProps) {
  const [rings, setRings] = useState<Ring[]>([]);
  useEffect(() => {
    let live = true;
    loadLand().then((r) => {
      if (live) setRings(r);
    });
    return () => {
      live = false;
    };
  }, []);
  const loc = useMemo(() => locate(here, far.at, LOCATOR_W, LOCATOR_H, rings), [here, far.at, rings]);
  return (
    <div
      data-ui
      data-chrome=""
      data-far-card
      role="note"
      aria-label={`${far.date}. ${far.text} Far to the ${loc.way} of the map.`}
      className={`pointer-events-none flex items-center gap-3 rounded-xl border border-[#39404d] bg-[#0a0c10]/85 shadow-[0_6px_20px_rgba(0,0,0,0.45)] ${compact ? 'max-w-[230px] p-2' : 'max-w-[300px] p-2.5'}`}
      style={{ animation: 'cue-in 400ms ease-out both' }}
    >
      <svg width={LOCATOR_W} height={LOCATOR_H} viewBox={`0 0 ${LOCATOR_W} ${LOCATOR_H}`} className="shrink-0 overflow-hidden rounded-md bg-[#101826]" aria-hidden="true">
        <path d={loc.land} fill="#33402c" stroke="#4d5b40" strokeWidth="0.6" />
        <line x1={loc.here[0]} y1={loc.here[1]} x2={loc.there[0]} y2={loc.there[1]} stroke="rgba(239,228,200,0.35)" strokeWidth="1" strokeDasharray="2 2" />
        <circle cx={loc.here[0]} cy={loc.here[1]} r="3.2" fill="none" stroke="#efe4c8" strokeWidth="1.4" />
        <circle cx={loc.there[0]} cy={loc.there[1]} r="5.5" fill="rgba(240,211,106,0.28)" />
        <circle cx={loc.there[0]} cy={loc.there[1]} r="2.8" fill="#f0d36a" stroke="#1a1408" strokeWidth="0.8" />
      </svg>
      <div className="min-w-0">
        <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#f0d36a]/90">{far.date}</div>
        <div className={`${compact ? 'text-[13px]' : 'text-[14px]'} leading-snug text-[#f4f1e8]`}>{far.text}</div>
      </div>
    </div>
  );
}
