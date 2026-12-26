package battles

import (
	"fmt"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"
)

// drillDocText is the drill document's text, which its reading speaks.
const drillDocText = "Four score and seven years ago."

// plotDrill returns the frame drill with two burial plots and a document on its field chapter,
// and an audio manifest that holds the field chapter's clips and the reading.
func plotDrill(t *testing.T) SceneCheck {
	t.Helper()
	in := frameDrill(t)
	ch := field(&in)
	wedge := func(from, to float64) *PlotWedge {
		return &PlotWedge{Center: LatLon{39.83, -77.24}, R: [2]float64{45, 57}, From: [2]float64{from, from}, To: [2]float64{to, to}, Rows: 3}
	}
	ch.Fixtures = append(ch.Fixtures, Fixture{
		Wedge: wedge(20, 5), ID: "lot-a", Kind: plotKind, At: &LatLon{39.83, -77.24}, Label: "New York", Graves: 866, Row: "d-carlisle",
		Laid:  &[2]int{1000, 3000},
		Fills: []PlotFill{{From: 10000, To: 14000, Share: 0.34, Row: "d-carlisle"}},
	}, Fixture{
		Wedge: wedge(4, -8), ID: "lot-b", Kind: plotKind, At: &LatLon{39.8302, -77.2398}, Label: "Maine", Graves: 104, Ruling: "test",
	})
	ch.Document = &Document{
		Read: "Read the full Address", Hear: "Hear the full Address", URL: "https://www.loc.gov/exhibits/a.html",
		Clip: "field-doc.m4a", Text: drillDocText, From: 2000, Until: 9000, Row: "d-carlisle",
	}
	in.Audio = map[string]ClipInfo{"field-doc.m4a": {Ms: 90000, TextHash: TextHash(drillDocText)}}
	for ci := range in.Scene.Chapters {
		c := &in.Scene.Chapters[ci]
		for si := range c.Sentences {
			s := &c.Sentences[si]
			s.Clip = fmt.Sprintf("%s-n%d.m4a", c.ID, si)
			in.Audio[s.Clip] = ClipInfo{Ms: 1000, TextHash: TextHash(s.Text)}
		}
	}
	return in
}

// lotA returns the drill's first plot.
func lotA(in *SceneCheck) *Fixture {
	return &field(in).Fixtures[len(field(in).Fixtures)-2]
}

// TestValidatePlots checks the plot drill passes, and that each broken plot or document fails by
// the rule meant to catch it.
func TestValidatePlots(t *testing.T) { //nolint:funlen // Test function.
	t.Parallel()
	tests := []struct {
		Change    func(in *SceneCheck)
		WantRules []string
	}{{ // Test 0: The drill passes.
		Change: func(*SceneCheck) {},
	}, { // Test 1: S20 a plot with no graves fails.
		WantRules: []string{"S20"}, Change: func(in *SceneCheck) { lotA(in).Graves = 0 },
	}, { // Test 2: S20 a plot with no label fails.
		WantRules: []string{"S20"}, Change: func(in *SceneCheck) { lotA(in).Label = "" },
	}, { // Test 3: S20 a plot drawn as a line fails.
		WantRules: []string{"S20"}, Change: func(in *SceneCheck) {
			lotA(in).Line = []LatLon{{39.83, -77.24}, {39.831, -77.24}}
		},
	}, { // Test 4: S20 a laid window that runs backward fails.
		WantRules: []string{"S20"}, Change: func(in *SceneCheck) { lotA(in).Laid = &[2]int{3000, 1000} },
	}, { // Test 5: S20 a fill that starts before the plot is laid fails.
		WantRules: []string{"S20"}, Change: func(in *SceneCheck) { lotA(in).Laid = &[2]int{1000, 12000} },
	}, { // Test 6: S20 a fill over a whole plot fails.
		WantRules: []string{"S20"}, Change: func(in *SceneCheck) { lotA(in).Fills[0].Share = 1.2 },
	}, { // Test 7: S20 a second fill that does not rise fails.
		WantRules: []string{"S20"}, Change: func(in *SceneCheck) {
			lotA(in).Fills = append(lotA(in).Fills, PlotFill{From: 15000, To: 16000, Share: 0.2, Ruling: "test"})
		},
	}, { // Test 8: S20 a second fill that starts before the first is done fails.
		WantRules: []string{"S20"}, Change: func(in *SceneCheck) {
			lotA(in).Fills = append(lotA(in).Fills, PlotFill{From: 13000, To: 16000, Share: 0.5, Ruling: "test"})
		},
	}, { // Test 9: S20 a fill that runs backward fails.
		WantRules: []string{"S20"}, Change: func(in *SceneCheck) { lotA(in).Fills[0].To = 9000 },
	}, { // Test 10: S20 a house with graves fails.
		WantRules: []string{"S20"}, Change: func(in *SceneCheck) { lotA(in).Kind = "house" },
	}, { // Test 11: S20 a plot with no ground fails.
		WantRules: []string{"S20"}, Change: func(in *SceneCheck) { lotA(in).Wedge = nil },
	}, { // Test 12: S20 a wedge that runs inward fails.
		WantRules: []string{"S20"}, Change: func(in *SceneCheck) { lotA(in).Wedge.R = [2]float64{57, 45} },
	}, { // Test 13: S20 a wedge whose sides cross between its edges fails.
		WantRules: []string{"S20"}, Change: func(in *SceneCheck) { lotA(in).Wedge.To[1] = 30 },
	}, { // Test 14: S20 a wedge with no rows fails.
		WantRules: []string{"S20"}, Change: func(in *SceneCheck) { lotA(in).Wedge.Rows = 0 },
	}, { // Test 15: S3 a fill with no row and no ruling fails.
		WantRules: []string{"S3"}, Change: func(in *SceneCheck) { lotA(in).Fills[0].Row = "" },
	}, { // Test 16: S1 a fill past the chapter's end fails.
		WantRules: []string{"S1"}, Change: func(in *SceneCheck) { lotA(in).Fills[0].To = 25000 },
	}, { // Test 17: S21 a document link that is not https fails.
		WantRules: []string{"S21"}, Change: func(in *SceneCheck) { field(in).Document.URL = "http://www.loc.gov/a.html" },
	}, { // Test 18: S21 a document with a space in its link fails.
		WantRules: []string{"S21"}, Change: func(in *SceneCheck) { field(in).Document.URL = "https://www.loc.gov/a b.html" },
	}, { // Test 19: S21 a document with no button words fails.
		WantRules: []string{"S21"}, Change: func(in *SceneCheck) { field(in).Document.Hear = "" },
	}, { // Test 20: S21 a document whose text changed since its reading fails.
		WantRules: []string{"S21"}, Change: func(in *SceneCheck) { field(in).Document.Text = drillDocText + " Now." },
	}, { // Test 21: S21 a document whose clip is not in the manifest fails.
		WantRules: []string{"S21"}, Change: func(in *SceneCheck) { field(in).Document.Clip = "other.m4a" },
	}, { // Test 22: S21 a document window that runs backward fails.
		WantRules: []string{"S21"}, Change: func(in *SceneCheck) { field(in).Document.Until = 1000 },
	}, { // Test 23: S3 a document with no row and no ruling fails.
		WantRules: []string{"S3"}, Change: func(in *SceneCheck) { field(in).Document.Row = "" },
	}, { // Test 24: S1 a document shown past the chapter's end fails.
		WantRules: []string{"S1"}, Change: func(in *SceneCheck) { field(in).Document.Until = 30000 },
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in := plotDrill(t)
			test.Change(&in)
			got := rulesOf(in)
			if diff := cmp.Diff(test.WantRules, got, cmpopts.EquateEmpty()); diff != "" {
				t.Errorf("rules mismatch (-want +got):\n%s\nproblems: %v", diff, ValidateScene(in))
			}
		})
	}
}

// TestValidateTracks checks a cut track passes, and that each broken one fails by the shape rule.
func TestValidateTracks(t *testing.T) {
	t.Parallel()
	tests := []struct {
		Change    func(f *Fixture)
		WantRules []string
	}{{ // Test 0: A track with a line, a laid window, and a ruling passes.
		Change: func(*Fixture) {},
	}, { // Test 1: A track there from the start passes.
		Change: func(f *Fixture) { f.Laid = nil },
	}, { // Test 2: S12 a track of one point fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Line = f.Line[:1] },
	}, { // Test 3: S12 a laid window that runs backward fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Laid = &[2]int{3000, 1000} },
	}, { // Test 4: S12 a track whose line no ruling explains fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Ruling = "" },
	}, { // Test 5: S12 a track with a side fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Side = "us" },
	}, { // Test 6: S20 a track with graves fails.
		WantRules: []string{"S20"}, Change: func(f *Fixture) { f.Graves = 4 },
	}, { // Test 7: S1 a track cut past the chapter's end fails.
		WantRules: []string{"S1"}, Change: func(f *Fixture) { f.Laid = &[2]int{1000, 90000} },
	}, { // Test 8: A lit road with a line, a laid window, and a ruling passes.
		Change: func(f *Fixture) { f.Kind = roadKind },
	}, { // Test 9: S12 a lit road whose line no ruling explains fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Kind, f.Ruling = roadKind, "" },
	}, { // Test 10: A trail that is traced and then fades passes.
		Change: func(f *Fixture) { f.Kind, f.Gone = trailKind, &[2]int{4000, 5000} },
	}, { // Test 11: S12 a trail whose line no ruling explains fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Kind, f.Ruling = trailKind, "" },
	}, { // Test 12: S12 a trail that fades before it is traced fails.
		WantRules: []string{"S12"},
		Change:    func(f *Fixture) { f.Kind, f.Gone = trailKind, &[2]int{2000, 5000} },
	}, { // Test 13: S12 a cut track that fades fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Gone = &[2]int{4000, 5000} },
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in := plotDrill(t)
			f := Fixture{ID: "road", Kind: trackKind, Line: []LatLon{{39.83, -77.24}, {39.831, -77.24}},
				Laid: &[2]int{1000, 3000}, Row: "d-carlisle", Ruling: "test"}
			test.Change(&f)
			field(&in).Fixtures = append(field(&in).Fixtures, f)
			if diff := cmp.Diff(test.WantRules, rulesOf(in), cmpopts.EquateEmpty()); diff != "" {
				t.Errorf("rules mismatch (-want +got):\n%s\nproblems: %v", diff, ValidateScene(in))
			}
		})
	}
}

// TestValidateTents checks that a camp's tents pass, and that each broken one fails.
func TestValidateTents(t *testing.T) {
	t.Parallel()
	tests := []struct {
		Change    func(f *Fixture)
		WantRules []string
	}{{ // Test 0: Tents that go up across a window pass.
		Change: func(*Fixture) {},
	}, { // Test 1: Tents there from the start pass.
		Change: func(f *Fixture) { f.Laid = nil },
	}, { // Test 2: S12 tents placed by a ruling alone fail.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Row, f.Ruling = "", "test" },
	}, { // Test 3: S12 tents with a name fail.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Label = "The camp" },
	}, { // Test 4: S12 tents that go up backward fail.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Laid = &[2]int{3000, 1000} },
	}, { // Test 5: S12 tents along a line fail.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Line = []LatLon{*f.At} },
	}, { // Test 6: Tents that come down after they went up pass.
		Change: func(f *Fixture) { f.Gone = &[2]int{4000, 5000} },
	}, { // Test 7: S12 tents that come down backward fail.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Gone = &[2]int{5000, 4000} },
	}, { // Test 8: S12 tents that come down before they are up fail.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Gone = &[2]int{2000, 5000} },
	}, { // Test 9: S12 a road that is gone fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) {
			*f = Fixture{ID: "road", Kind: roadKind, Line: []LatLon{*f.At, {39.84, -77.24}},
				Gone: &[2]int{4000, 5000}, Ruling: "test"}
		},
	}, { // Test 10: S1 tents that come down after the chapter fail.
		WantRules: []string{"S1"}, Change: func(f *Fixture) { f.Gone = &[2]int{4000, 90000} },
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in := plotDrill(t)
			f := Fixture{ID: "camp", Kind: tentsKind, At: &LatLon{39.83, -77.24}, Laid: &[2]int{1000, 3000}, Row: "d-carlisle"}
			test.Change(&f)
			field(&in).Fixtures = append(field(&in).Fixtures, f)
			if diff := cmp.Diff(test.WantRules, rulesOf(in), cmpopts.EquateEmpty()); diff != "" {
				t.Errorf("rules mismatch (-want +got):\n%s\nproblems: %v", diff, ValidateScene(in))
			}
		})
	}
}

// TestValidateTrenches checks a trench that lights up with its name set apart passes, and that each
// broken one fails.
func TestValidateTrenches(t *testing.T) {
	t.Parallel()
	tests := []struct {
		Change    func(f *Fixture)
		WantRules []string
	}{{ // Test 0: A lit trench with a place for its name passes.
		Change: func(*Fixture) {},
	}, { // Test 1: A trench with no light and no place for its name passes.
		Change: func(f *Fixture) { f.Lit, f.At, f.WideAt = nil, nil, nil },
	}, { // Test 2: S12 a trench lit too short to brighten and settle fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Lit = [][2]int{{1000, 2900}} },
	}, { // Test 3: S12 a place for a name it does not have fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Label = "" },
	}, { // Test 4: S12 a place on a wide screen only fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.At = nil },
	}, { // Test 5: S12 a lit wall fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Kind = "wall" },
	}, { // Test 6: S1 a trench lit past the chapter's end fails.
		WantRules: []string{"S1"}, Change: func(f *Fixture) { f.Lit = [][2]int{{1000, 90000}} },
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in := plotDrill(t)
			f := Fixture{ID: "works", Kind: trenchKind, Line: []LatLon{{39.83, -77.24}, {39.831, -77.24}}, Label: "Works",
				At: &LatLon{39.83, -77.241}, WideAt: &LatLon{39.83, -77.242}, Lit: [][2]int{{1000, 4000}}, Row: "d-carlisle"}
			test.Change(&f)
			field(&in).Fixtures = append(field(&in).Fixtures, f)
			if diff := cmp.Diff(test.WantRules, rulesOf(in), cmpopts.EquateEmpty()); diff != "" {
				t.Errorf("rules mismatch (-want +got):\n%s\nproblems: %v", diff, ValidateScene(in))
			}
		})
	}
}

// TestValidateFences checks a fence that lights up passes, and that each broken one fails.
func TestValidateFences(t *testing.T) {
	t.Parallel()
	tests := []struct {
		Change    func(f *Fixture)
		WantRules []string
	}{{ // Test 0: A lit fence passes.
		Change: func(*Fixture) {},
	}, { // Test 1: A fence with no light passes.
		Change: func(f *Fixture) { f.Lit = nil },
	}, { // Test 2: S12 a fence lit too short to brighten and settle fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Lit = [][2]int{{1000, 2900}} },
	}, { // Test 3: S12 a fence of one point fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Line = f.Line[:1] },
	}, { // Test 4: S12 a fence with a name fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Label = "Fence" },
	}, { // Test 5: S12 a fence with a side fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Side = "u" },
	}, { // Test 6: S12 a fence whose line no row gives fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Row, f.Ruling = "", "ours" },
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in := plotDrill(t)
			f := Fixture{ID: "fence", Kind: fenceKind, Line: []LatLon{{39.83, -77.24}, {39.831, -77.24}}, Lit: [][2]int{{1000, 4000}}, Row: "d-carlisle"}
			test.Change(&f)
			field(&in).Fixtures = append(field(&in).Fixtures, f)
			if diff := cmp.Diff(test.WantRules, rulesOf(in), cmpopts.EquateEmpty()); diff != "" {
				t.Errorf("rules mismatch (-want +got):\n%s\nproblems: %v", diff, ValidateScene(in))
			}
		})
	}
}

// TestValidateRolledGuns checks batteries that roll in under one name pass, and that each broken one
// fails.
func TestValidateRolledGuns(t *testing.T) {
	t.Parallel()
	tests := []struct {
		Change    func(ch *Chapter)
		WantRules []string
	}{{ // Test 0: Two batteries that roll in, then take one name, pass.
		Change: func(*Chapter) {},
	}, { // Test 1: S13 a battery that rolls in with no window fails.
		WantRules: []string{"S13"}, Change: func(ch *Chapter) { ch.Guns[0].Come = nil },
	}, { // Test 2: S13 a battery that rolls in under a second fails.
		WantRules: []string{"S13"}, Change: func(ch *Chapter) { ch.Guns[0].Come = &[2]int{1000, 1900} },
	}, { // Test 3: S11 a name shown before a battery is in place fails.
		WantRules: []string{"S11"}, Change: func(ch *Chapter) { ch.Groups[0].Named = [][]int{{3000, 9000}} },
	}, { // Test 4: S11 a name shown after a battery leaves fails.
		WantRules: []string{"S11"}, Change: func(ch *Chapter) { ch.Guns[1].Gone = &[2]int{8000, 9500} },
	}, { // Test 5: S11 a name for a battery that does not exist fails.
		WantRules: []string{"S11"}, Change: func(ch *Chapter) { ch.Groups[0].Guns = []string{"first", "none"} },
	}, { // Test 6: A name for one battery, which has no name of its own, passes.
		Change: func(ch *Chapter) { ch.Groups[0].Guns = []string{"first"} },
	}, { // Test 7: S11 a name for batteries of two sides fails.
		WantRules: []string{"S11"}, Change: func(ch *Chapter) { ch.Guns[1].Side = "c" },
	}, { // Test 8: A battery that rolls out across its gone window passes.
		Change: func(ch *Chapter) {
			ch.Guns[0].Gone, ch.Guns[0].To = &[2]int{9000, 12000}, ch.Guns[0].From
		},
	}, { // Test 9: S13 a battery that rolls out with no window fails.
		WantRules: []string{"S13"}, Change: func(ch *Chapter) { ch.Guns[0].To = ch.Guns[0].From },
	}, { // Test 10: S13 a battery that rolls out in under a second fails.
		WantRules: []string{"S13"}, Change: func(ch *Chapter) {
			ch.Guns[0].Gone, ch.Guns[0].To = &[2]int{9000, 9900}, ch.Guns[0].From
		},
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in := plotDrill(t)
			ch := field(&in)
			gun := Gun{ID: "first", Side: "u", At: LatLon{39.83, -77.24}, From: &LatLon{39.83, -77.235}, Come: &[2]int{1000, 4000}, Row: "d-carlisle"}
			second := gun
			second.ID, second.At = "second", LatLon{39.832, -77.24}
			ch.Guns = []Gun{gun, second}
			ch.Groups = []GroupName{{ID: "fresh", Name: "Fresh batteries", Guns: []string{"first", "second"}, Named: [][]int{{4000, 9000}}}}
			test.Change(ch)
			if diff := cmp.Diff(test.WantRules, rulesOf(in), cmpopts.EquateEmpty()); diff != "" {
				t.Errorf("rules mismatch (-want +got):\n%s\nproblems: %v", diff, ValidateScene(in))
			}
		})
	}
}

// TestShiftPlotsAndDocument checks that a shift moves a plot's laid window and fills and the
// document's window with the chapter's other times.
func TestShiftPlotsAndDocument(t *testing.T) {
	t.Parallel()
	in := plotDrill(t)
	field(&in).Fixtures[0].Lit = [][2]int{{1000, 10000}}
	got, err := ShiftScene(in.Scene, Shift{Chapter: "field", Sentence: 1, Ms: 500})
	if err != nil {
		t.Fatalf("shift: %v", err)
	}
	ch := got.Chapters[1]
	lot := ch.Fixtures[len(ch.Fixtures)-2]
	want := []int{1000, 3000, 10500, 14500, 2000, 9000}
	have := []int{lot.Laid[0], lot.Laid[1], lot.Fills[0].From, lot.Fills[0].To, ch.Document.From, ch.Document.Until}
	if lit := ch.Fixtures[0].Lit[0]; lit != [2]int{1000, 10500} {
		t.Errorf("shifted light runs %v, not from 1000 to 10500", lit)
	}
	if diff := cmp.Diff(want, have); diff != "" {
		t.Errorf("shifted times mismatch (-want +got):\n%s", diff)
	}
}
