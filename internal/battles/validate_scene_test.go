package battles

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"math"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"
)

// testSceneDir is the fixture folder of scenes, one folder per battle.
const testSceneDir = "testdata/scenes"

// testKitDir is the folder of era kit scenes that never ship: the 1914 kit's drill and Omaha's
// first minute.
const testKitDir = "testdata/kits"

// intPtr returns a pointer to n.
func intPtr(n int) *int {
	return &n
}

// testScene returns a small scene that passes every rule.
func testScene() Scene {
	s0 := "The line moves up to Cemetery Ridge."
	return Scene{
		BattleID: "test-battle",
		Version:  1,
		Frame:    LatLon{39.81, -77.24},
		Ground:   SceneGround{Low: 140, High: 185, Exaggeration: 1.8, Credit: "Ground: test."},
		Sides:    map[string]SceneSide{"u": {Name: "Union"}, "c": {Name: "Confederate"}},
		Decisive: "c1",
		Chapters: []Chapter{{
			ID: "c1", Day: "July 3", Title: "Test", Kicker: "Test kicker", EndMs: 20000,
			Sentences: []Sentence{
				{At: 1000, Text: s0, Clip: "c1-n0.m4a"},
				{At: 10000, Text: "The Blue Brigade fights.", Clip: "c1-n1.m4a"},
			},
			Pieces: []Piece{{
				ID: "blue", Name: "Blue Brigade", Side: "u", Kind: "foot", Sized: "class",
				Keys: []Key{
					{T: 0, Lat: 39.812, Lon: -77.236, Face: 90, Len: 300, Depth: 40, Row: "r-blue"},
					{T: 8000, Lat: 39.813, Lon: -77.236, Face: 90, Len: 300, Depth: 40, Row: "r-blue", Ease: "inout"},
				},
				Named: [][]int{{10000, 15000}, {15000, 18000, 600, 1000}},
			}, {
				ID: "gray", Name: "Gray Brigade", Side: "c", Kind: "foot", Sized: "class",
				Keys: []Key{
					{T: 0, Lat: 39.820, Lon: -77.236, Face: 270, Len: 300, Depth: 40, Row: "r-gray"},
					{T: 9000, Lat: 39.8145, Lon: -77.236, Face: 270, Len: 300, Depth: 40, Row: "r-gray"},
					{T: 11000, Lat: 39.8145, Lon: -77.236, Face: 270, Len: 300, Depth: 40, Row: "r-gray"},
				},
				Alpha:  [][2]float64{{0, 0}, {800, 1}},
				States: []PieceState{{Kind: "fight", From: 10000, To: 15000}},
			}},
			Fixtures: []Fixture{{ID: "wall", Kind: "wall", Line: []LatLon{{39.8135, -77.238}, {39.8135, -77.234}},
				Label: "Stone wall", Ruling: "test ruling"}},
			Names: []GroundName{{Kind: "ridge", A: LatLon{39.805, -77.236}, B: LatLon{39.818, -77.236},
				Text: "Cemetery Ridge"}},
			Guns: []Gun{{ID: "g1", Side: "u", At: LatLon{39.8125, -77.238}, Face: 90, Row: "r-blue"}},
			Marks: []Mark{{ID: "m1", Kind: "fell", At: LatLon{39.813, -77.2365}, T: 12000, Label: "General fell",
				Labels: [][2]int{{12000, 16000}}, Row: "r-mark", Person: &Person{Name: "A. General", Link: "https://example.org/a"}}, {
				ID: "m2", Kind: "surrendered", At: LatLon{39.8145, -77.236}, Piece: "gray", T: 14000,
				Label: "Gray Brigade surrenders", Labels: [][2]int{{14000, 17000}}, Row: "r-gray"}},
			Effects: []Effect{
				{Kind: "gunfire", Gun: "g1", From: 2000, Every: 1000, Count: 5},
				{Kind: "salvo", Gun: "g1", Piece: "gray", T: 12000, U: 0.5},
			},
			Intents: []Intent{{Piece: "gray", To: LatLon{39.813, -77.236}, From: 1000, Until: 9000, Row: "r-gray"}},
			Holds:   []Hold{{T: 12000, Ms: 133}},
			Places:  []Place{{At: LatLon{39.83, -77.231}, Text: "Gettysburg"}},
			Camera: Camera{
				Views: map[string]View{"wide": {
					Top:  Rig{C: LonLat{-77.236, 39.814}, Z: 14, P: 0, B: 0},
					Tilt: Rig{C: LonLat{-77.236, 39.814}, Z: 14.2, P: 45, B: -60},
				}},
				Beats:  []Beat{{View: "wide", T: intPtr(0)}, {View: "wide", From: 2000, To: 6000}},
				Tilt:   []TiltWindow{{In: [2]int{3000, 5000}, Out: [2]int{15000, 18000}}},
				Drift:  []Drift{{From: 2000, To: 8000, DZ: 0.05}},
				Narrow: 0.8,
			},
		}},
	}
}

// floatPtr returns a pointer to f.
func floatPtr(f float64) *float64 {
	return &f
}

// strPtr returns a pointer to s.
func strPtr(s string) *string {
	return &s
}

// testRows returns source rows that pass every row rule and resolve every row testScene cites.
func testRows() map[string]SourceRow {
	src := RowSource{Title: "Test source", Part: "Report", Page: "p. 1", URL: strPtr("https://example.org/r")}
	return map[string]SourceRow{
		"r-blue": {ID: "r-blue", Source: src, Read: "the blue line", Grade: "1", Role: "position",
			PieceID: "blue-brigade", Side: "u", Echelon: "brigade", Lat: floatPtr(39.812), Lon: floatPtr(-77.236),
			Derive: "page-line", When: &RowWhen{Day: "1863-07-03", From: "15:00", Precision: "hour"}},
		"r-gray": {ID: "r-gray", Source: src, Read: "the gray line", Grade: "2", Role: "position",
			PieceID: "gray-brigade", Side: "c", Lat: floatPtr(39.8201), Lon: floatPtr(-77.236),
			Derive: "named-ground", At: "r-ground", When: &RowWhen{Part: "afternoon", Precision: "part"}},
		"r-ground": {ID: "r-ground", Source: src, Read: "the knoll", Grade: "1", Role: "ground",
			Lat: floatPtr(39.820), Lon: floatPtr(-77.236), Derive: "map-element"},
		"r-mark": {ID: "r-mark", Source: src, Read: "fell here", Grade: "1", Role: "person", Side: "u"},
		"r-claim": {ID: "r-claim", Source: src, Read: "over 15,000 men", Grade: "C", Role: "number",
			Claimant: "A. General", Claimed: "July 12, 1863"},
		"r-recon": {ID: "r-recon", Source: src, Read: "the line as laid out", Grade: "R", Role: "claim",
			Scholar: "A. Scholar", Work: "A Study (1990)"},
		"r-gap": {ID: "r-gap", Source: RowSource{Title: "No figure found", Part: "Searched the report"},
			Read: "No source gives it.", Grade: "3", Note: "Gap.", Role: "number"},
		"r-article": {ID: "r-article", Source: RowSource{Title: "Battle of Test", Part: "Aftermath",
			Page: "web page", URL: strPtr("https://en.wikipedia.org/w/index.php?title=Battle_of_Test&oldid=1260000000")},
			Read: "The battle ended the campaign.", Grade: "T", Role: "claim", Claimed: "2026-11-30"},
	}
}

// testCheck returns the check input for testScene with its audio manifest.
func testCheck() SceneCheck {
	sc := testScene()
	ss := sc.Chapters[0].Sentences
	return SceneCheck{
		Scene: sc, Rows: testRows(), Catalog: &LatLon{39.81, -77.23},
		Audio: map[string]ClipInfo{
			"c1-n0.m4a": {Ms: 8000, TextHash: TextHash(ss[0].Text)},
			"c1-n1.m4a": {Ms: 9000, TextHash: TextHash(ss[1].Text)},
		},
	}
}

// testGroup gives the blue side a second, unnamed body behind its first and one name for the two, and
// returns the group.
func testGroup(in *SceneCheck) *GroupName {
	ch := &in.Scene.Chapters[0]
	first := ch.Pieces[0]
	first.Named = nil
	ch.Pieces[0] = first
	second := first
	second.ID, second.Name, second.Keys = "reserve", "", slices.Clone(first.Keys)
	for i := range second.Keys {
		second.Keys[i].Lat -= 0.002
	}
	ch.Pieces = append(ch.Pieces, second)
	ch.Groups = []GroupName{{ID: "both", Name: "First Corps", Pieces: []string{first.ID, "reserve"}, Named: [][]int{{3000, 9000}}}}
	return &ch.Groups[0]
}

// TestValidateScene checks that the good scene passes and that each rule's control fails by
// that rule alone.
func TestValidateScene(t *testing.T) { //nolint:funlen // Test function.
	t.Parallel()
	tests := []struct {
		WantRules []string
		Change    func(in *SceneCheck)
	}{{ // Test 0: The good scene passes.
		WantRules: nil, Change: func(*SceneCheck) {},
	}, { // Test 1: S1 two keys swapped.
		WantRules: []string{"S1"}, Change: func(in *SceneCheck) {
			k := in.Scene.Chapters[0].Pieces[0].Keys
			k[0].T, k[1].T = k[1].T, k[0].T
		},
	}, { // Test 2: S1 a time past the chapter's end.
		WantRules: []string{"S1"}, Change: func(in *SceneCheck) { in.Scene.Chapters[0].Holds[0].T = 25000 },
	}, { // Test 3: S2 a latitude with two digits swapped.
		WantRules: []string{"S2"}, Change: func(in *SceneCheck) { in.Scene.Chapters[0].Places[0].At[0] = 39.38 },
	}, { // Test 4: S3 a key whose row id is deleted.
		WantRules: []string{"S3"}, Change: func(in *SceneCheck) { in.Scene.Chapters[0].Pieces[0].Keys[1].Row = "r-x" },
	}, { // Test 5: S3 a mark whose row is gone from the table.
		WantRules: []string{"S3"}, Change: func(in *SceneCheck) { delete(in.Rows, "r-mark") },
	}, { // Test 6: S3 a fixture with no row and no ruling.
		WantRules: []string{"S3"}, Change: func(in *SceneCheck) { in.Scene.Chapters[0].Fixtures[0].Ruling = "" },
	}, { // Test 7: S3 a gun citing a grade 3 row.
		WantRules: []string{"S3"}, Change: func(in *SceneCheck) { in.Scene.Chapters[0].Guns[0].Row = "r-gap" },
	}, { // Test 8: S4 a longitude moved 0.01 degrees.
		WantRules: []string{"S4"}, Change: func(in *SceneCheck) { in.Scene.Chapters[0].Pieces[1].Keys[2].Lon += 0.01 },
	}, { // Test 9: S5 the enemy pieces meet with the fight state removed.
		WantRules: []string{"S5"}, Change: func(in *SceneCheck) {
			p := &in.Scene.Chapters[0].Pieces[1]
			p.Keys[1].Lat, p.Keys[2].Lat = 39.813, 39.813
			p.States = nil
		},
	}, { // Test 10: S5 does not fire when the pieces meet inside a fight.
		WantRules: nil, Change: func(in *SceneCheck) {
			p := &in.Scene.Chapters[0].Pieces[1]
			p.Keys[1].Lat, p.Keys[2].Lat = 39.813, 39.813
			p.States = []PieceState{{Kind: "fight", From: 6000, To: 20000}}
		},
	}, { // Test 11: S6 a clip that runs into the next sentence's gap.
		WantRules: []string{"S6"}, Change: func(in *SceneCheck) {
			c := in.Audio["c1-n0.m4a"]
			c.Ms = 8700
			in.Audio["c1-n0.m4a"] = c
		},
	}, { // Test 12: S6 a sentence whose text no longer matches its clip.
		WantRules: []string{"S6"}, Change: func(in *SceneCheck) {
			in.Scene.Chapters[0].Sentences[1].Text = "The Blue Brigade fights hard."
		},
	}, { // Test 13: S7 a sentence added with nothing under it.
		WantRules: []string{"S7"}, Change: func(in *SceneCheck) {
			ch := &in.Scene.Chapters[0]
			ch.Sentences = append(ch.Sentences, Sentence{At: 16000, Text: "Then nothing."})
			in.Audio = nil
		},
	}, { // Test 14: S8 a named ridge removed from the names.
		WantRules: []string{"S8"}, Change: func(in *SceneCheck) { in.Scene.Chapters[0].Names = nil },
	}, { // Test 15: S9 a beat with a misspelled view.
		WantRules: []string{"S9"}, Change: func(in *SceneCheck) { in.Scene.Chapters[0].Camera.Beats[1].View = "wdie" },
	}, { // Test 16: S9 a tilt window past the chapter's end.
		WantRules: []string{"S9"}, Change: func(in *SceneCheck) {
			in.Scene.Chapters[0].Camera.Tilt[0].Out[1] = 21000
		},
	}, { // Test 17: S9 a pitch over 60.
		WantRules: []string{"S9"}, Change: func(in *SceneCheck) {
			v := in.Scene.Chapters[0].Camera.Views["wide"]
			v.Tilt.P = 70
			in.Scene.Chapters[0].Camera.Views["wide"] = v
		},
	}, { // Test 18: S9 a decisive chapter that does not exist.
		WantRules: []string{"S9"}, Change: func(in *SceneCheck) { in.Scene.Decisive = "c9" },
	}, { // Test 19: S10 a person with the link removed.
		WantRules: []string{"S10"}, Change: func(in *SceneCheck) { in.Scene.Chapters[0].Marks[0].Person.Link = "" },
	}, { // Test 20: S11 a label holding a count.
		WantRules: []string{"S11"}, Change: func(in *SceneCheck) {
			in.Scene.Chapters[0].Marks[0].Label = "General fell with 1,400 men"
		},
	}, { // Test 21: S11 two pieces sharing an id.
		WantRules: []string{"S11"}, Change: func(in *SceneCheck) {
			ch := &in.Scene.Chapters[0]
			ch.Pieces[1].ID = "blue"
			ch.Intents = nil
			ch.Effects = ch.Effects[:1]
		},
	}, { // Test 22: S2 a pivot with two digits swapped, so the turn also misses its key (S12).
		WantRules: []string{"S2", "S12"}, Change: func(in *SceneCheck) {
			in.Scene.Chapters[0].Pieces[0].Keys[1].Pivot = &LatLon{39.381, -77.236}
		},
	}, { // Test 23: S11 a mark riding a piece that does not exist.
		WantRules: []string{"S11"}, Change: func(in *SceneCheck) { in.Scene.Chapters[0].Marks[1].Piece = "grey" },
	}, { // Test 24: S12 an ease outside the vocabulary.
		WantRules: []string{"S12"}, Change: func(in *SceneCheck) { in.Scene.Chapters[0].Pieces[0].Keys[1].Ease = "wheel" },
	}, { // Test 25: S12 a key with both a pivot and a via.
		WantRules: []string{"S12"}, Change: func(in *SceneCheck) {
			k := &in.Scene.Chapters[0].Pieces[0].Keys[1]
			k.Via, k.Pivot = &LatLon{39.8125, -77.236}, &LatLon{39.8125, -77.236}
		},
	}, { // Test 26: S12 a march leg shorter than the march's start.
		WantRules: []string{"S12"}, Change: func(in *SceneCheck) {
			k := in.Scene.Chapters[0].Pieces[0].Keys
			k[1].Ease, k[1].T = "march", 500
		},
	}, { // Test 27: S12 sway on a fight and shards on a fight.
		WantRules: []string{"S12"}, Change: func(in *SceneCheck) {
			st := &in.Scene.Chapters[0].Pieces[1].States[0]
			st.Sway, st.Shards = 1.5, 3
		},
	}, { // Test 28: S5 a fight with no enemy, here by putting both pieces on one side.
		WantRules: []string{"S5"}, Change: func(in *SceneCheck) { in.Scene.Chapters[0].Pieces[1].Side = "u" },
	}, { // Test 29: S10 a person link that is not https.
		WantRules: []string{"S10"}, Change: func(in *SceneCheck) {
			in.Scene.Chapters[0].Marks[0].Person.Link = "http://example.org/a"
		},
	}, { // Test 30: S10 a sentence names the person in the mark's window without a ref.
		WantRules: []string{"S10"}, Change: func(in *SceneCheck) {
			in.Scene.Chapters[0].Marks[0].Person.Name = "Colonel Blue"
		},
	}, { // Test 31: The same sentence with a ref to the mark passes.
		WantRules: nil, Change: func(in *SceneCheck) {
			ch := &in.Scene.Chapters[0]
			ch.Marks[0].Person.Name = "Colonel Blue"
			ch.Sentences[1].Refs = []SentenceRef{{Text: "Blue", Mark: "m1"}}
		},
	}, { // Test 32: S10 a ref whose words are not in the sentence, and one to a mark with no person.
		WantRules: []string{"S10"}, Change: func(in *SceneCheck) {
			in.Scene.Chapters[0].Sentences[1].Refs = []SentenceRef{{Text: "Gray", Mark: "m1"}, {Text: "Blue", Mark: "m2"}}
		},
	}, { // Test 33: S3 a state whose row does not resolve.
		WantRules: []string{"S3"}, Change: func(in *SceneCheck) { in.Scene.Chapters[0].Pieces[1].States[0].Row = "r-x" },
	}, { // Test 34: S12 a stop shorter than its squash and spring.
		WantRules: []string{"S12"}, Change: func(in *SceneCheck) {
			k := in.Scene.Chapters[0].Pieces[0].Keys
			k[1].Ease, k[1].T, k[1].Lat = "stop", 300, k[0].Lat
		},
	}, { // Test 35: S1 a label window that runs backward.
		WantRules: []string{"S1"}, Change: func(in *SceneCheck) { in.Scene.Chapters[0].Marks[0].Labels[0] = [2]int{16000, 12000} },
	}, { // Test 36: S1 a named window with one fade and not the other.
		WantRules: []string{"S1"}, Change: func(in *SceneCheck) { in.Scene.Chapters[0].Pieces[0].Named[1] = []int{15000, 18000, 600} },
	}, { // Test 37: S1 named window fades longer than the window.
		WantRules: []string{"S1"}, Change: func(in *SceneCheck) { in.Scene.Chapters[0].Pieces[0].Named[1] = []int{15000, 16000, 600, 1000} },
	}, { // Test 38: S1 a named window that runs backward.
		WantRules: []string{"S1"}, Change: func(in *SceneCheck) { in.Scene.Chapters[0].Pieces[0].Named[0] = []int{15000, 10000} },
	}, { // Test 39: A ref to a person with no mark passes.
		WantRules: nil, Change: func(in *SceneCheck) {
			in.Scene.Chapters[0].Sentences[1].Refs = []SentenceRef{{Text: "Blue", Person: &Person{Name: "Colonel Blue", Link: "https://example.org/b"}}}
		},
	}, { // Test 40: S10 a ref to a person whose link is not https.
		WantRules: []string{"S10"}, Change: func(in *SceneCheck) {
			in.Scene.Chapters[0].Sentences[1].Refs = []SentenceRef{{Text: "Blue", Person: &Person{Name: "Colonel Blue", Link: "http://example.org/b"}}}
		},
	}, { // Test 41: S10 a ref that names both a mark and a person.
		WantRules: []string{"S10"}, Change: func(in *SceneCheck) {
			in.Scene.Chapters[0].Sentences[1].Refs = []SentenceRef{{Text: "Blue", Mark: "m1", Person: &Person{Name: "Colonel Blue", Link: "https://example.org/b"}}}
		},
	}, { // Test 42: S13 gunfire from a battery that does not exist.
		WantRules: []string{"S13"}, Change: func(in *SceneCheck) { in.Scene.Chapters[0].Effects[0].Gun = "g9" },
	}, { // Test 43: S10 a ref to a person whose link carries raw parentheses.
		WantRules: []string{"S10"}, Change: func(in *SceneCheck) {
			in.Scene.Chapters[0].Sentences[1].Refs = []SentenceRef{{Text: "Blue", Person: &Person{Name: "Colonel Blue", Link: "https://en.wikipedia.org/wiki/Blue_(colonel)"}}}
		},
	}, { // Test 44: The same link with the parentheses percent-encoded passes.
		WantRules: nil, Change: func(in *SceneCheck) {
			in.Scene.Chapters[0].Sentences[1].Refs = []SentenceRef{{Text: "Blue", Person: &Person{Name: "Colonel Blue", Link: "https://en.wikipedia.org/wiki/Blue_%28colonel%29"}}}
		},
	}, { // Test 45: S10 a mark about a person whose link carries a raw space.
		WantRules: []string{"S10"}, Change: func(in *SceneCheck) {
			in.Scene.Chapters[0].Marks[0].Person.Link = "https://example.org/a b"
		},
	}, { // Test 46: S10 one name with two links, which the people panel would list once.
		WantRules: []string{"S10"}, Change: func(in *SceneCheck) {
			ch := &in.Scene.Chapters[0]
			ch.Sentences[1].Refs = []SentenceRef{{Text: "Blue", Person: &Person{Name: ch.Marks[0].Person.Name, Link: "https://example.org/other"}}}
		},
	}, { // Test 47: Word times in order inside the clip pass.
		WantRules: nil, Change: func(in *SceneCheck) {
			c := in.Audio["c1-n0.m4a"]
			c.Words = []int{0, 420, 910, 1500}
			in.Audio["c1-n0.m4a"] = c
		},
	}, { // Test 48: S6 word times out of order.
		WantRules: []string{"S6"}, Change: func(in *SceneCheck) {
			c := in.Audio["c1-n0.m4a"]
			c.Words = []int{0, 910, 420}
			in.Audio["c1-n0.m4a"] = c
		},
	}, { // Test 49: S6 a word time past the clip's end.
		WantRules: []string{"S6"}, Change: func(in *SceneCheck) {
			c := in.Audio["c1-n0.m4a"]
			c.Words = []int{0, 420, 8000}
			in.Audio["c1-n0.m4a"] = c
		},
	}, { // Test 50: S12 a fight that keeps a name, which only a broken state hides.
		WantRules: []string{"S12"}, Change: func(in *SceneCheck) { in.Scene.Chapters[0].Pieces[1].States[0].Named = true },
	}, { // Test 51: A broken state that keeps its unit's name passes.
		WantRules: nil, Change: func(in *SceneCheck) {
			st := &in.Scene.Chapters[0].Pieces[1].States[0]
			st.Kind, st.Named = "broken", true
		},
	}, { // Test 52: A battery taken by the other side after its last salvo passes.
		WantRules: nil, Change: func(in *SceneCheck) {
			in.Scene.Chapters[0].Guns[0].Taken = &GunTaken{T: 13000, Side: "c", Row: "r-blue"}
		},
	}, { // Test 53: S13 a battery taken by its own side.
		WantRules: []string{"S13"}, Change: func(in *SceneCheck) {
			in.Scene.Chapters[0].Guns[0].Taken = &GunTaken{T: 13000, Side: "u", Row: "r-blue"}
		},
	}, { // Test 54: S13 gunfire from a battery after it is taken.
		WantRules: []string{"S13"}, Change: func(in *SceneCheck) {
			in.Scene.Chapters[0].Guns[0].Taken = &GunTaken{T: 4000, Side: "c", Row: "r-blue"}
		},
	}, { // Test 55: S3 a taking with no row and no ruling.
		WantRules: []string{"S3"}, Change: func(in *SceneCheck) {
			in.Scene.Chapters[0].Guns[0].Taken = &GunTaken{T: 13000, Side: "c"}
		},
	}, { // Test 56: S1 a taking past the chapter's end.
		WantRules: []string{"S1"}, Change: func(in *SceneCheck) {
			in.Scene.Chapters[0].Guns[0].Taken = &GunTaken{T: 25000, Side: "c", Row: "r-blue"}
		},
	}, { // Test 57: A person mark whose badge ends with its label passes.
		WantRules: nil, Change: func(in *SceneCheck) { in.Scene.Chapters[0].Marks[0].BadgeEnds = true },
	}, { // Test 58: S10 a badge that ends with a label the mark does not have.
		WantRules: []string{"S10"}, Change: func(in *SceneCheck) {
			m := &in.Scene.Chapters[0].Marks[0]
			m.BadgeEnds, m.Labels = true, nil
		},
	}, { // Test 59: A battery gone after it is taken and has fired its last passes.
		WantRules: nil, Change: func(in *SceneCheck) {
			g := &in.Scene.Chapters[0].Guns[0]
			g.Taken, g.Gone = &GunTaken{T: 13000, Side: "c", Row: "r-blue"}, &[2]int{14000, 15500}
		},
	}, { // Test 60: S13 a battery gone before it is taken.
		WantRules: []string{"S13"}, Change: func(in *SceneCheck) {
			g := &in.Scene.Chapters[0].Guns[0]
			g.Taken, g.Gone = &GunTaken{T: 14000, Side: "c", Row: "r-blue"}, &[2]int{13000, 14500}
		},
	}, { // Test 61: S13 gunfire from a battery after it is gone.
		WantRules: []string{"S13"}, Change: func(in *SceneCheck) {
			in.Scene.Chapters[0].Guns[0].Gone = &[2]int{4000, 5500}
		},
	}, { // Test 62: S1 a battery gone past the chapter's end.
		WantRules: []string{"S1"}, Change: func(in *SceneCheck) {
			in.Scene.Chapters[0].Guns[0].Gone = &[2]int{19000, 25000}
		},
	}, { // Test 63: One name for two pieces of one side passes.
		WantRules: nil, Change: func(in *SceneCheck) { testGroup(in) },
	}, { // Test 64: S11 a group with one piece.
		WantRules: []string{"S11"}, Change: func(in *SceneCheck) {
			g := testGroup(in)
			g.Pieces = g.Pieces[:1]
		},
	}, { // Test 65: S11 a group that names a piece the chapter lacks.
		WantRules: []string{"S11"}, Change: func(in *SceneCheck) { testGroup(in).Pieces[1] = "nobody" },
	}, { // Test 66: S11 a group of two sides.
		WantRules: []string{"S11"}, Change: func(in *SceneCheck) { testGroup(in).Pieces[1] = "gray" },
	}, { // Test 67: S11 a group whose piece shows its own name at the same time.
		WantRules: []string{"S11"}, Change: func(in *SceneCheck) {
			testGroup(in)
			p := in.Scene.Chapters[0].Pieces
			p[len(p)-1].Name, p[len(p)-1].Named = "Reserve", [][]int{{4000, 6000}}
		},
	}, { // Test 68: S11 a group with no window.
		WantRules: []string{"S11"}, Change: func(in *SceneCheck) { testGroup(in).Named = nil },
	}, { // Test 69: S11 a group that takes a piece's id.
		WantRules: []string{"S11"}, Change: func(in *SceneCheck) { testGroup(in).ID = "gray" },
	}, { // Test 70: S1 a group named past the chapter's end.
		WantRules: []string{"S1"}, Change: func(in *SceneCheck) { testGroup(in).Named[0][1] = 25000 },
	}, { // Test 71: A battery that comes before its first shot and goes after its last passes.
		WantRules: nil, Change: func(in *SceneCheck) {
			g := &in.Scene.Chapters[0].Guns[0]
			g.Come, g.Gone = &[2]int{500, 2000}, &[2]int{14000, 15500}
		},
	}, { // Test 72: S13 gunfire from a battery before it has come.
		WantRules: []string{"S13"}, Change: func(in *SceneCheck) {
			in.Scene.Chapters[0].Guns[0].Come = &[2]int{1000, 2500}
		},
	}, { // Test 73: S13 a battery gone before it has come.
		WantRules: []string{"S13"}, Change: func(in *SceneCheck) {
			g := &in.Scene.Chapters[0].Guns[0]
			g.Come, g.Gone = &[2]int{500, 2000}, &[2]int{1500, 3000}
			in.Scene.Chapters[0].Effects = nil
		},
	}, { // Test 74: S13 a battery taken before it has come.
		WantRules: []string{"S13"}, Change: func(in *SceneCheck) {
			g := &in.Scene.Chapters[0].Guns[0]
			g.Come, g.Taken = &[2]int{12000, 13500}, &GunTaken{T: 13000, Side: "c", Row: "r-blue"}
			in.Scene.Chapters[0].Effects = nil
		},
	}, { // Test 75: S1 a battery that comes past the chapter's end.
		WantRules: []string{"S1"}, Change: func(in *SceneCheck) {
			in.Scene.Chapters[0].Guns[0].Come = &[2]int{19000, 25000}
			in.Scene.Chapters[0].Effects = nil
		},
	}, { // Test 76: S1 a place name whose window runs backward.
		WantRules: []string{"S1"}, Change: func(in *SceneCheck) { in.Scene.Chapters[0].Places[0].Labels = [][2]int{{16000, 12000}} },
	}, { // Test 77: A mark whose label goes over it passes.
		WantRules: nil, Change: func(in *SceneCheck) { in.Scene.Chapters[0].Marks[0].LabelOver = true },
	}, { // Test 78: S10 a label over a mark that has none.
		WantRules: []string{"S10"}, Change: func(in *SceneCheck) {
			m := &in.Scene.Chapters[0].Marks[0]
			m.LabelOver, m.Label = true, ""
		},
	}, { // Test 79: S1 a ground name whose window runs backward.
		WantRules: []string{"S1"}, Change: func(in *SceneCheck) { in.Scene.Chapters[0].Names[0].Labels = [][2]int{{16000, 12000}} },
	}, { // Test 80: A group of one gives a named piece another name for a while.
		WantRules: nil, Change: func(in *SceneCheck) {
			g := testGroup(in)
			g.Pieces = g.Pieces[1:]
			p := in.Scene.Chapters[0].Pieces
			p[len(p)-1].Name, p[len(p)-1].Named = "Reserve", [][]int{{10000, 12000}}
		},
	}, { // Test 81: S11 a group of one whose piece shows its own name at the same time.
		WantRules: []string{"S11"}, Change: func(in *SceneCheck) {
			g := testGroup(in)
			g.Pieces = g.Pieces[1:]
			p := in.Scene.Chapters[0].Pieces
			p[len(p)-1].Name, p[len(p)-1].Named = "Reserve", [][]int{{4000, 6000}}
		},
	}, { // Test 82: S11 a credit too long for one line of a phone.
		WantRules: []string{"S11"}, Change: func(in *SceneCheck) {
			in.Scene.Chapters[0].Sentences[0].Credit = strings.Repeat("a", sceneCreditRunes+1)
		},
	}, { // Test 83: A group of one names an unnamed piece on a wide screen only.
		WantRules: nil, Change: func(in *SceneCheck) {
			g := testGroup(in)
			g.Pieces, g.WideLabel = g.Pieces[1:], true
		},
	}, { // Test 84: S11 a group of one unnamed piece on every screen.
		WantRules: []string{"S11"}, Change: func(in *SceneCheck) {
			g := testGroup(in)
			g.Pieces = g.Pieces[1:]
		},
	}, { // Test 85: S11 a wide group of nothing.
		WantRules: []string{"S11"}, Change: func(in *SceneCheck) {
			g := testGroup(in)
			g.Pieces, g.WideLabel = nil, true
		},
	}, { // Test 86: A group's window may set both of its fades.
		WantRules: nil, Change: func(in *SceneCheck) { testGroup(in).Named[0] = []int{3000, 9000, 400, 300} },
	}, { // Test 87: S1 a group's window with one fade.
		WantRules: []string{"S1"}, Change: func(in *SceneCheck) { testGroup(in).Named[0] = []int{3000, 9000, 400} },
	}, { // Test 88: Two groups of one give an unnamed piece two names in turn.
		WantRules: nil, Change: func(in *SceneCheck) {
			g := testGroup(in)
			g.Pieces = g.Pieces[1:]
			ch := &in.Scene.Chapters[0]
			ch.Groups = append(ch.Groups, GroupName{ID: "turn", Name: "Second Corps", Pieces: g.Pieces, Named: [][]int{{9000, 12000}}})
		},
	}, { // Test 89: S11 two groups of one that give an unnamed piece the same name.
		WantRules: []string{"S11"}, Change: func(in *SceneCheck) {
			g := testGroup(in)
			g.Pieces = g.Pieces[1:]
			ch := &in.Scene.Chapters[0]
			ch.Groups = append(ch.Groups, GroupName{ID: "again", Name: g.Name, Pieces: g.Pieces, Named: [][]int{{9000, 12000}}})
		},
	}, { // Test 90: S11 a group's name for a phone only and a wide screen only.
		WantRules: []string{"S11"}, Change: func(in *SceneCheck) {
			g := testGroup(in)
			g.WideLabel, g.PhoneLabel = true, true
		},
	}, { // Test 91: S11 a ground name too big for the map.
		WantRules: []string{"S11"}, Change: func(in *SceneCheck) { in.Scene.Chapters[0].Names[0].Size = 40 },
	}, { // Test 92: A battery that loses a gun before it is taken passes.
		WantRules: nil, Change: func(in *SceneCheck) {
			g := &in.Scene.Chapters[0].Guns[0]
			g.Taken = &GunTaken{T: 14000, Side: "c", Row: "r-blue"}
			g.Lost = &GunLost{From: 12500, To: 13900, Row: "r-blue"}
		},
	}, { // Test 93: S13 a battery that loses a gun after it is taken.
		WantRules: []string{"S13"}, Change: func(in *SceneCheck) {
			g := &in.Scene.Chapters[0].Guns[0]
			g.Taken = &GunTaken{T: 14000, Side: "c", Row: "r-blue"}
			g.Lost = &GunLost{From: 13500, To: 14900, Row: "r-blue"}
		},
	}, { // Test 94: S13 a battery that loses a gun and is never taken.
		WantRules: []string{"S13"}, Change: func(in *SceneCheck) {
			g := &in.Scene.Chapters[0].Guns[0]
			g.Lost = &GunLost{From: 12500, To: 13900, Row: "r-blue"}
		},
	}, { // Test 95: S3 a lost gun with no row and no ruling.
		WantRules: []string{"S3"}, Change: func(in *SceneCheck) {
			g := &in.Scene.Chapters[0].Guns[0]
			g.Taken = &GunTaken{T: 14000, Side: "c", Row: "r-blue"}
			g.Lost = &GunLost{From: 12500, To: 13900}
		},
	}, { // Test 96: A mark whose label keeps clear of the units passes.
		WantRules: nil, Change: func(in *SceneCheck) { in.Scene.Chapters[0].Marks[0].LabelClear = true },
	}, { // Test 97: S10 a label kept clear on a mark that has none.
		WantRules: []string{"S10"}, Change: func(in *SceneCheck) {
			m := &in.Scene.Chapters[0].Marks[0]
			m.LabelClear, m.Label = true, ""
		},
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in := testCheck()
			test.Change(&in)
			var got []string
			for _, p := range ValidateScene(in) {
				if !slices.Contains(got, p.Rule) {
					got = append(got, p.Rule)
				}
			}
			if diff := cmp.Diff(test.WantRules, got, cmpopts.EquateEmpty()); diff != "" {
				t.Errorf("rules mismatch (-want +got):\n%s\nproblems: %v", diff, ValidateScene(in))
			}
		})
	}
}

// musketCheck returns testCheck with musket fire between the blue and gray brigades while the
// gray one fights, cited by a fire row that places them in contact at an hour.
func musketCheck() SceneCheck {
	in := testCheck()
	in.Rows["r-fire"] = SourceRow{ID: "r-fire", Source: RowSource{Title: "Test source", Part: "Report",
		Page: "p. 2", URL: strPtr("https://example.org/r")}, Read: "the two lines engaged", Grade: "2",
		Role: "fire", When: &RowWhen{Day: "1863-07-03", From: "15:00", Precision: "hour"}}
	ch := &in.Scene.Chapters[0]
	ch.Effects = append(ch.Effects, Effect{Kind: "fire", Weapon: "musket", Piece: "blue", Target: "gray",
		From: 10000, Ms: 5000, Row: "r-fire"})
	return in
}

// musketFire returns the musket fire effect musketCheck adds.
func musketFire(in *SceneCheck) *Effect {
	ch := &in.Scene.Chapters[0]
	return &ch.Effects[len(ch.Effects)-1]
}

// oneWayFire turns the musket fire into one-way fire from the gray brigade, on a row that has
// side firing.
func oneWayFire(in *SceneCheck, side string) {
	r := in.Rows["r-fire"]
	r.Side = side
	in.Rows["r-fire"] = r
	e := musketFire(in)
	e.Piece, e.Target, e.OneWay = e.Target, e.Piece, true
}

// TestValidateMusket checks that musket fire with its row passes and that each way it can break
// S13 or S19 fails by that rule alone.
func TestValidateMusket(t *testing.T) { //nolint:funlen // Test function.
	t.Parallel()
	tests := []struct {
		WantRules []string
		Change    func(in *SceneCheck)
	}{{ // Test 0: Musket fire inside the gray brigade's fight, with its row, passes.
		WantRules: nil, Change: func(*SceneCheck) {},
	}, { // Test 1: S13 musket fire that sets an interval.
		WantRules: []string{"S13"}, Change: func(in *SceneCheck) { musketFire(in).Every = 1000 },
	}, { // Test 2: S13 musket fire that lasts no time.
		WantRules: []string{"S13"}, Change: func(in *SceneCheck) { musketFire(in).Ms = 0 },
	}, { // Test 3: S13 and S19 musket fire from a point and no piece.
		WantRules: []string{"S13", "S19"}, Change: func(in *SceneCheck) {
			e := musketFire(in)
			e.Piece, e.At = "", &LatLon{39.813, -77.236}
		},
	}, { // Test 4: S13 musket fire on open ground.
		WantRules: []string{"S13", "S19"}, Change: func(in *SceneCheck) {
			e := musketFire(in)
			e.Target, e.Land, e.Spread = "", &LatLon{39.8145, -77.236}, 50
		},
	}, { // Test 5: S19 musket fire between two pieces of one side, which S5 sees fight no enemy.
		WantRules: []string{"S5", "S19"}, Change: func(in *SceneCheck) { in.Scene.Chapters[0].Pieces[1].Side = "u" },
	}, { // Test 6: S19 musket fire from a battery body.
		WantRules: []string{"S19"}, Change: func(in *SceneCheck) { in.Scene.Chapters[0].Pieces[0].Kind = "guns" },
	}, { // Test 7: S19 musket fire with a ruling and no row.
		WantRules: []string{"S19"}, Change: func(in *SceneCheck) {
			e := musketFire(in)
			e.Row, e.Ruling = "", "test ruling"
		},
	}, { // Test 8: S19 musket fire citing a position row.
		WantRules: []string{"S19"}, Change: func(in *SceneCheck) { musketFire(in).Row = "r-blue" },
	}, { // Test 9: S19 musket fire citing a row that gives only a part of the day.
		WantRules: []string{"S19"}, Change: func(in *SceneCheck) {
			r := in.Rows["r-fire"]
			r.When = &RowWhen{Day: "1863-07-03", Part: "afternoon", Precision: "part"}
			in.Rows["r-fire"] = r
		},
	}, { // Test 10: S19 musket fire that runs on after the fight ends.
		WantRules: []string{"S19"}, Change: func(in *SceneCheck) { musketFire(in).Ms = 5500 },
	}, { // Test 11: S19 musket fire before the gray brigade comes within reach.
		WantRules: []string{"S19"}, Change: func(in *SceneCheck) {
			p := &in.Scene.Chapters[0].Pieces[1]
			p.Keys[0].Lat, p.States[0].From = 39.83, 1000
			e := musketFire(in)
			e.From, e.Ms = 1000, 14000
		},
	}, { // Test 12: S19 musket fire while the gray brigade does not show.
		WantRules: []string{"S19"}, Change: func(in *SceneCheck) {
			p := &in.Scene.Chapters[0].Pieces[1]
			p.Alpha = append(p.Alpha, [2]float64{11000, 1}, [2]float64{11500, 0})
		},
	}, { // Test 13: S3 musket fire whose row is gone from the table.
		WantRules: []string{"S3"}, Change: func(in *SceneCheck) { delete(in.Rows, "r-fire") },
	}, { // Test 14: Small-arms fire between a rifle company and a work passes.
		Change: func(in *SceneCheck) {
			in.Scene.Chapters[0].Pieces[0].Kind = "company"
			in.Scene.Chapters[0].Pieces[1].Kind = "strongpoint"
		},
	}, { // Test 15: S19 musket fire from a tank.
		WantRules: []string{"S19"}, Change: func(in *SceneCheck) {
			p := &in.Scene.Chapters[0].Pieces[0]
			p.Kind, p.Art = "armor", "sherman"
		},
	}, { // Test 16: Musket fire between a line and a mass passes.
		Change: func(in *SceneCheck) { makeMass(&in.Scene.Chapters[0].Pieces[1]) },
	}, { // Test 17: One-way musket fire at a body that does not fight, from the side firing, passes.
		WantRules: nil, Change: func(in *SceneCheck) { oneWayFire(in, "c") },
	}, { // Test 18: S19 one-way musket fire at a body in a fight state.
		WantRules: []string{"S19"}, Change: func(in *SceneCheck) {
			oneWayFire(in, "c")
			p := &in.Scene.Chapters[0].Pieces[0]
			p.States = append(p.States, PieceState{Kind: "fight", From: 12000, To: 13000})
		},
	}, { // Test 19: S19 one-way musket fire from the side its row does not have firing.
		WantRules: []string{"S19"}, Change: func(in *SceneCheck) { oneWayFire(in, "u") },
	}, { // Test 20: S19 one-way musket fire on a row that names no side.
		WantRules: []string{"S19"}, Change: func(in *SceneCheck) { oneWayFire(in, "") },
	}, { // Test 21: S13 the one-way mark on fire from a gun.
		WantRules: []string{"S13"}, Change: func(in *SceneCheck) {
			e := musketFire(in)
			e.Weapon, e.Every, e.OneWay = "gun", 1000, true
		},
	}, { // Test 22: S19 musket fire from a body of horse with a look of its own.
		WantRules: []string{"S19"}, Change: func(in *SceneCheck) {
			p := &in.Scene.Chapters[0].Pieces[0]
			p.Kind, p.Look = "horse", "troops"
		},
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in := musketCheck()
			test.Change(&in)
			var got []string
			for _, p := range ValidateScene(in) {
				if !slices.Contains(got, p.Rule) {
					got = append(got, p.Rule)
				}
			}
			if diff := cmp.Diff(test.WantRules, got, cmpopts.EquateEmpty()); diff != "" {
				t.Errorf("rules mismatch (-want +got):\n%s\nproblems: %v", diff, ValidateScene(in))
			}
		})
	}
}

// makeMass turns a piece into a mass of 2,000 people on 400 by 125 m.
func makeMass(p *Piece) {
	p.Kind, p.Strength = "mass", 2000
	for i := range p.Keys {
		p.Keys[i].Len, p.Keys[i].Depth = 500, 200
	}
}

// TestValidateMass checks that a mass passes and that each way it can break S12 fails by that rule
// alone.
func TestValidateMass(t *testing.T) {
	t.Parallel()
	tests := []struct {
		WantRules []string
		Change    func(p *Piece)
	}{{ // Test 0: A mass at the scale of its strength passes.
		Change: func(*Piece) {},
	}, { // Test 1: A mass with a soft edge, held by fire, passes.
		Change: func(p *Piece) {
			p.Soft = true
			p.States = append(p.States, PieceState{Kind: "pinned", From: 11000, To: 14000, Ramp: 900})
		},
	}, { // Test 2: A key within a twentieth of its ground passes.
		Change: func(p *Piece) { p.Keys[0].Depth = 208 },
	}, { // Test 3: S12 a mass with no strength.
		WantRules: []string{"S12"}, Change: func(p *Piece) { p.Strength = 0 },
	}, { // Test 4: S12 a mass with a strength under zero.
		WantRules: []string{"S12"}, Change: func(p *Piece) { p.Strength = -2000 },
	}, { // Test 5: S12 a key that covers too much ground.
		WantRules: []string{"S12"}, Change: func(p *Piece) { p.Keys[1].Depth = 225 },
	}, { // Test 6: S12 a key that covers too little ground.
		WantRules: []string{"S12"}, Change: func(p *Piece) { p.Keys[2].Len = 375 },
	}, { // Test 7: S12 a fighting mass that fires from part of a line.
		WantRules: []string{"S12"}, Change: func(p *Piece) { p.States[0].Firing = []float64{-0.5, 0} },
	}, { // Test 8: S12 a wavering mass that rocks as a line does.
		WantRules: []string{"S12"}, Change: func(p *Piece) {
			p.States = append(p.States, PieceState{Kind: "waver", From: 11000, To: 14000, Sway: 3})
		},
	}, { // Test 9: S12 a broken mass that splits along a line.
		WantRules: []string{"S12"}, Change: func(p *Piece) {
			p.States = append(p.States, PieceState{Kind: "broken", From: 15500, To: 18000, Shards: 3})
		},
	}, { // Test 10: S12 a pinned state with stragglers.
		WantRules: []string{"S12"}, Change: func(p *Piece) {
			p.States = append(p.States, PieceState{Kind: "pinned", From: 11000, To: 14000, Stragglers: true})
		},
	}, { // Test 11: S12 a pinned state with a ramp under zero.
		WantRules: []string{"S12"}, Change: func(p *Piece) {
			p.States = append(p.States, PieceState{Kind: "pinned", From: 11000, To: 14000, Ramp: -1})
		},
	}, { // Test 12: S12 a mass drawn with a picture.
		WantRules: []string{"S12"}, Change: func(p *Piece) { p.Art = "sherman" },
	}, { // Test 13: S12 a line with a strength.
		WantRules: []string{"S12"}, Change: func(p *Piece) { p.Kind = "foot" },
	}, { // Test 14: S12 a line with a soft edge.
		WantRules: []string{"S12"}, Change: func(p *Piece) { p.Kind, p.Strength, p.Soft = "foot", 0, true },
	}, { // Test 15: S12 a pinned line.
		WantRules: []string{"S12"}, Change: func(p *Piece) {
			p.Kind, p.Strength = "foot", 0
			p.States = append(p.States, PieceState{Kind: "pinned", From: 11000, To: 14000})
		},
	}, { // Test 16: A mass that waits close together and then opens out passes.
		Change: func(p *Piece) { p.Keys[0].Len, p.Keys[0].Depth = 200, 150 },
	}, { // Test 17: S12 a symbol with a strength.
		WantRules: []string{"S12"}, Change: func(p *Piece) { p.Symbol = true },
	}, { // Test 18: S12 a line that is a symbol.
		WantRules: []string{"S12"}, Change: func(p *Piece) { p.Kind, p.Strength, p.Symbol = "foot", 0, true },
	}, { // Test 19: S12 a symbol on a field's ground.
		WantRules: []string{"S12"}, Change: func(p *Piece) { p.Strength, p.Symbol = 0, true },
	}, { // Test 20: A mass that comes apart passes.
		Change: func(p *Piece) { p.Keys[1].Loose, p.Keys[2].Loose = 0.5, 1 },
	}, { // Test 21: S12 a mass that comes apart by more than the whole.
		WantRules: []string{"S12"}, Change: func(p *Piece) { p.Keys[1].Loose = 1.2 },
	}, { // Test 22: S12 a mass that comes apart by less than nothing.
		WantRules: []string{"S12"}, Change: func(p *Piece) { p.Keys[1].Loose = -0.1 },
	}, { // Test 23: S12 a line with a loose key.
		WantRules: []string{"S12"}, Change: func(p *Piece) {
			p.Kind, p.Strength, p.Keys[1].Loose = "foot", 0, 0.5
		},
	}, { // Test 24: S12 a mass that fires both ways.
		WantRules: []string{"S12"}, Change: func(p *Piece) { p.States[0].Both = true },
	}, { // Test 25: A line that fires both ways passes.
		Change: func(p *Piece) { p.Kind, p.Strength, p.States[0].Both = "foot", 0, true },
	}, { // Test 26: S12 a line that fires both ways from part of its front.
		WantRules: []string{"S12"}, Change: func(p *Piece) {
			p.Kind, p.Strength = "foot", 0
			p.States[0].Both, p.States[0].Firing = true, []float64{-0.5, 0}
		},
	}, { // Test 27: S12 a wavering line that fires both ways.
		WantRules: []string{"S12"}, Change: func(p *Piece) {
			p.Kind, p.Strength = "foot", 0
			p.States = append(p.States, PieceState{Kind: "waver", From: 11000, To: 14000, Both: true})
		},
	}, { // Test 28: A few people drawn one by one pass.
		Change: func(p *Piece) { p.Strength, p.Figures = 0, 10 },
	}, { // Test 29: S12 too few people to be a group.
		WantRules: []string{"S12"}, Change: func(p *Piece) { p.Strength, p.Figures = 0, 2 },
	}, { // Test 30: S12 too many people to draw one by one.
		WantRules: []string{"S12"}, Change: func(p *Piece) { p.Strength, p.Figures = 0, 21 },
	}, { // Test 31: S12 people drawn one by one with a strength.
		WantRules: []string{"S12"}, Change: func(p *Piece) { p.Figures = 10 },
	}, { // Test 32: S12 a line drawn one by one.
		WantRules: []string{"S12"}, Change: func(p *Piece) {
			p.Kind, p.Strength, p.Figures = "foot", 0, 10
		},
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in := testCheck()
			p := &in.Scene.Chapters[0].Pieces[1]
			makeMass(p)
			test.Change(p)
			var got []string
			for _, p := range ValidateScene(in) {
				if !slices.Contains(got, p.Rule) {
					got = append(got, p.Rule)
				}
			}
			if diff := cmp.Diff(test.WantRules, got, cmpopts.EquateEmpty()); diff != "" {
				t.Errorf("rules mismatch (-want +got):\n%s\nproblems: %v", diff, ValidateScene(in))
			}
		})
	}
}

// TestValidateFigures checks that a piece of one person may draw as one figure, and a body may not.
func TestValidateFigures(t *testing.T) {
	t.Parallel()
	tests := []struct {
		Kind      string
		Sized     string
		WantRules []string
	}{{ // Test 0: A person on foot passes.
		Kind: "foot", Sized: figureSize,
	}, { // Test 1: A rider passes.
		Kind: "horse", Sized: figureSize,
	}, { // Test 2: A person of a staff passes.
		Kind: "staff", Sized: figureSize,
	}, { // Test 3: S12 a mass as one figure fails.
		Kind: "mass", Sized: figureSize, WantRules: []string{"S12"},
	}, { // Test 4: S12 a sizing outside the vocabulary fails.
		Kind: "foot", Sized: "person", WantRules: []string{"S12"},
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in := testCheck()
			p := &in.Scene.Chapters[0].Pieces[1]
			if test.Kind == "mass" {
				makeMass(p)
			}
			p.Kind, p.Sized = test.Kind, test.Sized
			var got []string
			for _, p := range ValidateScene(in) {
				if !slices.Contains(got, p.Rule) {
					got = append(got, p.Rule)
				}
			}
			if diff := cmp.Diff(test.WantRules, got, cmpopts.EquateEmpty()); diff != "" {
				t.Errorf("rules mismatch (-want +got):\n%s\nproblems: %v", diff, ValidateScene(in))
			}
		})
	}
}

// TestValidateShade checks that a stretch of covered sun passes, and that each broken one fails.
func TestValidateShade(t *testing.T) {
	t.Parallel()
	tests := []struct {
		Shade     Shade
		WantRules []string
	}{{ // Test 0: A stretch with a row passes.
		Shade: Shade{From: 2000, To: 6000, Row: "d-carlisle"},
	}, { // Test 1: S1 a stretch that runs backward fails.
		Shade: Shade{From: 6000, To: 2000, Row: "d-carlisle"}, WantRules: []string{"S1"},
	}, { // Test 2: S1 a stretch past the chapter's end fails.
		Shade: Shade{From: 2000, To: 90000, Row: "d-carlisle"}, WantRules: []string{"S1"},
	}, { // Test 3: S3 a stretch no row explains fails.
		Shade: Shade{From: 2000, To: 6000}, WantRules: []string{"S3"},
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in := plotDrill(t)
			field(&in).Shade = &test.Shade
			if diff := cmp.Diff(test.WantRules, rulesOf(in), cmpopts.EquateEmpty()); diff != "" {
				t.Errorf("rules mismatch (-want +got):\n%s\nproblems: %v", diff, ValidateScene(in))
			}
		})
	}
}

// TestValidateMassScale checks that masses that show together give a person the same ground, and
// that one that does not show is not compared.
func TestValidateMassScale(t *testing.T) {
	t.Parallel()
	two := func(len2, depth2 float64, alpha [][2]float64) Chapter {
		key := func(l, d float64) []Key { return []Key{{Len: l, Depth: d}} }
		return Chapter{ID: "c", EndMs: 1000, Pieces: []Piece{
			{ID: "a", Kind: "mass", Strength: 2000, Keys: key(500, 200)},
			{ID: "b", Kind: "mass", Strength: 1000, Keys: key(len2, depth2), Alpha: alpha},
			{ID: "line", Kind: "foot", Keys: key(100, 20)},
		}}
	}
	tests := []struct {
		Want    []string
		Chapter Chapter
	}{{ // Test 0: Half the people on half the ground passes.
		Chapter: two(250, 200, nil),
	}, { // Test 1: One that waits beside one in the open fails, once.
		Want: []string{"c/b+a"}, Chapter: two(150, 100, nil),
	}, { // Test 2: One that waits and does not show passes.
		Chapter: two(150, 100, [][2]float64{{0, 0}}),
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			var got []string
			checkMassScale(test.Chapter, func(_, where, _ string, _ ...any) { got = append(got, where) })
			if diff := cmp.Diff(test.Want, got); diff != "" {
				t.Errorf("problems mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

// TestValidateLit checks that a foot or horse body with a bright edge passes, that each broken window
// fails, and that a shift moves the light with its sentence.
func TestValidateLit(t *testing.T) {
	t.Parallel()
	tests := []struct {
		WantRules []string
		Change    func(p *Piece)
	}{{ // Test 0: A foot body lit while the words speak of it passes.
		Change: func(*Piece) {},
	}, { // Test 1: A horse body lit twice passes.
		Change: func(p *Piece) { p.Kind, p.Lit = "horse", [][2]int{{1000, 3000}, {10500, 14000}} },
	}, { // Test 2: S12 a body lit too short to brighten and settle fails.
		WantRules: []string{"S12"}, Change: func(p *Piece) { p.Lit = [][2]int{{10500, 12499}} },
	}, { // Test 3: S12 a mass, whose edge is loose, fails.
		WantRules: []string{"S12"}, Change: makeMass,
	}, { // Test 4: S1 a body lit past the chapter's end fails.
		WantRules: []string{"S1"}, Change: func(p *Piece) { p.Lit = [][2]int{{10500, 90000}} },
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in := testCheck()
			p := &in.Scene.Chapters[0].Pieces[1]
			p.Lit = [][2]int{{10500, 14000}}
			test.Change(p)
			if diff := cmp.Diff(test.WantRules, rulesOf(in), cmpopts.EquateEmpty()); diff != "" {
				t.Errorf("rules mismatch (-want +got):\n%s\nproblems: %v", diff, ValidateScene(in))
			}
		})
	}
	sc := testScene()
	sc.Chapters[0].Pieces[1].Lit = [][2]int{{9000, 14000}}
	out, err := ShiftScene(sc, Shift{Chapter: "c1", Sentence: 1, Ms: 500})
	if err != nil {
		t.Fatalf("shift: %v", err)
	}
	if diff := cmp.Diff([][2]int{{9000, 14500}}, out.Chapters[0].Pieces[1].Lit); diff != "" {
		t.Errorf("shifted light mismatch (-want +got):\n%s", diff)
	}
}

// TestValidateSymbols checks that a symbol stands on a region's ground and alone, never while a mass
// sized by its people shows.
func TestValidateSymbols(t *testing.T) {
	t.Parallel()
	with := func(alpha [][2]float64) Chapter {
		return Chapter{ID: "c", EndMs: 1000, Pieces: []Piece{
			{ID: "sign", Kind: "mass", Symbol: true, Alpha: [][2]float64{{0, 1}, {400, 1}, {450, 0}}},
			{ID: "body", Kind: "mass", Strength: 2000, Alpha: alpha},
			{ID: "line", Kind: "foot"},
		}}
	}
	tests := []struct {
		Want    []string
		Scale   string
		Chapter Chapter
	}{{ // Test 0: A symbol gone before the body comes passes.
		Scale: "region", Chapter: with([][2]float64{{500, 0}, {600, 1}}),
	}, { // Test 1: A symbol beside a sized body fails, once.
		Want: []string{"c/sign"}, Scale: "region", Chapter: with(nil),
	}, { // Test 2: A symbol on a field's ground fails.
		Want: []string{"c/sign"}, Scale: "", Chapter: with([][2]float64{{500, 0}, {600, 1}}),
	}, { // Test 3: A symbol passes on a continent too.
		Scale: continentScale, Chapter: with([][2]float64{{500, 0}, {600, 1}}),
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			var got []string
			checkSymbols(test.Chapter, test.Scale, func(_, where, _ string, _ ...any) {
				got = append(got, where)
			})
			if diff := cmp.Diff(test.Want, got); diff != "" {
				t.Errorf("problems mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

// TestValidateRows checks the good rows pass and each row rule's control fails by that rule.
func TestValidateRows(t *testing.T) { //nolint:funlen // Test function.
	t.Parallel()
	north := func(r *SourceRow, m float64) { r.Lat = floatPtr(39.820 + m/metersPerDegLat) }
	tests := []struct {
		WantRules []string
		Row       string
		Change    func(r *SourceRow)
	}{{ // Test 0: The good rows pass.
		Change: func(*SourceRow) {},
	}, { // Test 1: R1 a row with no source title.
		WantRules: []string{"R1"}, Change: func(r *SourceRow) { r.Source.Title = "" },
	}, { // Test 2: R1 a graded row with no address.
		WantRules: []string{"R1"}, Change: func(r *SourceRow) { r.Source.URL = nil },
	}, { // Test 3: R1 a graded row with a blank address.
		WantRules: []string{"R1"}, Change: func(r *SourceRow) { r.Source.URL = strPtr(" ") },
	}, { // Test 4: R1 a row with no place in the source.
		WantRules: []string{"R1"}, Change: func(r *SourceRow) { r.Source.Part, r.Source.Page = "", "" },
	}, { // Test 5: R2 a row read from memory.
		WantRules: []string{"R2"}, Change: func(r *SourceRow) { r.Read = "Placed from memory." },
	}, { // Test 6: R2 a row with nothing read.
		WantRules: []string{"R2"}, Change: func(r *SourceRow) { r.Read = " " },
	}, { // Test 7: R3 an illegal grade.
		WantRules: []string{"R3"}, Change: func(r *SourceRow) { r.Grade = "4" },
	}, { // Test 8: R4 a gap with no note.
		WantRules: []string{"R4"}, Change: func(r *SourceRow) { r.Grade, r.Note = "3", "" },
	}, { // Test 9: R5 a misspelled role.
		WantRules: []string{"R5"}, Change: func(r *SourceRow) { r.Role = "posiiton" },
	}, { // Test 10: A row with no role is not held to the position rule.
		Change: func(r *SourceRow) { r.Role, r.PieceID, r.Side, r.When = "", "", "", nil },
	}, { // Test 11: R5 a position row with no piece.
		WantRules: []string{"R5"}, Change: func(r *SourceRow) { r.PieceID = "" },
	}, { // Test 12: R5 a position row with no side.
		WantRules: []string{"R5"}, Change: func(r *SourceRow) { r.Side = " " },
	}, { // Test 13: R5 a position row with no when.
		WantRules: []string{"R5"}, Change: func(r *SourceRow) { r.When = nil },
	}, { // Test 14: R5 a precision outside the vocabulary.
		WantRules: []string{"R5"}, Change: func(r *SourceRow) { r.When.Precision = "second" },
	}, { // Test 15: R5 an echelon outside the vocabulary.
		WantRules: []string{"R5"}, Change: func(r *SourceRow) { r.Echelon = "squad" },
	}, { // Test 16: A ground row needs no piece, side, or when.
		Row: "r-ground", Change: func(r *SourceRow) { r.PieceID, r.Side, r.When = "", "", nil },
	}, { // Test 17: R6 a coordinate with no derive.
		WantRules: []string{"R6"}, Change: func(r *SourceRow) { r.Derive = "" },
	}, { // Test 18: R6 a derive outside the vocabulary.
		WantRules: []string{"R6"}, Change: func(r *SourceRow) { r.Derive = "by eye" },
	}, { // Test 19: R6 a latitude with no longitude.
		WantRules: []string{"R6"}, Change: func(r *SourceRow) { r.Lon = nil },
	}, { // Test 20: R7 a grade 2 position moved 1 km off its ground.
		WantRules: []string{"R7"}, Row: "r-gray", Change: func(r *SourceRow) { north(r, 1000) },
	}, { // Test 21: R7 a named-ground position 810 m from its ground.
		WantRules: []string{"R7"}, Row: "r-gray", Change: func(r *SourceRow) { north(r, 810) },
	}, { // Test 22: A named-ground position 790 m from its ground passes.
		Row: "r-gray", Change: func(r *SourceRow) { north(r, 790) },
	}, { // Test 23: R7 a named-ground position that names no ground row.
		WantRules: []string{"R7"}, Row: "r-gray", Change: func(r *SourceRow) { r.At = "" },
	}, { // Test 24: R7 a named-ground position whose ground row does not resolve.
		WantRules: []string{"R7"}, Row: "r-gray", Change: func(r *SourceRow) { r.At = "r-none" },
	}, { // Test 25: R7 a named-ground position that names a row that is not ground.
		WantRules: []string{"R7"}, Row: "r-gray", Change: func(r *SourceRow) { r.At = "r-blue" },
	}, { // Test 26: R8 a grade C row with a blank claim date.
		WantRules: []string{"R8"}, Row: "r-claim", Change: func(r *SourceRow) { r.Claimed = " " },
	}, { // Test 27: R8 a grade C row with no claimant.
		WantRules: []string{"R8"}, Row: "r-claim", Change: func(r *SourceRow) { r.Claimant = "" },
	}, { // Test 28: A grade C row that says its claim is undated passes.
		Row: "r-claim", Change: func(r *SourceRow) { r.Claimed = rowUndated },
	}, { // Test 29: R8 a grade R row with no scholar.
		WantRules: []string{"R8"}, Row: "r-recon", Change: func(r *SourceRow) { r.Scholar = "" },
	}, { // Test 30: R8 a grade R row with no work.
		WantRules: []string{"R8"}, Row: "r-recon", Change: func(r *SourceRow) { r.Work = "" },
	}, { // Test 31: R9 a grade T row given a latitude.
		WantRules: []string{"R6", "R9"}, Row: "r-article", Change: func(r *SourceRow) { r.Lat = floatPtr(39.81) },
	}, { // Test 32: R9 a grade T row given a full coordinate with a derive.
		WantRules: []string{"R9"}, Row: "r-article", Change: func(r *SourceRow) {
			r.Lat, r.Lon, r.Derive = floatPtr(39.81), floatPtr(-77.23), "page-line"
		},
	}, { // Test 33: R9 a grade T row with points.
		WantRules: []string{"R9"}, Row: "r-article", Change: func(r *SourceRow) {
			r.Points = []RowPoint{{Name: "A farm", Lat: 39.81, Lon: -77.23, Source: "https://example.org/p"}}
		},
	}, { // Test 34: R9 a grade T row that quotes nothing.
		WantRules: []string{"R2", "R9"}, Row: "r-article", Change: func(r *SourceRow) { r.Read = "" },
	}, { // Test 35: R9 a grade T row with no address.
		WantRules: []string{"R1", "R9"}, Row: "r-article", Change: func(r *SourceRow) { r.Source.URL = nil },
	}, { // Test 36: R9 a grade T row on http.
		WantRules: []string{"R9"}, Row: "r-article", Change: func(r *SourceRow) {
			r.Source.URL = strPtr("http://en.wikipedia.org/w/index.php?title=Battle_of_Test&oldid=1260000000")
		},
	}, { // Test 37: R9 a grade T row on another site.
		WantRules: []string{"R9"}, Row: "r-article", Change: func(r *SourceRow) {
			r.Source.URL = strPtr("https://de.wikipedia.org/w/index.php?title=Battle_of_Test&oldid=1260000000")
		},
	}, { // Test 38: R9 a grade T row that pins no revision.
		WantRules: []string{"R9"}, Row: "r-article", Change: func(r *SourceRow) {
			r.Source.URL = strPtr("https://en.wikipedia.org/wiki/Battle_of_Test")
		},
	}, { // Test 39: R9 a grade T row whose revision id is not a number.
		WantRules: []string{"R9"}, Row: "r-article", Change: func(r *SourceRow) {
			r.Source.URL = strPtr("https://en.wikipedia.org/wiki/Battle_of_Test?oldid=latest")
		},
	}, { // Test 40: R9 a grade T row whose address names no article.
		WantRules: []string{"R9"}, Row: "r-article", Change: func(r *SourceRow) {
			r.Source.URL = strPtr("https://en.wikipedia.org/w/index.php?oldid=1260000000")
		},
	}, { // Test 41: A grade T row at a /wiki/ address with oldid passes.
		Row: "r-article", Change: func(r *SourceRow) {
			r.Source.URL = strPtr("https://en.wikipedia.org/wiki/Battle_of_Test?oldid=1260000000")
		},
	}, { // Test 42: R9 a grade T row with no revision date.
		WantRules: []string{"R9"}, Row: "r-article", Change: func(r *SourceRow) { r.Claimed = "" },
	}, { // Test 43: R9 a grade T row whose revision date is not a date.
		WantRules: []string{"R9"}, Row: "r-article", Change: func(r *SourceRow) { r.Claimed = rowUndated },
	}, { // Test 44: R9 a grade T row with role position.
		WantRules: []string{"R9"}, Row: "r-article", Change: func(r *SourceRow) {
			r.Role, r.PieceID, r.Side, r.When = "position", "blue-brigade", "u", &RowWhen{Precision: "order"}
		},
	}, { // Test 45: R9 a grade T row with role path.
		WantRules: []string{"R9"}, Row: "r-article", Change: func(r *SourceRow) { r.Role = "path" },
	}, { // Test 46: R9 a grade T row with role gun.
		WantRules: []string{"R9"}, Row: "r-article", Change: func(r *SourceRow) { r.Role = "gun" },
	}, { // Test 47: R9 a grade T row with role site.
		WantRules: []string{"R9"}, Row: "r-article", Change: func(r *SourceRow) { r.Role = "site" },
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			rows := testRows()
			id := test.Row
			if id == "" {
				id = "r-blue"
			}
			r := rows[id]
			test.Change(&r)
			rows[id] = r
			var got []string
			for _, p := range ValidateRows(rows) {
				got = append(got, p.Rule)
			}
			if diff := cmp.Diff(test.WantRules, got, cmpopts.EquateEmpty()); diff != "" {
				t.Errorf("rules mismatch (-want +got):\n%s\nproblems: %v", diff, ValidateRows(rows))
			}
		})
	}
}

// TestNamedGroundReach measures again, from Gettysburg's rows, how far each War Department
// tablet stands from the ground its unit's grade 2 row names, and checks R7's limit covers the
// farther one with under 100 m to spare and stays under the 1 km negative control.
func TestNamedGroundReach(t *testing.T) {
	t.Parallel()
	rows, err := ReadSourceRows("../../data/scenes/gettysburg-1863/rows.json")
	if err != nil {
		t.Fatalf("read rows: %v", err)
	}
	point := func(id string) LatLon {
		t.Helper()
		r, ok := rows[id]
		if !ok || r.Lat == nil || r.Lon == nil {
			t.Fatalf("row %q has no coordinate", id)
		}
		return LatLon{*r.Lat, *r.Lon}
	}
	// Alexander's tablet has no row of its own. Its point is in the gun row's note.
	alexander := rows["a-alexander-tablet"]
	tablet := regexp.MustCompile(`'CS Alexander Artillery Battalion', (-?[0-9.]+), (-?[0-9.]+)`)
	m := tablet.FindStringSubmatch(alexander.Note)
	if m == nil {
		t.Fatalf("no tablet point in the a-alexander-tablet note")
	}
	lat, errLat := strconv.ParseFloat(m[1], 64)
	lon, errLon := strconv.ParseFloat(m[2], 64)
	if errLat != nil || errLon != nil {
		t.Fatalf("tablet point: %v, %v", errLat, errLon)
	}
	kemper := rows["c-kemper-right-anchor"]
	far := 0.0
	for name, d := range map[string]float64{
		"Kemper's tablet to Spangler Barn":        distanceM(point("c-kemper-tablet"), point(kemper.At)),
		"Alexander's tablet to the Peach Orchard": distanceM(LatLon{lat, lon}, point(alexander.At)),
	} {
		t.Logf("%s: %.0f m", name, d)
		far = max(far, d)
	}
	if far > rowGroundReachM || rowGroundReachM-far >= 100 || rowGroundReachM >= 1000 {
		t.Errorf("limit %.0f m does not cover the farthest tablet, %.0f m, with under 100 m to spare "+
			"and under 1 km", rowGroundReachM, far)
	}
}

// TestImportRows checks a good draft is written and writes back the same, and a bad draft is
// refused.
func TestImportRows(t *testing.T) {
	t.Parallel()
	draft := func(t *testing.T, rows map[string]SourceRow, extra string) string {
		t.Helper()
		ids := slices.Sorted(maps.Keys(rows))
		list := make([]SourceRow, 0, len(ids))
		for _, id := range ids {
			list = append(list, rows[id])
		}
		data, err := MarshalRows(list)
		if err != nil {
			t.Fatalf("marshal: %v", err)
		}
		if extra != "" {
			data = bytes.Replace(data, []byte(`"id": "r-blue",`), []byte(`"id": "r-blue", `+extra+`,`), 1)
		}
		path := filepath.Join(t.TempDir(), "draft.json")
		if err := os.WriteFile(path, data, 0o644); err != nil {
			t.Fatalf("write draft: %v", err)
		}
		return path
	}

	// Test 0: A good draft is written, and importing the written file again gives the same bytes.
	first, second := t.TempDir(), t.TempDir()
	if problems, err := ImportRows(draft(t, testRows(), ""), first); err != nil || len(problems) != 0 {
		t.Fatalf("good draft: want no problems, got %v and %v", problems, err)
	}
	if problems, err := ImportRows(filepath.Join(first, rowsFileName), second); err != nil || len(problems) != 0 {
		t.Fatalf("written file: want no problems, got %v and %v", problems, err)
	}
	a, errA := os.ReadFile(filepath.Join(first, rowsFileName))
	b, errB := os.ReadFile(filepath.Join(second, rowsFileName))
	if errA != nil || errB != nil {
		t.Fatalf("read back: %v, %v", errA, errB)
	}
	if diff := cmp.Diff(string(a), string(b)); diff != "" {
		t.Errorf("round trip mismatch (-first +second):\n%s", diff)
	}

	// Test 1: A draft with a position 1 km off its ground is refused by R7 and not written.
	rows := testRows()
	gray := rows["r-gray"]
	gray.Lat = floatPtr(39.820 + 1000/metersPerDegLat)
	rows["r-gray"] = gray
	dir := t.TempDir()
	problems, err := ImportRows(draft(t, rows, ""), dir)
	if err != nil || len(problems) != 1 || problems[0].Rule != "R7" {
		t.Errorf("bad draft: want one R7 problem, got %v and %v", problems, err)
	}
	if _, err := os.Stat(filepath.Join(dir, rowsFileName)); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("bad draft: want no rows file, got %v", err)
	}

	// Test 2: A draft with an unknown field, and one with two rows sharing an id, fail.
	dup := testRows()
	twin := dup["r-ground"]
	twin.ID = "r-blue"
	dup["r-twin"] = twin
	for name, path := range map[string]string{
		"unknown field": draft(t, testRows(), `"peice": "x"`),
		"two ids":       draft(t, dup, ""),
	} {
		if _, err := ImportRows(path, t.TempDir()); !errors.Is(err, ErrScene) {
			t.Errorf("%s: want ErrScene, got %v", name, err)
		}
	}

	// Test 3: A folder that does not exist fails.
	if _, err := ImportRows(draft(t, testRows(), ""), filepath.Join(t.TempDir(), "none")); err == nil {
		t.Errorf("missing folder: want an error, got nil")
	}
}

// TestRowsFileRoundTrip checks every shipped rows file is written the one way rows files are
// written, so reading and writing it back changes no byte.
func TestRowsFileRoundTrip(t *testing.T) {
	t.Parallel()
	paths, err := filepath.Glob("../../data/scenes/*/" + rowsFileName)
	if err != nil || len(paths) == 0 {
		t.Fatalf("no rows files: %v", err)
	}
	for _, path := range paths {
		rows, err := ReadRowsDraft(path)
		if err != nil {
			t.Fatalf("%s: %v", path, err)
		}
		got, err := MarshalRows(rows)
		if err != nil {
			t.Fatalf("%s: %v", path, err)
		}
		want, err := os.ReadFile(path)
		if err != nil {
			t.Fatalf("%s: %v", path, err)
		}
		if !bytes.Equal(want, got) {
			t.Errorf("%s: writing the rows back changes the file", path)
		}
	}
}

// TestSceneFileKeepsEveryValue checks that the server serves every value a shipped scene file holds.
// Decoding into a fixed-length array drops extra numbers without an error, so a window's own fades
// could be lost between the file and the page.
func TestSceneFileKeepsEveryValue(t *testing.T) {
	t.Parallel()
	paths, err := filepath.Glob("../../data/scenes/*/" + sceneFileName)
	if err != nil || len(paths) == 0 {
		t.Fatalf("no scene files: %v", err)
	}
	for _, path := range paths {
		sc, _, err := ReadScene(path)
		if err != nil {
			t.Fatalf("%s: %v", path, err)
		}
		served, err := json.Marshal(sc)
		if err != nil {
			t.Fatalf("%s: %v", path, err)
		}
		file, err := os.ReadFile(path)
		if err != nil {
			t.Fatalf("%s: %v", path, err)
		}
		if diff := cmp.Diff(filled(t, file), filled(t, served)); diff != "" {
			t.Errorf("%s: served scene parts from the file (-file +served):\n%s", path, diff)
		}
	}
}

// filled decodes JSON and drops every empty member of an object, since the server leaves those out.
func filled(t *testing.T, data []byte) any {
	t.Helper()
	var v any
	if err := json.Unmarshal(data, &v); err != nil {
		t.Fatalf("decode: %v", err)
	}
	var walk func(any) any
	walk = func(v any) any {
		switch v := v.(type) {
		case map[string]any:
			out := map[string]any{}
			for k, x := range v {
				switch x := walk(x).(type) {
				case nil:
				case bool:
					if x {
						out[k] = x
					}
				case float64:
					if x != 0 {
						out[k] = x
					}
				case string:
					if x != "" {
						out[k] = x
					}
				case []any:
					if len(x) > 0 {
						out[k] = x
					}
				case map[string]any:
					if len(x) > 0 {
						out[k] = x
					}
				}
			}
			return out
		case []any:
			out := make([]any, len(v))
			for i, x := range v {
				out[i] = walk(x)
			}
			return out
		}
		return v
	}
	return walk(v)
}

// TestGradeJSON checks grades read from numbers and strings and write back the same way.
func TestGradeJSON(t *testing.T) {
	t.Parallel()
	tests := []struct {
		WantResult Grade
		In         string
	}{{ // Test 0: A numeric grade.
		In: `2`, WantResult: "2",
	}, { // Test 1: A letter grade.
		In: `"C"`, WantResult: "C",
	}, { // Test 2: The article grade.
		In: `"T"`, WantResult: "T",
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			var g Grade
			if err := g.UnmarshalJSON([]byte(test.In)); err != nil {
				t.Fatalf("unmarshal: %v", err)
			}
			if diff := cmp.Diff(test.WantResult, g); diff != "" {
				t.Errorf("grade mismatch (-want +got):\n%s", diff)
			}
			out, err := g.MarshalJSON()
			if err != nil {
				t.Fatalf("marshal: %v", err)
			}
			if diff := cmp.Diff(test.In, string(out)); diff != "" {
				t.Errorf("round trip mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

// TestSceneFixture checks the fixture file is testScene written the one way scene files are
// written. Set BATTLESIGHT_UPDATE_FIXTURES=1 to rewrite it.
func TestSceneFixture(t *testing.T) {
	t.Parallel()
	want, err := MarshalScene(testScene())
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	path := filepath.Join(testSceneDir, "test-battle", sceneFileName)
	if os.Getenv("BATTLESIGHT_UPDATE_FIXTURES") == "1" {
		if err := os.WriteFile(path, want, 0o644); err != nil {
			t.Fatalf("write fixture: %v", err)
		}
	}
	got, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read fixture: %v", err)
	}
	if diff := cmp.Diff(string(want), string(got)); diff != "" {
		t.Errorf("fixture mismatch (-want +got):\n%s", diff)
	}
}

// TestShiftScene checks a zero shift changes no byte and a real shift moves only later times.
func TestShiftScene(t *testing.T) {
	t.Parallel()

	// Test 0: A zero shift writes the file back unchanged byte for byte.
	dir := t.TempDir()
	src := filepath.Join(testSceneDir, "test-battle", sceneFileName)
	orig, err := os.ReadFile(src)
	if err != nil {
		t.Fatalf("read fixture: %v", err)
	}
	if err := os.MkdirAll(filepath.Join(dir, "test-battle"), 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	dst := filepath.Join(dir, "test-battle", sceneFileName)
	if err := os.WriteFile(dst, orig, 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}
	if err := ShiftSceneFile(dir, "test-battle", Shift{Chapter: "c1", Sentence: 1, Ms: 0}); err != nil {
		t.Fatalf("shift: %v", err)
	}
	back, err := os.ReadFile(dst)
	if err != nil {
		t.Fatalf("read back: %v", err)
	}
	if !bytes.Equal(orig, back) {
		t.Errorf("zero shift changed the file")
	}

	// Test 1: A shift from sentence 1 moves later times, keeps earlier ones, and leaves the
	// input alone.
	in := testScene()
	in.Chapters[0].Shade = &Shade{From: 9000, To: 12000}
	out, err := ShiftScene(in, Shift{Chapter: "c1", Sentence: 1, Ms: 500})
	if err != nil {
		t.Fatalf("shift: %v", err)
	}
	ch, was := out.Chapters[0], in.Chapters[0]
	got := []int{ch.EndMs, ch.Sentences[0].At, ch.Sentences[1].At, ch.Pieces[1].Keys[1].T,
		ch.Pieces[1].Keys[2].T, ch.Pieces[1].States[0].From, ch.Marks[0].T, ch.Marks[0].Labels[0][1],
		ch.Effects[0].From, ch.Effects[1].T, *ch.Camera.Beats[0].T, ch.Camera.Tilt[0].Out[0],
		ch.Pieces[0].Named[0][0], was.Sentences[1].At, ch.Shade.From, ch.Shade.To, was.Shade.To}
	want := []int{20500, 1000, 10500, 9000, 11500, 10500, 12500, 16500, 2000, 12500, 0, 15500, 10500, 10000,
		9000, 12500, 12000}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("times mismatch (-want +got):\n%s", diff)
	}

	// Test 2: An unknown chapter and a sentence past the end fail.
	for _, sh := range []Shift{{Chapter: "c9"}, {Chapter: "c1", Sentence: 5}} {
		if _, err := ShiftScene(in, sh); !errors.Is(err, ErrScene) {
			t.Errorf("shift %+v: want ErrScene, got %v", sh, err)
		}
	}
}

// TestParseShift checks the shift flag's forms.
func TestParseShift(t *testing.T) {
	t.Parallel()
	tests := []struct {
		WantResult Shift
		Want       error
		In         string
	}{{ // Test 0: A later shift.
		In: "picketts-charge:3=+600", WantResult: Shift{Chapter: "picketts-charge", Sentence: 3, Ms: 600},
	}, { // Test 1: An earlier shift.
		In: "c1:0=-250", WantResult: Shift{Chapter: "c1", Sentence: 0, Ms: -250},
	}, { // Test 2: No sign.
		In: "c1:0=250", Want: ErrScene,
	}, { // Test 3: No equals sign.
		In: "c1:0", Want: ErrScene,
	}, { // Test 4: No sentence.
		In: "c1=+250", Want: ErrScene,
	}, { // Test 5: A bad sentence index.
		In: "c1:x=+250", Want: ErrScene,
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			got, err := ParseShift(test.In)
			if !errors.Is(err, test.Want) {
				t.Fatalf("error: want %v, got %v", test.Want, err)
			}
			if diff := cmp.Diff(test.WantResult, got); diff != "" {
				t.Errorf("shift mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

// TestScenesLoad checks the registry loads the fixture folder and refuses bad folders.
func TestScenesLoad(t *testing.T) {
	t.Parallel()

	// Test 0: A missing folder loads nothing without an error.
	s := NewScenes()
	if n, err := s.Load(filepath.Join(t.TempDir(), "none")); n != 0 || err != nil {
		t.Errorf("missing folder: want 0 and nil, got %d and %v", n, err)
	}

	// Test 1: The fixture folder loads its one scene.
	n, err := s.Load(testSceneDir)
	if err != nil || n != 1 {
		t.Fatalf("fixture: want 1 and nil, got %d and %v", n, err)
	}
	if _, ok := s.Get("test-battle"); !ok {
		t.Errorf("fixture scene not found")
	}
	if diff := cmp.Diff([]string{"test-battle"}, s.IDs()); diff != "" {
		t.Errorf("ids mismatch (-want +got):\n%s", diff)
	}

	// Test 2: A folder whose scene names another battle, and a scene with an unknown field, fail.
	for name, body := range map[string]string{
		"wrong-folder": `{"battleId": "other"}`,
		"unknown":      `{"battleId": "unknown", "chaptres": []}`,
	} {
		dir := t.TempDir()
		if err := os.MkdirAll(filepath.Join(dir, name), 0o755); err != nil {
			t.Fatalf("mkdir: %v", err)
		}
		if err := os.WriteFile(filepath.Join(dir, name, sceneFileName), []byte(body), 0o644); err != nil {
			t.Fatalf("write: %v", err)
		}
		if _, err := NewScenes().Load(dir); !errors.Is(err, ErrScene) {
			t.Errorf("%s: want ErrScene, got %v", name, err)
		}
	}
}

// TestSceneRoute checks the scene route serves a loaded scene and 404s a battle without one.
func TestSceneRoute(t *testing.T) {
	t.Parallel()
	scenes := NewScenes()
	if _, err := scenes.Load(testSceneDir); err != nil {
		t.Fatalf("load: %v", err)
	}
	mux := http.NewServeMux()
	NewHandler(openCacheStore(t), nil, nil).WithScenes(scenes).RegisterRoutes(mux)
	for target, want := range map[string]int{
		"/api/battles/test-battle/scene": http.StatusOK,
		"/api/battles/b0/scene":          http.StatusNotFound,
	} {
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, target, nil))
		if rec.Code != want {
			t.Errorf("%s: want %d, got %d", target, want, rec.Code)
		}
	}
}

// TestCheckScenes runs every rule over the fixture folder and over the shipped scenes.
func TestCheckScenes(t *testing.T) {
	t.Parallel()
	for _, dir := range []string{testSceneDir, testKitDir, "../../data/scenes"} {
		reports, err := CheckScenes(dir, filepath.Join(dir, "..", "nowhere"), nil)
		if err != nil {
			t.Fatalf("%s: %v", dir, err)
		}
		if len(reports) == 0 {
			t.Errorf("%s: no scenes checked", dir)
		}
		for _, r := range reports {
			for _, p := range r.Problems {
				t.Errorf("%s %s: %s", dir, r.BattleID, p)
			}
		}
	}
}

// TestRowChapterTags checks every shipped row's chapter tag names a chapter of its own scene, or 0.
func TestRowChapterTags(t *testing.T) {
	t.Parallel()
	const dir = "../../data/scenes"
	folders, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("read: %v", err)
	}
	for _, f := range folders {
		if !f.IsDir() {
			continue
		}
		var sc Scene
		var rows []SourceRow
		for name, to := range map[string]any{sceneFileName: &sc, "rows.json": &rows} {
			data, err := os.ReadFile(filepath.Join(dir, f.Name(), name))
			if err != nil {
				t.Fatalf("read: %v", err)
			}
			if err := json.Unmarshal(data, to); err != nil {
				t.Fatalf("%s/%s: %v", f.Name(), name, err)
			}
		}
		for _, r := range rows {
			if r.Chapter < 0 || r.Chapter > len(sc.Chapters) {
				t.Errorf("%s: row %s is tagged chapter %d of %d", f.Name(), r.ID, r.Chapter, len(sc.Chapters))
			}
		}
	}
}

// TestKeyAt checks keys ease as the studies' pages do: quadratic in and out, with facing blended
// straight across rather than the short way round.
func TestKeyAt(t *testing.T) {
	t.Parallel()
	p := Piece{Keys: []Key{
		{T: 0, Lat: 39.81, Lon: -77.24, Face: 350, Len: 100, Depth: 40},
		{T: 1000, Lat: 39.82, Lon: -77.24, Face: 10, Len: 200, Depth: 40},
	}}
	tests := []struct {
		T        int
		WantLat  float64
		WantFace float64
		WantLen  float64
	}{
		{T: -5, WantLat: 39.81, WantFace: 350, WantLen: 100},         // Test 0: Before the first key.
		{T: 250, WantLat: 39.81125, WantFace: 307.5, WantLen: 112.5}, // Test 1: A quarter in, eased to an eighth.
		{T: 500, WantLat: 39.815, WantFace: 180, WantLen: 150},       // Test 2: Halfway, facing straight across.
		{T: 750, WantLat: 39.81875, WantFace: 52.5, WantLen: 187.5},  // Test 3: Three quarters in.
		{T: 2000, WantLat: 39.82, WantFace: 10, WantLen: 200},        // Test 4: After the last key.
	}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			got := keyAt(p, test.T)
			if math.Abs(got.Lat-test.WantLat) > 1e-9 || math.Abs(got.Face-test.WantFace) > 1e-9 ||
				math.Abs(got.Len-test.WantLen) > 1e-9 {
				t.Errorf("keyAt(%d) = lat %v face %v len %v, want lat %v face %v len %v",
					test.T, got.Lat, got.Face, got.Len, test.WantLat, test.WantFace, test.WantLen)
			}
		})
	}
}

// TestKeyAtEases checks the march and linear eases and a turn about a pivot against the studies'
// own motion.
func TestKeyAtEases(t *testing.T) {
	t.Parallel()
	pv := LatLon{39.81, -77.24}
	k := metersPerDegLon * math.Cos(pv[0]*math.Pi/180)
	tests := []struct {
		Ease    string
		Pivot   *LatLon
		From    Key
		To      Key
		T       int
		WantLat float64
		WantLon float64
	}{{ // Test 0: March creeps at 40 percent of its pace at the first step.
		Ease: "march", From: Key{T: 0, Lat: 39.81, Lon: -77.24}, To: Key{T: 10000, Lat: 39.82, Lon: -77.24},
		T: 100, WantLat: 39.81 + 0.01*0.01*(0.4+0.6*0.125), WantLon: -77.24,
	}, { // Test 1: March holds full pace after 800 ms.
		Ease: "march", From: Key{T: 0, Lat: 39.81, Lon: -77.24}, To: Key{T: 10000, Lat: 39.82, Lon: -77.24},
		T: 5000, WantLat: 39.815, WantLon: -77.24,
	}, { // Test 2: Linear holds one pace.
		Ease: "linear", From: Key{T: 0, Lat: 39.81, Lon: -77.24}, To: Key{T: 1000, Lat: 39.82, Lon: -77.24},
		T: 250, WantLat: 39.8125, WantLon: -77.24,
	}, { // Test 3: A pivot turn halfway through a quarter turn sits on the circle at 45 degrees.
		Ease: "inout", Pivot: &pv,
		From: Key{T: 0, Lat: pv[0] - 110/metersPerDegLat, Lon: pv[1], Face: 180},
		To:   Key{T: 1000, Lat: pv[0], Lon: pv[1] - 110/k, Face: 90},
		T:    500, WantLat: pv[0] - 110*math.Sqrt2/2/metersPerDegLat, WantLon: pv[1] - 110*math.Sqrt2/2/k,
	}, { // Test 4: A pivot turn lands on its key.
		Ease: "inout", Pivot: &pv,
		From: Key{T: 0, Lat: pv[0] - 110/metersPerDegLat, Lon: pv[1], Face: 180},
		To:   Key{T: 1000, Lat: pv[0], Lon: pv[1] - 110/k, Face: 90},
		T:    999, WantLat: pv[0], WantLon: pv[1] - 110/k,
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			to := test.To
			to.Ease, to.Pivot = test.Ease, test.Pivot
			got := keyAt(Piece{Keys: []Key{test.From, to}}, test.T)
			if dy, dx := (got.Lat-test.WantLat)*metersPerDegLat, (got.Lon-test.WantLon)*k; math.Hypot(dx, dy) > 0.05 {
				t.Errorf("keyAt(%d) = %v, %v, want %v, %v (off by %.3f m)", test.T, got.Lat, got.Lon,
					test.WantLat, test.WantLon, math.Hypot(dx, dy))
			}
		})
	}
}

// kitDrill reads the 1914 kit's drill scene and its rows from the kit folder.
func kitDrill(t *testing.T) SceneCheck {
	t.Helper()
	dir := filepath.Join(testKitDir, "kit-drill")
	sc, ok, err := ReadScene(filepath.Join(dir, sceneFileName))
	if err != nil || !ok {
		t.Fatalf("read drill: %v %v", ok, err)
	}
	rows, err := ReadSourceRows(filepath.Join(dir, rowsFileName))
	if err != nil {
		t.Fatalf("read drill rows: %v", err)
	}
	return SceneCheck{Scene: sc, Rows: rows}
}

// kitPiece returns the drill piece with the id, or fails the test.
func kitPiece(t *testing.T, in *SceneCheck, id string) *Piece {
	t.Helper()
	ch := &in.Scene.Chapters[0]
	for i := range ch.Pieces {
		if ch.Pieces[i].ID == id {
			return &ch.Pieces[i]
		}
	}
	t.Fatalf("no drill piece %q", id)
	return nil
}

// kitEffect returns the drill's first effect of the kind, or fails the test.
func kitEffect(t *testing.T, in *SceneCheck, kind string) *Effect {
	t.Helper()
	ch := &in.Scene.Chapters[0]
	for i := range ch.Effects {
		if ch.Effects[i].Kind == kind {
			return &ch.Effects[i]
		}
	}
	t.Fatalf("no drill effect %q", kind)
	return nil
}

// groundFire returns the kit drill's fire that falls on open ground, or fails the test.
func groundFire(t *testing.T, in *SceneCheck) *Effect {
	t.Helper()
	ch := &in.Scene.Chapters[0]
	for i := range ch.Effects {
		if ch.Effects[i].Kind == "fire" && ch.Effects[i].Land != nil {
			return &ch.Effects[i]
		}
	}
	t.Fatalf("no drill fire on open ground")
	return nil
}

// riseSurf gives the kit drill's surf a rise halfway through its window, or past its end when late
// is 1, to its route moved 50 m inland, and floods back to the route, and returns it.
func riseSurf(t *testing.T, in *SceneCheck, late int) *Effect {
	t.Helper()
	e := kitEffect(t, in, "surf")
	up := make([]LatLon, len(e.Route))
	for i, p := range e.Route {
		up[i] = LatLon{p[0] - 0.00045, p[1]}
	}
	e.Rise = []SurfRise{{T: e.From + e.Ms/2 + late*e.Ms, Route: up}}
	e.Flood = append([]LatLon(nil), e.Route...)
	return e
}

// kitFixture returns the kit drill's fixture with the given id.
func kitFixture(t *testing.T, in *SceneCheck, id string) *Fixture {
	t.Helper()
	ch := &in.Scene.Chapters[0]
	for i := range ch.Fixtures {
		if ch.Fixtures[i].ID == id {
			return &ch.Fixtures[i]
		}
	}
	t.Fatalf("no drill fixture %q", id)
	return nil
}

// TestValidateKit checks the 1914 kit's drill passes and that each new kind's and effect's rule
// fails by name.
func TestValidateKit(t *testing.T) { //nolint:funlen // Test function.
	t.Parallel()
	tests := []struct {
		WantRules []string
		Change    func(t *testing.T, in *SceneCheck)
	}{{ // Test 0: The drill passes.
		Change: func(*testing.T, *SceneCheck) {},
	}, { // Test 1: S12 a kind outside the vocabulary.
		WantRules: []string{"S12"}, Change: func(t *testing.T, in *SceneCheck) { kitPiece(t, in, "us-tank").Kind = "tank" },
	}, { // Test 2: S12 armor drawn with a landing craft's picture.
		WantRules: []string{"S12"}, Change: func(t *testing.T, in *SceneCheck) { kitPiece(t, in, "us-tank").Art = "lcvp" },
	}, { // Test 3: S12 a landing craft with no picture.
		WantRules: []string{"S12"}, Change: func(t *testing.T, in *SceneCheck) { kitPiece(t, in, "us-lct").Art = "" },
	}, { // Test 4: S12 a company given a picture.
		WantRules: []string{"S12"}, Change: func(t *testing.T, in *SceneCheck) { kitPiece(t, in, "us-coy").Art = "sherman" },
	}, { // Test 5: S12 a strongpoint given a picture that is not a work's.
		WantRules: []string{"S12"}, Change: func(t *testing.T, in *SceneCheck) { kitPiece(t, in, "de-sp").Art = "sherman" },
	}, { // Test 6: S12 an obstacle belt given a picture that is not an obstacle.
		WantRules: []string{"S12"}, Change: func(t *testing.T, in *SceneCheck) { kitPiece(t, in, "de-hedgehog").Art = "sherman" },
	}, { // Test 7: S12 a warship drawn as a tank.
		WantRules: []string{"S12"}, Change: func(t *testing.T, in *SceneCheck) { kitPiece(t, in, "us-dd").Art = "sherman" },
	}, { // Test 8: S12 a side color that is not #rrggbb.
		WantRules: []string{"S12"}, Change: func(_ *testing.T, in *SceneCheck) {
			s := in.Scene.Sides["us"]
			s.Color = "blue"
			in.Scene.Sides["us"] = s
		},
	}, { // Test 9: S13 naval gunfire from a piece that is not a warship.
		WantRules: []string{"S13"}, Change: func(t *testing.T, in *SceneCheck) { kitEffect(t, in, "naval").Piece = "us-lct" },
	}, { // Test 10: S13 naval gunfire that falls on no point.
		WantRules: []string{"S13"}, Change: func(t *testing.T, in *SceneCheck) { kitEffect(t, in, "naval").At = nil },
	}, { // Test 11: S13 naval gunfire that repeats with no interval.
		WantRules: []string{"S13"}, Change: func(t *testing.T, in *SceneCheck) { kitEffect(t, in, "naval").Every = 0 },
	}, { // Test 12: S13 a sortie with one route point.
		WantRules: []string{"S13"}, Change: func(t *testing.T, in *SceneCheck) {
			e := kitEffect(t, in, "sortie")
			e.Route = e.Route[:1]
		},
	}, { // Test 13: S13 a sortie drawn with a landing craft.
		WantRules: []string{"S13"}, Change: func(t *testing.T, in *SceneCheck) { kitEffect(t, in, "sortie").Art = "lcvp" },
	}, { // Test 14: S13 a sortie of six aircraft.
		WantRules: []string{"S13"}, Change: func(t *testing.T, in *SceneCheck) { kitEffect(t, in, "sortie").Count = 6 },
	}, { // Test 15: S13 a sortie for a side the scene does not have.
		WantRules: []string{"S13"}, Change: func(t *testing.T, in *SceneCheck) { kitEffect(t, in, "sortie").Side = "uk" },
	}, { // Test 16: S13 a sortie that lasts no time.
		WantRules: []string{"S13"}, Change: func(t *testing.T, in *SceneCheck) { kitEffect(t, in, "sortie").Ms = 0 },
	}, { // Test 17: S13 an effect kind misspelled.
		WantRules: []string{"S13"}, Change: func(t *testing.T, in *SceneCheck) { kitEffect(t, in, "naval").Kind = "navel" },
	}, { // Test 18: S3 a sortie with no row and no ruling.
		WantRules: []string{"S3"}, Change: func(t *testing.T, in *SceneCheck) { kitEffect(t, in, "sortie").Ruling = "" },
	}, { // Test 19: S3 naval gunfire citing a row that does not resolve.
		WantRules: []string{"S3"}, Change: func(t *testing.T, in *SceneCheck) { kitEffect(t, in, "naval").Row = "r-none" },
	}, { // Test 20: S2 a sortie route point with two digits swapped.
		WantRules: []string{"S2"}, Change: func(t *testing.T, in *SceneCheck) {
			e := kitEffect(t, in, "sortie")
			e.Route[0][0] = 43.9374
		},
	}, { // Test 21: S2 naval gunfire falling 20 km away.
		WantRules: []string{"S2"}, Change: func(t *testing.T, in *SceneCheck) { kitEffect(t, in, "naval").At[0] += 0.18 },
	}, { // Test 22: S1 a sortie that flies past the chapter's end.
		WantRules: []string{"S1"}, Change: func(t *testing.T, in *SceneCheck) { kitEffect(t, in, "sortie").Ms = 30000 },
	}, { // Test 23: S1 naval gunfire whose last shot falls past the chapter's end.
		WantRules: []string{"S1"}, Change: func(t *testing.T, in *SceneCheck) { kitEffect(t, in, "naval").Count = 12 },
	}, { // Test 24: S12 a margin on a piece that is not a company.
		WantRules: []string{"S12"}, Change: func(t *testing.T, in *SceneCheck) { kitPiece(t, in, "us-tank").Margin = 300 },
	}, { // Test 25: S12 a negative margin.
		WantRules: []string{"S12"}, Change: func(t *testing.T, in *SceneCheck) { kitPiece(t, in, "us-coy").Margin = -50 },
	}, { // Test 26: A company placed by sector with its margin passes.
		Change: func(t *testing.T, in *SceneCheck) { kitPiece(t, in, "us-coy").Margin = 400 },
	}, { // Test 27: An enemy obstacle belt under a company is no overlap fault.
		Change: func(t *testing.T, in *SceneCheck) {
			coy, belt := kitPiece(t, in, "us-coy"), kitPiece(t, in, "de-hedgehog")
			last := coy.Keys[len(coy.Keys)-1]
			belt.Keys[0].Lat, belt.Keys[0].Lon = last.Lat, last.Lon
		},
	}, { // Test 28: S5 the same place under an enemy strongpoint is, and S14 the tank aims off.
		WantRules: []string{"S5", "S14"}, Change: func(t *testing.T, in *SceneCheck) {
			coy, work := kitPiece(t, in, "us-coy"), kitPiece(t, in, "de-sp")
			last := coy.Keys[len(coy.Keys)-1]
			work.Keys[0].Lat, work.Keys[0].Lon = last.Lat, last.Lon
		},
	}, { // Test 29: S13 smoke along one point.
		WantRules: []string{"S13"}, Change: func(t *testing.T, in *SceneCheck) {
			e := kitEffect(t, in, "smoke")
			e.Route = e.Route[:1]
		},
	}, { // Test 30: S13 smoke that hangs no time.
		WantRules: []string{"S13"}, Change: func(t *testing.T, in *SceneCheck) { kitEffect(t, in, "smoke").Ms = 0 },
	}, { // Test 31: S3 smoke with no row and no ruling.
		WantRules: []string{"S3"}, Change: func(t *testing.T, in *SceneCheck) { kitEffect(t, in, "smoke").Ruling = "" },
	}, { // Test 32: S1 smoke that hangs past the chapter's end.
		WantRules: []string{"S1"}, Change: func(t *testing.T, in *SceneCheck) { kitEffect(t, in, "smoke").Ms = 30000 },
	}, { // Test 33: S2 smoke 20 km away.
		WantRules: []string{"S2"}, Change: func(t *testing.T, in *SceneCheck) { kitEffect(t, in, "smoke").Route[0][0] += 0.18 },
	}, { // Test 34: S13 fire with a weapon outside the vocabulary.
		WantRules: []string{"S13"}, Change: func(t *testing.T, in *SceneCheck) { kitEffect(t, in, "fire").Weapon = "rifle" },
	}, { // Test 35: S13 fire that falls on no piece.
		WantRules: []string{"S13"}, Change: func(t *testing.T, in *SceneCheck) { kitEffect(t, in, "fire").Target = "us-none" },
	}, { // Test 36: S13 machine-gun fire from no piece and no point.
		WantRules: []string{"S13"}, Change: func(t *testing.T, in *SceneCheck) { kitEffect(t, in, "fire").Piece = "" },
	}, { // Test 37: S13 machine-gun fire from a piece and a point both.
		WantRules: []string{"S13"}, Change: func(t *testing.T, in *SceneCheck) {
			kitEffect(t, in, "fire").At = &LatLon{49.37, -0.88}
		},
	}, { // Test 38: S13 machine-gun fire from a piece that does not exist.
		WantRules: []string{"S13"}, Change: func(t *testing.T, in *SceneCheck) { kitEffect(t, in, "fire").Piece = "de-none" },
	}, { // Test 39: S13 indirect fire drawn from a piece.
		WantRules: []string{"S13"}, Change: func(t *testing.T, in *SceneCheck) { kitEffect(t, in, "fire").Weapon = "indirect" },
	}, { // Test 40: S13 fire with no interval.
		WantRules: []string{"S13"}, Change: func(t *testing.T, in *SceneCheck) { kitEffect(t, in, "fire").Every = 0 },
	}, { // Test 41: S3 fire with no row and no ruling.
		WantRules: []string{"S3"}, Change: func(t *testing.T, in *SceneCheck) { kitEffect(t, in, "fire").Ruling = "" },
	}, { // Test 42: S1 fire that lasts past the chapter's end.
		WantRules: []string{"S1"}, Change: func(t *testing.T, in *SceneCheck) { kitEffect(t, in, "fire").Ms = 30000 },
	}, { // Test 43: S12 losses on a state that is not a waver.
		WantRules: []string{"S12"}, Change: func(t *testing.T, in *SceneCheck) {
			kitPiece(t, in, "us-coy").States[0].Losses = 0.3
		},
	}, { // Test 44: S12 losses on a piece that is not a company.
		WantRules: []string{"S12"}, Change: func(t *testing.T, in *SceneCheck) {
			p := kitPiece(t, in, "us-tank")
			p.States = append(p.States, PieceState{Kind: "waver", From: 1000, To: 2000, Losses: 0.3})
		},
	}, { // Test 45: S12 losses over the whole body.
		WantRules: []string{"S12"}, Change: func(t *testing.T, in *SceneCheck) {
			p := kitPiece(t, in, "us-sec")
			p.States[len(p.States)-1].Losses = 1.2
		},
	}, { // Test 46: S12 losses falling past the end of the front.
		WantRules: []string{"S12"}, Change: func(t *testing.T, in *SceneCheck) {
			p := kitPiece(t, in, "us-sec")
			p.States[len(p.States)-1].LossAt = 0.7
		},
	}, { // Test 47: S12 a landing craft that runs in broadside to its track.
		WantRules: []string{"S12"}, Change: func(t *testing.T, in *SceneCheck) {
			p := kitPiece(t, in, "us-lcvp")
			p.Keys[0].Face += 90
			p.Keys[1].Face += 90
		},
	}, { // Test 48: A landing craft a few degrees off its track passes.
		Change: func(t *testing.T, in *SceneCheck) {
			p := kitPiece(t, in, "us-lct")
			p.Keys[0].Face += 8
			p.Keys[1].Face -= 6
		},
	}, { // Test 49: A warship's heading is its own, whatever its track.
		Change: func(t *testing.T, in *SceneCheck) {
			p := kitPiece(t, in, "us-dd")
			p.Keys[0].Face += 90
			p.Keys[1].Face += 90
		},
	}, { // Test 50: S13 surf along one point.
		WantRules: []string{"S13"}, Change: func(t *testing.T, in *SceneCheck) {
			e := kitEffect(t, in, "surf")
			e.Route = e.Route[:1]
		},
	}, { // Test 51: S3 surf with no row and no ruling.
		WantRules: []string{"S3"}, Change: func(t *testing.T, in *SceneCheck) { kitEffect(t, in, "surf").Ruling = "" },
	}, { // Test 52: S1 surf that breaks past the chapter's end.
		WantRules: []string{"S1"}, Change: func(t *testing.T, in *SceneCheck) { kitEffect(t, in, "surf").Ms = 30000 },
	}, { // Test 53: S14 two craft that swap landings, each still facing its track, cross.
		WantRules: []string{"S14"}, Change: func(t *testing.T, in *SceneCheck) {
			a, b := kitPiece(t, in, "us-lcvp"), kitPiece(t, in, "us-lct")
			a.Keys[1].Lat, b.Keys[1].Lat = b.Keys[1].Lat, a.Keys[1].Lat
			a.Keys[1].Lon, b.Keys[1].Lon = b.Keys[1].Lon, a.Keys[1].Lon
			faceTrack(a)
			faceTrack(b)
		},
	}, { // Test 54: S14 a craft run in 15 m beside another, in a lane of its own, is too close.
		WantRules: []string{"S14"}, Change: func(t *testing.T, in *SceneCheck) {
			a, b := kitPiece(t, in, "us-lcvp"), kitPiece(t, in, "us-lct")
			for i := range b.Keys {
				b.Keys[i].Lat, b.Keys[i].Lon = a.Keys[i].Lat+15/metersPerDegLat, a.Keys[i].Lon
				b.Keys[i].Face = a.Keys[i].Face
			}
		},
	}, { // Test 55: S14 a tank that fires without turning to its target.
		WantRules: []string{"S14"}, Change: func(t *testing.T, in *SceneCheck) {
			p := kitPiece(t, in, "us-tank")
			p.Keys = p.Keys[:len(p.Keys)-1]
		},
	}, { // Test 56: A tank 15 degrees off its target passes.
		Change: func(t *testing.T, in *SceneCheck) {
			p := kitPiece(t, in, "us-tank")
			p.Keys[len(p.Keys)-1].Face += 15
		},
	}, { // Test 57: S12 a tank that drives in broadside to its track.
		WantRules: []string{"S12"}, Change: func(t *testing.T, in *SceneCheck) {
			p := kitPiece(t, in, "us-tank")
			p.Keys[0].Face += 90
			p.Keys[1].Face += 90
		},
	}, { // Test 58: S12 a fire trench of one point.
		WantRules: []string{"S12"}, Change: func(t *testing.T, in *SceneCheck) { kitFixture(t, in, "de-trench").Line = []LatLon{{49.3684, -0.888}} },
	}, { // Test 59: S12 wire that names no side of the scene.
		WantRules: []string{"S12"}, Change: func(t *testing.T, in *SceneCheck) { kitFixture(t, in, "de-wire").Side = "fr" },
	}, { // Test 60: S12 an antitank wall with no side.
		WantRules: []string{"S12"}, Change: func(t *testing.T, in *SceneCheck) { kitFixture(t, in, "de-wall").Side = "" },
	}, { // Test 61: A machine-gun pit drawn as a casemate passes.
		Change: func(t *testing.T, in *SceneCheck) { kitPiece(t, in, "de-pit").Art = "casemate" },
	}, { // Test 62: A tide that rises inside its window over a flood line passes.
		Change: func(t *testing.T, in *SceneCheck) { riseSurf(t, in, 0) },
	}, { // Test 63: S13 a risen edge with fewer points than the route.
		WantRules: []string{"S13"}, Change: func(t *testing.T, in *SceneCheck) {
			e := riseSurf(t, in, 0)
			e.Rise[0].Route = e.Rise[0].Route[:1]
		},
	}, { // Test 64: S13 a risen edge after the surf has stopped breaking.
		WantRules: []string{"S13"}, Change: func(t *testing.T, in *SceneCheck) { riseSurf(t, in, 1) },
	}, { // Test 65: S13 a flood line with no rise.
		WantRules: []string{"S13"}, Change: func(t *testing.T, in *SceneCheck) { riseSurf(t, in, 0).Rise = nil },
	}, { // Test 66: S13 smoke that rises like a tide.
		WantRules: []string{"S13"}, Change: func(t *testing.T, in *SceneCheck) {
			e := kitEffect(t, in, "smoke")
			e.Rise = []SurfRise{{T: e.From + 1, Route: e.Route}}
		},
	}, { // Test 67: S13 fire that falls on a piece and on open ground both.
		WantRules: []string{"S13"}, Change: func(t *testing.T, in *SceneCheck) { groundFire(t, in).Target = "us-coy" },
	}, { // Test 68: S13 fire on open ground with no spread.
		WantRules: []string{"S13"}, Change: func(t *testing.T, in *SceneCheck) { groundFire(t, in).Spread = 0 },
	}, { // Test 69: S13 fire on open ground spread past the slope it stands for.
		WantRules: []string{"S13"}, Change: func(t *testing.T, in *SceneCheck) { groundFire(t, in).Spread = 401 },
	}, { // Test 70: S13 fire spread with no open ground to fall on.
		WantRules: []string{"S13"}, Change: func(t *testing.T, in *SceneCheck) {
			e := kitEffect(t, in, "fire")
			e.Spread = 50
		},
	}, { // Test 71: S13 smoke that falls on open ground.
		WantRules: []string{"S13"}, Change: func(t *testing.T, in *SceneCheck) {
			kitEffect(t, in, "smoke").Land = &LatLon{49.3745, -0.8895}
		},
	}, { // Test 72: S2 fire on open ground 20 km away.
		WantRules: []string{"S2"}, Change: func(t *testing.T, in *SceneCheck) {
			groundFire(t, in).Land = &LatLon{49.55, -0.889}
		},
	}, { // Test 73: S13 fire with no target and no open ground.
		WantRules: []string{"S13"}, Change: func(t *testing.T, in *SceneCheck) { groundFire(t, in).Land = nil },
	}, { // Test 74: S3 fire on open ground with no row and no ruling.
		WantRules: []string{"S3"}, Change: func(t *testing.T, in *SceneCheck) { groundFire(t, in).Ruling = "" },
	}, { // Test 75: S13 machine-gun fire on open ground.
		WantRules: []string{"S13"}, Change: func(t *testing.T, in *SceneCheck) { groundFire(t, in).Weapon = "mg" },
	}, { // Test 76: A landing craft that burns passes.
		Change: func(t *testing.T, in *SceneCheck) {
			p := kitPiece(t, in, "us-lct")
			p.States = append(p.States, PieceState{Kind: "burning", From: 1000, To: 2000})
		},
	}, { // Test 77: S12 a company that burns.
		WantRules: []string{"S12"}, Change: func(t *testing.T, in *SceneCheck) {
			p := kitPiece(t, in, "us-coy")
			p.States = append(p.States, PieceState{Kind: "burning", From: 1000, To: 2000})
		},
	}, { // Test 78: A fight that fires from part of its front passes.
		Change: func(t *testing.T, in *SceneCheck) {
			p := kitPiece(t, in, "us-coy")
			p.States[0].Firing = []float64{0, 0.5}
		},
	}, { // Test 79: S12 a firing part past the end of the front.
		WantRules: []string{"S12"}, Change: func(t *testing.T, in *SceneCheck) {
			kitPiece(t, in, "us-coy").States[0].Firing = []float64{0, 0.7}
		},
	}, { // Test 80: S12 a firing part on a state that is not a fight.
		WantRules: []string{"S12"}, Change: func(t *testing.T, in *SceneCheck) {
			p := kitPiece(t, in, "us-sec")
			p.States[len(p.States)-1].Firing = []float64{0, 0.5}
		},
	}, { // Test 81: S12 a tank named as a part of a strongpoint.
		WantRules: []string{"S12"}, Change: func(t *testing.T, in *SceneCheck) { kitPiece(t, in, "us-tank").Post = "west" },
	}, { // Test 82: A work named as a part of a strongpoint passes.
		Change: func(t *testing.T, in *SceneCheck) { kitPiece(t, in, "de-sp").Post = "west" },
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in := kitDrill(t)
			test.Change(t, &in)
			var got []string
			for _, p := range ValidateScene(in) {
				if !slices.Contains(got, p.Rule) {
					got = append(got, p.Rule)
				}
			}
			if diff := cmp.Diff(test.WantRules, got, cmpopts.EquateEmpty()); diff != "" {
				t.Errorf("rules mismatch (-want +got):\n%s\nproblems: %v", diff, ValidateScene(in))
			}
		})
	}
}

// faceTrack turns each of a piece's keys to the track of the leg it ends, and its first key to
// the first leg's.
func faceTrack(p *Piece) {
	for i := 1; i < len(p.Keys); i++ {
		a, b := p.Keys[i-1], p.Keys[i]
		f := bearingDeg(LatLon{a.Lat, a.Lon}, LatLon{b.Lat, b.Lon})
		p.Keys[i].Face = f
		if i == 1 {
			p.Keys[0].Face = f
		}
	}
}

// TestLegsCross checks two legs cross only at a point inside both.
func TestLegsCross(t *testing.T) {
	t.Parallel()
	tests := []struct {
		P, Q, R, S [2]float64
		Want       bool
	}{{ // Test 0: Two legs in an X cross.
		P: [2]float64{0, 0}, Q: [2]float64{10, 10}, R: [2]float64{0, 10}, S: [2]float64{10, 0}, Want: true,
	}, { // Test 1: Two parallel legs do not.
		P: [2]float64{0, 0}, Q: [2]float64{10, 0}, R: [2]float64{0, 5}, S: [2]float64{10, 5},
	}, { // Test 2: A leg that would cross another only past its end does not.
		P: [2]float64{0, 0}, Q: [2]float64{4, 4}, R: [2]float64{0, 10}, S: [2]float64{10, 0},
	}, { // Test 3: A leg that ends on another touches it without crossing.
		P: [2]float64{0, 0}, Q: [2]float64{5, 5}, R: [2]float64{0, 10}, S: [2]float64{10, 0},
	}, { // Test 4: Two legs along one line do not cross.
		P: [2]float64{0, 0}, Q: [2]float64{10, 0}, R: [2]float64{5, 0}, S: [2]float64{15, 0},
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			if got := legsCross(test.P, test.Q, test.R, test.S); got != test.Want {
				t.Errorf("legsCross = %v, want %v", got, test.Want)
			}
		})
	}
}

// TestKitDrillCoversKit checks the drill holds every kit kind on both sides, every picture, and
// both new effects, so a kind added to the kit without a drill piece is caught.
func TestKitDrillCoversKit(t *testing.T) {
	t.Parallel()
	in := kitDrill(t)
	ch := in.Scene.Chapters[0]
	seen, arts := map[string]bool{}, map[string]bool{}
	for _, p := range ch.Pieces {
		seen[p.Kind+"/"+p.Side] = true
		arts[p.Art] = true
	}
	for _, e := range ch.Effects {
		seen[e.Kind] = true
		arts[e.Art] = true
	}
	var missing []string
	for kind, set := range sceneKitArt {
		for _, side := range []string{"us", "de"} {
			if !seen[kind+"/"+side] {
				missing = append(missing, kind+"/"+side)
			}
		}
		for _, a := range set {
			if !arts[a] {
				missing = append(missing, a)
			}
		}
	}
	for _, need := range append([]string{"company/us", "company/de", "strongpoint/us", "strongpoint/de",
		"obstacles/us", "obstacles/de", "naval", "sortie", "smoke", "fire", "surf"}, sceneSortieArt...) {
		if !seen[need] && !arts[need] {
			missing = append(missing, need)
		}
	}
	slices.Sort(missing)
	if len(missing) > 0 {
		t.Errorf("the drill lacks %v", missing)
	}
}

// TestContinentScale checks that a continent lets a far name in and keeps a field's speed limit, and
// that the same name past a region's reach fails.
func TestContinentScale(t *testing.T) {
	t.Parallel()
	catalog, carthage := LatLon{41.3064, 16.1325}, LatLon{36.8548, 10.331}
	tests := []struct {
		Want    []string
		Scale   string
		At      LatLon
		SpeedKm float64
	}{{ // Test 0: A city 700 km off passes on a continent.
		Scale: continentScale, At: carthage, SpeedKm: 15,
	}, { // Test 1: It fails on a region, by its distance and by the catalog point.
		Want: []string{"S2", "S2"}, Scale: "region", At: carthage, SpeedKm: 300,
	}, { // Test 2: A name past a continent's reach fails by both.
		Want: []string{"S2", "S2"}, Scale: continentScale, At: LatLon{51.5, 0.1}, SpeedKm: 15,
	}, { // Test 3: A field keeps its own limit.
		Scale: "field", At: catalog, SpeedKm: 15,
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			var got []string
			ch := Chapter{ID: "c", Places: []Place{{Text: "City", At: test.At}}}
			checkPlaces(catalog, scaleBoxKm(test.Scale), false, &catalog, ch, func(rule, _, _ string, _ ...any) {
				got = append(got, rule)
			})
			if diff := cmp.Diff(test.Want, got); diff != "" {
				t.Errorf("rules mismatch (-want +got):\n%s", diff)
			}
			if got := speedBoxKm(test.Scale); got != test.SpeedKm {
				t.Errorf("speed box = %v km, want %v", got, test.SpeedKm)
			}
		})
	}
}
