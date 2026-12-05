// The curated scene a battle is drawn from, as GET /api/battles/{id}/scene returns it.
// Times are milliseconds from the start of a chapter, places are [lat, lon], facing is degrees
// with 0 east and 90 north, and lengths are meters. The Go types in
// internal/battles/scene.go are the source of truth.

/** A point as latitude then longitude. */
export type LatLon = [number, number];

/** A point as longitude then latitude, the order the map camera uses. */
export type LonLat = [number, number];

/** One battle's curated scene. */
export interface Scene {
  battleId: string;
  version: number;
  frame: LatLon;
  ground: SceneGround;
  sides: Record<string, { name: string }>;
  /** The chapter a war walk plays. */
  decisive?: string;
  chapters: Chapter[];
}

/** The terrain a scene is drawn on. */
export interface SceneGround {
  low: number;
  high: number;
  exaggeration: number;
  /** A GeoJSON bundle of period layers in the battle's public folder. */
  period?: string;
  modern?: boolean;
  credit: string;
}

/** One playable chapter. */
export interface Chapter {
  id: string;
  day: string;
  title: string;
  kicker: string;
  endMs: number;
  sentences: Sentence[];
  pieces: Piece[];
  fixtures?: Fixture[];
  names?: GroundName[];
  guns?: Gun[];
  marks?: Mark[];
  effects?: Effect[];
  intents?: Intent[];
  holds?: Hold[];
  places?: Place[];
  camera: Camera;
}

/** One line of narration and its clip. */
export interface Sentence {
  at: number;
  text: string;
  clip?: string;
  /** Words of the text that link to a mark about a person, or to a person with no mark, so a
   * named person can be opened from the caption. */
  refs?: { text: string; mark?: string; person?: { name: string; link: string } }[];
}

/** Where a placement comes from: a source row id or an owner ruling. One is present, except on a
 * piece state, where both are optional. */
export interface Cited {
  row?: string;
  ruling?: string;
}

export type PieceKind = 'foot' | 'horse' | 'guns' | 'staff';
export type Ease = 'inout' | 'march' | 'stop' | 'linear';
export type StateKind = 'fight' | 'waver' | 'broken' | 'surrendered';

/** A body of troops with timed keys. */
export interface Piece {
  id: string;
  name: string;
  side: string;
  kind: PieceKind;
  sized: 'class' | 'row';
  keys: Key[];
  /** Opacity keys as [time, opacity], linear between. */
  alpha?: [number, number][];
  states?: PieceState[];
  /** Windows when the name shows: [from, to], or [from, to, in, out] with its own fades in ms. */
  named?: ([number, number] | [number, number, number, number])[];
  /** The piece trails a wake from its first key to its body. */
  wake?: boolean;
}

/** A window in which a piece fights, wavers, breaks, or surrenders. States overlap: fight adds,
 * broken overrides waver (fray full, sway frozen), surrendered overrides all. */
export interface PieceState extends Cited {
  kind: StateKind;
  from: number;
  to: number;
  /** Waver only: milliseconds it takes to come in after from and to go out after to. */
  ramp?: number;
  /** Waver only: degrees the line rocks to either side. */
  sway?: number;
  /** Waver only: the line sheds stragglers to the rear. */
  stragglers?: boolean;
  /** Broken only: how many pieces the body splits into. Absent, it frays and fades whole. */
  shards?: number;
}

/** A piece's place at one time. */
export interface Key extends Cited {
  t: number;
  lat: number;
  lon: number;
  face: number;
  len: number;
  depth: number;
  /** The control point of a curved path to this key. The path bends toward it and does not pass
   * through it, and the piece faces along the curve. */
  via?: LatLon;
  /** The point the piece turns about on its way to this key, with any ease. Never with via. */
  pivot?: LatLon;
  /** How the piece arrives at this key. Defaults to inout. */
  ease?: Ease;
}

/** A fixed work on the ground. */
export interface Fixture extends Cited {
  id: string;
  kind: string;
  line?: LatLon[];
  at?: LatLon;
  label?: string;
  /** Windows as [from, to] when the label shows. Absent, it always shows. */
  labels?: [number, number][];
}

/** A name laid along the ground between two points. */
export interface GroundName {
  kind: string;
  a: LatLon;
  b: LatLon;
  at?: LatLon;
  text: string;
}

/** A battery. */
export interface Gun extends Cited {
  id: string;
  side: string;
  at: LatLon;
  face: number;
}

/** An event at a point. */
export interface Mark extends Cited {
  id: string;
  kind: string;
  /** The cited place of the event, where the symbol rests. */
  at: LatLon;
  /** The piece the label rides above while it shows. */
  piece?: string;
  /** When the event happens and the symbol appears. */
  t: number;
  label?: string;
  /** Windows as [from, to] when the label shows. */
  labels?: [number, number][];
  person?: { name: string; link: string };
}

/** Smoke at a gun on a schedule, or one shot that bites a piece's front. */
export type Effect =
  | { kind: 'gunfire'; gun: string; from: number; every: number; count: number }
  | { kind: 'salvo'; gun: string; piece: string; t: number; u: number };

/** A dashed line from a piece to where it means to go. */
export interface Intent extends Cited {
  piece: string;
  to: LatLon;
  from: number;
  until: number;
}

/** A freeze of scene time. */
export interface Hold {
  t: number;
  ms: number;
}

/** A place name on the wider field. */
export interface Place {
  at: LatLon;
  text: string;
  size?: number;
}

/** A camera position. */
export interface Rig {
  c: LonLat;
  z: number;
  p: number;
  b: number;
}

/** A set beat takes effect at t. An eased beat moves across from to to. */
export type Beat = { view: string; t: number } | { view: string; from: number; to: number };

/** A chapter's camera. */
export interface Camera {
  views: Record<string, { top: Rig; tilt: Rig }>;
  beats: Beat[];
  tilt?: { in: [number, number]; out: [number, number] }[];
  drift?: { from: number; to: number; dz: number }[];
  narrow?: number;
}

/** One clip's entry in a battle's audio manifest, web/public/scenes/<id>/audio.json. */
export interface ClipInfo {
  ms: number;
  /** SHA-256 of the sentence text the clip speaks, in hex. */
  textHash: string;
}
