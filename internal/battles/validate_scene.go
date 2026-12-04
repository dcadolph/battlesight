package battles

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"math"
	"regexp"
	"slices"
	"sort"
	"strings"
)

// Scene check bounds.
const (
	sceneBoxKm        = 15.0
	sceneCatalogDeg   = 6.0
	sceneMaxSpeedMps  = 300.0
	sceneOverlapShare = 0.2
	sceneOverlapMs    = 1000
	sceneSampleMs     = 100
	sceneClipGapMs    = 400
	sceneMaxPitch     = 60.0
	sceneLabelWords   = 4
	scenePresentAlpha = 0.05
	metersPerDegLat   = 110540.0
	metersPerDegLon   = 111320.0
	marchStartMs      = 800.0
	marchStartShare   = 0.4
)

// sceneNamedPlace finds proper names of features in narration: one or more capitalized words
// followed by a feature word, such as "Willoughby Run" or "Cemetery Ridge".
var sceneNamedPlace = regexp.MustCompile(`(?:[A-Z][A-Za-z'’.]*\s+)+(?:Run|Ridge|Hill|Woods|Wood|Road|` +
	`Pike|Creek|Seminary|Farm|Cut|Wall|Copse|Orchard|Field|Knob|Barn|Grove|River|Bridge|Beach|Point)\b`)

// ClipInfo is one narration clip's entry in a battle's audio manifest.
type ClipInfo struct {
	// Ms is the clip's length in milliseconds.
	Ms int `json:"ms"`
	// TextHash is the SHA-256 of the sentence text the clip speaks, in hex.
	TextHash string `json:"textHash"`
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

// ValidateScene checks a scene against rules S1 to S11 and returns every problem found.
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
		checkTimes(ch, add)
		checkPlaces(sc.Frame, in.Catalog, ch, add)
		checkRows(in.Rows, ch, add)
		checkSpeed(ch, add)
		checkOverlap(sc.Frame, ch, add)
		if in.Audio != nil {
			checkClips(in.Audio, ch, add)
		}
		checkDeadSentences(ch, add)
		checkNamedPlaces(ch, add)
		checkCamera(ch, add)
		checkPersons(ch, add)
		checkLabels(ch, add)
	}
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
		for _, n := range p.Named {
			in(p.ID+" named", n[0])
			in(p.ID+" named", n[1])
		}
	}
	for _, e := range ch.Effects {
		in("effect "+e.Kind, e.T)
		in("effect "+e.Kind, e.From)
	}
	for _, m := range ch.Marks {
		in("mark "+m.ID, m.T)
		if m.LabelUntil != 0 {
			in("mark "+m.ID, m.LabelUntil)
		}
	}
	for _, it := range ch.Intents {
		in("intent "+it.Piece, it.From)
		in("intent "+it.Piece, it.Until)
	}
	for _, h := range ch.Holds {
		in("hold", h.T)
	}
	for _, d := range ch.Camera.Drift {
		in("drift", d.From)
		in("drift", d.To)
	}
}

// checkPlaces applies S2: every point lies inside the scene's box and near the catalog point.
func checkPlaces(frame LatLon, catalog *LatLon, ch Chapter, add adder) {
	at := func(where string, p LatLon) {
		if km := distanceM(frame, p) / 1000; km > sceneBoxKm {
			add("S2", ch.ID+"/"+where, "%.5f, %.5f is %.1f km from the scene's frame", p[0], p[1], km)
		}
		if catalog != nil && math.Hypot(p[0]-catalog[0], p[1]-catalog[1]) > sceneCatalogDeg {
			add("S2", ch.ID+"/"+where, "%.5f, %.5f is over %.0f degrees from the catalog point",
				p[0], p[1], sceneCatalogDeg)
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
	for _, f := range ch.Fixtures {
		for _, p := range f.Line {
			at(f.ID, p)
		}
		if f.At != nil {
			at(f.ID, *f.At)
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
	}
	for _, m := range ch.Marks {
		at(m.ID, m.At)
	}
	for _, it := range ch.Intents {
		at("intent "+it.Piece, it.To)
	}
	for _, p := range ch.Places {
		at(p.Text, p.At)
	}
	for name, v := range ch.Camera.Views {
		at("view "+name, LatLon{v.Top.C[1], v.Top.C[0]})
		at("view "+name, LatLon{v.Tilt.C[1], v.Tilt.C[0]})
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
	}
	for _, f := range ch.Fixtures {
		cite(f.ID, f.Row, f.Ruling)
	}
	for _, g := range ch.Guns {
		cite(g.ID, g.Row, g.Ruling)
	}
	for _, m := range ch.Marks {
		cite(m.ID, m.Row, m.Ruling)
	}
	for _, it := range ch.Intents {
		cite("intent "+it.Piece, it.Row, it.Ruling)
	}
}

// checkSpeed applies S4: no piece covers more than the speed limit between two keys.
func checkSpeed(ch Chapter, add adder) {
	for _, p := range ch.Pieces {
		for i := 1; i < len(p.Keys); i++ {
			a, b := p.Keys[i-1], p.Keys[i]
			dt := float64(b.T-a.T) / 1000
			if dt <= 0 {
				continue
			}
			d := distanceM(LatLon{a.Lat, a.Lon}, LatLon{b.Lat, b.Lon})
			if d/dt > sceneMaxSpeedMps {
				add("S4", ch.ID+"/"+p.ID, "moves %.0f m in %.1f s between keys %d and %d", d, dt, i-1, i)
			}
		}
	}
}

// checkOverlap applies S5: two enemy pieces may not overlap by more than a fifth of the smaller
// one for more than a second unless either is fighting.
func checkOverlap(frame LatLon, ch Chapter, add adder) {
	for i := range ch.Pieces {
		for j := i + 1; j < len(ch.Pieces); j++ {
			a, b := ch.Pieces[i], ch.Pieces[j]
			if a.Side == b.Side || len(a.Keys) == 0 || len(b.Keys) == 0 {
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

// overlapsAt reports whether two pieces both show at t, neither is fighting, and they overlap by
// more than a fifth of the smaller one.
func overlapsAt(frame LatLon, a, b Piece, t int) bool {
	if alphaAt(a, t) < scenePresentAlpha || alphaAt(b, t) < scenePresentAlpha {
		return false
	}
	if inState(a, "fight", t) || inState(b, "fight", t) {
		return false
	}
	pa, pb := pieceRect(frame, keyAt(a, t)), pieceRect(frame, keyAt(b, t))
	small := math.Min(polygonArea(pa), polygonArea(pb))
	return small > 0 && polygonArea(clipPolygon(pa, pb)) > sceneOverlapShare*small
}

// checkClips applies S6: each clip ends 400 ms before the next sentence and speaks the text the
// manifest recorded.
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
		if info.TextHash != TextHash(s.Text) {
			add("S6", where, "the sentence text does not match the clip's recorded text")
		}
	}
}

// checkDeadSentences applies S7: every sentence's window holds the start of something.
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
			starts = append(starts, n[0])
		}
	}
	for _, e := range ch.Effects {
		starts = append(starts, e.T, e.From)
	}
	for _, m := range ch.Marks {
		starts = append(starts, m.T)
	}
	for _, it := range ch.Intents {
		starts = append(starts, it.From)
	}
	for _, b := range ch.Camera.Beats {
		if b.T == nil {
			starts = append(starts, b.From)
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

// checkPersons applies S10: a mark about a person links to the person and cites a row.
func checkPersons(ch Chapter, add adder) {
	for _, m := range ch.Marks {
		if m.Person == nil {
			continue
		}
		if strings.TrimSpace(m.Person.Link) == "" {
			add("S10", ch.ID+"/"+m.ID, "%s has no link", m.Person.Name)
		}
		if m.Row == "" {
			add("S10", ch.ID+"/"+m.ID, "%s has no row", m.Person.Name)
		}
	}
}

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
}

// legalGrades are the grades a source row may carry.
var legalGrades = []Grade{"1", "2", "R", "C", "3"}

// ValidateRows checks a battle's source rows: R1 every row names its source and where in it,
// and every row but a grade 3 gap gives the source's address, R2 every row quotes what it read and none is from memory, R3 the grade is legal, R4 a grade 3
// row says why it is a gap.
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
		if strings.TrimSpace(r.Source.URL) == "" && r.Grade != "3" {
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
			add("R3", id, fmt.Sprintf("grade %q is not 1, 2, R, C, or 3", r.Grade))
		}
		if r.Grade == "3" && strings.TrimSpace(r.Note) == "" {
			add("R4", id, "grade 3 without a note saying why")
		}
	}
	return out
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

// keyAt returns a piece's place, facing, and size at t, eased between its keys.
func keyAt(p Piece, t int) Key {
	ks := p.Keys
	if t <= ks[0].T {
		return ks[0]
	}
	last := ks[len(ks)-1]
	if t >= last.T {
		return last
	}
	i := sort.Search(len(ks), func(i int) bool { return ks[i].T >= t })
	a, b := ks[i-1], ks[i]
	u := float64(t-a.T) / float64(b.T-a.T)
	switch b.Ease {
	case "", "inout", "wheel":
		u = easeInOut(u)
	case "march":
		u = math.Min(1, u*(marchStartShare+(1-marchStartShare)*math.Min(1, float64(t-a.T)/marchStartMs)))
	}
	lat, lon := lerp(a.Lat, b.Lat, u), lerp(a.Lon, b.Lon, u)
	if b.Ease == "wheel" && b.Pivot != nil {
		lat, lon = wheelAt(a, b, u)
	}
	if b.Via != nil {
		lat = (1-u)*(1-u)*a.Lat + 2*(1-u)*u*b.Via[0] + u*u*b.Lat
		lon = (1-u)*(1-u)*a.Lon + 2*(1-u)*u*b.Via[1] + u*u*b.Lon
	}
	return Key{T: t, Lat: lat, Lon: lon, Face: lerp(a.Face, b.Face, u), Len: lerp(a.Len, b.Len, u),
		Depth: lerp(a.Depth, b.Depth, u)}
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
