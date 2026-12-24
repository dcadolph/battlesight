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

// TestShiftPlotsAndDocument checks that a shift moves a plot's laid window and fills and the
// document's window with the chapter's other times.
func TestShiftPlotsAndDocument(t *testing.T) {
	t.Parallel()
	in := plotDrill(t)
	got, err := ShiftScene(in.Scene, Shift{Chapter: "field", Sentence: 1, Ms: 500})
	if err != nil {
		t.Fatalf("shift: %v", err)
	}
	ch := got.Chapters[1]
	lot := ch.Fixtures[len(ch.Fixtures)-2]
	want := []int{1000, 3000, 10500, 14500, 2000, 9000}
	have := []int{lot.Laid[0], lot.Laid[1], lot.Fills[0].From, lot.Fills[0].To, ch.Document.From, ch.Document.Until}
	if diff := cmp.Diff(want, have); diff != "" {
		t.Errorf("shifted times mismatch (-want +got):\n%s", diff)
	}
}
