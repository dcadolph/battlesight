package battles

import (
	"fmt"
	"math"
	"path/filepath"
	"slices"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"
)

// heldDrill reads the held line drill and its rows: a blue line that forms, holds, bends, and
// breaks, a gray line that holds from the start, and a gray brigade that goes through the gap.
func heldDrill(t *testing.T) SceneCheck {
	t.Helper()
	dir := filepath.Join(testChapterDir, "held-drill")
	sc, ok, err := ReadScene(filepath.Join(dir, sceneFileName))
	if err != nil || !ok {
		t.Fatalf("read held drill: %v %v", ok, err)
	}
	rows, err := ReadSourceRows(filepath.Join(dir, rowsFileName))
	if err != nil {
		t.Fatalf("read held drill rows: %v", err)
	}
	return SceneCheck{Scene: sc, Rows: rows}
}

// blueLine returns the drill's blue held line.
func blueLine(in *SceneCheck) *Fixture {
	return &in.Scene.Chapters[0].Fixtures[0]
}

// TestValidateHeldLine checks the held line drill passes, and that each broken input fails by the
// rule meant to catch it.
func TestValidateHeldLine(t *testing.T) { //nolint:funlen // Test function.
	t.Parallel()
	tests := []struct {
		WantRules []string
		Change    func(in *SceneCheck)
	}{{ // Test 0: The drill passes, the gray brigade going through the open gap.
		WantRules: nil, Change: func(*SceneCheck) {},
	}, { // Test 1: S18 a role outside the vocabulary fails.
		WantRules: []string{"S18"}, Change: func(in *SceneCheck) { blueLine(in).Role = "front" },
	}, { // Test 2: S18 a held line with a works kind fails.
		WantRules: []string{"S18"}, Change: func(in *SceneCheck) { blueLine(in).Kind = "wall" },
	}, { // Test 3: S18 a held line of one point fails, and S18 for the bend that no longer matches it.
		WantRules: []string{"S18"}, Change: func(in *SceneCheck) { blueLine(in).Line = blueLine(in).Line[:1] },
	}, { // Test 4: S18 a held line for a side the scene lacks fails.
		WantRules: []string{"S18"}, Change: func(in *SceneCheck) { blueLine(in).Side = "x" },
	}, { // Test 5: S18 holding written as a state fails, since the line holds between its states.
		WantRules: []string{"S18"}, Change: func(in *SceneCheck) { blueLine(in).States[0].Kind = "holding" },
	}, { // Test 6: S18 a change that runs no time fails.
		WantRules: []string{"S18"}, Change: func(in *SceneCheck) { blueLine(in).States[1].To = blueLine(in).States[1].From },
	}, { // Test 7: S18 a change that starts before the one before it ends fails.
		WantRules: []string{"S18"}, Change: func(in *SceneCheck) { blueLine(in).States[1].From = 8000 },
	}, { // Test 8: S18 a line that forms after it has bent fails.
		WantRules: []string{"S18"}, Change: func(in *SceneCheck) {
			st := blueLine(in).States
			st = append(st, HeldState{Kind: "forming", From: 25000, To: 26000, Ruling: "Drill."})
			blueLine(in).States = st
		},
	}, { // Test 9: S18 a bend with fewer points than the line fails.
		WantRules: []string{"S18"}, Change: func(in *SceneCheck) {
			blueLine(in).States[1].Line = blueLine(in).States[1].Line[:3]
		},
	}, { // Test 10: S18 a bend that moves no point fails, and S18 as the gray brigade now crosses
		// the unbent line before the gap opens.
		WantRules: []string{"S18"}, Change: func(in *SceneCheck) {
			blueLine(in).States[1].Line = slices.Clone(blueLine(in).Line)
		},
	}, { // Test 11: S18 a break with no gap fails, and S18 as the gray brigade crosses the line.
		WantRules: []string{"S18"}, Change: func(in *SceneCheck) { blueLine(in).States[2].Gap = nil },
	}, { // Test 12: S18 a gap whose shares run backward fails.
		WantRules: []string{"S18"}, Change: func(in *SceneCheck) { blueLine(in).States[2].Gap = &[2]float64{0.61, 0.51} },
	}, { // Test 13: S18 a gap over an earlier one fails.
		WantRules: []string{"S18"}, Change: func(in *SceneCheck) {
			blueLine(in).States = append(blueLine(in).States,
				HeldState{Kind: "broken", From: 30000, To: 31000, Gap: &[2]float64{0.55, 0.7}, Ruling: "Drill."})
		},
	}, { // Test 14: S18 a gap given to a bend fails.
		WantRules: []string{"S18"}, Change: func(in *SceneCheck) { blueLine(in).States[1].Gap = &[2]float64{0.1, 0.2} },
	}, { // Test 15: S18 works that take states fail.
		WantRules: []string{"S18"}, Change: func(in *SceneCheck) {
			f := blueLine(in)
			f.Role, f.Kind = "", "wall"
		},
	}, { // Test 16: S18 the gray brigade crossing where no gap is open fails.
		WantRules: []string{"S18"}, Change: func(in *SceneCheck) { blueLine(in).States[2].Gap = &[2]float64{0.1, 0.2} },
	}, { // Test 17: S18 the gray brigade crossing before the gap opens fails.
		WantRules: []string{"S18"}, Change: func(in *SceneCheck) {
			st := &blueLine(in).States[2]
			st.From, st.To = 27000, 28000
		},
	}, { // Test 18: S1 a change that ends after the chapter fails.
		WantRules: []string{"S1"}, Change: func(in *SceneCheck) { blueLine(in).States[3].To = 40000 },
	}, { // Test 19: S3 a change with no row and no ruling fails.
		WantRules: []string{"S3"}, Change: func(in *SceneCheck) { blueLine(in).States[1].Ruling = "" },
	}, { // Test 20: S3 a change whose row does not resolve fails.
		WantRules: []string{"S3"}, Change: func(in *SceneCheck) { blueLine(in).States[0].Row = "h-nowhere" },
	}, { // Test 21: S2 a bend 40 km from the frame fails, and S18 as the gap moves off the gray
		// brigade's path.
		WantRules: []string{"S18", "S2"}, Change: func(in *SceneCheck) { blueLine(in).States[1].Line[0] = LatLon{40.2, -77.234} },
	}, { // Test 22: S18 a change after the line has faded fails.
		WantRules: []string{"S18"}, Change: func(in *SceneCheck) {
			blueLine(in).States = append(blueLine(in).States,
				HeldState{Kind: "broken", From: 37900, To: 37950, Gap: &[2]float64{0.1, 0.2}, Ruling: "Drill."})
		},
	}, { // Test 23: S18 a fade that gives a shape fails.
		WantRules: []string{"S18"}, Change: func(in *SceneCheck) {
			st := blueLine(in).States
			st[len(st)-1].Line = slices.Clone(blueLine(in).Line)
		},
	}, { // Test 24: The gray brigade may cross where the line has faded, and passes.
		WantRules: nil, Change: func(in *SceneCheck) {
			st := blueLine(in).States
			st[2].Gap = &[2]float64{0.1, 0.2}
			st[2].From, st[2].To = 9500, 10000
			st[1].From, st[1].To = 10500, 11000
			st[3].From, st[3].To = 11500, 12000
			blueLine(in).States = []HeldState{st[0], st[1], st[3]}
		},
	}, { // Test 25: A fade of one part may come before a break elsewhere, and passes.
		WantRules: nil, Change: func(in *SceneCheck) {
			st := blueLine(in).States
			part := HeldState{Kind: "fading", From: st[3].From, To: st[3].From + 500, Gap: &[2]float64{0, 0.1}, Ruling: "Drill."}
			last := HeldState{Kind: "broken", From: part.To, To: part.To + 500, Gap: &[2]float64{0.8, 0.9}, Ruling: "Drill."}
			blueLine(in).States = []HeldState{st[0], st[1], st[2], part, last}
		},
	}, { // Test 26: S18 a break in a part that has faded fails.
		WantRules: []string{"S18"}, Change: func(in *SceneCheck) {
			st := blueLine(in).States
			part := HeldState{Kind: "fading", From: st[3].From, To: st[3].From + 500, Gap: &[2]float64{0, 0.1}, Ruling: "Drill."}
			last := HeldState{Kind: "broken", From: part.To, To: part.To + 500, Gap: &[2]float64{0.05, 0.2}, Ruling: "Drill."}
			blueLine(in).States = []HeldState{st[0], st[1], st[2], part, last}
		},
	}, { // Test 27: S18 a fade whose shares run backward fails.
		WantRules: []string{"S18"}, Change: func(in *SceneCheck) { blueLine(in).States[3].Gap = &[2]float64{0.4, 0.1} },
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in := heldDrill(t)
			test.Change(&in)
			got := rulesOf(in)
			if diff := cmp.Diff(test.WantRules, got, cmpopts.EquateEmpty()); diff != "" {
				t.Errorf("rules mismatch (-want +got):\n%s\nproblems: %v", diff, ValidateScene(in))
			}
		})
	}
}

// TestHeldDrillRows checks the drill's rows pass the row rules.
func TestHeldDrillRows(t *testing.T) {
	t.Parallel()
	in := heldDrill(t)
	if got := ValidateRows(in.Rows); len(got) > 0 {
		t.Errorf("drill rows: %v", got)
	}
}

// TestHeldDrillCoversStates checks the drill takes every change a held line has, and holds
// between them.
func TestHeldDrillCoversStates(t *testing.T) {
	t.Parallel()
	in := heldDrill(t)
	var got []string
	for _, s := range blueLine(&in).States {
		got = append(got, s.Kind)
	}
	if diff := cmp.Diff(heldKinds, got); diff != "" {
		t.Errorf("drill states (-want +got):\n%s", diff)
	}
	gray := in.Scene.Chapters[0].Fixtures[1]
	if gray.Role != heldRole || len(gray.States) != 0 {
		t.Errorf("the gray line should hold from the start with no change: %+v", gray)
	}
}

// TestHeldStretches checks a held line's drawn stretches on a straight line 1,000 m long, east
// from the frame: nothing before it forms, the share formed as it forms, a gap opening from its
// middle, and a bend moving its points.
func TestHeldStretches(t *testing.T) {
	t.Parallel()
	frame := LatLon{40, -77}
	east := func(m float64) LatLon { return LatLon{40, -77 + m/(metersPerDegLon*math.Cos(40*math.Pi/180))} }
	north := func(p LatLon, m float64) LatLon { return LatLon{p[0] + m/metersPerDegLat, p[1]} }
	f := Fixture{
		Role: heldRole, Side: "u", Line: []LatLon{east(0), east(500), east(1000)},
		States: []HeldState{
			{Kind: "forming", From: 1000, To: 3000},
			{Kind: "bent", From: 4000, To: 6000, Line: []LatLon{east(0), north(east(500), 100), east(1000)}},
			{Kind: "broken", From: 7000, To: 9000, Gap: &[2]float64{0.4, 0.6}},
			{Kind: "fading", From: 10000, To: 11000},
		},
	}
	// ends returns each stretch's first and last x and its farthest y north, rounded.
	ends := func(t int) [][3]float64 {
		var out [][3]float64
		for _, s := range heldStretches(frame, f, t) {
			top := 0.0
			for _, p := range s {
				top = math.Max(top, p[1])
			}
			out = append(out, [3]float64{math.Round(s[0][0]), math.Round(s[len(s)-1][0]), math.Round(top)})
		}
		return out
	}
	tests := []struct {
		Want [][3]float64
		T    int
	}{{ // Test 0: Before it forms the line is not drawn.
		Want: nil, T: 500,
	}, { // Test 1: Halfway through forming, eased, half the line is drawn.
		Want: [][3]float64{{0, 500, 0}}, T: 2000,
	}, { // Test 2: Formed and holding, the whole line is drawn straight.
		Want: [][3]float64{{0, 1000, 0}}, T: 3500,
	}, { // Test 3: Halfway through the bend its middle point has moved half way north.
		Want: [][3]float64{{0, 1000, 50}}, T: 5000,
	}, { // Test 4: After the bend the shape lasts.
		Want: [][3]float64{{0, 1000, 100}}, T: 6500,
	}, { // Test 5: Halfway through the break, the gap is half its width, about its middle.
		Want: [][3]float64{{0, 450, 90}, {550, 1000, 90}}, T: 8000,
	}, { // Test 6: After the break the gap stays open at its full width.
		Want: [][3]float64{{0, 400, 80}, {600, 1000, 80}}, T: 9500,
	}, { // Test 7: While it fades the line is still drawn.
		Want: [][3]float64{{0, 400, 80}, {600, 1000, 80}}, T: 10500,
	}, { // Test 8: After the fade the line is not drawn.
		Want: nil, T: 11000,
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			got := ends(test.T)
			if diff := cmp.Diff(test.Want, got, cmpopts.EquateEmpty(), cmpopts.EquateApprox(0, 6)); diff != "" {
				t.Errorf("stretches mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

// TestHeldPartFade checks that a fade with a gap takes only that part of the line out.
func TestHeldPartFade(t *testing.T) {
	t.Parallel()
	f := Fixture{States: []HeldState{
		{Kind: "broken", From: 1000, To: 2000, Gap: &[2]float64{0.4, 0.6}},
		{Kind: "fading", From: 3000, To: 4000, Gap: &[2]float64{0, 0.4}},
	}}
	if diff := cmp.Diff([][2]float64{{0, 0.4}, {0.6, 1}}, heldKeep(f, 3900), cmpopts.EquateApprox(0, 1e-9)); diff != "" {
		t.Errorf("while it fades mismatch (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff([][2]float64{{0.6, 1}}, heldKeep(f, 4000), cmpopts.EquateApprox(0, 1e-9)); diff != "" {
		t.Errorf("after the fade mismatch (-want +got):\n%s", diff)
	}
}

// TestShiftHeldStates checks that a time shift moves a held line's changes.
func TestShiftHeldStates(t *testing.T) {
	t.Parallel()
	in := heldDrill(t)
	got, err := ShiftScene(in.Scene, Shift{Chapter: "held", Sentence: 3, Ms: 500})
	if err != nil {
		t.Fatalf("shift: %v", err)
	}
	var times []int
	for _, s := range got.Chapters[0].Fixtures[0].States {
		times = append(times, s.From, s.To)
	}
	if diff := cmp.Diff([]int{2000, 9000, 14500, 18500, 22500, 24500, 37000, 38300}, times); diff != "" {
		t.Errorf("times mismatch (-want +got):\n%s", diff)
	}
}

// TestHeldStartsCount checks that a held line's change counts as something starting in its
// sentence's window under S7.
func TestHeldStartsCount(t *testing.T) {
	t.Parallel()
	ch := Chapter{
		ID: "c", EndMs: 10000, Sentences: []Sentence{{At: 0}, {At: 5000}},
		Fixtures: []Fixture{{ID: "line", Role: heldRole, States: []HeldState{{Kind: "forming", From: 6000, To: 8000}}}},
	}
	var got []string
	checkDeadSentences(ch, func(rule, where, _ string, _ ...any) { got = append(got, rule+" "+where) })
	if diff := cmp.Diff([]string{"S7 c/sentence 0"}, got); diff != "" {
		t.Errorf("S7 mismatch (-want +got):\n%s", diff)
	}
}

// TestArrivalsCount checks that a camera move that leaves during one sentence and arrives in the
// next counts as something in the next one's window under S7, and that one arriving before it does
// not.
func TestArrivalsCount(t *testing.T) {
	t.Parallel()
	tests := []struct {
		Name string
		To   int
		Want []string
	}{
		{Name: "arrives in the sentence", To: 5900, Want: nil},
		{Name: "arrives before the sentence", To: 4900, Want: []string{"S7 c/sentence 1"}},
	}
	for _, test := range tests {
		t.Run(test.Name, func(t *testing.T) {
			t.Parallel()
			ch := Chapter{ID: "c", EndMs: 10000, Sentences: []Sentence{{At: 0}, {At: 5000}},
				Camera: Camera{Beats: []Beat{{View: "a", From: 4000, To: test.To}}}}
			var got []string
			checkDeadSentences(ch, func(rule, where, _ string, _ ...any) { got = append(got, rule+" "+where) })
			if diff := cmp.Diff(test.Want, got); diff != "" {
				t.Errorf("S7 mismatch (-want +got):\n%s", diff)
			}
		})
	}
}
