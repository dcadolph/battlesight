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
  sides: Record<string, SceneSide>;
  /** The chapter a war walk plays. */
  decisive?: string;
  /** The whole battle's dates, such as "July 1 to 3, 1863". */
  span?: string;
  /** The catalog ids of the larger battles this one was part of. */
  partOf?: string[];
  /** The day cards of the acts the chapters are grouped in, in the order the chapters reach them. */
  acts?: SceneAct[];
  chapters: Chapter[];
}

/** One act of a scene, such as "Day 1", and the line its title card shows when play enters it. */
export interface SceneAct {
  name: string;
  card: string;
}

/** The day and hour the chip shows from a moment of scene time on, read from a source row. */
export interface ClockLabel {
  at: number;
  text: string;
  row: string;
  /** Minutes after the battle day's sunrise, on a clock told in words. It orders the labels and is never
   * shown. */
  fromSunrise?: number;
}

/** One side's display data. */
export interface SceneSide {
  name: string;
  /** The side's color as #rrggbb, which tints its era kit pieces. */
  color?: string;
  /** Ribbon only, each as #rrggbb: the dark edge of its bodies, the light line on the side they face,
   * and the second tone of a body of companies. Each has a shade of color without one. */
  edge?: string;
  light?: string;
  second?: string;
}

/** The terrain a scene is drawn on. */
export interface SceneGround {
  low: number;
  high: number;
  exaggeration: number;
  /** A GeoJSON bundle of period layers in the battle's public folder. */
  period?: string;
  modern?: boolean;
  /** A folder of Terrarium height tiles in the battle's public folder, z/x/y.png to zoom 14,
   * read in place of the shared terrain tiles. */
  heights?: string;
  credit: string;
  /** How wide the ground is: field, county (about 60 km), region (about 300 km), or continent (about
   * 1,000 km). Absent, a field. */
  scale?: GroundScale;
  /** A GeoJSON file of river lines in the battle's public folder, cut from a modern physical
   * dataset that the credit names. */
  rivers?: string;
  /** The height ramp the tint takes in a far view, for a chapter that opens on a whole country and
   * then falls to one field. It fades out from zoom 10 to 12, where low and high take over. Absent,
   * the field's own ramp holds at every zoom. */
  wide?: HeightRamp;
  /** Whether the far view is drawn quietly, so its names and signs lead: fainter relief, thinner
   * rivers, and a darker halo round place names. It gives way from zoom 10 to 12. */
  quietFar?: boolean;
  /** Whether close ground takes a fine, even grass grain over softer relief, from zoom 14.4 to 15. */
  grass?: boolean;
  /** The soft band over a river's flat valley floor, for a river whose old course is not known. */
  valley?: ValleyBand;
  /** Whether the ground is drawn in dry summer colors, stubble and straw, in place of green. */
  dry?: boolean;
  /** Whether the ground takes a little warm color while a low sun dims it. */
  warmSun?: boolean;
  /** The crag the battle turns on, drawn so it reads as a hill: a lit side and a shaded side that meet
   * at its crest. */
  crag?: Crag;
}

/** A pale band over the ground a river could have run on, faint and with no edge line. */
export interface ValleyBand {
  /** A picture in the battle's public folder, cut by scripts/cut_valley.py, whose strength is the
   * band's. */
  url: string;
  /** The picture's corners as longitude then latitude: top left, top right, bottom right, bottom
   * left. */
  corners: [LonLat, LonLat, LonLat, LonLat];
}

/** A steep hill set apart from the ground around it. Its height is not raised. */
export interface Crag extends Cited {
  /** The height of the foot in meters. */
  foot: number;
  /** The closed line the heights draw at the foot. */
  line: LatLon[];
  /** The high line of the hill in the heights, from end to end. */
  crest: LatLon[];
}

/** The bottom and top of a tint's height range, in meters. */
export interface HeightRamp {
  low: number;
  high: number;
}

/** The scales a ground is drawn at. */
export type GroundScale = 'field' | 'county' | 'region' | 'continent';

/** One playable chapter. */
export interface Chapter {
  id: string;
  day: string;
  /** The act the chapter belongs to, such as "Day 1". The rail groups chapters by it. */
  act?: string;
  /** The chip's timed labels in rising time. The latest at scene time replaces day on the chip. */
  clock?: ClockLabel[];
  title: string;
  kicker: string;
  /** The origin of the chapter's own meter frame. Absent, the scene's. */
  frame?: LatLon;
  /** The ground the chapter is drawn on. Absent, the scene's. When the next chapter's ground
   * differs, the stage changes the map behind the title card. */
  ground?: SceneGround;
  endMs: number;
  sentences: Sentence[];
  pieces: Piece[];
  fixtures?: Fixture[];
  names?: GroundName[];
  guns?: Gun[];
  marks?: Mark[];
  /** Names that stand for several pieces at once, such as a corps whose brigades are drawn apart. */
  groups?: GroupName[];
  /** The shape some of the pieces take once one side has closed round the other. */
  ring?: Ring;
  /** A chart that sets the armies' sizes side by side over the dimmed map. */
  chart?: SizeChart;
  effects?: Effect[];
  intents?: Intent[];
  holds?: Hold[];
  /** A stretch when part of the sun is covered, which dims the ground a little from `from` and eases
   * back from `to`. */
  shade?: { from: number; to: number; row: string; ruling?: string };
  places?: Place[];
  /** Columns that march along dated towns, each drawn as a headed ribbon. */
  routes?: MarchRoute[];
  /** The far place a corner card shows while the chapter plays. */
  far?: FarPlace;
  /** A line the stage adds to the sources credit while the chapter plays, such as where the
   * sources disagree. */
  note?: string;
  /** The text the chapter quotes from, which the viewer may read or hear whole. */
  document?: SceneDocument;
  camera: Camera;
}

/** The shape the bodies of two sides take once one has closed round the other: one body in the middle, and
 * the rest as arcs round it. Each arc keeps its piece's name, colors, and pattern. */
export interface Ring {
  id: string;
  /** come is the window in which the bodies bend from their own places into the ring. */
  come: [number, number];
  /** keys places the middle: len is its whole width, depth its whole height, and face the way its height
   * runs. */
  keys: Key[];
  middle: {
    piece: string;
    /** thins is the window in which what is left of the middle thins, from its edge inward. */
    thins?: [number, number];
  };
  /** arcs holds the bodies round the middle, counterclockwise. from is where each starts, in degrees from
   * the ring's right end, and each reaches to where the next starts. */
  arcs: { piece: string; from: number }[];
  /** leaks holds the seams that some of the men in the middle get out through. */
  leaks?: RingLeak[];
}

/** Bodies of two armies set side by side, apart from the ground: the map dims under them, and they stand
 * in two rows, foot above and horse below, all facing up the screen. The first side named stands on the
 * left. */
export interface SizeChart {
  /** from is when the map starts to dim, and to when the chart starts to go. */
  from: number;
  to: number;
  /** personM2 is the ground each person takes in every body, in square meters, so sizes compare by eye. */
  personM2: number;
  bodies: SizeBody[];
}

/** One body of a size chart. It is as wide as its people and its depth make it. */
export interface SizeBody extends Cited {
  name: string;
  side: string;
  kind: 'foot' | 'horse';
  people: number;
  /** deep is its depth in meters, the same for both bodies of a kind. */
  deep: number;
  /** at is when it comes in. */
  at: number;
}

/** A few men who run out of a ring through one of its seams, thinly, and fade as they go. */
export interface RingLeak {
  /** seam is the arc whose start the seam lies at, counted from 0. */
  seam: number;
  from: number;
  ms: number;
  /** reach is how far past the ring's outer edge they show, in meters. */
  reach: number;
  row?: string;
  ruling?: string;
}

/** One name for several pieces of one side. It shows beside them at full strength while any of them
 * shows, however faint they are drawn. */
export interface GroupName {
  id: string;
  name: string;
  /** The ids of the pieces the name stands for. */
  pieces?: string[];
  /** The ids of the batteries the name stands for. */
  guns?: string[];
  /** Windows when the name shows: [from, to], or [from, to, in, out] with its own fades in ms. */
  named: ([number, number] | [number, number, number, number])[];
  /** True when the name shows only on a screen wider than a phone. */
  wideLabel?: boolean;
  /** True when the name shows only on a phone, where another group names the same men on a wider
   * screen. */
  phoneLabel?: boolean;
  /** True when the name shows only right beside its pieces, never at the end of a lead line, such
   * as where the line would set it against another unit. */
  near?: boolean;
}

/** A column's march, drawn as a headed ribbon along the towns it reached. Each town is placed and
 * dated by a source row. The path between two towns is drawn by us, and the stage says so. */
export interface MarchRoute {
  id: string;
  /** The label at the ribbon's head. */
  name: string;
  side: string;
  /** The towns the column reached, in rising time. */
  towns: RouteTown[];
  /** Windows as [from, to] when the name shows at the head. Absent, it always shows. */
  named?: [number, number][];
  /** The name the column takes from t on, such as when its commander changes. It comes up in the
   * old name's place. */
  renamed?: { t: number; name: string; row: string };
  /** The ribbon's opacity as [time, opacity] keys, linear between. Its town dots and its name stay
   * at full strength. */
  alpha?: [number, number][];
  /** Set, the route draws no names and no dots for its towns, since the chapter's places name what
   * the voice says, and its note shows only while the route does. */
  bare?: boolean;
}

/** A town a march route reaches when its head gets there. */
export interface RouteTown {
  /** The town's name as it was in its day. */
  name: string;
  at: LatLon;
  /** When the ribbon's head reaches the town. */
  t: number;
  row: string;
  /** Windows as [from, to] when the town's name ranks over route and unit names, so a crowded
   * frame keeps it. */
  priority?: [number, number][];
}

/** A place too far away for the map, shown on a corner card with its date and a small locator,
 * from from until until. The end card's one far place uses the same card. */
export interface FarPlace extends Cited {
  text: string;
  /** The day as the card shows it, such as "July 4, 1863". */
  date: string;
  at: LatLon;
  from: number;
  until: number;
}

/** One line of narration and its clip. */
export interface Sentence {
  at: number;
  text: string;
  /** The words sent to the voice when they differ from the caption, such as a year spelled out. */
  say?: string;
  clip?: string;
  /** Whose words the sentence gives, shown small under it in the caption while it runs. */
  credit?: string;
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

/** The line era's kinds, which Gettysburg proved, mass: an army that fights as one loose body with no
 * ranks, and ribbon: one that fights shoulder to shoulder and whose front bends. */
export type LineKind = 'foot' | 'horse' | 'guns' | 'staff' | 'mass' | 'ribbon';
/** What a ribbon shows inside its edge: the files of a close body, companies in two tones, or a solid
 * body in three parts. */
export type RibbonGrain = 'files' | 'companies' | 'parts';
/** The way a body walks from from to to, drawn as a band behind it. Each place along it fades over ms once the
 * body has passed, and what is left goes 4 s after to. */
export interface Trail {
  from: number;
  to: number;
  ms: number;
}
/** A window in which part of a close body's straight lines break into small blocks that turn to face
 * outward. They stay broken after it. */
export interface RibbonBreak extends Cited {
  from: number;
  to: number;
  /** The stretch of the front that breaks, as two shares from 0 at the body's right end to 1 at its left. */
  part: [number, number];
}
/** The side of a ribbon that its light line shows on, as it faces. */
export type RibbonFace = 'front' | 'left' | 'right';
/** How a body draws when its piece asks for more than its kind's plain bar: a body of horse as troops, a
 * bar with a zigzag along it whose points become a wedge for each troop up close, or as riders, loose ones
 * that keep no order, and a body of foot as skirmishers, a thin row of dots that throws as it fights. */
export type PieceLook = 'troops' | 'riders' | 'skirmishers';
/** The 1914 kit's kinds: companies as small bars, armor and trucks, landing craft, warships, strongpoints
 * as their casemates, pillboxes, and pits, and obstacle belts as rows of obstacles. */
export type KitKind = 'company' | 'armor' | 'craft' | 'warship' | 'strongpoint' | 'obstacles';
export type PieceKind = LineKind | KitKind;
export type Ease = 'inout' | 'march' | 'stop' | 'linear';
export type StateKind = 'fight' | 'waver' | 'broken' | 'surrendered' | 'burning' | 'pinned';

/** A body of troops with timed keys. */
export interface Piece {
  id: string;
  name: string;
  side: string;
  kind: PieceKind;
  /** class when no row gives a frontage, row when one does, and figure for one person drawn as one
   * figure at a fixed size on the screen, so they can be told from a body and followed. */
  sized: 'class' | 'row' | 'figure';
  keys: Key[];
  /** Opacity keys as [time, opacity], linear between. */
  alpha?: [number, number][];
  states?: PieceState[];
  /** companies is how many companies a ribbon stands in, the same in every chapter. It is worked out when the
   * scene loads and is never in the file. */
  companies?: number;
  /** Windows when the name shows: [from, to], or [from, to, in, out] with its own fades in ms. */
  named?: ([number, number] | [number, number, number, number])[];
  /** Windows as [from, to] when a foot or horse body's edge draws bright, while the words speak of it
   * among others. */
  lit?: [number, number][];
  /** The piece trails a wake from its first key to its body. */
  wake?: boolean;
  /** trail is the way the body walks for a while, drawn as a band behind it that fades. */
  trail?: Trail;
  /** The picture a kit piece draws, from its kind's set in kit.ts: sherman or sherman-dd for
   * armor, lcvp, lct, or lci for craft, destroyer or battleship for a warship, casemate, h677,
   * pillbox, mg-pit, tobruk, gun-pit, mortar-pit, or shelter for a strongpoint's part, and hedgehog, belgian-gate, or log-ramp for an obstacle belt
   * drawn as a scatter of that obstacle. A company and a plain belt have none, and a strongpoint
   * with none is a dark work. For a vehicle or ship the key's depth is
   * its length and len its beam. */
  art?: string;
  /** margin is, for a company the rows place only by beach sector, how far either way along its
   * front the row allows it to be, in meters. Such a company draws as a soft span of that reach,
   * not as a bar at one point. */
  margin?: number;
  /** strength is how many people a mass holds, which sets the ground each of its keys covers. */
  strength?: number;
  /** symbol is true for a mass that is a sign on a far view's map: its size is ours and covers no
   * measured ground, so it has no strength. */
  symbol?: boolean;
  /** soft is true when a mass's place comes from words alone, so its edge draws soft. */
  soft?: boolean;
  /** post names the strongpoint a work is a part of. On a phone the works of one post that cover
   * each other draw as one mark. */
  post?: string;
  /** figures is how many people a mass draws one by one, for a few seen far off. The number and the
   * room they stand in are ours, so it has no strength. */
  figures?: number;
  /** grain is what a ribbon shows inside its edge. */
  grain?: RibbonGrain;
  /** breaks is when parts of a close ribbon's straight lines break into small blocks. */
  breaks?: RibbonBreak[];
  /** look is how a body draws in place of its kind's plain bar. Absent, it draws the bar. */
  look?: PieceLook;
}

/** A window in which a piece fights, wavers, breaks, surrenders, burns, or is pinned. States overlap: fight
 * adds, broken overrides waver (fray full, sway frozen), surrendered overrides all, and burning, on
 * a kit vehicle, ship, or work, adds flames to whatever else holds. Pinned is a mass held by fire:
 * its front stalls, settles, and thins. */
export interface PieceState extends Cited {
  kind: StateKind;
  from: number;
  to: number;
  /** Waver and pinned only: milliseconds it takes to come in after from and to go out after to. */
  ramp?: number;
  /** Waver only: degrees the line rocks to either side. */
  sway?: number;
  /** Waver only: the line sheds stragglers to the rear. */
  stragglers?: boolean;
  /** Broken only: how many pieces the body splits into. Absent, it frays and fades whole. */
  shards?: number;
  /** Broken only: the unit keeps its name inside its named windows while broken. */
  named?: boolean;
  /** A company's waver only: the share of it lost across the waver, 0 to 1, drawn as parts of
   * its block going out one by one. */
  losses?: number;
  /** A company's waver only: where along its front the losses fall first, from -0.5 at its left
   * end to 0.5 at its right, facing its front. */
  lossAt?: number;
  /** Fight only: the part of the front that fires, as two shares from -0.5 at the line's right end
   * to 0.5 at its left, facing its front. Absent, the whole front fires. */
  firing?: [number, number];
  /** Fight only: the body fires from its rear as well as its front, as people back to back do. */
  both?: boolean;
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
  /** Mass only: how far the body has come apart, from 0, one close body, to 1, people spread over the
   * ground round whoever still holds out among them. */
  loose?: number;
  /** Ribbon only: seven points of its front from its right end to its left as it faces, each as meters
   * along the front and meters ahead of its place. */
  front?: [number, number][];
  /** Ribbon only: how deep the body is behind each of those points, in meters. */
  depths?: number[];
  /** Ribbon only: the side it faces the enemy with. It defaults to front. A new side's light line comes
   * up over the 1.5 s before the key. */
  faces?: RibbonFace;
  /** Ribbon of files or companies only: the ground open between its companies side by side, as a share of
   * a company and its room, from 0.1 to 0.8. It eases from key to key, so a body closes up or opens out.
   * Absent, they stand as close as the grain does. */
  gap?: number;
}

/** A fixed work on the ground. */
export interface Fixture extends Cited {
  id: string;
  kind: string;
  line?: LatLon[];
  at?: LatLon;
  label?: string;
  /** Where the label stands on a screen wider than a phone, when the ground at at is taken. */
  wideAt?: LatLon;
  /** True when a held line's label shows only on a screen wider than a phone, which has no room for it. */
  wideLabel?: boolean;
  /** Windows as [from, to] when the label shows. Absent, it always shows. */
  labels?: [number, number][];
  /** The side whose work a fire trench, antitank wall, or wire is, or whose held line or camp it is,
   * which sets its color. */
  side?: string;
  /** How wide a camp is along its front and how deep behind it, in meters. */
  size?: [number, number];
  /** The way a camp's front faces, in degrees with 0 east and 90 north. */
  facing?: number;
  /** held when the line is the position a side holds, drawn in its side color. Absent, works. */
  role?: 'held';
  /** A held line's changes in rising time. Between them the line holds. */
  states?: HeldState[];
  /** The ground a burial plot covers on its cemetery's plan. */
  wedge?: PlotWedge;
  /** How many a burial plot holds when full: one headstone each. */
  graves?: number;
  /** When a burial plot's or a camp's outline draws on, a track is cut, a road lights or a trail is
   * traced from its first point to its last, or a camp's tents go up, as [from, to]. Absent, it is
   * there from the start. */
  laid?: [number, number];
  /** When a camp's tents come down, or a trail or a camp's outline fades, as [from, to], after which
   * the ground is bare. */
  gone?: [number, number];
  /** A burial plot's rises in rising time. Between them the plot holds its share. */
  fills?: PlotFill[];
  /** Windows as [from, to] when a trench or a fence draws brighter, or a ring runs out from a city, while a
   * sentence speaks of it. */
  lit?: [number, number][];
}

/** A section of a cemetery laid out in rings: the ground between two distances from a center and
 * two sides. Each side is its bearing in degrees at the inner and at the outer edge, so a side cut
 * straight across the rings holds its slant. */
export interface PlotWedge {
  center: LatLon;
  /** The inner and outer edge, in meters from the center. */
  r: [number, number];
  from: [number, number];
  to: [number, number];
  /** How many curved rows of graves it holds. */
  rows: number;
}

/** One rise of a burial plot's filled share across from to to. The share it reaches lasts. */
export interface PlotFill extends Cited {
  from: number;
  to: number;
  share: number;
}

/** A text the chapter quotes from, offered whole from from until until and on the end card: a
 * link, read, to the copy at url, and a reading of that copy, hear, the viewer starts by choice. */
export interface SceneDocument extends Cited {
  read: string;
  url: string;
  hear: string;
  clip: string;
  text: string;
  from: number;
  until: number;
}

/** One change to a held line across from to to. What it leaves lasts: a formed line stays
 * formed, a bend stays bent, a gap stays open, a faded line is gone. A line forms from its first
 * point to its last. A bend moves the points to line, point for point. A break opens gap, as
 * shares of the line's length from its first point, from its middle outward. A fade takes the
 * whole line and its name out together, or with a gap only that part of the line. */
export interface HeldState extends Cited {
  kind: 'forming' | 'bent' | 'broken' | 'fading';
  from: number;
  to: number;
  line?: LatLon[];
  gap?: [number, number];
}

/** A name laid along the ground between two points. */
export interface GroundName {
  kind: string;
  a: LatLon;
  b: LatLon;
  at?: LatLon;
  text: string;
  /** The name's size in px, for one that must stand out. It is then drawn lighter too. Absent, it takes
   * the size of its kind. */
  size?: number;
  /** The windows when the name shows. None means it always shows. */
  labels?: [number, number][];
}

/** A battery. */
export interface Gun extends Cited {
  id: string;
  side: string;
  at: LatLon;
  face: number;
  /** When the battery falls to side, which turns it to that side's color over a short fade. */
  taken?: { t: number; side: string } & Cited;
  /** When one of the battery's four guns fades from the map, for a source that has fewer taken than
   * were posted. It is gone by the time the rest are taken. */
  lost?: { from: number; to: number } & Cited;
  /** When the battery reaches its place and fades onto the map, as [from, to]. Absent, it stands
   * there from the chapter's start. */
  come?: [number, number];
  /** When the battery fades from the map, as [from, to], once the words have said it is taken or
   * its source has it leave the place. Absent, it stays to the chapter's end. */
  gone?: [number, number];
  /** Where the battery rolls in from across come, in place of fading in where it stands. */
  from?: LatLon;
  /** Where the battery rolls out to across gone, in place of fading out where it stands. */
  to?: LatLon;
}

/** An event at a point. */
export interface Mark extends Cited {
  id: string;
  kind: string;
  /** The side whose color a dot is drawn in. */
  side?: string;
  /** The cited place of the event, where the symbol rests. */
  at: LatLon;
  /** The piece the label rides above while it shows. */
  piece?: string;
  /** When the event happens and the symbol appears. */
  t: number;
  label?: string;
  /** Windows as [from, to] when the label shows. A mark with windows and no label ends with the last. */
  labels?: [number, number][];
  person?: { name: string; link: string };
  /** A person mark's badge ends with its label's last window, rather than staying to the
   * chapter's end. */
  badgeEnds?: boolean;
  /** True when the label tries the spot over the mark first, where a unit's name wants the side. */
  labelOver?: boolean;
  /** True when the label never lies on a unit: it takes a line to the nearest clear spot, and hides while
   * there is none. */
  labelClear?: boolean;
}

/** Smoke at a gun on a schedule, one shot that bites a piece's front, a warship's fire on a
 * point, a flight of aircraft that flies a route to a target and, unless returns is false,
 * comes home, smoke that hangs along a line, dust on the wind, a wash of a side's color over a region,
 * fire into a piece, or surf along the water's edge. */
export type Effect =
  | { kind: 'gunfire'; gun: string; from: number; every: number; count: number }
  | { kind: 'salvo'; gun: string; piece: string; t: number; u: number }
  | NavalFire
  | Sortie
  | Smoke
  | Dust
  | Wash
  | Fire
  | Surf;

/** Naval gunfire: count shots from a warship piece at a point, one every every ms from from. */
export interface NavalFire extends Cited {
  kind: 'naval';
  piece: string;
  at: LatLon;
  from: number;
  every: number;
  count: number;
}

/** An air sortie: count aircraft of one art fly in a V along route, from its first point to its
 * last, where they strike, across ms from from. A flight that returns spends half of ms going
 * out and half coming home. */
export interface Sortie extends Cited {
  kind: 'sortie';
  side: string;
  art: string;
  count: number;
  route: LatLon[];
  from: number;
  ms: number;
  returns?: boolean;
}

/** Smoke that lies along route, drifting in its order, risen at from and cleared by from + ms. */
export interface Smoke extends Cited {
  kind: 'smoke';
  route: LatLon[];
  from: number;
  ms: number;
}

/** A soft wash of side's color over the region route goes round, up from from. It stays for ms, or to the
 * chapter's end with none. */
export interface Wash extends Cited {
  kind: 'wash';
  side: string;
  route: LatLon[];
  from: number;
  ms?: number;
}

/** Dust that rises along route from from for ms and drifts on the wind, its middle toward at. */
export interface Dust extends Cited {
  kind: 'dust';
  route: LatLon[];
  at: LatLon;
  from: number;
  ms: number;
}

/** Surf that breaks along route, the water's edge with the land on its right, from from for ms. On
 * a rising tide, rise holds the edge at later times, point for point with route; the edge moves
 * evenly from one to the next and holds at the last, and open water covers the sand between it
 * and the flood line. */
export interface Surf extends Cited {
  kind: 'surf';
  route: LatLon[];
  from: number;
  ms: number;
  rise?: { t: number; route: LatLon[] }[];
  flood?: LatLon[];
}
/** Fire into a piece from from for ms, one shot every every ms: tracer from a machine gun, a
 * shell from a gun, or indirect mortar or artillery bursts that fall with no line. Machine-gun
 * and gun fire come from piece, or from at when no piece stands there. Fire with land falls on
 * open ground instead of a piece, each shot somewhere within spread meters of land. Musket fire
 * crosses both ways between piece and target, each body's dots in its side's color, at the
 * engine's own rate, so it sets no every. With oneWay only piece fires and target does not
 * answer. */
export interface Fire extends Cited {
  kind: 'fire';
  weapon: 'mg' | 'gun' | 'indirect' | 'musket';
  oneWay?: boolean;
  piece?: string;
  at?: LatLon;
  target?: string;
  land?: LatLon;
  spread?: number;
  from: number;
  ms: number;
  every?: number;
}
/** A dashed line from a piece to where it means to go. */
export interface Intent extends Cited {
  piece: string;
  to: LatLon;
  from: number;
  until: number;
  /** label says what the line is, in small map lettering beside it while it shows. */
  label?: string;
}

/** A freeze of scene time. */
export interface Hold {
  t: number;
  ms: number;
}

/** A place name on the wider field. */
export interface Place {
  at: LatLon;
  /** Where the name stands on a screen wider than a phone, when a phone has no room for it there. */
  wideAt?: LatLon;
  /** Where the name's words stand when units cover the place itself, tied back to it by a short
   * line that ends in a dot. */
  words?: LatLon;
  text: string;
  size?: number;
  /** The windows when the name shows. None means it always shows. */
  labels?: [number, number][];
  /** True when the name stands at the screen edge nearest the place, with an arrow, while a
   * sentence says it and the place is out of view. */
  edge?: boolean;
  /** True when the name shows only on a screen wider than a phone, which has no room for it. */
  wideLabel?: boolean;
  /** True when the name stands just right of its point at every screen size. */
  beside?: boolean;
}

/** A camera position. */
export interface Rig {
  c: LonLat;
  z: number;
  p: number;
  b: number;
  /** n is how hard a narrow screen pulls this rig's zoom out, in place of the chapter's narrow. */
  n?: number;
  /** nc is the center a narrow screen frames instead of c, for a view too wide for a phone. */
  nc?: LonLat;
  /** m is how hard a middle screen, wider than a phone and narrower than a desk's stage, pulls this
   * rig's zoom out. At 1 it shows the whole width the desk shows. */
  m?: number;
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
  /** words is the start of each spoken word in ms from the clip's start, in order, when the clip
   * has word times. */
  words?: number[];
}
