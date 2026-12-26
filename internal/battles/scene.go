package battles

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strconv"

	"github.com/dcadolph/battlesight/internal/sheetfit"
)

// Scene is one battle's curated scene: the ground it is drawn on, its sides, and its chapters.
// Times are milliseconds from the start of a chapter, places are latitude and longitude, facing
// is degrees with 0 east and 90 north, and lengths are meters.
type Scene struct {
	// BattleID is the catalog id of the battle the scene belongs to.
	BattleID string `json:"battleId"`
	// Version is the scene file format version.
	Version int `json:"version"`
	// Frame is the origin of the local meter frame the engine draws in.
	Frame LatLon `json:"frame"`
	// Ground describes the terrain and the period layers under the scene.
	Ground SceneGround `json:"ground"`
	// Sides maps a side key such as "u" or "c" to its display data.
	Sides map[string]SceneSide `json:"sides"`
	// Decisive is the id of the chapter a war walk plays.
	Decisive string `json:"decisive,omitempty"`
	// Span is the whole battle's dates, such as "July 1 to 3, 1863", shown on the opening card
	// and beside the battle's name in the top bar.
	Span string `json:"span,omitempty"`
	// PartOf holds the catalog ids of the larger battles this one was part of, which the end card
	// never offers as the next battle.
	PartOf []string `json:"partOf,omitempty"`
	// Acts holds the day cards of the acts the chapters are grouped in, in the order the chapters
	// reach them.
	Acts []SceneAct `json:"acts,omitempty"`
	// Chapters holds the scene's chapters in viewing order.
	Chapters []Chapter `json:"chapters"`
}

// SceneAct is one act of a scene, such as "Day 1", and the card shown when play enters it.
type SceneAct struct {
	// Name is the act's name as chapters give it, and the rail's label over its chapters.
	Name string `json:"name"`
	// Card is the line the title card shows when play enters the act from another, such as
	// "Day three. Friday, July 3, 1863."
	Card string `json:"card"`
}

// ClockLabel is the day and hour the chapter's chip shows from a moment of scene time on.
type ClockLabel struct {
	// At is when the label takes over the chip.
	At int `json:"at"`
	// Text is the chip's words, such as "July 1 · about 10 a.m.".
	Text string `json:"text"`
	// Row is the source row the day and hour are read from.
	Row string `json:"row"`
	// FromSunrise is how many minutes after the battle day's sunrise the label starts, under 0
	// before it, for a battle whose sources give no hours and whose chip says the time of day in
	// words. It keeps the labels in order and never shows.
	FromSunrise *int `json:"fromSunrise,omitempty"`
}

// LatLon is a point as latitude then longitude.
type LatLon [2]float64

// LonLat is a point as longitude then latitude, the order the map camera uses.
type LonLat [2]float64

// SceneGround describes the terrain a scene is drawn on.
type SceneGround struct {
	// Low is the bottom of the field's own height range in meters.
	Low float64 `json:"low"`
	// High is the top of the field's own height range in meters.
	High float64 `json:"high"`
	// Exaggeration is the terrain's vertical exaggeration.
	Exaggeration float64 `json:"exaggeration"`
	// Period names the GeoJSON bundle of period layers in the battle's public folder.
	Period string `json:"period,omitempty"`
	// Modern reports that the scene shows modern terrain and water only.
	Modern bool `json:"modern,omitempty"`
	// Heights names a folder of Terrarium height tiles in the battle's public folder, laid out as
	// z/x/y.png to zoom 14, read in place of the shared terrain tiles.
	Heights string `json:"heights,omitempty"`
	// Credit is the ground and placement credit line shown on the stage.
	Credit string `json:"credit"`
	// Scale is field, county, region, or continent: how wide the ground is, which sets how far from
	// the frame a place may lie and how fast a piece may move. Absent, it is field.
	Scale string `json:"scale,omitempty"`
	// Rivers names a GeoJSON file of river lines in the battle's public folder, cut from a modern
	// physical dataset that the credit names.
	Rivers string `json:"rivers,omitempty"`
	// Wide is the height ramp the tint takes in a far view, for a chapter that opens on a whole
	// country and then falls to one field. Absent, Low and High hold at every zoom.
	Wide *HeightRamp `json:"wide,omitempty"`
	// QuietFar draws the far view with fainter relief, thinner rivers, and a darker halo round place
	// names, so the names and signs lead.
	QuietFar bool `json:"quietFar,omitempty"`
	// Grass lays a fine, even grass grain over close ground, on softer relief.
	Grass bool `json:"grass,omitempty"`
	// Valley is the soft band over a river's flat valley floor, for a river whose old course is not
	// known.
	Valley *ValleyBand `json:"valley,omitempty"`
	// Dry draws the ground in dry summer colors, stubble and straw, in place of green.
	Dry bool `json:"dry,omitempty"`
	// WarmSun lays a little warm color over the ground while a low sun dims it.
	WarmSun bool `json:"warmSun,omitempty"`
	// Crag is the steep hill the battle turns on, drawn so it reads as a shape.
	Crag *Crag `json:"crag,omitempty"`
}

// ValleyBand is a pale band over the ground a river could have run on, faint and with no edge line.
type ValleyBand struct {
	// URL names the band's picture in the battle's public folder, cut by scripts/cut_valley.py.
	URL string `json:"url"`
	// Corners are the picture's corners: top left, top right, bottom right, and bottom left.
	Corners [4]LonLat `json:"corners"`
}

// Crag is a steep hill set apart from the ground around it by a lit side and a shaded side that meet
// at its crest. Its height is not raised.
type Crag struct {
	// Foot is the height of the foot in meters.
	Foot float64 `json:"foot"`
	// Line is the closed line the heights draw at the foot.
	Line []LatLon `json:"line"`
	// Crest is the high line of the hill in the heights, from end to end.
	Crest []LatLon `json:"crest"`
	// Row is the source row that names and places the hill.
	Row string `json:"row"`
}

// HeightRamp is the height range a tint is stretched over.
type HeightRamp struct {
	// Low is the bottom of the range in meters.
	Low float64 `json:"low"`
	// High is the top of the range in meters.
	High float64 `json:"high"`
}

// SceneSide is one side's display data.
type SceneSide struct {
	// Name is the side's display name.
	Name string `json:"name"`
	// Color is the side's color as #rrggbb, which tints its era kit pieces.
	Color string `json:"color,omitempty"`
	// Edge is the dark edge of the side's ribbons as #rrggbb, or empty for a dark shade of its color.
	Edge string `json:"edge,omitempty"`
	// Light is the line on the side its ribbons face as #rrggbb, or empty for a pale shade.
	Light string `json:"light,omitempty"`
	// Second is the second tone of a ribbon of companies as #rrggbb, or empty for a lighter shade.
	Second string `json:"second,omitempty"`
}

// Chapter is one playable chapter of a scene.
type Chapter struct {
	// ID is the chapter id, unique within the scene.
	ID string `json:"id"`
	// Day is the day the chapter happens, as shown on the opening card.
	Day string `json:"day"`
	// Act is the act the chapter belongs to, such as "Before", "Day 1", or "After". The rail
	// groups chapters by it.
	Act string `json:"act,omitempty"`
	// Clock holds the chip's timed labels in rising time. The latest at scene time replaces Day
	// on the chip.
	Clock []ClockLabel `json:"clock,omitempty"`
	// Title is the chapter title.
	Title string `json:"title"`
	// Kicker is the line under the title on the opening card.
	Kicker string `json:"kicker"`
	// Frame is the origin of the chapter's own meter frame. Absent, the chapter uses the scene's.
	Frame *LatLon `json:"frame,omitempty"`
	// Ground is the ground the chapter is drawn on. Absent, the chapter uses the scene's.
	Ground *SceneGround `json:"ground,omitempty"`
	// EndMs is the chapter length in milliseconds.
	EndMs int `json:"endMs"`
	// Sentences holds the narration in order.
	Sentences []Sentence `json:"sentences"`
	// Pieces holds the bodies that move through the chapter.
	Pieces []Piece `json:"pieces"`
	// Fixtures holds fixed works on the ground, such as a cut, a wall, or a copse.
	Fixtures []Fixture `json:"fixtures,omitempty"`
	// Names holds names laid along the ground, such as ridges, roads, and runs.
	Names []GroundName `json:"names,omitempty"`
	// Guns holds the batteries.
	Guns []Gun `json:"guns,omitempty"`
	// Marks holds events at a point, such as where a general fell.
	Marks []Mark `json:"marks,omitempty"`
	// Groups holds the names that stand for several pieces at once, such as a corps whose
	// brigades are drawn apart.
	Groups []GroupName `json:"groups,omitempty"`
	// Ring is the shape some of the pieces take once one side has closed round the other.
	Ring *Ring `json:"ring,omitempty"`
	// Chart sets the armies' sizes side by side over the dimmed map.
	Chart *SizeChart `json:"chart,omitempty"`
	// Effects holds smoke and fire.
	Effects []Effect `json:"effects,omitempty"`
	// Intents holds the dashed lines that show where a piece means to go.
	Intents []Intent `json:"intents,omitempty"`
	// Holds holds freezes of scene time.
	Holds []Hold `json:"holds,omitempty"`
	// Shade is a stretch when part of the sun is covered, which dims the ground a little.
	Shade *Shade `json:"shade,omitempty"`
	// Places holds the wider field's place names.
	Places []Place `json:"places,omitempty"`
	// Routes holds the columns that march along dated towns.
	Routes []MarchRoute `json:"routes,omitempty"`
	// Far is the far place a corner card shows while the chapter plays.
	Far *FarPlace `json:"far,omitempty"`
	// Note is a line the stage adds to the sources credit while the chapter plays, such as where
	// the sources disagree.
	Note string `json:"note,omitempty"`
	// Document is the text the chapter quotes from, which the viewer may read or hear whole.
	Document *Document `json:"document,omitempty"`
	// Camera holds the chapter's camera views, beats, and tilt windows.
	Camera Camera `json:"camera"`
}

// Sentence is one line of narration and its clip.
type Sentence struct {
	// At is when the sentence starts.
	At int `json:"at"`
	// Text is the sentence as shown in the caption, and as spoken unless Say is set.
	Text string `json:"text"`
	// Say is the words sent to the voice when they differ from the caption, such as a year spelled
	// out.
	Say string `json:"say,omitempty"`
	// Clip is the narration clip's file name in the battle's public folder.
	Clip string `json:"clip,omitempty"`
	// Credit names whose words the sentence gives, shown small under it in the caption while it runs.
	Credit string `json:"credit,omitempty"`
	// Refs links words of the text to marks, so a named person can be opened from the caption.
	Refs []SentenceRef `json:"refs,omitempty"`
}

// SentenceRef links words of a sentence to a mark about a person, or to a person the sentence
// names who has no mark.
type SentenceRef struct {
	// Text is the words that link, found once in the sentence.
	Text string `json:"text"`
	// Mark is the id of the mark the words link to, if any.
	Mark string `json:"mark,omitempty"`
	// Person is the person the words name, when no mark is about them.
	Person *Person `json:"person,omitempty"`
}

// Piece is a body of troops with timed keys.
type Piece struct {
	// ID is the piece id, unique within the chapter.
	ID string `json:"id"`
	// Name is the label shown on the piece.
	Name string `json:"name"`
	// Side is the side key.
	Side string `json:"side"`
	// Kind is foot, horse, guns, or staff for the line era, mass for an army that fights as one
	// loose body with no ranks, ribbon for a body that fights shoulder to shoulder and whose front
	// bends, or company, armor, craft, warship, strongpoint, or obstacles for the 1914 kit.
	Kind string `json:"kind"`
	// Sized is class when no row gives a frontage, row when one does, or figure for one person drawn
	// as one figure at a fixed size on the screen.
	Sized string `json:"sized"`
	// Keys holds the piece's places over time, in rising time.
	Keys []Key `json:"keys"`
	// Alpha holds opacity keys as time and opacity, linear between.
	Alpha [][2]float64 `json:"alpha,omitempty"`
	// States holds fight, waver, broken, surrendered, burning, and pinned windows.
	States []PieceState `json:"states,omitempty"`
	// Named holds the windows when the piece's name shows: [from, to], or [from, to, in, out]
	// with its own fade lengths in ms. A window without them fades 500 ms each way.
	Named [][]int `json:"named,omitempty"`
	// Lit holds the windows as [from, to] when a foot, horse, or ribbon's edge draws bright, while the
	// words speak of it among others.
	Lit [][2]int `json:"lit,omitempty"`
	// Wake reports that the piece trails a wake from its first key to its body.
	Wake bool `json:"wake,omitempty"`
	// Trail is the way the piece walks for a while, drawn as a band behind it that fades.
	Trail *Trail `json:"trail,omitempty"`
	// Art is the picture a kit piece draws, from its kind's set: sherman, sherman-dd, or truck for
	// armor, lcvp, lct, or lci for craft, and destroyer or battleship for a warship. A company,
	// a strongpoint, and an obstacle belt have none. For a vehicle or ship the key's Depth is its
	// length and Len its beam.
	Art string `json:"art,omitempty"`
	// Margin is, for a company the rows place only by beach sector, how far either way along its
	// front the row allows it to be, in meters. Such a company draws as a soft span of that
	// reach, not as a bar at one point.
	Margin float64 `json:"margin,omitempty"`
	// Strength is how many people a mass holds, which sets the ground each of its keys covers. No
	// other piece has one.
	Strength int `json:"strength,omitempty"`
	// Symbol reports that a mass is a sign on a far view's map: its size is ours and covers no
	// measured ground, so it has no strength.
	Symbol bool `json:"symbol,omitempty"`
	// Soft reports that a mass's place comes from words alone, so its edge draws soft.
	Soft bool `json:"soft,omitempty"`
	// Post names the strongpoint a work is a part of. On a phone the works of one post that cover
	// each other draw as one mark.
	Post string `json:"post,omitempty"`
	// Figures is how many people a mass draws one by one, for a few seen far off. The number and the
	// room they stand in are ours, so it has no strength.
	Figures int `json:"figures,omitempty"`
	// Grain is what a ribbon shows inside its edge: files for a close body, companies for companies
	// in two tones, or parts for a solid body in three.
	Grain string `json:"grain,omitempty"`
	// Breaks holds the windows in which parts of a close ribbon's straight lines break into small
	// blocks that face outward.
	Breaks []RibbonBreak `json:"breaks,omitempty"`
	// Look is how a body draws in place of its kind's plain bar: troops for a body of horse as a bar
	// with a zigzag along it, whose points become a wedge for each troop up close, riders for loose
	// ones that keep no order, or skirmishers for a body of foot as a thin row of dots that throws
	// as it fights. Empty is the bar.
	Look string `json:"look,omitempty"`
}

// Trail is a stretch of a piece's way that shows behind it as a band. It follows every turn the piece takes.
type Trail struct {
	// From is when the piece starts to leave it.
	From int `json:"from"`
	// To is when the piece stops leaving it. What is left goes over 4 s from then.
	To int `json:"to"`
	// Ms is how long each place along it takes to fade once the piece has passed.
	Ms int `json:"ms"`
}

// Key is a piece's place at one time.
type Key struct {
	// T is the key's time.
	T int `json:"t"`
	// Lat is the latitude of the piece's center.
	Lat float64 `json:"lat"`
	// Lon is the longitude of the piece's center.
	Lon float64 `json:"lon"`
	// Face is the direction the front faces.
	Face float64 `json:"face"`
	// Len is the frontage in meters, before salvo losses.
	Len float64 `json:"len"`
	// Depth is the depth in meters, before salvo losses.
	Depth float64 `json:"depth"`
	// Via is the control point of a curved path to this key. The path bends toward it and does
	// not pass through it, and the piece faces along the curve.
	Via *LatLon `json:"via,omitempty"`
	// Pivot is the point the piece turns about on its way to this key, with any ease.
	Pivot *LatLon `json:"pivot,omitempty"`
	// Ease is how the piece arrives: inout, march, stop, or linear.
	Ease string `json:"ease,omitempty"`
	// Loose is how far a mass has come apart, from 0, one close body, to 1, people spread over the
	// ground round whoever still holds out among them.
	Loose float64 `json:"loose,omitempty"`
	// Front holds the seven points of a ribbon's front from its right end to its left as it faces,
	// each as meters along the front and meters ahead of the key's place.
	Front [][2]float64 `json:"front,omitempty"`
	// Depths holds how deep a ribbon is behind each of those points, in meters.
	Depths []float64 `json:"depths,omitempty"`
	// Faces is the side a ribbon meets the enemy with: front, left, or right. It is front when empty.
	Faces string `json:"faces,omitempty"`
	// Gap is the ground open between a ribbon's companies side by side, as a share of a company and
	// its room, or 0 where they stand as close as its grain does.
	Gap float64 `json:"gap,omitempty"`
	// Row is the source row the key is read from.
	Row string `json:"row,omitempty"`
	// Ruling is the owner ruling that set the key when no row does.
	Ruling string `json:"ruling,omitempty"`
}

// PieceState is a window in which a piece fights, wavers, breaks, surrenders, burns, or is pinned.
type PieceState struct {
	// Kind is fight, waver, broken, surrendered, burning, or pinned, which is a mass held by fire.
	Kind string `json:"kind"`
	// From is when the state starts.
	From int `json:"from"`
	// To is when the state ends.
	To int `json:"to"`
	// Ramp is how many milliseconds a waver or a pinned state takes to come in after From and to go
	// out after To.
	Ramp int `json:"ramp,omitempty"`
	// Sway is how many degrees a wavering line rocks to either side.
	Sway float64 `json:"sway,omitempty"`
	// Stragglers reports that a wavering line sheds stragglers to the rear.
	Stragglers bool `json:"stragglers,omitempty"`
	// Shards is how many pieces a broken body splits into, or 0 when it frays and fades whole.
	Shards int `json:"shards,omitempty"`
	// Named reports that a broken unit keeps its name inside its named windows.
	Named bool `json:"named,omitempty"`
	// Losses is the share of a wavering company lost across the waver, from 0 to 1, drawn as
	// parts of its block going out one by one.
	Losses float64 `json:"losses,omitempty"`
	// LossAt is where along a wavering company's front its losses fall first, from -0.5 at its
	// left end to 0.5 at its right, facing its front.
	LossAt float64 `json:"lossAt,omitempty"`
	// Firing is the part of a fighting line's front that fires, as two shares from -0.5 at its right
	// end to 0.5 at its left, facing its front, or nil when the whole front fires.
	Firing []float64 `json:"firing,omitempty"`
	// Both reports that a fighting body fires from its rear as well as its front, as people back to
	// back do.
	Both bool `json:"both,omitempty"`
	// Row is the source row the state is read from.
	Row string `json:"row,omitempty"`
	// Ruling is the owner ruling that set the state.
	Ruling string `json:"ruling,omitempty"`
}

// Fixture is a fixed work on the ground.
type Fixture struct {
	// ID is the fixture id, unique within the chapter.
	ID string `json:"id"`
	// Kind is the fixture kind, such as trench, wall, fence, copse, house, or a side's fire-trench,
	// antitank-wall, or wire, or a track cut into the ground, or the tents of a camp, or a camp's
	// outline, or a town in ruins.
	Kind string `json:"kind"`
	// Line holds the fixture's points when it is a line or an area.
	Line []LatLon `json:"line,omitempty"`
	// At is the fixture's point when it is a single place.
	At *LatLon `json:"at,omitempty"`
	// Label is the fixture's name on the ground.
	Label string `json:"label,omitempty"`
	// WideAt is where the label stands on a screen wider than a phone, when the ground at At is
	// taken by other names.
	WideAt *LatLon `json:"wideAt,omitempty"`
	// WideLabel is true when a held line's label shows only on a screen wider than a phone, which
	// has no room for it.
	WideLabel bool `json:"wideLabel,omitempty"`
	// Labels holds the windows when the label shows. None means it always shows.
	Labels [][2]int `json:"labels,omitempty"`
	// Row is the source row the fixture is read from.
	Row string `json:"row,omitempty"`
	// Ruling is the owner ruling that set the fixture when no row does.
	Ruling string `json:"ruling,omitempty"`
	// Side is the side whose work a fire trench, antitank wall, or wire is, or whose held line or
	// camp it is, which sets its color.
	Side string `json:"side,omitempty"`
	// Size is how wide a camp is along its front and how deep behind it, in meters.
	Size *[2]float64 `json:"size,omitempty"`
	// Facing is the way a camp's front faces, in degrees with 0 east and 90 north.
	Facing float64 `json:"facing,omitempty"`
	// Role is held when the line is the position a side holds, drawn in its side color, or empty
	// for works. A held line has no kind.
	Role string `json:"role,omitempty"`
	// States holds a held line's changes in rising time. Between them the line holds.
	States []HeldState `json:"states,omitempty"`
	// Wedge is the ground a burial plot covers on its cemetery's plan.
	Wedge *PlotWedge `json:"wedge,omitempty"`
	// Graves is how many a burial plot holds when it is full: one headstone each.
	Graves int `json:"graves,omitempty"`
	// Laid is the window in which a burial plot's or a camp's outline draws on, a track is cut, or a
	// camp's tents go up. Absent, it is there from the chapter's start.
	Laid *[2]int `json:"laid,omitempty"`
	// Gone is the window in which a camp's tents come down, or a trail or a camp's outline fades,
	// after which the ground is bare.
	Gone *[2]int `json:"gone,omitempty"`
	// Fills holds a burial plot's rises in rising time. Between them the plot holds its share.
	Fills []PlotFill `json:"fills,omitempty"`
	// Lit holds the windows when a trench or a fence draws brighter, or a ring runs out from a city,
	// while a sentence speaks of it.
	Lit [][2]int `json:"lit,omitempty"`
}

// PlotWedge is a section of a cemetery laid out in rings: the ground between two distances from a
// center and two sides. Each side is its bearing in degrees at the inner and at the outer edge, so
// a side cut straight across the rings holds its slant.
type PlotWedge struct {
	// Center is the point the rings run around.
	Center LatLon `json:"center"`
	// R is the inner and the outer edge, in meters from the center.
	R [2]float64 `json:"r"`
	// From is the first side's bearing at the inner and the outer edge.
	From [2]float64 `json:"from"`
	// To is the second side's bearing at the inner and the outer edge.
	To [2]float64 `json:"to"`
	// Rows is how many curved rows of graves the section holds.
	Rows int `json:"rows"`
}

// PlotFill is one rise of a burial plot's filled share across a window of scene time. The share
// it reaches lasts after the window.
type PlotFill struct {
	// From is when the rise starts.
	From int `json:"from"`
	// To is when the share is reached.
	To int `json:"to"`
	// Share is the share of the plot's graves filled at To, from 0 to 1.
	Share float64 `json:"share"`
	// Row is the source row the share is read from.
	Row string `json:"row,omitempty"`
	// Ruling is the owner ruling that set the share when no row does.
	Ruling string `json:"ruling,omitempty"`
}

// HeldState is one change to a held line across a window of scene time. What the change leaves
// lasts after the window: a formed line stays formed, a bend stays bent, a gap stays open, and a
// faded line, or the part of it that faded, is gone.
type HeldState struct {
	// Kind is forming, bent, broken, or fading.
	Kind string `json:"kind"`
	// From is when the change starts.
	From int `json:"from"`
	// To is when the change is complete.
	To int `json:"to"`
	// Line is a bend's new shape, point for point with the held line's own points.
	Line []LatLon `json:"line,omitempty"`
	// Gap is a break's opening as shares of the line's length from its first point, such as
	// [0.4, 0.5]. The gap opens from its middle outward. On a fade it is the part of the line that
	// goes, and the whole line and its name go without one.
	Gap *[2]float64 `json:"gap,omitempty"`
	// Row is the source row the change is read from.
	Row string `json:"row,omitempty"`
	// Ruling is the owner ruling that set the change when no row does.
	Ruling string `json:"ruling,omitempty"`
}

// GroundName is a name laid along the ground between two points.
type GroundName struct {
	// Kind is ridge, road, run, or another feature kind.
	Kind string `json:"kind"`
	// A is the start of the line the name is laid along.
	A LatLon `json:"a"`
	// B is the end of the line the name is laid along.
	B LatLon `json:"b"`
	// At is where the name is drawn, when it is not the middle of A and B.
	At *LatLon `json:"at,omitempty"`
	// Text is the name.
	Text string `json:"text"`
	// Size is the name's size in px on the screen, for one that must stand out. It is then drawn
	// lighter too. Absent, it takes the size of its kind.
	Size float64 `json:"size,omitempty"`
	// Labels holds the windows when the name shows. None means it always shows.
	Labels [][2]int `json:"labels,omitempty"`
}

// Gun is a battery.
type Gun struct {
	// ID is the battery id, unique within the chapter.
	ID string `json:"id"`
	// Side is the side key.
	Side string `json:"side"`
	// At is the battery's place.
	At LatLon `json:"at"`
	// Face is the direction the guns face.
	Face float64 `json:"face"`
	// Row is the source row the battery is read from.
	Row string `json:"row,omitempty"`
	// Ruling is the owner ruling that set the battery when no row does.
	Ruling string `json:"ruling,omitempty"`
	// Taken is when the battery falls to the other side, which turns it to that side's color.
	Taken *GunTaken `json:"taken,omitempty"`
	// Lost is when one of the battery's four guns fades from the map, for a source that has fewer taken
	// than were posted.
	Lost *GunLost `json:"lost,omitempty"`
	// Come is when the battery reaches its place and fades onto the map, as [from, to]. Absent, it
	// stands there from the chapter's start.
	Come *[2]int `json:"come,omitempty"`
	// Gone is when the battery fades from the map, as [from, to], once the words have said it is
	// taken or its source has it leave the place. Absent, it stays to the chapter's end.
	Gone *[2]int `json:"gone,omitempty"`
	// From is where the battery rolls in from across Come, in place of fading in where it stands.
	From *LatLon `json:"from,omitempty"`
	// To is where the battery rolls out to across Gone, in place of fading out where it stands.
	To *LatLon `json:"to,omitempty"`
}

// GunTaken is the moment a battery falls to the other side.
type GunTaken struct {
	// T is when the battery is taken. It turns to the taking side's color over a short fade.
	T int `json:"t"`
	// Side is the side key that takes it.
	Side string `json:"side"`
	// Row is the source row the taking is read from.
	Row string `json:"row,omitempty"`
	// Ruling is the owner ruling that set the taking when no row does.
	Ruling string `json:"ruling,omitempty"`
}

// GunLost is the window across which one gun of a battery fades from the map.
type GunLost struct {
	// From is when the gun starts to fade.
	From int `json:"from"`
	// To is when it is gone.
	To int `json:"to"`
	// Row is the source row that counts the guns.
	Row string `json:"row,omitempty"`
	// Ruling is the owner ruling that set the loss, or what in it is ours.
	Ruling string `json:"ruling,omitempty"`
}

// Mark is an event at a point.
type Mark struct {
	// ID is the mark id, unique within the chapter.
	ID string `json:"id"`
	// Kind is the mark kind, such as fell, captured, surrendered, or dot.
	Kind string `json:"kind"`
	// Side is the side key whose color a dot is drawn in.
	Side string `json:"side,omitempty"`
	// At is the cited place of the event, where the mark's symbol rests.
	At LatLon `json:"at"`
	// Piece is the piece the mark's label rides above while it shows, if any.
	Piece string `json:"piece,omitempty"`
	// T is when the event happens and the symbol appears.
	T int `json:"t"`
	// Label is the mark's label.
	Label string `json:"label,omitempty"`
	// Labels holds the windows when the label shows.
	Labels [][2]int `json:"labels,omitempty"`
	// Row is the source row the mark is read from.
	Row string `json:"row,omitempty"`
	// Ruling is the owner ruling that set the mark when no row does.
	Ruling string `json:"ruling,omitempty"`
	// Person is the person the mark is about.
	Person *Person `json:"person,omitempty"`
	// BadgeEnds reports that a person mark's badge ends with its label's last window, rather
	// than staying to the chapter's end.
	BadgeEnds bool `json:"badgeEnds,omitempty"`
	// LabelOver reports that the label tries the spot over the mark first, where a unit's name
	// wants the side.
	LabelOver bool `json:"labelOver,omitempty"`
	// LabelClear reports that the label never lies on a unit: it takes a line to the nearest clear
	// spot, and hides while there is none.
	LabelClear bool `json:"labelClear,omitempty"`
}

// Person is a named person a mark is about.
type Person struct {
	// Name is the person's name.
	Name string `json:"name"`
	// Link is the page about the person.
	Link string `json:"link"`
}

// Effect is smoke or fire: gunfire at a battery, a salvo into a piece, naval gunfire from a
// warship at a point, an air sortie that flies a route to a target, fire from a piece or a point
// into a piece or onto open ground, surf breaking along the water's edge, or a wash of a side's
// color over a region.
type Effect struct {
	// Kind is gunfire, salvo, naval, sortie, smoke, dust, fire, surf, or wash.
	Kind string `json:"kind"`
	// Weapon is how fire reaches its target: mg as tracer from its source, gun as a shell from
	// its source, indirect as mortar or artillery bursts that fall with no line from a source, or
	// musket as small dots crossing both ways between Piece and Target, or only from Piece when
	// OneWay is set.
	Weapon string `json:"weapon,omitempty"`
	// OneWay is true for musket fire that Piece sends and Target does not return.
	OneWay bool `json:"oneWay,omitempty"`
	// Target is the id of the piece fire falls on.
	Target string `json:"target,omitempty"`
	// Land is the point fire falls about when it falls on open ground, never with Target.
	Land *LatLon `json:"land,omitempty"`
	// Spread is how far from Land fire on open ground falls, in meters.
	Spread float64 `json:"spread,omitempty"`
	// Gun is the id of the battery that fires.
	Gun string `json:"gun,omitempty"`
	// Piece is the id of the piece a salvo strikes, of the warship naval gunfire comes from, or of
	// the piece fire comes from.
	Piece string `json:"piece,omitempty"`
	// Side is the side key a sortie flies for, or whose color a wash is.
	Side string `json:"side,omitempty"`
	// Art is the picture a sortie's aircraft draw, p47 or b26.
	Art string `json:"art,omitempty"`
	// At is the point naval gunfire falls on, the point fire comes from when no piece stands
	// there, or the point the middle of a line of dust drifts to.
	At *LatLon `json:"at,omitempty"`
	// Route holds a sortie's track from its origin through any turn points to its target, the
	// line smoke lies along, in the order it drifts, the line dust rises along, the water's edge
	// surf breaks along, or the ring a wash fades out at.
	Route []LatLon `json:"route,omitempty"`
	// Rise holds, for surf on a rising tide, the water's edge at later times, each point for point
	// with Route, which is the edge at From. The edge moves evenly from one to the next and holds
	// at the last.
	Rise []SurfRise `json:"rise,omitempty"`
	// Flood is, for surf on a rising tide, the line out to which open water is laid seaward of the
	// moving edge, over the sand the period ground draws there.
	Flood []LatLon `json:"flood,omitempty"`
	// Ms is how long a sortie flies, out and, unless Returns is false, home, how long smoke
	// hangs, how long dust blows, how long fire lasts, how long surf breaks, or how long a wash
	// lies. A wash with none stays to the chapter's end.
	Ms int `json:"ms,omitempty"`
	// Returns is false for a sortie that does not come home. Absent, it comes home.
	Returns *bool `json:"returns,omitempty"`
	// T is when a salvo lands.
	T int `json:"t,omitempty"`
	// U is where along the struck piece's line a salvo lands, from 0 to 1.
	U float64 `json:"u,omitempty"`
	// From is when gunfire, naval gunfire, or fire starts, when a sortie takes off, when smoke
	// or dust rises, when surf starts to break, or when a wash comes in.
	From int `json:"from,omitempty"`
	// Every is the interval between shots of gunfire, naval gunfire, or fire. Musket fire sets
	// none: the engine fixes its rate.
	Every int `json:"every,omitempty"`
	// Count is how many times gunfire or naval gunfire repeats, or how many aircraft a sortie
	// flies.
	Count int `json:"count,omitempty"`
	// Row is the source row naval gunfire, a sortie, smoke, dust, fire, surf, or a wash is read
	// from.
	Row string `json:"row,omitempty"`
	// Ruling is the owner ruling that set naval gunfire, a sortie, smoke, dust, fire, surf, or a
	// wash when no row does.
	Ruling string `json:"ruling,omitempty"`
}

// SurfRise is the water's edge a rising tide has reached at one time.
type SurfRise struct {
	// T is when the edge stands on Route.
	T int `json:"t"`
	// Route is the edge, point for point with the surf's own route.
	Route []LatLon `json:"route"`
}

// Intent is a dashed line from a piece to where it means to go.
type Intent struct {
	// Piece is the id of the piece the intent belongs to.
	Piece string `json:"piece"`
	// To is where the piece means to go.
	To LatLon `json:"to"`
	// From is when the intent shows.
	From int `json:"from"`
	// Until is when the intent leaves.
	Until int `json:"until"`
	// Label says what the line is, in small map lettering beside it while it shows.
	Label string `json:"label,omitempty"`
	// Row is the source row the goal is read from.
	Row string `json:"row,omitempty"`
	// Ruling is the owner ruling that set the goal when no row does.
	Ruling string `json:"ruling,omitempty"`
}

// Shade is a stretch when part of the sun is covered, as in an eclipse. The ground eases a little
// darker from its start and eases back from its end.
type Shade struct {
	// From is when the ground starts to darken.
	From int `json:"from"`
	// To is when it starts to ease back.
	To int `json:"to"`
	// Row is the source row that says the sun was covered.
	Row string `json:"row"`
	// Ruling says what the row does not give, such as how dark the ground went.
	Ruling string `json:"ruling,omitempty"`
}

// Hold is a freeze of scene time at a moment.
type Hold struct {
	// T is the moment scene time freezes.
	T int `json:"t"`
	// Ms is how long it freezes.
	Ms int `json:"ms"`
}

// Place is a place name on the wider field.
type Place struct {
	// At is the place's point.
	At LatLon `json:"at"`
	// WideAt is where the name stands on a screen wider than a phone, when a phone has no room for it
	// there. It is a point of the same place.
	WideAt *LatLon `json:"wideAt,omitempty"`
	// Words is where the name's words stand when units cover the place itself, tied back to it by
	// a short line that ends in a dot.
	Words *LatLon `json:"words,omitempty"`
	// Text is the place's name.
	Text string `json:"text"`
	// Size is the label's font size, when it is not the default.
	Size float64 `json:"size,omitempty"`
	// Labels holds the windows when the name shows. None means it always shows.
	Labels [][2]int `json:"labels,omitempty"`
	// Edge reports that the name stands at the screen edge nearest the place, with an arrow, while a
	// sentence says it and the place is out of view.
	Edge bool `json:"edge,omitempty"`
	// WideLabel is true when the name shows only on a screen wider than a phone, which has no room
	// for it.
	WideLabel bool `json:"wideLabel,omitempty"`
	// Beside is true when the name stands just right of its point at every screen size, such as where
	// a route leaves to the left.
	Beside bool `json:"beside,omitempty"`
}

// GroupName is one name for several pieces of one side. It shows beside them at full strength while
// any of them shows, however faint they are drawn.
type GroupName struct {
	// ID is the group id, unique among the chapter's groups and pieces.
	ID string `json:"id"`
	// Name is the name as the map shows it.
	Name string `json:"name"`
	// Pieces holds the ids of the pieces the name stands for. With Guns, it is two or more, one
	// battery alone, one piece that has another name, or one piece named on a wide screen only.
	Pieces []string `json:"pieces,omitempty"`
	// Guns holds the ids of the batteries the name stands for.
	Guns []string `json:"guns,omitempty"`
	// Named holds the windows when the name shows, each a start and an end, or those and the two
	// fades in ms.
	Named [][]int `json:"named"`
	// WideLabel is true when the name shows only on a screen wider than a phone.
	WideLabel bool `json:"wideLabel,omitempty"`
	// PhoneLabel is true when the name shows only on a phone, where another group names the same men
	// on a wider screen.
	PhoneLabel bool `json:"phoneLabel,omitempty"`
	// Near is true when the name shows only right beside its pieces, never at the end of a lead line,
	// such as where the line would set it against another unit.
	Near bool `json:"near,omitempty"`
}

// MarchRoute is a column's march, drawn as a headed ribbon along the towns it reached. Each town is
// placed and dated by a source row. The path between two towns is drawn by us.
type MarchRoute struct {
	// ID is the route id, unique within the chapter.
	ID string `json:"id"`
	// Name is the label at the ribbon's head, such as the corps that marches.
	Name string `json:"name"`
	// Side is the side key.
	Side string `json:"side"`
	// Towns holds the towns the column reached, in rising time.
	Towns []RouteTown `json:"towns"`
	// Named holds the windows when the route's name shows at its head. None means it always
	// shows.
	Named [][2]int `json:"named,omitempty"`
	// Renamed is the name the column takes partway, such as when its commander changes. None
	// means it keeps its first.
	Renamed *RouteName `json:"renamed,omitempty"`
	// Alpha holds the ribbon's opacity as [time, opacity] keys, linear between. Its town dots and its
	// name stay at full strength. None means it is always opaque.
	Alpha [][2]float64 `json:"alpha,omitempty"`
	// Bare draws the route with no names and no dots for its towns, where the chapter's places
	// name what the voice says. Its note shows only while the route does.
	Bare bool `json:"bare,omitempty"`
}

// RouteName is the name a march route takes from a moment of scene time on.
type RouteName struct {
	// T is when the name starts to change.
	T int `json:"t"`
	// Name is the new label at the ribbon's head.
	Name string `json:"name"`
	// Row is the source row the change is read from.
	Row string `json:"row"`
}

// RouteTown is a town a march route reaches at a moment of scene time.
type RouteTown struct {
	// Name is the town's name as it was in its day.
	Name string `json:"name"`
	// At is the town's point.
	At LatLon `json:"at"`
	// T is when the ribbon's head reaches the town.
	T int `json:"t"`
	// Row is the source row that places the column at the town on a day.
	Row string `json:"row"`
	// Priority holds the windows when the town's name ranks over route and unit names, so a
	// crowded frame keeps it.
	Priority [][2]int `json:"priority,omitempty"`
}

// FarPlace is a place too far away for the map, shown on a corner card with its date and a small
// locator.
type FarPlace struct {
	// Text is what happened there.
	Text string `json:"text"`
	// Date is the day as the card shows it, such as "July 4, 1863".
	Date string `json:"date"`
	// At is the place's point, which the locator marks.
	At LatLon `json:"at"`
	// From is when the card shows.
	From int `json:"from"`
	// Until is when the card leaves.
	Until int `json:"until"`
	// Row is the source row the event and its date are read from.
	Row string `json:"row,omitempty"`
	// Ruling is the owner ruling that set the card when no row does.
	Ruling string `json:"ruling,omitempty"`
}

// Document is a text a chapter quotes from, such as a speech. The stage offers it whole while the
// chapter quotes it and on the chapter's end card: a link to the copy the rows cite, and a reading
// of that copy the viewer starts by choice.
type Document struct {
	// Read is the link's words, such as "Read the full Address".
	Read string `json:"read"`
	// URL is the address of the copy the reading is read from.
	URL string `json:"url"`
	// Hear is the reading's button words, such as "Hear the full Address".
	Hear string `json:"hear"`
	// Clip is the reading's clip file name in the battle's public folder.
	Clip string `json:"clip"`
	// Text is the copy's words as the reading speaks them.
	Text string `json:"text"`
	// From is when the link and the button show.
	From int `json:"from"`
	// Until is when they leave. The end card shows them again.
	Until int `json:"until"`
	// Row is the source row the copy is read from.
	Row string `json:"row,omitempty"`
	// Ruling is the owner ruling that set the copy when no row does.
	Ruling string `json:"ruling,omitempty"`
}

// ChapterFrame returns the frame a chapter is drawn in: its own, or the scene's.
func (sc Scene) ChapterFrame(ch Chapter) LatLon {
	if ch.Frame != nil {
		return *ch.Frame
	}
	return sc.Frame
}

// ChapterGround returns the ground a chapter is drawn on: its own, or the scene's.
func (sc Scene) ChapterGround(ch Chapter) SceneGround {
	if ch.Ground != nil {
		return *ch.Ground
	}
	return sc.Ground
}

// Camera holds a chapter's camera views, beats, and tilt windows.
type Camera struct {
	// Views maps a view name to its overhead and tilted rigs.
	Views map[string]View `json:"views"`
	// Beats holds the camera's moves in order.
	Beats []Beat `json:"beats"`
	// Tilt holds the windows when the Story camera blends to the tilted rig and back.
	Tilt []TiltWindow `json:"tilt,omitempty"`
	// Drift holds slow zoom drifts.
	Drift []Drift `json:"drift,omitempty"`
	// Narrow is how hard a narrow screen pulls the zoom out.
	Narrow float64 `json:"narrow,omitempty"`
}

// View is one camera view with an overhead rig and a tilted rig.
type View struct {
	// Top is the overhead rig.
	Top Rig `json:"top"`
	// Tilt is the tilted rig.
	Tilt Rig `json:"tilt"`
}

// Rig is a camera position.
type Rig struct {
	// C is the camera center as longitude then latitude.
	C LonLat `json:"c"`
	// Z is the zoom.
	Z float64 `json:"z"`
	// P is the pitch in degrees.
	P float64 `json:"p"`
	// B is the bearing in degrees.
	B float64 `json:"b"`
	// N is how hard a narrow screen pulls this rig's zoom out, in place of the camera's Narrow.
	// Absent, the camera's Narrow applies.
	N *float64 `json:"n,omitempty"`
	// NC is the center a narrow screen frames instead of C, as longitude then latitude, for a
	// view too wide to show whole on a phone. Absent, a narrow screen frames C.
	NC *LonLat `json:"nc,omitempty"`
	// M is how hard a middle screen, wider than a phone and narrower than a desk's stage, pulls
	// this rig's zoom out. At 1 it shows the whole width the desk shows. Absent, it is not pulled.
	M float64 `json:"m,omitempty"`
}

// Beat is one camera move. A beat with T sets the view at that time. A beat with From and To
// eases from the view the camera holds to the named view across that window.
type Beat struct {
	// View is the name of the view the beat moves to.
	View string `json:"view"`
	// T is when a set beat takes effect.
	T *int `json:"t,omitempty"`
	// From is when an eased beat starts.
	From int `json:"from,omitempty"`
	// To is when an eased beat ends.
	To int `json:"to,omitempty"`
}

// TiltWindow is when the Story camera blends into the tilted rig and back out.
type TiltWindow struct {
	// In is the window in which the camera tilts down.
	In [2]int `json:"in"`
	// Out is the window in which the camera rises back overhead.
	Out [2]int `json:"out"`
}

// Drift is a slow zoom drift.
type Drift struct {
	// From is when the drift starts.
	From int `json:"from"`
	// To is when the drift ends.
	To int `json:"to"`
	// DZ is the zoom change across the drift.
	DZ float64 `json:"dz"`
}

// SourceRow is one row of a battle's source table: what a source says about a piece and where.
type SourceRow struct {
	// ID is the row id, unique within the battle.
	ID string `json:"id"`
	// Battle is the catalog id of the battle.
	Battle string `json:"battle"`
	// Chapter is the scene chapter the row was gathered for, counted from 1 in the scene's order.
	// It is 0 for a row about the whole battle or its shared ground.
	Chapter int `json:"chapter"`
	// Piece is what the row is about.
	Piece string `json:"piece"`
	// Kind is the kind of source item, such as a tablet, a report, or a sheet.
	Kind string `json:"kind"`
	// Lat is the row's latitude, when the source gives a place.
	Lat *float64 `json:"lat"`
	// Lon is the row's longitude, when the source gives a place.
	Lon *float64 `json:"lon"`
	// LatLonDerivation says how the latitude and longitude were read.
	LatLonDerivation string `json:"latlon_derivation"`
	// Time is the time as the source gives it, or nil when the row records none.
	Time *string `json:"time"`
	// Source is where the row was read.
	Source RowSource `json:"source"`
	// Read is the words quoted or the sheet feature named.
	Read string `json:"read"`
	// Grade is 1, 2, R, C, T, or 3.
	Grade Grade `json:"grade"`
	// Note is the reader's note. A grade 3 row says here why it is a gap.
	Note string `json:"note"`
	// ClaimGroup joins rows that give competing readings of one claim.
	ClaimGroup string `json:"claim_group,omitempty"`
	// Rights is the rights line of a sheet that will sit under the tracing tool.
	Rights string `json:"rights,omitempty"`
	// Points holds the separate places a row gives, when it gives more than one.
	Points []RowPoint `json:"points,omitempty"`
	// Role is what the row is: position, path, ground, gun, person, claim, number, time, fire,
	// or site.
	Role string `json:"role,omitempty"`
	// PieceID is the unit the row is about, as a short id shared by every row about that unit.
	PieceID string `json:"pieceId,omitempty"`
	// Side is the side key of the unit or person the row is about. On the row of one-way fire it is
	// the side that fires.
	Side string `json:"side,omitempty"`
	// Echelon is the size of the unit, such as corps, division, brigade, regiment, or battery.
	Echelon string `json:"echelon,omitempty"`
	// When is the row's time read into parts, with how precise the source is.
	When *RowWhen `json:"when,omitempty"`
	// Derive says how the row's coordinate was found: page-line, map-element, survey-layer,
	// sheet, or named-ground.
	Derive string `json:"derive,omitempty"`
	// At is the id of the ground row a named-ground coordinate stands on.
	At string `json:"at,omitempty"`
	// Claimant is who makes a grade C row's claim.
	Claimant string `json:"claimant,omitempty"`
	// Claimed is the date a grade C row's claim was made, as the row gives it, or "undated".
	Claimed string `json:"claimed,omitempty"`
	// Scholar is the scholar whose reconstruction a grade R row follows.
	Scholar string `json:"scholar,omitempty"`
	// Work is the scholar's work a grade R row is read from.
	Work string `json:"work,omitempty"`
	// Sheet holds the bar reads of a row whose coordinate is derived from a map sheet.
	Sheet *sheetfit.Sheet `json:"sheet,omitempty"`
	// ErrM is how far, in meters, the row's point may lie from the place its source means.
	ErrM *float64 `json:"err_m,omitempty"`
	// FrontageM is the body's frontage in meters, when a source gives one.
	FrontageM *float64 `json:"frontage_m,omitempty"`
	// FrontageBasis says where FrontageM comes from: sheet, flanks, computed, or class.
	FrontageBasis string `json:"frontage_basis,omitempty"`
	// AxisDeg is the compass bearing of the body's line, from 0 up to 180 degrees.
	AxisDeg *float64 `json:"axis_deg,omitempty"`
}

// RowWhen is a row's time read into parts. Only what the row's own time says is filled in.
type RowWhen struct {
	// Day is the date as year, month, and day, such as 1863-07-03.
	Day string `json:"day,omitempty"`
	// From is the clock time the row starts at, on a 24-hour clock, such as 15:00.
	From string `json:"from,omitempty"`
	// To is the clock time the row ends at, when the source gives a span.
	To string `json:"to,omitempty"`
	// Part is the part of the day, such as morning or afternoon, when no clock is given.
	Part string `json:"part,omitempty"`
	// Precision is minute, hour, part, day, or order: how finely the row's time is given, read
	// from its start when it has one. Order means the row gives no time that can be read and
	// holds only its place in the chapter's order.
	Precision string `json:"precision"`
}

// RowPoint is one named place inside a source row.
type RowPoint struct {
	// Name is what stands at the place.
	Name string `json:"name"`
	// Lat is the place's latitude.
	Lat float64 `json:"lat"`
	// Lon is the place's longitude.
	Lon float64 `json:"lon"`
	// Source is the address the place was read at.
	Source string `json:"source"`
}

// RowSource is where a source row was read.
type RowSource struct {
	// Title is the source's title.
	Title string `json:"title"`
	// Part is the part of the source the row was read from.
	Part string `json:"part"`
	// Page is the page, sheet, or "web page".
	Page string `json:"page"`
	// URL is the address the source opens at. A grade 3 gap that found no source may have none,
	// written as null.
	URL *string `json:"url"`
}

// Grade is a source row's grade. The files write 1, 2, and 3 as numbers and R, C, and T as
// strings. Grade T means the row rests on the battle's Wikipedia article alone.
type Grade string

// UnmarshalJSON reads a grade written as a number or a string.
func (g *Grade) UnmarshalJSON(b []byte) error {
	var n json.Number
	if err := json.Unmarshal(b, &n); err == nil {
		*g = Grade(n.String())
		return nil
	}
	var s string
	if err := json.Unmarshal(b, &s); err != nil {
		return fmt.Errorf("grade %s: %w", b, err)
	}
	*g = Grade(s)
	return nil
}

// MarshalJSON writes a numeric grade as a number and any other grade as a string.
func (g Grade) MarshalJSON() ([]byte, error) {
	if n, err := strconv.Atoi(string(g)); err == nil {
		return []byte(strconv.Itoa(n)), nil
	}
	return json.Marshal(string(g))
}

// ReadRowsDraft reads a draft rows file in file order. Unknown fields are refused, so a
// misspelled field fails loudly instead of being dropped, and two rows with one id is an error.
func ReadRowsDraft(path string) ([]SourceRow, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("read rows draft: %w", err)
	}
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	var rows []SourceRow
	if err := dec.Decode(&rows); err != nil {
		return nil, fmt.Errorf("%w: %s: %w", ErrScene, path, err)
	}
	seen := make(map[string]bool, len(rows))
	for _, r := range rows {
		if seen[r.ID] {
			return nil, fmt.Errorf("%w: %s: row %q twice", ErrScene, path, r.ID)
		}
		seen[r.ID] = true
	}
	return rows, nil
}

// MarshalRows writes rows the one way rows files are written: two-space indent, no HTML
// escaping, and a closing newline, so a file read and written back is unchanged byte for byte.
func MarshalRows(rows []SourceRow) ([]byte, error) {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	if err := enc.Encode(rows); err != nil {
		return nil, fmt.Errorf("encode rows: %w", err)
	}
	return buf.Bytes(), nil
}

// ImportRows checks a draft rows file against the row rules and, when it passes, writes it as
// the rows file in dir. A draft that breaks a rule is refused: its problems are returned and
// nothing is written.
func ImportRows(draft, dir string) ([]SceneProblem, error) {
	rows, err := ReadRowsDraft(draft)
	if err != nil {
		return nil, err
	}
	byID := make(map[string]SourceRow, len(rows))
	for _, r := range rows {
		byID[r.ID] = r
	}
	if problems := ValidateRows(byID); len(problems) > 0 {
		return problems, nil
	}
	data, err := MarshalRows(rows)
	if err != nil {
		return nil, err
	}
	info, err := os.Stat(dir)
	if err != nil {
		return nil, fmt.Errorf("rows folder: %w", err)
	}
	if !info.IsDir() {
		return nil, fmt.Errorf("rows folder: %s is not a folder", dir)
	}
	if err := os.WriteFile(filepath.Join(dir, rowsFileName), data, 0o644); err != nil {
		return nil, fmt.Errorf("write rows: %w", err)
	}
	return nil, nil
}
