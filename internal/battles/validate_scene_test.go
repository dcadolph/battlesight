package battles

import (
	"bytes"
	"errors"
	"fmt"
	"math"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"
)

// testSceneDir is the fixture folder of scenes, one folder per battle.
const testSceneDir = "testdata/scenes"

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

// testRows returns source rows that pass every row rule and resolve every row testScene cites.
func testRows() map[string]SourceRow {
	src := RowSource{Title: "Test source", Part: "Report", Page: "p. 1", URL: "https://example.org/r"}
	return map[string]SourceRow{
		"r-blue": {ID: "r-blue", Source: src, Read: "the blue line", Grade: "1"},
		"r-gray": {ID: "r-gray", Source: src, Read: "the gray line", Grade: "2"},
		"r-mark": {ID: "r-mark", Source: src, Read: "fell here", Grade: "1"},
		"r-gap": {ID: "r-gap", Source: RowSource{Title: "No figure found", Part: "Searched the report"},
			Read: "No source gives it.", Grade: "3", Note: "Gap."},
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

// TestValidateRows checks the good rows pass and each row rule's control fails by that rule.
func TestValidateRows(t *testing.T) {
	t.Parallel()
	tests := []struct {
		WantRules []string
		Change    func(r *SourceRow)
	}{{ // Test 0: The good rows pass.
		Change: func(*SourceRow) {},
	}, { // Test 1: R1 a row with no source title.
		WantRules: []string{"R1"}, Change: func(r *SourceRow) { r.Source.Title = "" },
	}, { // Test 2: R1 a graded row with no address.
		WantRules: []string{"R1"}, Change: func(r *SourceRow) { r.Source.URL = "" },
	}, { // Test 3: R1 a row with no place in the source.
		WantRules: []string{"R1"}, Change: func(r *SourceRow) { r.Source.Part, r.Source.Page = "", "" },
	}, { // Test 4: R2 a row read from memory.
		WantRules: []string{"R2"}, Change: func(r *SourceRow) { r.Read = "Placed from memory." },
	}, { // Test 5: R2 a row with nothing read.
		WantRules: []string{"R2"}, Change: func(r *SourceRow) { r.Read = " " },
	}, { // Test 6: R3 an illegal grade.
		WantRules: []string{"R3"}, Change: func(r *SourceRow) { r.Grade = "4" },
	}, { // Test 7: R4 a gap with no note.
		WantRules: []string{"R4"}, Change: func(r *SourceRow) { r.Grade, r.Note = "3", "" },
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			rows := testRows()
			r := rows["r-blue"]
			test.Change(&r)
			rows["r-blue"] = r
			var got []string
			for _, p := range ValidateRows(rows) {
				got = append(got, p.Rule)
			}
			if diff := cmp.Diff(test.WantRules, got, cmpopts.EquateEmpty()); diff != "" {
				t.Errorf("rules mismatch (-want +got):\n%s", diff)
			}
		})
	}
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
	out, err := ShiftScene(in, Shift{Chapter: "c1", Sentence: 1, Ms: 500})
	if err != nil {
		t.Fatalf("shift: %v", err)
	}
	ch, was := out.Chapters[0], in.Chapters[0]
	got := []int{ch.EndMs, ch.Sentences[0].At, ch.Sentences[1].At, ch.Pieces[1].Keys[1].T,
		ch.Pieces[1].Keys[2].T, ch.Pieces[1].States[0].From, ch.Marks[0].T, ch.Marks[0].Labels[0][1],
		ch.Effects[0].From, ch.Effects[1].T, *ch.Camera.Beats[0].T, ch.Camera.Tilt[0].Out[0],
		ch.Pieces[0].Named[0][0], was.Sentences[1].At}
	want := []int{20500, 1000, 10500, 9000, 11500, 10500, 12500, 16500, 2000, 12500, 0, 15500, 10500, 10000}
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
	for _, dir := range []string{testSceneDir, "../../data/scenes"} {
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
