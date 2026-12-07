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
	sceneFightReachM  = 1000.0
	scenePivotLandM   = 1.0
	metersPerDegLat   = 111132.0
	metersPerDegLon   = 111320.0
	marchStartMs      = 800.0
	marchStartShare   = 0.4
	stopSpringMs      = 520
)

// Scene vocabularies. A value outside them is a typo, not a new kind.
var (
	sceneEases      = []string{"", "inout", "march", "stop", "linear"}
	sceneStateKinds = []string{"fight", "waver", "broken", "surrendered"}
	scenePieceKinds = []string{"foot", "horse", "guns", "staff"}
	sceneSized      = []string{"class", "row"}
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

// ValidateScene checks a scene against rules S1 to S12 and returns every problem found.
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
		checkShape(ch, add)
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
			if len(n) != 2 && len(n) != 4 {
				add("S1", ch.ID+"/"+p.ID, "named window %v needs a start and an end, and both fades or neither", n)
				continue
			}
			in(p.ID+" named", n[0])
			in(p.ID+" named", n[1])
			if n[1] < n[0] {
				add("S1", ch.ID+"/"+p.ID, "named window %d to %d runs backward", n[0], n[1])
			}
			if len(n) == 4 && (n[2] <= 0 || n[3] <= 0 || n[2]+n[3] > n[1]-n[0]) {
				add("S1", ch.ID+"/"+p.ID, "named window %d to %d does not fit fades of %d and %d ms", n[0], n[1], n[2], n[3])
			}
		}
	}
	for _, e := range ch.Effects {
		in("effect "+e.Kind, e.T)
		in("effect "+e.Kind, e.From)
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
	for _, m := range ch.Marks {
		in("mark "+m.ID, m.T)
		windows("mark "+m.ID+" labels", m.Labels)
	}
	for _, f := range ch.Fixtures {
		windows(f.ID+" labels", f.Labels)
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
		for _, st := range p.States {
			if st.Row != "" {
				cite(p.ID+" "+st.Kind, st.Row, st.Ruling)
			}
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
		pr := pieceRect(frame, keyAt(p, t))
		for _, e := range ch.Pieces {
			if e.Side == p.Side || len(e.Keys) == 0 || alphaAt(e, t) < scenePresentAlpha {
				continue
			}
			if polygonGap(pr, pieceRect(frame, keyAt(e, t))) <= sceneFightReachM {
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
			if len(n) > 0 {
				starts = append(starts, n[0])
			}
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

// checkPersons applies S10: a mark about a person links to the person over https and cites a
// row, a sentence ref names words found once in its sentence and either a mark about a person or
// a person of its own with an https link, and a sentence that names a person in the window of
// that person's mark links the name.
func checkPersons(ch Chapter, add adder) {
	marks := map[string]Mark{}
	for _, m := range ch.Marks {
		marks[m.ID] = m
		if m.Person == nil {
			continue
		}
		if !strings.HasPrefix(m.Person.Link, "https://") {
			add("S10", ch.ID+"/"+m.ID, "%s has no https link", m.Person.Name)
		}
		if m.Row == "" {
			add("S10", ch.ID+"/"+m.ID, "%s has no row", m.Person.Name)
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
				if r.Person.Name == "" || !strings.HasPrefix(r.Person.Link, "https://") {
					add("S10", where, "ref %q names a person with no name or no https link", r.Text)
				}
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

// checkShape applies S12: eases, state kinds, piece kinds, and sizing come from the scene's
// vocabularies, a key turns about a pivot or bends toward a via but not both, a pivot key lands
// where the turn puts it, a march leg lasts at least its start, ramp, sway, and stragglers belong
// to a waver, shards belong to a broken state, and a stop lasts its squash and spring.
func checkShape(ch Chapter, add adder) {
	for _, p := range ch.Pieces {
		where := ch.ID + "/" + p.ID
		if !slices.Contains(scenePieceKinds, p.Kind) {
			add("S12", where, "kind %q is not foot, horse, guns, or staff", p.Kind)
		}
		if !slices.Contains(sceneSized, p.Sized) {
			add("S12", where, "sized %q is not class or row", p.Sized)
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
				add("S12", where, "state %q is not fight, waver, broken, or surrendered", st.Kind)
			}
			if st.Kind != "waver" && (st.Ramp != 0 || st.Sway != 0 || st.Stragglers) {
				add("S12", where, "state %s has ramp, sway, or stragglers, which belong to a waver", st.Kind)
			}
			if st.Shards != 0 && (st.Kind != "broken" || st.Shards < 2) {
				add("S12", where, "state %s has %d shards; only a broken state splits, into 2 or more",
					st.Kind, st.Shards)
			}
		}
	}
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
	case "", "inout":
		u = easeInOut(u)
	case "march":
		u = math.Min(1, u*(marchStartShare+(1-marchStartShare)*math.Min(1, float64(t-a.T)/marchStartMs)))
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
