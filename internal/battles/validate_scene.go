package battles

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"math"
	"net/url"
	"regexp"
	"slices"
	"sort"
	"strings"
	"time"
)

// Scene check bounds.
const (
	sceneCatalogDeg   = 6.0
	sceneMaxSpeedMps  = 300.0
	sceneOverlapShare = 0.2
	sceneOverlapMs    = 1000
	sceneSampleMs     = 100
	sceneClipGapMs    = 400
	sceneMaxPitch     = 60.0
	sceneLabelWords   = 4
	sceneRollMs       = 1000
	scenePresentAlpha = 0.05
	sceneFightReachM  = 1000.0
	sceneSortieMax    = 5
	sceneMarginMax    = 5000.0
	sceneFiringMin    = 0.1
	sceneCraftYawDeg  = 25.0
	sceneCraftMoveM   = 1.0
	scenePivotLandM   = 1.0
	sceneCraftGapM    = 20.0
	sceneAimDeg       = 20.0
	metersPerDegLat   = 111132.0
	metersPerDegLon   = 111320.0
	marchStartMs      = 800.0
	marchStartShare   = 0.4
	stopSpringMs      = 520
)

// sceneScaleKm maps each ground scale to how far from its frame a place may lie, in km. The
// field box is Gettysburg's. A county reaches about from Chambersburg to York, and a region about
// from Fredericksburg to Harrisburg. A continent reaches from Rome past Carthage. A ground with no
// scale is a field.
var sceneScaleKm = map[string]float64{
	"": 15, "field": 15, "county": 60, "region": 300, continentScale: 1000,
}

// continentScale is the ground scale of a far view over several countries. Only its names and signs
// reach out. Its bodies stand on the field the view falls to.
const continentScale = "continent"

// sceneScales lists the ground scales an author writes.
var sceneScales = []string{"field", "county", "region", continentScale}

// routeTownReachM is how far a route town's point may lie from the point its row gives, in
// meters. At region scale a pixel is about 500 m, so a dot within 1 km sits on its row's town.
const routeTownReachM = 1000.0

// scaleBoxKm returns the box a ground's scale allows around its frame, in km. A scale outside the
// vocabulary takes the field's box, and S12 reports it.
func scaleBoxKm(scale string) float64 {
	if km, ok := sceneScaleKm[scale]; ok {
		return km
	}
	return sceneScaleKm[""]
}

// speedBoxKm returns the box a ground's speed limit grows with, in km: the scale's own, or a field's
// on a continent, whose bodies all stand on a field.
func speedBoxKm(scale string) float64 {
	if scale == continentScale {
		return sceneScaleKm[""]
	}
	return scaleBoxKm(scale)
}

// speedLimit returns how fast a body may go on a ground of a scale, in meters a second.
func speedLimit(scale string) float64 {
	return sceneMaxSpeedMps * speedBoxKm(scale) / sceneScaleKm[""]
}

// figureSize is the sizing of a piece that is one person, drawn as one figure at a fixed size on the
// screen.
const figureSize = "figure"

// Scene vocabularies. A value outside them is a typo, not a new kind.
var (
	sceneEases      = []string{"", "inout", "march", "stop", "linear"}
	sceneStateKinds = []string{"fight", "waver", "broken", "surrendered", "burning", "pinned"}
	// sceneBurnKinds lists the piece kinds that may burn: the kit's vehicles, ships, and works.
	sceneBurnKinds  = []string{"armor", "craft", "warship", "strongpoint"}
	scenePieceKinds = []string{"foot", "horse", "guns", "staff", "mass", ribbonKind, "company", "armor",
		"craft", "warship", "strongpoint", "obstacles"}
	sceneSized = []string{"class", "row", figureSize}
	// sceneFigureKinds lists the piece kinds that may draw as one figure for one person.
	sceneFigureKinds = []string{"foot", "horse", "staff"}
	sceneEffectKinds = []string{"gunfire", "salvo", "naval", "sortie", "smoke", "dust", "fire", "surf",
		"wash"}
	// sceneFireWeapons lists how fire may reach its target.
	sceneFireWeapons = []string{"mg", "gun", "indirect", "musket"}
	// sceneLitKinds lists the bodies with an edge to light.
	sceneLitKinds = []string{"foot", "horse", ribbonKind}
	// sceneMusketKinds lists the bodies that trade small-arms fire on the musket engine: the line
	// era's foot and horse, a mass, and the kit's rifle companies and the works they fight.
	sceneMusketKinds = []string{"foot", "horse", "mass", "company", "strongpoint"}
	// sceneMassPersonM2 is the ground each person in a mass may cover, in square meters: 15 where
	// it sits and waits, and 50, about 7 m from the next, where it comes on or is held by fire.
	// Both are the engine's, since no source gives a spacing.
	sceneMassPersonM2 = []float64{15, 50}
	// sceneMassSlack is how far a mass's key may be from the ground its strength covers, as a share
	// of that ground, so a key may be written in round meters.
	sceneMassSlack = 0.05
	// sceneFiguresLeast and sceneFiguresMost bound the people a mass draws one by one. Under the
	// least they are not a group, and over the most they are a body with a strength.
	sceneFiguresLeast = 3
	sceneFiguresMost  = 20
	// sceneMassApart is how far apart the ground a person covers in two masses may be at one
	// moment, as a share of the larger. It leaves room for both to be written in round meters and
	// to open out at once in two shapes.
	sceneMassApart = 0.15
	// sceneMusketPrecisions lists how finely a musket fire's row must give its time: a report
	// that places two bodies in contact at an hour.
	sceneMusketPrecisions = []string{"minute", "hour"}
	// sceneFireSpreadM is the farthest fire on open ground may fall from its land point, in
	// meters. Hunt's "whole slope behind our crest" at Gettysburg is about 400 m deep.
	sceneFireSpreadM = 400.0
	// sceneKitArt lists the pictures each 1914 kit kind that draws one may draw. A company draws
	// none: it is a bar. A strongpoint's part draws a casemate, a pillbox, a machine-gun pit, a
	// Tobruk pit, an open gun pit, a mortar pit, or a shelter, or none as a dark work. An obstacle belt draws a ticked band with no picture, or a scatter of one
	// obstacle along its line.
	sceneKitArt = map[string][]string{
		"armor":       {"sherman", "sherman-dd", "truck"},
		"craft":       {"lcvp", "lct", "lci"},
		"warship":     {"destroyer", "battleship"},
		"strongpoint": {"", "casemate", "h677", "pillbox", "mg-pit", "tobruk", "gun-pit", "mortar-pit", "shelter"},
		"obstacles":   {"", "hedgehog", "belgian-gate", "log-ramp", "mine-stake", "mine-ramp", "mine-post"},
	}
	// sceneWorkLines lists the fixture kinds drawn as a side's works, each a line in its side's
	// color.
	sceneWorkLines = []string{"fire-trench", "antitank-wall", "wire"}
	// sceneSortieArt lists the pictures a sortie's aircraft may draw.
	sceneSortieArt = []string{"p47", "b26"}
)

// sceneSideColor matches a side color written as #rrggbb.
var sceneSideColor = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

// sceneNamedPlace finds proper names of features in narration: one or more capitalized words
// followed by a feature word, such as "Willoughby Run" or "Cemetery Ridge".
var sceneNamedPlace = regexp.MustCompile(`(?:[A-Z][A-Za-z'’.]*\s+)+(?:Run|Ridge|Hill|Woods|Wood|Road|` +
	`Pike|Creek|Seminary|Farm|Cut|Wall|Copse|Orchard|Field|Knob|Barn|Grove|River|Bridge|Beach|Point)\b`)

// ClipInfo is one narration clip's entry in a battle's audio manifest.
type ClipInfo struct {
	// Ms is the clip's length in milliseconds.
	Ms int `json:"ms"`
	// TextHash is the SHA-256 of the words the clip speaks, in hex.
	TextHash string `json:"textHash"`
	// Words is the start of each spoken word in milliseconds from the clip's start, in order, when
	// the clip has word times. A jump starts the voice at the word under the playhead.
	Words []int `json:"words,omitempty"`
}

// SceneCheck is what ValidateScene checks a scene against.
type SceneCheck struct {
	// Scene is the scene to check.
	Scene Scene
	// Rows is the battle's source table keyed by row id.
	Rows map[string]SourceRow
	// Catalog is the battle's catalog point. Nil skips the catalog distance check.
	Catalog *LatLon
	// Audio is the battle's audio manifest keyed by clip file name. Nil skips S6.
	Audio map[string]ClipInfo
}

// SceneProblem is one rule a scene or a rows file breaks.
type SceneProblem struct {
	// Rule is the rule's name, such as S3 or R2.
	Rule string
	// Where names the chapter, piece, or row the problem is in.
	Where string
	// Detail says what is wrong.
	Detail string
}

// String formats a problem as one line.
func (p SceneProblem) String() string {
	return fmt.Sprintf("%s %s: %s", p.Rule, p.Where, p.Detail)
}

// TextHash returns the hash an audio manifest records for a sentence's text.
func TextHash(text string) string {
	sum := sha256.Sum256([]byte(text))
	return hex.EncodeToString(sum[:])
}

// ValidateScene checks a scene against rules S1 to S24 and returns every problem found. A chapter
// with its own frame or ground is checked against them, and the box and the speed limit grow with
// the ground's scale.
func ValidateScene(in SceneCheck) []SceneProblem {
	var out []SceneProblem
	add := func(rule, where, format string, args ...any) {
		out = append(out, SceneProblem{Rule: rule, Where: where, Detail: fmt.Sprintf(format, args...)})
	}
	sc := in.Scene
	chapterIDs := map[string]bool{}
	for _, ch := range sc.Chapters {
		if chapterIDs[ch.ID] {
			add("S11", ch.ID, "two chapters share the id")
		}
		chapterIDs[ch.ID] = true
		frame, boxKm := sc.ChapterFrame(ch), scaleBoxKm(sc.ChapterGround(ch).Scale)
		checkTimes(ch, add)
		checkPlaces(frame, boxKm, ch.Frame != nil, in.Catalog, ch, add)
		checkRows(in.Rows, ch, add)
		checkSpeed(ch, speedLimit(sc.ChapterGround(ch).Scale), add)
		checkOverlap(frame, ch, add)
		checkRibbons(frame, ch, add)
		checkRing(ch, speedLimit(sc.ChapterGround(ch).Scale), add)
		if in.Audio != nil {
			checkClips(in.Audio, ch, add)
		}
		checkSpoken(ch, add)
		checkDeadSentences(ch, add)
		checkNamedPlaces(ch, add)
		checkCamera(ch, add)
		checkPersons(ch, add)
		checkLabels(ch, add)
		checkShape(ch, add)
		checkMassScale(ch, add)
		checkSymbols(ch, sc.ChapterGround(ch).Scale, add)
		checkWorkLines(sc, ch, add)
		checkHeldLines(frame, sc, ch, add)
		checkEffects(sc, ch, add)
		checkMusket(frame, in.Rows, ch, add)
		checkLanes(frame, ch, add)
		checkAim(ch, add)
		if ch.Ground != nil {
			checkGround(in.Rows, ch.ID+"/ground", *ch.Ground, true, add)
		}
		checkRoutes(in.Rows, sc, ch, add)
		checkFar(frame, boxKm, ch, add)
		checkPlots(ch, add)
		checkTracks(ch, add)
		checkFences(ch, add)
		checkTents(ch, add)
		checkCamps(sc, ch, add)
		checkChart(sc, ch, add)
		checkRuins(ch, add)
		checkCities(sc, ch, add)
		checkGone(ch, add)
		checkTrenches(ch, add)
		checkDocument(in.Audio, ch, add)
	}
	checkGround(in.Rows, "scene ground", sc.Ground, false, add)
	checkSides(sc, add)
	checkActs(in.Rows, sc, add)
	checkWordClock(sc, add)
	if sc.Decisive != "" && !chapterIDs[sc.Decisive] {
		add("S9", "scene", "decisive chapter %q does not exist", sc.Decisive)
	}
	return out
}

// adder records one problem.
type adder func(rule, where, format string, args ...any)

// checkTimes applies S1: keys rise in time and every time lies inside the chapter.
func checkTimes(ch Chapter, add adder) {
	in := func(where string, t int) {
		if t < 0 || t > ch.EndMs {
			add("S1", ch.ID+"/"+where, "time %d is outside 0 to %d", t, ch.EndMs)
		}
	}
	for i, s := range ch.Sentences {
		in(fmt.Sprintf("sentence %d", i), s.At)
		if i > 0 && s.At <= ch.Sentences[i-1].At {
			add("S1", fmt.Sprintf("%s/sentence %d", ch.ID, i), "sentences do not rise in time")
		}
	}
	// A name's window holds a start and an end, or those and both of its fades.
	named := func(id string, ws [][]int) {
		for _, n := range ws {
			if len(n) != 2 && len(n) != 4 {
				add("S1", ch.ID+"/"+id, "named window %v needs a start and an end, and both fades or neither", n)
				continue
			}
			in(id+" named", n[0])
			in(id+" named", n[1])
			if n[1] < n[0] {
				add("S1", ch.ID+"/"+id, "named window %d to %d runs backward", n[0], n[1])
			}
			if len(n) == 4 && (n[2] <= 0 || n[3] <= 0 || n[2]+n[3] > n[1]-n[0]) {
				add("S1", ch.ID+"/"+id, "named window %d to %d does not fit fades of %d and %d ms", n[0], n[1], n[2], n[3])
			}
		}
	}
	for _, p := range ch.Pieces {
		for i, k := range p.Keys {
			in(p.ID, k.T)
			if i > 0 && k.T <= p.Keys[i-1].T {
				add("S1", ch.ID+"/"+p.ID, "key %d at %d does not follow %d", i, k.T, p.Keys[i-1].T)
			}
		}
		for _, a := range p.Alpha {
			in(p.ID+" alpha", int(a[0]))
		}
		for _, s := range p.States {
			in(p.ID+" "+s.Kind, s.From)
			in(p.ID+" "+s.Kind, s.To)
			if s.To < s.From {
				add("S1", ch.ID+"/"+p.ID, "state %s ends before it starts", s.Kind)
			}
		}
		named(p.ID, p.Named)
	}
	for _, e := range ch.Effects {
		in("effect "+e.Kind, e.T)
		in("effect "+e.Kind, e.From)
		switch e.Kind {
		case "naval":
			in("effect naval last shot", e.From+max(0, e.Count-1)*e.Every)
		case "sortie", "smoke", "dust", "fire", "surf", "wash":
			in("effect "+e.Kind+" end", e.From+e.Ms)
		}
	}
	windows := func(where string, ws [][2]int) {
		for _, w := range ws {
			in(where, w[0])
			in(where, w[1])
			if w[1] < w[0] {
				add("S1", ch.ID+"/"+where, "window %d to %d runs backward", w[0], w[1])
			}
		}
	}
	for _, p := range ch.Pieces {
		windows(p.ID+" lit", p.Lit)
	}
	for _, m := range ch.Marks {
		in("mark "+m.ID, m.T)
		windows("mark "+m.ID+" labels", m.Labels)
	}
	for _, g := range ch.Groups {
		named(g.ID, g.Named)
	}
	for _, g := range ch.Guns {
		if g.Taken != nil {
			in(g.ID+" taken", g.Taken.T)
		}
		if g.Lost != nil {
			windows(g.ID+" lost", [][2]int{{g.Lost.From, g.Lost.To}})
		}
		if g.Come != nil {
			windows(g.ID+" come", [][2]int{*g.Come})
		}
		if g.Gone != nil {
			windows(g.ID+" gone", [][2]int{*g.Gone})
		}
	}
	for _, n := range ch.Names {
		windows("name "+n.Text+" labels", n.Labels)
	}
	for _, p := range ch.Places {
		windows("place "+p.Text+" labels", p.Labels)
	}
	for _, f := range ch.Fixtures {
		windows(f.ID+" labels", f.Labels)
		windows(f.ID+" lit", f.Lit)
		for _, s := range f.States {
			in(f.ID+" "+s.Kind, s.From)
			in(f.ID+" "+s.Kind, s.To)
		}
		if f.Laid != nil {
			in(f.ID+" laid", f.Laid[0])
			in(f.ID+" laid", f.Laid[1])
		}
		if f.Gone != nil {
			in(f.ID+" gone", f.Gone[0])
			in(f.ID+" gone", f.Gone[1])
		}
		for _, fl := range f.Fills {
			in(f.ID+" fill", fl.From)
			in(f.ID+" fill", fl.To)
		}
	}
	if d := ch.Document; d != nil {
		in("document", d.From)
		in("document", d.Until)
	}
	for _, it := range ch.Intents {
		in("intent "+it.Piece, it.From)
		in("intent "+it.Piece, it.Until)
	}
	for _, h := range ch.Holds {
		in("hold", h.T)
	}
	if s := ch.Shade; s != nil {
		in("shade", s.From)
		in("shade", s.To)
		if s.To <= s.From {
			add("S1", ch.ID+"/shade", "from %d to %d does not run forward", s.From, s.To)
		}
	}
	for _, r := range ch.Routes {
		windows("route "+r.ID+" named", r.Named)
		if r.Renamed != nil {
			in("route "+r.ID+" renamed", r.Renamed.T)
		}
		for i, a := range r.Alpha {
			in("route "+r.ID+" alpha", int(a[0]))
			if i > 0 && a[0] <= r.Alpha[i-1][0] {
				add("S1", ch.ID+"/route "+r.ID, "alpha key at %.0f does not follow %.0f", a[0], r.Alpha[i-1][0])
			}
		}
		for _, tw := range r.Towns {
			in("route "+r.ID+" "+tw.Name, tw.T)
			windows("route "+r.ID+" "+tw.Name+" priority", tw.Priority)
		}
	}
	if ch.Far != nil {
		in("far place", ch.Far.From)
		in("far place", ch.Far.Until)
	}
	for _, d := range ch.Camera.Drift {
		in("drift", d.From)
		in("drift", d.To)
	}
}

// checkPlaces applies S2: every point lies inside the box the ground's scale sets around the
// chapter's frame, its own or the scene's, and near the catalog point. A far place is not on the
// map and is not checked here.
func checkPlaces(frame LatLon, boxKm float64, own bool, catalog *LatLon, ch Chapter, add adder) {
	whose := "scene's"
	if own {
		whose = "chapter's"
	}
	deg := max(sceneCatalogDeg, boxKm*1000/metersPerDegLat)
	at := func(where string, p LatLon) {
		if km := distanceM(frame, p) / 1000; km > boxKm {
			add("S2", ch.ID+"/"+where, "%.5f, %.5f is %.1f km from the %s frame, over %.0f km", p[0], p[1], km,
				whose, boxKm)
		}
		if catalog != nil && math.Hypot(p[0]-catalog[0], p[1]-catalog[1]) > deg {
			add("S2", ch.ID+"/"+where, "%.5f, %.5f is over %.0f degrees from the catalog point",
				p[0], p[1], deg)
		}
	}
	for _, p := range ch.Pieces {
		for _, k := range p.Keys {
			at(p.ID, LatLon{k.Lat, k.Lon})
			if k.Via != nil {
				at(p.ID+" via", *k.Via)
			}
			if k.Pivot != nil {
				at(p.ID+" pivot", *k.Pivot)
			}
		}
	}
	if ch.Ring != nil {
		for _, k := range ch.Ring.Keys {
			at(ch.Ring.ID, LatLon{k.Lat, k.Lon})
		}
	}
	for _, f := range ch.Fixtures {
		for _, p := range f.Line {
			at(f.ID, p)
		}
		if f.At != nil {
			at(f.ID, *f.At)
		}
		if f.WideAt != nil {
			at(f.ID, *f.WideAt)
		}
		for _, s := range f.States {
			for _, p := range s.Line {
				at(f.ID+" "+s.Kind, p)
			}
		}
	}
	for _, n := range ch.Names {
		at(n.Text, n.A)
		at(n.Text, n.B)
		if n.At != nil {
			at(n.Text, *n.At)
		}
	}
	for _, g := range ch.Guns {
		at(g.ID, g.At)
		if g.From != nil {
			at(g.ID+" from", *g.From)
		}
		if g.To != nil {
			at(g.ID+" to", *g.To)
		}
	}
	for _, m := range ch.Marks {
		at(m.ID, m.At)
	}
	for _, it := range ch.Intents {
		at("intent "+it.Piece, it.To)
	}
	for _, p := range ch.Places {
		at(p.Text, p.At)
		if p.WideAt != nil {
			at(p.Text+" wide", *p.WideAt)
		}
		if p.Words != nil {
			at(p.Text+" words", *p.Words)
		}
	}
	for _, r := range ch.Routes {
		for _, tw := range r.Towns {
			at("route "+r.ID+" "+tw.Name, tw.At)
		}
	}
	for _, e := range ch.Effects {
		if e.At != nil {
			at("effect "+e.Kind, *e.At)
		}
		if e.Land != nil {
			at("effect "+e.Kind+" land", *e.Land)
		}
		for _, p := range e.Route {
			at("effect "+e.Kind+" route", p)
		}
		for _, r := range e.Rise {
			for _, p := range r.Route {
				at("effect "+e.Kind+" rise", p)
			}
		}
		for _, p := range e.Flood {
			at("effect "+e.Kind+" flood", p)
		}
	}
	for name, v := range ch.Camera.Views {
		at("view "+name, LatLon{v.Top.C[1], v.Top.C[0]})
		at("view "+name, LatLon{v.Tilt.C[1], v.Tilt.C[0]})
		for _, r := range []Rig{v.Top, v.Tilt} {
			if r.NC != nil {
				at("view "+name+" narrow center", LatLon{r.NC[1], r.NC[0]})
			}
		}
	}
}

// checkRows applies S3: everything placed cites a row or a ruling, the row resolves, and the
// row is not a grade 3 gap.
func checkRows(rows map[string]SourceRow, ch Chapter, add adder) {
	cite := func(where, row, ruling string) {
		switch {
		case row == "" && strings.TrimSpace(ruling) == "":
			add("S3", ch.ID+"/"+where, "no row and no ruling")
		case row == "":
		default:
			r, ok := rows[row]
			if !ok {
				add("S3", ch.ID+"/"+where, "row %q does not resolve", row)
			} else if r.Grade == "3" {
				add("S3", ch.ID+"/"+where, "row %q is grade 3", row)
			}
		}
	}
	for _, p := range ch.Pieces {
		for i, k := range p.Keys {
			cite(fmt.Sprintf("%s key %d", p.ID, i), k.Row, k.Ruling)
		}
		for _, st := range p.States {
			if st.Row != "" {
				cite(p.ID+" "+st.Kind, st.Row, st.Ruling)
			}
		}
	}
	for _, c := range ringRows(ch) {
		cite(c[0], c[1], c[2])
	}
	for _, f := range ch.Fixtures {
		cite(f.ID, f.Row, f.Ruling)
		for _, s := range f.States {
			cite(fmt.Sprintf("%s %s at %d", f.ID, s.Kind, s.From), s.Row, s.Ruling)
		}
		for _, fl := range f.Fills {
			cite(fmt.Sprintf("%s fill at %d", f.ID, fl.From), fl.Row, fl.Ruling)
		}
	}
	if ch.Document != nil {
		cite("document", ch.Document.Row, ch.Document.Ruling)
	}
	for _, g := range ch.Guns {
		cite(g.ID, g.Row, g.Ruling)
		if g.Taken != nil {
			cite(g.ID+" taken", g.Taken.Row, g.Taken.Ruling)
		}
		if g.Lost != nil {
			cite(g.ID+" lost", g.Lost.Row, g.Lost.Ruling)
		}
	}
	for _, m := range ch.Marks {
		cite(m.ID, m.Row, m.Ruling)
	}
	for _, it := range ch.Intents {
		cite("intent "+it.Piece, it.Row, it.Ruling)
	}
	if ch.Chart != nil {
		for _, b := range ch.Chart.Bodies {
			cite("chart "+b.Name, b.Row, b.Ruling)
		}
	}
	if ch.Shade != nil {
		cite("shade", ch.Shade.Row, ch.Shade.Ruling)
	}
	if ch.Far != nil {
		cite("far place", ch.Far.Row, ch.Far.Ruling)
	}
	for i, e := range ch.Effects {
		switch e.Kind {
		case "naval", "sortie", "smoke", "dust", "fire", "surf", "wash":
			cite(fmt.Sprintf("effect %d %s", i, e.Kind), e.Row, e.Ruling)
		}
	}
}

// checkSpeed applies S4: no piece, nor any point of a ribbon's front, covers more than the speed
// limit between two keys. The limit grows with the ground's box, so a region chapter's pieces may
// move twenty times as fast as a field's. A march route is not a piece: S16 bounds each of its legs
// by its towns' rows instead.
func checkSpeed(ch Chapter, limit float64, add adder) {
	for _, p := range ch.Pieces {
		for i := 1; i < len(p.Keys); i++ {
			a, b := p.Keys[i-1], p.Keys[i]
			dt := float64(b.T-a.T) / 1000
			if dt <= 0 {
				continue
			}
			d := distanceM(LatLon{a.Lat, a.Lon}, LatLon{b.Lat, b.Lon})
			if d/dt > limit {
				add("S4", ch.ID+"/"+p.ID, "moves %.0f m in %.1f s between keys %d and %d", d, dt, i-1, i)
			}
		}
		checkRibbonSpeed(ch.ID+"/"+p.ID, p, limit, add)
	}
}

// checkOverlap applies S5: two enemy pieces may not overlap by more than a fifth of the smaller
// one for more than a second unless either is fighting, and a fight needs an enemy within reach,
// so a fight window cannot be used only to quiet an overlap.
func checkOverlap(frame LatLon, ch Chapter, add adder) {
	checkFightReach(frame, ch, add)
	for i := range ch.Pieces {
		for j := i + 1; j < len(ch.Pieces); j++ {
			a, b := ch.Pieces[i], ch.Pieces[j]
			if a.Side == b.Side || len(a.Keys) == 0 || len(b.Keys) == 0 {
				continue
			}
			// Troops and craft pass through an obstacle belt, so overlapping one is no fault.
			if a.Kind == "obstacles" || b.Kind == "obstacles" {
				continue
			}
			run, worst := 0, 0
			for t := 0; t <= ch.EndMs; t += sceneSampleMs {
				if !overlapsAt(frame, a, b, t) {
					run = 0
					continue
				}
				run += sceneSampleMs
				worst = max(worst, run)
			}
			if worst > sceneOverlapMs {
				add("S5", ch.ID+"/"+a.ID+"+"+b.ID, "enemy pieces overlap for %d ms outside a fight", worst)
			}
		}
	}
}

// checkFightReach applies the second half of S5: at some moment of every fight window, an enemy
// that shows lies within reach of the fighting piece.
func checkFightReach(frame LatLon, ch Chapter, add adder) {
	for _, p := range ch.Pieces {
		if len(p.Keys) == 0 {
			continue
		}
		for _, st := range p.States {
			if st.Kind == "fight" && !fightHasEnemy(frame, ch, p, st) {
				add("S5", ch.ID+"/"+p.ID, "fights from %d to %d with no enemy within %.0f m",
					st.From, st.To, sceneFightReachM)
			}
		}
	}
}

// fightHasEnemy reports whether an enemy that shows lies within reach of p at some sample of the
// fight window st.
func fightHasEnemy(frame LatLon, ch Chapter, p Piece, st PieceState) bool {
	for t := st.From; t <= st.To; t += sceneSampleMs {
		pr := bodyParts(frame, p, t)
		for _, e := range ch.Pieces {
			if e.Side == p.Side || len(e.Keys) == 0 || alphaAt(e, t) < scenePresentAlpha {
				continue
			}
			if partsGap(pr, bodyParts(frame, e, t)) <= sceneFightReachM {
				return true
			}
		}
	}
	return false
}

// overlapsAt reports whether two pieces both show at t, neither is fighting, and they overlap by
// more than a fifth of the smaller one.
func overlapsAt(frame LatLon, a, b Piece, t int) bool {
	if alphaAt(a, t) < scenePresentAlpha || alphaAt(b, t) < scenePresentAlpha {
		return false
	}
	if inState(a, "fight", t) || inState(b, "fight", t) {
		return false
	}
	pa, pb := bodyParts(frame, a, t), bodyParts(frame, b, t)
	small := math.Min(partsArea(pa), partsArea(pb))
	return small > 0 && partsShared(pa, pb) > sceneOverlapShare*small
}

// checkClips applies S6: each clip ends 400 ms before the next sentence and speaks the text the
// manifest recorded, and its word times, when it has them, run in order inside the clip.
func checkClips(audio map[string]ClipInfo, ch Chapter, add adder) {
	for i, s := range ch.Sentences {
		where := fmt.Sprintf("%s/sentence %d", ch.ID, i)
		if s.Clip == "" {
			add("S6", where, "no clip")
			continue
		}
		info, ok := audio[s.Clip]
		if !ok {
			add("S6", where, "clip %s is not in the audio manifest", s.Clip)
			continue
		}
		next := ch.EndMs
		if i+1 < len(ch.Sentences) {
			next = ch.Sentences[i+1].At
		}
		if end := s.At + info.Ms; end > next-sceneClipGapMs {
			add("S6", where, "clip ends at %d, later than %d ms before %d", end, sceneClipGapMs, next)
		}
		if info.TextHash != TextHash(s.Spoken()) {
			add("S6", where, "the spoken text does not match the clip's recorded text")
		}
		for k, w := range info.Words {
			if w < 0 || w >= info.Ms || (k > 0 && w <= info.Words[k-1]) {
				add("S6", where, "word %d at %d ms is out of order or outside the clip", k, w)
				break
			}
		}
	}
}

// checkDeadSentences applies S7: every sentence's window holds the start of something, or the
// arrival of a camera move that left before the sentence so its place is in frame when named.
func checkDeadSentences(ch Chapter, add adder) {
	var starts []int
	for _, p := range ch.Pieces {
		for i, k := range p.Keys {
			if i > 0 {
				starts = append(starts, p.Keys[i-1].T, k.T)
			}
		}
		for _, a := range p.Alpha {
			starts = append(starts, int(a[0]))
		}
		for _, s := range p.States {
			starts = append(starts, s.From)
		}
		for _, n := range p.Named {
			if len(n) > 0 {
				starts = append(starts, n[0])
			}
		}
		for _, w := range p.Lit {
			starts = append(starts, w[0])
		}
	}
	starts = append(starts, ringStarts(ch)...)
	starts = append(starts, chartStarts(ch)...)
	for _, e := range ch.Effects {
		starts = append(starts, e.T, e.From)
	}
	for _, m := range ch.Marks {
		starts = append(starts, m.T)
	}
	for _, f := range ch.Fixtures {
		for _, s := range f.States {
			starts = append(starts, s.From)
		}
		if f.Gone != nil {
			starts = append(starts, f.Gone[0])
		}
		if f.Laid != nil {
			starts = append(starts, f.Laid[0])
		}
		for _, w := range f.Lit {
			starts = append(starts, w[0])
		}
		for _, fl := range f.Fills {
			starts = append(starts, fl.From)
		}
	}
	for _, it := range ch.Intents {
		starts = append(starts, it.From)
	}
	for _, r := range ch.Routes {
		for _, tw := range r.Towns {
			starts = append(starts, tw.T)
		}
	}
	if ch.Far != nil {
		starts = append(starts, ch.Far.From)
	}
	for _, b := range ch.Camera.Beats {
		if b.T == nil {
			starts = append(starts, b.From, b.To)
		}
	}
	sort.Ints(starts)
	for i, s := range ch.Sentences {
		end := ch.EndMs
		if i+1 < len(ch.Sentences) {
			end = ch.Sentences[i+1].At
		}
		k := sort.SearchInts(starts, s.At)
		if k >= len(starts) || starts[k] >= end {
			add("S7", fmt.Sprintf("%s/sentence %d", ch.ID, i), "nothing starts between %d and %d", s.At, end)
		}
	}
}

// checkNamedPlaces applies S8: every feature the narration names is drawn in the chapter. A
// match may carry a leading capitalized word, as "Across Willoughby Run" does, so any run of
// two or more of its last words that is drawn counts.
func checkNamedPlaces(ch Chapter, add adder) {
	norm := strings.NewReplacer("’", "'").Replace
	var known []string
	keep := func(s string) {
		if s != "" {
			known = append(known, strings.ToLower(norm(s)))
		}
	}
	for _, f := range ch.Fixtures {
		keep(f.Label)
	}
	for _, n := range ch.Names {
		keep(n.Text)
	}
	for _, p := range ch.Places {
		keep(p.Text)
	}
	for _, p := range ch.Pieces {
		keep(p.Name)
	}
	for _, m := range ch.Marks {
		keep(m.Label)
	}
	for _, g := range ch.Groups {
		keep(g.Name)
	}
	for _, r := range ch.Routes {
		keep(r.Name)
		if r.Renamed != nil {
			keep(r.Renamed.Name)
		}
		if r.Bare {
			continue
		}
		for _, tw := range r.Towns {
			keep(tw.Name)
		}
	}
	drawn := func(name string) bool {
		words := strings.Fields(strings.ToLower(norm(name)))
		for i := 0; i+1 < len(words); i++ {
			if slices.Contains(known, strings.Join(words[i:], " ")) {
				return true
			}
		}
		return false
	}
	for i, s := range ch.Sentences {
		for _, name := range sceneNamedPlace.FindAllString(s.Text, -1) {
			if name = strings.TrimSpace(name); !drawn(name) {
				add("S8", fmt.Sprintf("%s/sentence %d", ch.ID, i), "%q is named but not drawn", name)
			}
		}
	}
}

// checkCamera applies S9: beats name real views and do not overlap, pitch stays at or under 60,
// and tilt windows stay inside the chapter.
func checkCamera(ch Chapter, add adder) {
	cam := ch.Camera
	for name, v := range cam.Views {
		if v.Top.P > sceneMaxPitch || v.Tilt.P > sceneMaxPitch {
			add("S9", ch.ID+"/view "+name, "pitch passes %.0f", sceneMaxPitch)
		}
	}
	lastEnd := -1
	for i, b := range cam.Beats {
		where := fmt.Sprintf("%s/beat %d", ch.ID, i)
		if _, ok := cam.Views[b.View]; !ok {
			add("S9", where, "view %q does not exist", b.View)
		}
		if b.T != nil {
			if *b.T < 0 || *b.T > ch.EndMs {
				add("S9", where, "time %d is outside the chapter", *b.T)
			}
			continue
		}
		if b.To < b.From || b.From < 0 || b.To > ch.EndMs {
			add("S9", where, "window %d to %d is not inside the chapter", b.From, b.To)
		}
		if b.From < lastEnd {
			add("S9", where, "starts at %d before the last beat ends at %d", b.From, lastEnd)
		}
		lastEnd = b.To
	}
	for i, w := range cam.Tilt {
		ok := w.In[0] >= 0 && w.In[0] <= w.In[1] && w.In[1] <= w.Out[0] && w.Out[0] <= w.Out[1] &&
			w.Out[1] <= ch.EndMs
		if !ok {
			add("S9", fmt.Sprintf("%s/tilt %d", ch.ID, i), "tilt window leaves the chapter or runs backward")
		}
	}
}

// linkRaw holds the characters a person link must carry percent-encoded. A raw parenthesis or
// space ends a link early in Markdown and in many readers, so the panel's biography goes to the
// wrong page or to none.
const linkRaw = " ()<>\"'[]{}|\\^`"

// cleanLink reports whether link is an https URL with a host and every character from linkRaw
// percent-encoded.
func cleanLink(link string) bool {
	u, err := url.Parse(link)
	return err == nil && u.Scheme == "https" && u.Host != "" && !strings.ContainsAny(link, linkRaw)
}

// checkPersons applies S10: a mark about a person links to the person with a clean https link
// and cites a row, a sentence ref names words found once in its sentence and either a mark about
// a person or a person of its own with a clean https link, a sentence that names a person in the
// window of that person's mark links the name, and one name in a chapter keeps one link, since
// the people panel lists each name once and would drop the second.
func checkPersons(ch Chapter, add adder) {
	marks := map[string]Mark{}
	links := map[string]string{}
	person := func(where string, p *Person) {
		if prev, ok := links[p.Name]; ok && prev != p.Link {
			add("S10", where, "%s carries two links, %s and %s", p.Name, prev, p.Link)
		}
		links[p.Name] = p.Link
	}
	for _, m := range ch.Marks {
		marks[m.ID] = m
		if m.Person == nil {
			continue
		}
		if !cleanLink(m.Person.Link) {
			add("S10", ch.ID+"/"+m.ID, "%s has no clean https link: %q", m.Person.Name, m.Person.Link)
		}
		person(ch.ID+"/"+m.ID, m.Person)
		if m.Row == "" {
			add("S10", ch.ID+"/"+m.ID, "%s has no row", m.Person.Name)
		}
	}
	for _, m := range ch.Marks {
		if m.BadgeEnds && (m.Person == nil || len(m.Labels) == 0) {
			add("S10", ch.ID+"/"+m.ID, "the badge ends with the label's last window, but the mark has no person or no label windows")
		}
		if (m.LabelOver || m.LabelClear) && m.Label == "" {
			add("S10", ch.ID+"/"+m.ID, "the label has a place of its own, over the mark or clear of the units, but the mark has no label")
		}
	}
	for i, s := range ch.Sentences {
		where := fmt.Sprintf("%s/sentence %d", ch.ID, i)
		linked := map[string]bool{}
		for _, r := range s.Refs {
			if n := strings.Count(s.Text, r.Text); r.Text == "" || n != 1 {
				add("S10", where, "ref %q is found %d times in the sentence", r.Text, n)
			}
			switch {
			case r.Mark != "" && r.Person != nil:
				add("S10", where, "ref %q names both mark %q and a person", r.Text, r.Mark)
			case r.Person != nil:
				if r.Person.Name == "" || !cleanLink(r.Person.Link) {
					add("S10", where, "ref %q names a person with no name or no clean https link: %q", r.Text, r.Person.Link)
				}
				person(where, r.Person)
			default:
				if m, ok := marks[r.Mark]; !ok || m.Person == nil {
					add("S10", where, "ref %q names mark %q, which is not a mark about a person", r.Text, r.Mark)
				}
				linked[r.Mark] = true
			}
		}
		end := ch.EndMs
		if i+1 < len(ch.Sentences) {
			end = ch.Sentences[i+1].At
		}
		for _, m := range ch.Marks {
			if m.Person == nil || m.T < s.At || m.T >= end || linked[m.ID] {
				continue
			}
			words := strings.Fields(m.Person.Name)
			if len(words) > 0 && strings.Contains(s.Text, words[len(words)-1]) {
				add("S10", where, "names %s in the window of mark %q without a ref", m.Person.Name, m.ID)
			}
		}
	}
}

// sceneCreditRunes is the most characters a sentence's credit holds, so it stays on one line of a
// phone's caption.
const sceneCreditRunes = 56

// nameLeastPx and nameMostPx bound the size of a ground name that has its own.
const (
	nameLeastPx = 10
	nameMostPx  = 24
)

// checkLabels applies S11: labels stay at four words or fewer, piece ids are unique, and a mark
// that rides a piece names one that exists.
func checkLabels(ch Chapter, add adder) {
	long := func(where, label string) {
		if n := len(strings.Fields(label)); n > sceneLabelWords {
			add("S11", ch.ID+"/"+where, "label %q has %d words", label, n)
		}
	}
	ids := map[string]bool{}
	for _, p := range ch.Pieces {
		if ids[p.ID] {
			add("S11", ch.ID+"/"+p.ID, "two pieces share the id")
		}
		ids[p.ID] = true
		long(p.ID, p.Name)
	}
	for _, m := range ch.Marks {
		long(m.ID, m.Label)
		if m.Piece != "" && !ids[m.Piece] {
			add("S11", ch.ID+"/"+m.ID, "mark rides piece %q, which does not exist", m.Piece)
		}
	}
	for _, f := range ch.Fixtures {
		long(f.ID, f.Label)
	}
	for _, n := range ch.Names {
		if n.Size != 0 && (n.Size < nameLeastPx || n.Size > nameMostPx) {
			add("S11", ch.ID+"/"+n.Text, "the name is %.0f px; one with its own size is %d to %d", n.Size,
				nameLeastPx, nameMostPx)
		}
	}
	for i, s := range ch.Sentences {
		if n := len([]rune(s.Credit)); n > sceneCreditRunes {
			add("S11", fmt.Sprintf("%s/sentence %d", ch.ID, i), "the credit has %d characters, over %d",
				n, sceneCreditRunes)
		}
	}
	for _, g := range ch.Groups {
		if ids[g.ID] {
			add("S11", ch.ID+"/"+g.ID, "a group shares its id with another group or a piece")
		}
		ids[g.ID] = true
		long(g.ID, g.Name)
		checkGroup(ch, g, add)
	}
}

// renames reports whether a group gives one piece another name for a while: the piece has a name of
// its own that shows at some other time, or another group gives it a different one.
func renames(ch Chapter, g GroupName) bool {
	if len(g.Pieces) != 1 || len(g.Guns) > 0 {
		return false
	}
	id := g.Pieces[0]
	return slices.ContainsFunc(ch.Pieces, func(p Piece) bool {
		return p.ID == id && p.Name != "" && len(p.Named) > 0
	}) || slices.ContainsFunc(ch.Groups, func(o GroupName) bool {
		return o.Name != g.Name && len(o.Pieces) == 1 && len(o.Guns) == 0 && o.Pieces[0] == id
	})
}

// checkGroup applies S11 to a name for several pieces or batteries: it has words and windows, it
// stands for two or more of one side, or for one battery, which has no name of its own, or gives one
// named piece another name for a while, or names one piece on a wide screen only, no piece of it shows
// a name of its own while it shows, and every battery of it is in place while it shows.
func checkGroup(ch Chapter, g GroupName, add adder) {
	where := ch.ID + "/" + g.ID
	if strings.TrimSpace(g.Name) == "" || len(g.Named) == 0 {
		add("S11", where, "the group has no name or no window")
	}
	if g.WideLabel && g.PhoneLabel {
		add("S11", where, "the name shows on no screen, being for a phone only and a wide screen only")
	}
	if n := len(g.Pieces) + len(g.Guns); n < 2 && len(g.Guns) != 1 && (n != 1 || !g.WideLabel) && !renames(ch, g) {
		add("S11", where, "the group names %d pieces, not two or more, one with a name of its own, or one on a wide screen", n)
	}
	side := ""
	for _, id := range g.Pieces {
		i := slices.IndexFunc(ch.Pieces, func(p Piece) bool { return p.ID == id })
		if i < 0 {
			add("S11", where, "the group names piece %q, which does not exist", id)
			continue
		}
		p := ch.Pieces[i]
		if side != "" && p.Side != side {
			add("S11", where, "the group names pieces of two sides")
		}
		side = p.Side
		if p.Name == "" {
			continue
		}
		for _, n := range p.Named {
			for _, w := range g.Named {
				if len(n) > 1 && len(w) > 1 && n[0] < w[1] && w[0] < n[1] {
					add("S11", where, "piece %q shows its own name from %d to %d, inside the group's window", id, n[0], n[1])
				}
			}
		}
	}
	for _, id := range g.Guns {
		i := slices.IndexFunc(ch.Guns, func(q Gun) bool { return q.ID == id })
		if i < 0 {
			add("S11", where, "the group names battery %q, which does not exist", id)
			continue
		}
		q := ch.Guns[i]
		if side != "" && q.Side != side {
			add("S11", where, "the group names pieces of two sides")
		}
		side = q.Side
		for _, w := range g.Named {
			if len(w) > 1 && (q.Come != nil && w[0] < q.Come[1] || q.Gone != nil && w[1] > q.Gone[0]) {
				add("S11", where, "the name shows from %d to %d, while battery %q is not in place", w[0], w[1], id)
			}
		}
	}
}

// checkShape applies S12: eases, state kinds, piece kinds, and sizing come from the scene's
// vocabularies, a kit piece draws a picture from its kind's set and no other piece draws one, a
// key turns about a pivot or bends toward a via but not both, a pivot key lands where the turn
// puts it, a march leg lasts at least its start, ramp, sway, and stragglers belong to a waver,
// shards belong to a broken state, a mass covers the ground its strength takes, a ribbon gives the
// points of its front, a look goes with its piece's kind, and a stop lasts its squash and spring.
func checkShape(ch Chapter, add adder) {
	for _, p := range ch.Pieces {
		where := ch.ID + "/" + p.ID
		if !slices.Contains(scenePieceKinds, p.Kind) {
			add("S12", where, "kind %q is not one of %s", p.Kind, strings.Join(scenePieceKinds, ", "))
		}
		if set, kit := sceneKitArt[p.Kind]; kit && !slices.Contains(set, p.Art) {
			add("S12", where, "%s art %q is not one of %s", p.Kind, p.Art, strings.Join(set, ", "))
		} else if !kit && p.Art != "" {
			add("S12", where, "a %s draws no picture, but art is %q", p.Kind, p.Art)
		}
		if p.Margin < 0 || p.Margin > sceneMarginMax {
			add("S12", where, "margin %.0f m is outside 0 to %.0f m", p.Margin, sceneMarginMax)
		} else if p.Margin > 0 && p.Kind != "company" {
			add("S12", where, "a %s has a margin; only a company placed by sector does", p.Kind)
		}
		checkMass(where, p, add)
		checkRibbon(where, p, add)
		checkBreaks(ch, p, add)
		checkLook(where, p, add)
		checkTrail(ch, p, add)
		if p.Post != "" && p.Kind != "strongpoint" {
			add("S12", where, "a %s is a part of strongpoint %q; only a work is", p.Kind, p.Post)
		}
		checkLit(where, p, add)
		if !slices.Contains(sceneSized, p.Sized) {
			add("S12", where, "sized %q is not class, row, or figure", p.Sized)
		}
		if p.Sized == figureSize && !slices.Contains(sceneFigureKinds, p.Kind) {
			add("S12", where, "a %s is sized as a figure; only one person on foot, on a horse, or of a staff is", p.Kind)
		}
		for i, k := range p.Keys {
			if !slices.Contains(sceneEases, k.Ease) {
				add("S12", where, "key %d ease %q is not inout, march, stop, or linear", i, k.Ease)
			}
			if k.Pivot != nil && k.Via != nil {
				add("S12", where, "key %d has both a pivot and a via", i)
			}
			if i == 0 {
				if k.Pivot != nil || k.Via != nil {
					add("S12", where, "the first key has a pivot or a via, with no path to bend")
				}
				continue
			}
			prev := p.Keys[i-1]
			if (p.Kind == "craft" || p.Kind == "armor") && k.Via == nil && k.Pivot == nil {
				checkCraftCourse(where, i, prev, k, add)
			}
			if k.Pivot != nil {
				lat, lon := wheelAt(prev, k, 1)
				if d := distanceM(LatLon{lat, lon}, LatLon{k.Lat, k.Lon}); d > scenePivotLandM {
					add("S12", where, "key %d lands %.1f m from where its turn puts it", i, d)
				}
			}
			if k.Ease == "march" && float64(k.T-prev.T) < marchStartMs {
				add("S12", where, "key %d marches for %d ms, under the %.0f ms start", i, k.T-prev.T, marchStartMs)
			}
			if k.Ease == "stop" && k.T-prev.T < stopSpringMs {
				add("S12", where, "key %d stops in %d ms, under the %d ms squash and spring", i, k.T-prev.T, stopSpringMs)
			}
		}
		for _, st := range p.States {
			if !slices.Contains(sceneStateKinds, st.Kind) {
				add("S12", where, "state %q is not fight, waver, broken, surrendered, burning, or pinned", st.Kind)
			}
			if st.Kind == "burning" && !slices.Contains(sceneBurnKinds, p.Kind) {
				add("S12", where, "a %s cannot burn; only %s do", p.Kind, strings.Join(sceneBurnKinds, ", "))
			}
			if st.Kind == "pinned" && (st.Sway != 0 || st.Stragglers || st.Ramp < 0) {
				add("S12", where, "state pinned has sway, stragglers, or a ramp under 0")
			}
			if st.Kind != "waver" && st.Kind != "pinned" && (st.Ramp != 0 || st.Sway != 0 || st.Stragglers) {
				add("S12", where, "state %s has ramp, sway, or stragglers, which belong to a waver", st.Kind)
			}
			if st.Shards != 0 && (st.Kind != "broken" || st.Shards < 2) {
				add("S12", where, "state %s has %d shards; only a broken state splits, into 2 or more",
					st.Kind, st.Shards)
			}
			if st.Named && st.Kind != "broken" {
				add("S12", where, "state %s keeps a name, which only a broken state hides", st.Kind)
			}
			if (st.Losses != 0 || st.LossAt != 0) && (st.Kind != "waver" || p.Kind != "company") {
				add("S12", where, "state %s of a %s has losses, which belong to a company's waver", st.Kind, p.Kind)
			}
			if st.Losses < 0 || st.Losses > 1 || math.Abs(st.LossAt) > 0.5 {
				add("S12", where, "losses %.2f at %.2f are outside 0 to 1 at -0.5 to 0.5", st.Losses, st.LossAt)
			}
			if st.Firing != nil && st.Kind != "fight" {
				add("S12", where, "state %s has a firing part, which belongs to a fight", st.Kind)
			}
			if st.Both && (st.Kind != "fight" || st.Firing != nil) {
				add("S12", where, "state %s fires both ways; only a fight of a whole front does", st.Kind)
			}
			if st.Firing != nil && (len(st.Firing) != 2 || st.Firing[0] < -0.5 || st.Firing[1] > 0.5 ||
				st.Firing[1]-st.Firing[0] < sceneFiringMin) {
				add("S12", where, "firing part %v is not two shares from -0.5 to 0.5, at least %.1f apart",
					st.Firing, sceneFiringMin)
			}
		}
	}
}

// checkMass applies S12 to a mass: it says how many people it holds, each key covers the ground they
// take waiting or in the open, and it has no line to rock or to split. Only a mass has a strength,
// a soft edge, a loose key, or a pinned state, or stands as a symbol: a sign on a far view's map,
// which has no strength to size it by. Only a mass draws its people one by one, and those have
// none either.
func checkMass(where string, p Piece, add adder) {
	if p.Kind != "mass" {
		if p.Strength != 0 || p.Soft || p.Symbol || p.Figures != 0 {
			add("S12", where,
				"a %s has a strength, a soft edge, or figures, or is a symbol; only a mass is", p.Kind)
		}
		if slices.ContainsFunc(p.Keys, func(k Key) bool { return k.Loose != 0 }) {
			add("S12", where, "a %s has a loose key; only a mass comes apart", p.Kind)
		}
		for _, st := range p.States {
			if st.Kind == "pinned" {
				add("S12", where, "a %s is pinned; only a mass is", p.Kind)
			}
		}
		return
	}
	if p.Figures != 0 {
		if p.Figures < sceneFiguresLeast || p.Figures > sceneFiguresMost {
			add("S12", where, "%d figures; a group seen one by one has %d to %d", p.Figures,
				sceneFiguresLeast, sceneFiguresMost)
		}
		if p.Strength != 0 || p.Soft || p.Symbol {
			add("S12", where, "a group of figures has a strength or a soft edge, or is a symbol")
		}
		return
	}
	if p.Symbol && p.Strength != 0 {
		add("S12", where, "a symbol has strength %d; its size is ours and counts no one", p.Strength)
		return
	}
	if p.Strength <= 0 && !p.Symbol {
		add("S12", where, "a mass has strength %d; it needs how many people it holds", p.Strength)
		return
	}
	for i, k := range p.Keys {
		if k.Loose < 0 || k.Loose > 1 {
			add("S12", where, "key %d is loose by %.2f, outside 0 to 1", i, k.Loose)
		}
		if p.Symbol {
			continue
		}
		got := k.Len * k.Depth / float64(p.Strength)
		if !slices.ContainsFunc(sceneMassPersonM2, func(want float64) bool {
			return math.Abs(got-want) <= sceneMassSlack*want
		}) {
			add("S12", where, "key %d gives each person %.1f m2; a mass gives 15 or 50", i, got)
		}
	}
	for _, st := range p.States {
		if st.Sway != 0 || st.Shards != 0 || st.Firing != nil || st.Both {
			add("S12", where,
				"state %s of a mass has sway, shards, a firing part, or fire both ways, which a line has",
				st.Kind)
		}
	}
}

// checkLit applies S12 to a piece's bright edge: only a foot, horse, or ribbon has an edge to
// light, and each window is long enough to brighten and settle back.
func checkLit(where string, p Piece, add adder) {
	if len(p.Lit) > 0 && !slices.Contains(sceneLitKinds, p.Kind) {
		add("S12", where, "a %s is lit; only %s is", p.Kind, strings.Join(sceneLitKinds, " or "))
	}
	for _, w := range p.Lit {
		if w[1]-w[0] < sceneLitMs {
			add("S12", where, "lit from %d to %d, under %d ms", w[0], w[1], sceneLitMs)
		}
	}
}

// checkMassScale applies S12 to a chapter's masses together: at every moment each person covers the
// same ground in all that show, so their sizes can be compared by eye.
func checkMassScale(ch Chapter, add adder) {
	var masses []Piece
	for _, p := range ch.Pieces {
		if p.Kind == "mass" && p.Strength > 0 && len(p.Keys) > 0 {
			masses = append(masses, p)
		}
	}
	told := map[string]bool{}
	for t := 0; t <= ch.EndMs; t += sceneSampleMs {
		least, most, low, high := math.Inf(1), 0.0, "", ""
		for _, p := range masses {
			if alphaAt(p, t) < scenePresentAlpha {
				continue
			}
			k := keyAt(p, t)
			each := k.Len * k.Depth / float64(p.Strength)
			if each < least {
				least, low = each, p.ID
			}
			if each > most {
				most, high = each, p.ID
			}
		}
		where := ch.ID + "/" + low + "+" + high
		if most-least > sceneMassApart*most && !told[where] {
			told[where] = true
			add("S12", where, "at %d ms a person covers %.1f m2 in one mass and %.1f in the other", t, least, most)
		}
	}
}

// checkSymbols applies S12 to a chapter's symbols: they stand only on a region's ground, and never
// beside a mass sized by its people, whose size a viewer would then compare with theirs.
func checkSymbols(ch Chapter, scale string, add adder) {
	for _, p := range ch.Pieces {
		if !p.Symbol {
			continue
		}
		where := ch.ID + "/" + p.ID
		if scale != "region" && scale != continentScale {
			add("S12", where, "a symbol is for a far view, and this ground is not a region or a continent")
		}
		for t := 0; t <= ch.EndMs; t += sceneSampleMs {
			i := slices.IndexFunc(ch.Pieces, func(q Piece) bool {
				return q.Kind == "mass" && !q.Symbol && alphaAt(q, t) >= scenePresentAlpha
			})
			if i >= 0 && alphaAt(p, t) >= scenePresentAlpha {
				add("S12", where, "at %d ms the symbol shows beside %q, which is sized by its people",
					t, ch.Pieces[i].ID)
				break
			}
		}
	}
}

// checkCraftCourse applies S12 to one leg of a landing craft or a tank: one that moves between two
// keys faces along its track at both, within sceneCraftYawDeg, so it never runs in broadside.
func checkCraftCourse(where string, i int, a, b Key, add adder) {
	if distanceM(LatLon{a.Lat, a.Lon}, LatLon{b.Lat, b.Lon}) < sceneCraftMoveM {
		return
	}
	dy := (b.Lat - a.Lat) * metersPerDegLat
	dx := (b.Lon - a.Lon) * metersPerDegLon * math.Cos((a.Lat+b.Lat)/2*math.Pi/180)
	track := math.Atan2(dy, dx) * 180 / math.Pi
	for _, face := range []float64{a.Face, b.Face} {
		if off := math.Abs(math.Remainder(face-track, 360)); off > sceneCraftYawDeg {
			add("S12", where, "key %d runs on a track of %.0f degrees facing %.0f, %.0f off", i, track, face, off)
		}
	}
}

// checkLanes applies S14 to the craft: while two craft both show, their footprints stay
// sceneCraftGapM apart and their tracks never cross, so each keeps its own lane and its place in
// the wave.
func checkLanes(frame LatLon, ch Chapter, add adder) {
	var craft []Piece
	for _, p := range ch.Pieces {
		if p.Kind == "craft" && len(p.Keys) > 0 {
			craft = append(craft, p)
		}
	}
	for i := range craft {
		for j := i + 1; j < len(craft); j++ {
			a, b := craft[i], craft[j]
			where := ch.ID + "/" + a.ID + "+" + b.ID
			near := -1
			var ta, tb [][2]float64
			for t := 0; t <= ch.EndMs; t += sceneSampleMs {
				if alphaAt(a, t) < scenePresentAlpha || alphaAt(b, t) < scenePresentAlpha {
					continue
				}
				ka, kb := keyAt(a, t), keyAt(b, t)
				if near < 0 && polygonGap(pieceRect(frame, ka), pieceRect(frame, kb)) < sceneCraftGapM {
					near = t
				}
				ta = trackAdd(ta, toXY(frame, LatLon{ka.Lat, ka.Lon}))
				tb = trackAdd(tb, toXY(frame, LatLon{kb.Lat, kb.Lon}))
			}
			if near >= 0 {
				add("S14", where, "craft come within %.0f m of each other at %d ms", sceneCraftGapM, near)
			}
			if tracksCross(ta, tb) {
				add("S14", where, "craft tracks cross while both show")
			}
		}
	}
}

// trackAdd appends p to a track when it lies sceneCraftMoveM or more from the track's last point.
func trackAdd(track [][2]float64, p [2]float64) [][2]float64 {
	if n := len(track); n > 0 && math.Hypot(p[0]-track[n-1][0], p[1]-track[n-1][1]) < sceneCraftMoveM {
		return track
	}
	return append(track, p)
}

// tracksCross reports whether any leg of track a crosses any leg of track b.
func tracksCross(a, b [][2]float64) bool {
	for i := 1; i < len(a); i++ {
		for j := 1; j < len(b); j++ {
			if legsCross(a[i-1], a[i], b[j-1], b[j]) {
				return true
			}
		}
	}
	return false
}

// legsCross reports whether the legs from p to q and from r to s cross at a point inside both.
func legsCross(p, q, r, s [2]float64) bool {
	turn := func(a, b, c [2]float64) float64 { return (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0]) }
	d1, d2 := turn(r, s, p), turn(r, s, q)
	d3, d4 := turn(p, q, r), turn(p, q, s)
	return d1*d2 < 0 && d3*d4 < 0
}

// checkAim applies S14 to the tanks: a tank that fires from its own place faces its target,
// within sceneAimDeg, at every moment of the fire that it shows.
func checkAim(ch Chapter, add adder) {
	pieces := map[string]Piece{}
	for _, p := range ch.Pieces {
		pieces[p.ID] = p
	}
	for i, e := range ch.Effects {
		src, ok := pieces[e.Piece]
		if e.Kind != "fire" || !ok || src.Kind != "armor" || len(src.Keys) == 0 {
			continue
		}
		dst, ok := pieces[e.Target]
		if !ok || len(dst.Keys) == 0 {
			continue
		}
		for t := e.From; t <= e.From+e.Ms; t += sceneSampleMs {
			if alphaAt(src, t) < scenePresentAlpha {
				continue
			}
			ks, kt := keyAt(src, t), keyAt(dst, t)
			want := bearingDeg(LatLon{ks.Lat, ks.Lon}, LatLon{kt.Lat, kt.Lon})
			if off := math.Abs(math.Remainder(ks.Face-want, 360)); off > sceneAimDeg {
				add("S14", fmt.Sprintf("%s/effect %d", ch.ID, i), "tank %s fires on %s facing %.0f degrees, %.0f off its bearing of %.0f, at %d ms",
					src.ID, dst.ID, ks.Face, off, want, t)
				break
			}
		}
	}
}

// bearingDeg returns the direction from a to b in degrees, 0 east and 90 north.
func bearingDeg(a, b LatLon) float64 {
	dy := (b[0] - a[0]) * metersPerDegLat
	dx := (b[1] - a[1]) * metersPerDegLon * math.Cos((a[0]+b[0])/2*math.Pi/180)
	return math.Atan2(dy, dx) * 180 / math.Pi
}

// checkWorkLines applies S12 to a side's trenches, walls, and wire: each is a line of two or more
// points and names a side of the scene.
func checkWorkLines(sc Scene, ch Chapter, add adder) {
	for _, f := range ch.Fixtures {
		if !slices.Contains(sceneWorkLines, f.Kind) {
			continue
		}
		where := ch.ID + "/" + f.ID
		if len(f.Line) < 2 {
			add("S12", where, "%s has %d points, not a line", f.Kind, len(f.Line))
		}
		if _, ok := sc.Sides[f.Side]; !ok {
			add("S12", where, "%s names side %q, which the scene does not have", f.Kind, f.Side)
		}
	}
}

// checkSides applies S12 to the sides: each of a side's colors is written as #rrggbb.
func checkSides(sc Scene, add adder) {
	keys := make([]string, 0, len(sc.Sides))
	for k := range sc.Sides {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		side := sc.Sides[k]
		for _, c := range []string{side.Color, side.Edge, side.Light, side.Second} {
			if c != "" && !sceneSideColor.MatchString(c) {
				add("S12", "side "+k, "color %q is not written as #rrggbb", c)
			}
		}
	}
}

// checkEffects applies S13: an effect's kind comes from the vocabulary and what it names exists.
// Gunfire and a salvo name a battery, and a salvo the piece it strikes. A battery that is taken
// falls to another side of the scene and fires no more after, and one that loses a gun has lost it
// by then. Naval gunfire comes from
// a warship piece, falls on a point, and fires at least once, at a set interval when it fires
// more. A sortie flies for a side of the scene, draws an aircraft picture, flies one to five
// aircraft along a route of two or more points, and lasts some time. Smoke lies along a line of
// two or more points and lasts some time, and so does surf, whose edge may rise with the tide.
// Fire names its weapon and falls on a piece that exists, or within a spread of up to 400 m about
// a point of open ground, for some time; machine-gun and gun fire come from a piece or a point,
// and indirect fire from neither. Only gun and indirect fire fall on open ground. Musket fire
// passes between a piece and its target and sets no interval: the engine fixes its rate. Every
// other fire sets one. Only musket fire is marked one way, since every other fire already is.
// Dust, a wash, and a dot mark have checks of their own.
func checkEffects(sc Scene, ch Chapter, add adder) {
	guns, pieces := map[string]bool{}, map[string]Piece{}
	come, taken, gone := map[string]int{}, map[string]int{}, map[string]int{}
	for _, m := range ch.Marks {
		checkDot(ch.ID+"/"+m.ID, sc, m, add)
	}
	for _, g := range ch.Guns {
		guns[g.ID] = true
		if g.From != nil && (g.Come == nil || g.Come[1]-g.Come[0] < sceneRollMs) {
			add("S13", ch.ID+"/"+g.ID, "rolls in with no come window of %d ms or more", sceneRollMs)
		}
		if g.To != nil && (g.Gone == nil || g.Gone[1]-g.Gone[0] < sceneRollMs) {
			add("S13", ch.ID+"/"+g.ID, "rolls out with no gone window of %d ms or more", sceneRollMs)
		}
		if g.Come != nil {
			come[g.ID] = g.Come[1]
			if g.Gone != nil && g.Gone[0] < g.Come[1] {
				add("S13", ch.ID+"/"+g.ID, "gone from %d, before it has come at %d", g.Gone[0], g.Come[1])
			}
			if g.Taken != nil && g.Taken.T < g.Come[1] {
				add("S13", ch.ID+"/"+g.ID, "taken at %d, before it has come at %d", g.Taken.T, g.Come[1])
			}
		}
		if g.Gone != nil {
			gone[g.ID] = g.Gone[0]
			if g.Taken != nil && g.Gone[0] < g.Taken.T {
				add("S13", ch.ID+"/"+g.ID, "gone from %d, before it is taken at %d", g.Gone[0], g.Taken.T)
			}
		}
		if g.Lost != nil && (g.Taken == nil || g.Lost.To > g.Taken.T || g.Come != nil && g.Lost.From < g.Come[1]) {
			add("S13", ch.ID+"/"+g.ID, "loses a gun from %d to %d, which is not between its coming and its taking",
				g.Lost.From, g.Lost.To)
		}
		if g.Taken == nil {
			continue
		}
		taken[g.ID] = g.Taken.T
		if _, ok := sc.Sides[g.Taken.Side]; !ok || g.Taken.Side == g.Side {
			add("S13", ch.ID+"/"+g.ID, "taken by side %q, which is not another side of the scene", g.Taken.Side)
		}
	}
	for _, p := range ch.Pieces {
		pieces[p.ID] = p
	}
	for i, e := range ch.Effects {
		where := fmt.Sprintf("%s/effect %d", ch.ID, i)
		if e.Kind != "fire" && (e.Land != nil || e.Spread != 0) {
			add("S13", where, "%s falls on open ground, which only fire does", e.Kind)
		}
		if e.OneWay && (e.Kind != "fire" || e.Weapon != "musket") {
			add("S13", where, "%s is marked one way, which only musket fire is", e.Kind)
		}
		switch e.Kind {
		case "gunfire", "salvo":
			if !guns[e.Gun] {
				add("S13", where, "%s from battery %q, which does not exist", e.Kind, e.Gun)
			}
			if _, ok := pieces[e.Piece]; e.Kind == "salvo" && !ok {
				add("S13", where, "salvo strikes piece %q, which does not exist", e.Piece)
			}
			first, last := e.T, e.T
			if e.Kind == "gunfire" {
				first, last = e.From, e.From+max(0, e.Count-1)*e.Every
			}
			if t, ok := come[e.Gun]; ok && first < t {
				add("S13", where, "%s from battery %q at %d, before it has come at %d", e.Kind, e.Gun, first, t)
			}
			if t, ok := taken[e.Gun]; ok && last > t {
				add("S13", where, "%s from battery %q at %d, after it is taken at %d", e.Kind, e.Gun, last, t)
			}
			if t, ok := gone[e.Gun]; ok && last > t {
				add("S13", where, "%s from battery %q at %d, after it is gone from %d", e.Kind, e.Gun, last, t)
			}
		case "naval":
			if p, ok := pieces[e.Piece]; !ok || p.Kind != "warship" {
				add("S13", where, "naval gunfire from %q, which is not a warship piece", e.Piece)
			}
			if e.At == nil {
				add("S13", where, "naval gunfire falls on no point")
			}
			if e.Count < 1 || (e.Count > 1 && e.Every <= 0) {
				add("S13", where, "naval gunfire fires %d times every %d ms", e.Count, e.Every)
			}
		case "sortie":
			if _, ok := sc.Sides[e.Side]; !ok {
				add("S13", where, "sortie flies for side %q, which is not in the scene", e.Side)
			}
			if !slices.Contains(sceneSortieArt, e.Art) {
				add("S13", where, "sortie art %q is not one of %s", e.Art, strings.Join(sceneSortieArt, ", "))
			}
			if e.Count < 1 || e.Count > sceneSortieMax {
				add("S13", where, "sortie flies %d aircraft, not 1 to %d", e.Count, sceneSortieMax)
			}
			if len(e.Route) < 2 {
				add("S13", where, "sortie route has %d points, under 2", len(e.Route))
			}
			if e.Ms <= 0 {
				add("S13", where, "sortie lasts %d ms", e.Ms)
			}
		case "fire":
			checkFire(where, e, pieces, add)
		case "dust":
			checkDust(where, e, add)
			checkRise(where, e, add)
		case "wash":
			checkWash(where, sc, e, add)
			checkRise(where, e, add)
		case "smoke", "surf":
			if len(e.Route) < 2 {
				add("S13", where, "%s lies along %d points, under 2", e.Kind, len(e.Route))
			}
			if e.Ms <= 0 {
				add("S13", where, "%s lasts %d ms", e.Kind, e.Ms)
			}
			checkRise(where, e, add)
		default:
			add("S13", where, "kind %q is not one of %s", e.Kind, strings.Join(sceneEffectKinds, ", "))
		}
	}
}

// checkRise applies S13 to a rising tide: only surf rises or floods, each risen edge has as many
// points as the surf's route and comes later than the one before inside the surf's window, and a
// flood line has two or more points and goes with a rise.
func checkRise(where string, e Effect, add adder) {
	if e.Kind != "surf" {
		if len(e.Rise) > 0 || len(e.Flood) > 0 {
			add("S13", where, "%s has a rise or a flood, which only surf has", e.Kind)
		}
		return
	}
	last := e.From
	for i, r := range e.Rise {
		if len(r.Route) != len(e.Route) {
			add("S13", where, "rise %d has %d points, not the route's %d", i, len(r.Route), len(e.Route))
		}
		if r.T <= last || r.T > e.From+e.Ms {
			add("S13", where, "rise %d at %d is not after %d inside the surf's window", i, r.T, last)
		}
		last = r.T
	}
	if len(e.Flood) > 0 && (len(e.Flood) < 2 || len(e.Rise) == 0) {
		add("S13", where, "flood of %d points with %d rises; it needs 2 or more points and a rise", len(e.Flood), len(e.Rise))
	}
}

// checkFire applies S13 to one fire effect.
func checkFire(where string, e Effect, pieces map[string]Piece, add adder) {
	if !slices.Contains(sceneFireWeapons, e.Weapon) {
		add("S13", where, "fire weapon %q is not one of %s", e.Weapon, strings.Join(sceneFireWeapons, ", "))
	}
	switch _, ok := pieces[e.Target]; {
	case e.Land != nil && e.Target != "":
		add("S13", where, "fire falls on both piece %q and open ground", e.Target)
	case e.Land != nil && e.Weapon == "mg":
		add("S13", where, "machine-gun fire grazes a piece; it never falls on open ground")
	case e.Land != nil && (e.Spread <= 0 || e.Spread > sceneFireSpreadM):
		add("S13", where, "fire on open ground spreads %.0f m, not over 0 to %.0f", e.Spread, sceneFireSpreadM)
	case e.Land == nil && e.Spread != 0:
		add("S13", where, "fire spreads %.0f m with no open ground to fall on", e.Spread)
	case e.Land == nil && !ok:
		add("S13", where, "fire falls on piece %q, which does not exist", e.Target)
	}
	_, fromPiece := pieces[e.Piece]
	switch {
	case e.Weapon == "indirect" && (e.Piece != "" || e.At != nil):
		add("S13", where, "indirect fire comes from a piece or a point; it falls with no line")
	case e.Weapon == "musket" && e.At != nil:
		add("S13", where, "musket fire comes from a point; it passes only between two pieces")
	case e.Weapon != "indirect" && e.Piece != "" && e.At != nil:
		add("S13", where, "fire comes from both piece %q and a point", e.Piece)
	case e.Weapon != "indirect" && e.Piece != "" && !fromPiece:
		add("S13", where, "fire comes from piece %q, which does not exist", e.Piece)
	case e.Weapon != "indirect" && e.Piece == "" && e.At == nil:
		add("S13", where, "%s fire comes from no piece and no point", e.Weapon)
	}
	switch {
	case e.Weapon == "musket" && e.Land != nil:
		add("S13", where, "musket fire falls on open ground; it passes only between two pieces")
	case e.Weapon == "musket" && (e.Every != 0 || e.Ms <= 0):
		add("S13", where, "musket fire every %d ms for %d ms; it sets no interval and lasts some time", e.Every, e.Ms)
	case e.Weapon != "musket" && (e.Every <= 0 || e.Ms <= 0):
		add("S13", where, "fire every %d ms for %d ms", e.Every, e.Ms)
	}
}

// checkMusket applies S19: musket fire is an engagement a source places, so touching bodies
// never fire without one. Each musket fire passes between two enemy bodies that fight with small
// arms and cites a row, never a ruling alone, whose role is fire and whose time gives a day and an
// hour or a minute. The row of one-way fire names the side that fires. At every moment of its
// window both bodies show, lie within the fight reach of each other, and at least one of them
// fights, and in one-way fire the one fired on does not.
func checkMusket(frame LatLon, rows map[string]SourceRow, ch Chapter, add adder) {
	pieces := map[string]Piece{}
	for _, p := range ch.Pieces {
		pieces[p.ID] = p
	}
	for i, e := range ch.Effects {
		if e.Kind != "fire" || e.Weapon != "musket" {
			continue
		}
		where := fmt.Sprintf("%s/effect %d", ch.ID, i)
		a, okA := pieces[e.Piece]
		b, okB := pieces[e.Target]
		switch {
		case !okA || !okB:
			add("S19", where, "musket fire between %q and %q, which are not both pieces", e.Piece, e.Target)
			continue
		case a.Side == b.Side:
			add("S19", where, "musket fire between %s and %s, which are on one side", a.ID, b.ID)
		case !slices.Contains(sceneMusketKinds, a.Kind) || !slices.Contains(sceneMusketKinds, b.Kind):
			add("S19", where, "musket fire between a %s and a %s, not foot, horse, mass, company, or strongpoint",
				a.Kind, b.Kind)
		case a.Look != "" || b.Look != "":
			add("S19", where, "musket fire between %s and %s, and a body with a look of its own has none",
				a.ID, b.ID)
		}
		checkMusketRow(where, rows, e, add)
		checkOneWay(where, rows, e, a, add)
		if len(a.Keys) == 0 || len(b.Keys) == 0 || e.Ms <= 0 {
			continue
		}
		if t, why := musketBreak(frame, a, b, e); why != "" {
			add("S19", where, "musket fire between %s and %s at %d ms: %s", a.ID, b.ID, t, why)
		}
	}
}

// checkMusketRow applies S19 to the row a musket fire cites: one that resolves, is a fire row,
// and gives a day and a time to the hour or the minute. S3 reports a row that does not resolve.
func checkMusketRow(where string, rows map[string]SourceRow, e Effect, add adder) {
	if e.Row == "" {
		add("S19", where, "musket fire cites no row; an engagement needs a source")
		return
	}
	r, ok := rows[e.Row]
	switch {
	case !ok:
	case r.Role != "fire":
		add("S19", where, "musket fire cites row %q, whose role is %q, not fire", r.ID, r.Role)
	case r.When == nil || r.When.Day == "" || r.When.From == "" ||
		!slices.Contains(sceneMusketPrecisions, r.When.Precision):
		add("S19", where, "musket fire cites row %q, which gives no day and hour of the contact", r.ID)
	}
}

// checkOneWay applies S19 to the row one-way musket fire cites: it names the side that fires, and
// the fire comes from a piece of that side.
func checkOneWay(where string, rows map[string]SourceRow, e Effect, from Piece, add adder) {
	r, ok := rows[e.Row]
	if ok && e.OneWay && r.Side != from.Side {
		add("S19", where, "one-way musket fire comes from %s of side %q, but row %q has side %q firing",
			from.ID, from.Side, r.ID, r.Side)
	}
}

// musketBreak returns the first moment of musket fire e at which a cannot be firing on b, and why:
// one does not show, they lie beyond the fight reach, neither fights, or b fights though the
// fire is one way and b silent. It returns an empty reason when every sample holds.
func musketBreak(frame LatLon, a, b Piece, e Effect) (int, string) {
	for t := e.From; t <= e.From+e.Ms; t += sceneSampleMs {
		switch {
		case alphaAt(a, t) < scenePresentAlpha || alphaAt(b, t) < scenePresentAlpha:
			return t, "one of them does not show"
		case polygonGap(pieceRect(frame, keyAt(a, t)), pieceRect(frame, keyAt(b, t))) > sceneFightReachM:
			return t, fmt.Sprintf("they lie over %.0f m apart", sceneFightReachM)
		case !inState(a, "fight", t) && !inState(b, "fight", t):
			return t, "neither fights"
		case e.OneWay && inState(b, "fight", t):
			return t, fmt.Sprintf("the fire is one way, but %s fights", b.ID)
		}
	}
	return 0, ""
}

// Row vocabularies. A value outside them is a typo, not a new kind.
var (
	legalGrades = []Grade{"1", "2", "R", "C", "T", "3"}
	rowRoles    = []string{"position", "path", "ground", "gun", "person", "claim", "number", "time",
		"fire", "site"}
	rowDerives    = []string{"page-line", "map-element", "survey-layer", "sheet", "named-ground"}
	rowPrecisions = []string{"minute", "hour", "part", "day", "order"}
	rowEchelons   = []string{"army", "corps", "division", "brigade", "regiment", "battalion", "battery",
		"company", "headquarters"}
)

// rowUndated is what a grade C row's claim date says when the source gives no date.
const rowUndated = "undated"

// articleRoles are the roles a grade T row may never have: each one places something on the
// ground, and an article alone never carries a place.
var articleRoles = []string{"position", "path", "gun", "site"}

// articleHost is the only host a grade T row's address may name.
const articleHost = "en.wikipedia.org"

// articleRevision matches a Wikipedia revision id.
var articleRevision = regexp.MustCompile(`^[0-9]+$`)

// rowGroundReachM is how far a named-ground coordinate may lie from the ground row it names.
// Gettysburg sets it. Where a War Department tablet stands for a unit whose grade 2 row names
// a piece of ground, the tablet stands 488 m from that ground for Kemper's brigade (Spangler
// Barn) and 714 m for Alexander's battalion (the Peach Orchard). The limit is the larger of
// the two with under 100 m to spare, and TestNamedGroundReach measures both again from the rows.
const rowGroundReachM = 800.0

// ValidateRows checks a battle's source rows against rules R1 to R9. R1 every row names its
// source and where in it, and every row but a grade 3 gap gives the source's address. R2 every
// row quotes what it read and none is from memory. R3 the grade is legal. R4 a grade 3 row says
// why it is a gap. R5 a role is legal, and a position row has a piece, a side, and
// a time with a legal precision. R6 a coordinate says how it was derived. R7 a named-ground
// coordinate lies within reach of the ground row it names. R8 a grade R row names its scholar
// and work, and a grade C row its claimant and the date of the claim or that it is undated. R9 a
// grade T row quotes a pinned revision of an English Wikipedia article, dates it, and places
// nothing.
func ValidateRows(rows map[string]SourceRow) []SceneProblem {
	ids := make([]string, 0, len(rows))
	for id := range rows {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	var out []SceneProblem
	add := func(rule, id, detail string) {
		out = append(out, SceneProblem{Rule: rule, Where: id, Detail: detail})
	}
	for _, id := range ids {
		r := rows[id]
		if strings.TrimSpace(r.Source.Title) == "" {
			add("R1", id, "no source title")
		}
		if (r.Source.URL == nil || strings.TrimSpace(*r.Source.URL) == "") && r.Grade != "3" {
			add("R1", id, "no source address")
		}
		if strings.TrimSpace(r.Source.Part) == "" && strings.TrimSpace(r.Source.Page) == "" {
			add("R1", id, "no place in the source")
		}
		if strings.TrimSpace(r.Read) == "" {
			add("R2", id, "nothing read")
		}
		if strings.Contains(strings.ToLower(r.Read), "from memory") {
			add("R2", id, "read from memory")
		}
		if !slices.Contains(legalGrades, r.Grade) {
			add("R3", id, fmt.Sprintf("grade %q is not 1, 2, R, C, T, or 3", r.Grade))
		}
		if r.Grade == "3" && strings.TrimSpace(r.Note) == "" {
			add("R4", id, "grade 3 without a note saying why")
		}
		checkRowRole(r, add)
		checkRowPlace(rows, r, add)
		checkRowClaim(r, add)
		checkRowArticle(r, add)
	}
	return out
}

// rowAdder records one row problem.
type rowAdder func(rule, id, detail string)

// checkRowRole applies R5: a role, echelon, or time precision that is given comes from the row
// vocabularies, and a position row names its piece, its side, and its time.
func checkRowRole(r SourceRow, add rowAdder) {
	if r.Role != "" && !slices.Contains(rowRoles, r.Role) {
		add("R5", r.ID, fmt.Sprintf("role %q is not one of %s", r.Role, strings.Join(rowRoles, ", ")))
	}
	if r.Echelon != "" && !slices.Contains(rowEchelons, r.Echelon) {
		add("R5", r.ID, fmt.Sprintf("echelon %q is not one of %s", r.Echelon, strings.Join(rowEchelons, ", ")))
	}
	if r.When != nil && !slices.Contains(rowPrecisions, r.When.Precision) {
		add("R5", r.ID, fmt.Sprintf("precision %q is not one of %s", r.When.Precision,
			strings.Join(rowPrecisions, ", ")))
	}
	if r.Role != "position" {
		return
	}
	if strings.TrimSpace(r.PieceID) == "" {
		add("R5", r.ID, "position row with no piece")
	}
	if strings.TrimSpace(r.Side) == "" {
		add("R5", r.ID, "position row with no side")
	}
	if r.When == nil {
		add("R5", r.ID, "position row with no when")
	}
}

// checkRowPlace applies R6 and R7: a coordinate says how it was derived, and a named-ground
// coordinate names a ground row with a coordinate of its own and lies within reach of it. The
// separate points of a row each carry their own address, so R6 reads the row's own coordinate.
func checkRowPlace(rows map[string]SourceRow, r SourceRow, add rowAdder) {
	if r.Lat == nil && r.Lon == nil {
		return
	}
	if r.Lat == nil || r.Lon == nil {
		add("R6", r.ID, "a latitude or a longitude without the other")
		return
	}
	if !slices.Contains(rowDerives, r.Derive) {
		add("R6", r.ID, fmt.Sprintf("derive %q is not one of %s", r.Derive, strings.Join(rowDerives, ", ")))
		return
	}
	if r.Derive != "named-ground" {
		return
	}
	g, ok := rows[r.At]
	switch {
	case r.At == "":
		add("R7", r.ID, "named-ground coordinate names no ground row")
	case !ok:
		add("R7", r.ID, fmt.Sprintf("ground row %q does not resolve", r.At))
	case g.Role != "ground" || g.Lat == nil || g.Lon == nil:
		add("R7", r.ID, fmt.Sprintf("row %q is not a ground row with a coordinate", r.At))
	default:
		if d := distanceM(LatLon{*r.Lat, *r.Lon}, LatLon{*g.Lat, *g.Lon}); d > rowGroundReachM {
			add("R7", r.ID, fmt.Sprintf("lies %.0f m from ground row %q, over %.0f m", d, r.At, rowGroundReachM))
		}
	}
}

// checkRowClaim applies R8: a grade R row names its scholar and work, and a grade C row names
// its claimant and the date of the claim, or says the claim is undated.
func checkRowClaim(r SourceRow, add rowAdder) {
	switch r.Grade {
	case "R":
		if strings.TrimSpace(r.Scholar) == "" {
			add("R8", r.ID, "grade R row with no scholar")
		}
		if strings.TrimSpace(r.Work) == "" {
			add("R8", r.ID, "grade R row with no work")
		}
	case "C":
		if strings.TrimSpace(r.Claimant) == "" {
			add("R8", r.ID, "grade C row with no claimant")
		}
		if strings.TrimSpace(r.Claimed) == "" {
			add("R8", r.ID, fmt.Sprintf("grade C row with no claim date and no %q", rowUndated))
		}
	}
}

// checkRowArticle applies R9: a grade T row rests on the battle's Wikipedia article alone. It
// quotes the article, its address is an https English Wikipedia article address that pins a
// revision with oldid, its claim date is that revision's date as YYYY-MM-DD, and it carries no
// coordinate and no role that places something on the ground.
func checkRowArticle(r SourceRow, add rowAdder) {
	if r.Grade != "T" {
		return
	}
	if strings.TrimSpace(r.Read) == "" {
		add("R9", r.ID, "grade T row quotes nothing from the article")
	}
	if r.Source.URL == nil {
		add("R9", r.ID, "grade T row has no article address")
	} else if why := articleURLProblem(*r.Source.URL); why != "" {
		add("R9", r.ID, "grade T row address "+why)
	}
	if _, err := time.Parse(time.DateOnly, strings.TrimSpace(r.Claimed)); err != nil {
		add("R9", r.ID, fmt.Sprintf("grade T row claim date %q is not a revision date as YYYY-MM-DD", r.Claimed))
	}
	if r.Lat != nil || r.Lon != nil {
		add("R9", r.ID, "grade T row has a coordinate")
	}
	if len(r.Points) > 0 {
		add("R9", r.ID, "grade T row has points")
	}
	if slices.Contains(articleRoles, r.Role) {
		add("R9", r.ID, fmt.Sprintf("grade T row has role %s", r.Role))
	}
}

// articleURLProblem says what keeps an address from being an https English Wikipedia article
// address that pins a revision, or returns "" when it is one. Both /wiki/<title>?oldid=<id> and
// /w/index.php?title=<title>&oldid=<id> are article addresses.
func articleURLProblem(raw string) string {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return "does not parse"
	}
	if u.Scheme != "https" {
		return "is not https"
	}
	if u.Host != articleHost {
		return fmt.Sprintf("is not on %s", articleHost)
	}
	q := u.Query()
	title := ""
	switch {
	case strings.HasPrefix(u.Path, "/wiki/"):
		title = strings.TrimPrefix(u.Path, "/wiki/")
	case u.Path == "/w/index.php":
		title = q.Get("title")
	}
	if strings.TrimSpace(title) == "" {
		return "names no article"
	}
	if !articleRevision.MatchString(q.Get("oldid")) {
		return "pins no revision with oldid"
	}
	return ""
}

// distanceM returns the ground distance between two points in meters, in the local flat frame.
func distanceM(a, b LatLon) float64 {
	dy := (b[0] - a[0]) * metersPerDegLat
	dx := (b[1] - a[1]) * metersPerDegLon * math.Cos((a[0]+b[0])/2*math.Pi/180)
	return math.Hypot(dx, dy)
}

// toXY converts a point to meters east and north of the frame.
func toXY(frame LatLon, p LatLon) [2]float64 {
	return [2]float64{
		(p[1] - frame[1]) * metersPerDegLon * math.Cos(frame[0]*math.Pi/180),
		(p[0] - frame[0]) * metersPerDegLat,
	}
}

// legAt returns the keys around t and how far a piece has gone from a to b, eased as b asks. Before
// the first key and after the last, a and b are that one key.
func legAt(ks []Key, t int) (a, b Key, u float64) {
	last := ks[len(ks)-1]
	switch {
	case t <= ks[0].T:
		return ks[0], ks[0], 0
	case t >= last.T:
		return last, last, 0
	}
	i := sort.Search(len(ks), func(i int) bool { return ks[i].T >= t })
	a, b = ks[i-1], ks[i]
	u = float64(t-a.T) / float64(b.T-a.T)
	switch b.Ease {
	case "", "inout":
		u = easeInOut(u)
	case "march":
		u = math.Min(1, u*(marchStartShare+(1-marchStartShare)*math.Min(1, float64(t-a.T)/marchStartMs)))
	}
	return a, b, u
}

// keyAt returns a piece's place, facing, and size at t, eased between its keys.
func keyAt(p Piece, t int) Key {
	a, b, u := legAt(p.Keys, t)
	if a.T == b.T {
		return a
	}
	lat, lon := lerp(a.Lat, b.Lat, u), lerp(a.Lon, b.Lon, u)
	face := lerp(a.Face, b.Face, u)
	switch {
	case b.Pivot != nil:
		lat, lon = wheelAt(a, b, u)
	case b.Via != nil:
		lat = (1-u)*(1-u)*a.Lat + 2*(1-u)*u*b.Via[0] + u*u*b.Lat
		lon = (1-u)*(1-u)*a.Lon + 2*(1-u)*u*b.Via[1] + u*u*b.Lon
		// The piece faces along the curve, as the studies draw it.
		k := metersPerDegLon * math.Cos(lat*math.Pi/180)
		ty := 2*(1-u)*(b.Via[0]-a.Lat) + 2*u*(b.Lat-b.Via[0])
		tx := 2*(1-u)*(b.Via[1]-a.Lon) + 2*u*(b.Lon-b.Via[1])
		if tx != 0 || ty != 0 {
			face = math.Atan2(ty*metersPerDegLat, tx*k) * 180 / math.Pi
		}
	}
	return Key{T: t, Lat: lat, Lon: lon, Face: face, Len: lerp(a.Len, b.Len, u), Depth: lerp(a.Depth, b.Depth, u)}
}

// wheelAt swings a piece about the arriving key's pivot by the share u of its turn, holding its
// distance from the pivot in the frame of the first key.
func wheelAt(a, b Key, u float64) (lat, lon float64) {
	pv := *b.Pivot
	k := metersPerDegLon * math.Cos(pv[0]*math.Pi/180)
	x, y := (a.Lon-pv[1])*k, (a.Lat-pv[0])*metersPerDegLat
	th := (b.Face - a.Face) * u * math.Pi / 180
	rx, ry := x*math.Cos(th)-y*math.Sin(th), x*math.Sin(th)+y*math.Cos(th)
	return pv[0] + ry/metersPerDegLat, pv[1] + rx/k
}

// easeInOut is the studies' quadratic ease in and out.
func easeInOut(u float64) float64 {
	if u < 0.5 {
		return 2 * u * u
	}
	return 1 - 2*(1-u)*(1-u)
}

// lerp blends a toward b by u.
func lerp(a, b, u float64) float64 {
	return a + (b-a)*u
}

// alphaAt returns a piece's opacity at t, linear between its alpha keys, or 1 without any.
func alphaAt(p Piece, t int) float64 {
	if len(p.Alpha) == 0 {
		return 1
	}
	ft := float64(t)
	if ft <= p.Alpha[0][0] {
		return p.Alpha[0][1]
	}
	for i := 1; i < len(p.Alpha); i++ {
		a, b := p.Alpha[i-1], p.Alpha[i]
		if ft <= b[0] {
			if b[0] == a[0] {
				return b[1]
			}
			return lerp(a[1], b[1], (ft-a[0])/(b[0]-a[0]))
		}
	}
	return p.Alpha[len(p.Alpha)-1][1]
}

// inState reports whether a piece is in a state of the kind at t.
func inState(p Piece, kind string, t int) bool {
	for _, s := range p.States {
		if s.Kind == kind && t >= s.From && t <= s.To {
			return true
		}
	}
	return false
}

// pieceRect returns a piece's body as a rectangle in meters: its frontage across the facing and
// its depth along it, centered on its place.
func pieceRect(frame LatLon, k Key) [][2]float64 {
	c := toXY(frame, LatLon{k.Lat, k.Lon})
	rad := k.Face * math.Pi / 180
	fx, fy := math.Cos(rad), math.Sin(rad)
	ax, ay := -fy*k.Len/2, fx*k.Len/2
	dx, dy := fx*k.Depth/2, fy*k.Depth/2
	return [][2]float64{
		{c[0] - ax - dx, c[1] - ay - dy}, {c[0] + ax - dx, c[1] + ay - dy},
		{c[0] + ax + dx, c[1] + ay + dy}, {c[0] - ax + dx, c[1] - ay + dy},
	}
}

// polygonGap returns the shortest distance between two convex polygons, 0 when they overlap.
func polygonGap(a, b [][2]float64) float64 {
	if polygonArea(clipPolygon(a, b)) > 0 {
		return 0
	}
	best := math.Inf(1)
	edges := func(from, to [][2]float64) {
		for _, p := range from {
			for i := range to {
				best = math.Min(best, segmentGap(p, to[i], to[(i+1)%len(to)]))
			}
		}
	}
	edges(a, b)
	edges(b, a)
	return best
}

// segmentGap returns the distance from p to the segment from a to b.
func segmentGap(p, a, b [2]float64) float64 {
	dx, dy := b[0]-a[0], b[1]-a[1]
	u := 0.0
	if l := dx*dx + dy*dy; l > 0 {
		u = math.Max(0, math.Min(1, ((p[0]-a[0])*dx+(p[1]-a[1])*dy)/l))
	}
	return math.Hypot(p[0]-a[0]-u*dx, p[1]-a[1]-u*dy)
}

// polygonArea returns the area of a simple polygon.
func polygonArea(p [][2]float64) float64 {
	var s float64
	for i := range p {
		j := (i + 1) % len(p)
		s += p[i][0]*p[j][1] - p[j][0]*p[i][1]
	}
	return math.Abs(s) / 2
}

// clipPolygon returns the part of subject inside the convex polygon clip.
func clipPolygon(subject, clip [][2]float64) [][2]float64 {
	out := subject
	if polygonSigned(clip) < 0 {
		clip = slices.Clone(clip)
		slices.Reverse(clip)
	}
	for i := range clip {
		if len(out) == 0 {
			return nil
		}
		a, b := clip[i], clip[(i+1)%len(clip)]
		inside := func(p [2]float64) bool { return (b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]) >= 0 }
		cross := func(p, q [2]float64) [2]float64 {
			d1 := (b[0]-a[0])*(p[1]-a[1]) - (b[1]-a[1])*(p[0]-a[0])
			d2 := (b[0]-a[0])*(q[1]-a[1]) - (b[1]-a[1])*(q[0]-a[0])
			u := d1 / (d1 - d2)
			return [2]float64{p[0] + (q[0]-p[0])*u, p[1] + (q[1]-p[1])*u}
		}
		in := out
		out = nil
		for k := range in {
			p, q := in[k], in[(k+1)%len(in)]
			switch {
			case inside(p) && inside(q):
				out = append(out, q)
			case inside(p):
				out = append(out, cross(p, q))
			case inside(q):
				out = append(out, cross(p, q), q)
			}
		}
	}
	return out
}

// polygonSigned returns a polygon's signed area, positive when its points run counterclockwise.
func polygonSigned(p [][2]float64) float64 {
	var s float64
	for i := range p {
		j := (i + 1) % len(p)
		s += p[i][0]*p[j][1] - p[j][0]*p[i][1]
	}
	return s / 2
}
