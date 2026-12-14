package battles

import (
	"fmt"
	"slices"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"
)

// actsCheck returns testCheck with a second chapter and the day markers set: two acts, a span,
// a day card for each act, and a clock on the first chapter.
func actsCheck() SceneCheck {
	in := testCheck()
	sc := &in.Scene
	ch := &sc.Chapters[0]
	ch.Act = "Day 1"
	ch.Clock = []ClockLabel{
		{At: 0, Text: "July 1 · morning", Row: "r-blue"},
		{At: 10000, Text: "July 1 · about 10 a.m.", Row: "r-gray"},
	}
	second := testScene().Chapters[0]
	second.ID, second.Act = "c2", "Day 3"
	for i := range second.Sentences {
		second.Sentences[i].Clip = ""
	}
	in.Audio = nil
	sc.Chapters = append(sc.Chapters, second)
	sc.Span = "July 1 to 3, 1863"
	sc.Acts = []SceneAct{
		{Name: "Day 1", Card: "Day one. Wednesday, July 1, 1863."},
		{Name: "Day 3", Card: "Day three. Friday, July 3, 1863."},
	}
	return in
}

// TestValidateActs checks that the day markers pass and that each S15 control fails by S15
// alone.
func TestValidateActs(t *testing.T) { //nolint:funlen // Test function.
	t.Parallel()
	tests := []struct {
		WantRules []string
		Change    func(in *SceneCheck)
	}{{ // Test 0: The good markers pass.
		Change: func(*SceneCheck) {},
	}, { // Test 1: A scene with no acts, span, or clock passes.
		Change: func(in *SceneCheck) {
			for i := range in.Scene.Chapters {
				in.Scene.Chapters[i].Act, in.Scene.Chapters[i].Clock = "", nil
			}
			in.Scene.Span, in.Scene.Acts = "", nil
		},
	}, { // Test 2: A clock label with no row.
		WantRules: []string{"S15"}, Change: func(in *SceneCheck) { in.Scene.Chapters[0].Clock[1].Row = "" },
	}, { // Test 3: A clock label whose row does not resolve.
		WantRules: []string{"S15"}, Change: func(in *SceneCheck) { in.Scene.Chapters[0].Clock[1].Row = "r-x" },
	}, { // Test 4: A clock label citing a grade 3 row.
		WantRules: []string{"S15"}, Change: func(in *SceneCheck) { in.Scene.Chapters[0].Clock[1].Row = "r-gap" },
	}, { // Test 5: Clock labels out of time order.
		WantRules: []string{"S15"}, Change: func(in *SceneCheck) {
			c := in.Scene.Chapters[0].Clock
			c[0].At, c[1].At = c[1].At, c[0].At
		},
	}, { // Test 6: Two clock labels at one time.
		WantRules: []string{"S15"}, Change: func(in *SceneCheck) { in.Scene.Chapters[0].Clock[1].At = 0 },
	}, { // Test 7: A clock label past the chapter's end.
		WantRules: []string{"S15"}, Change: func(in *SceneCheck) { in.Scene.Chapters[0].Clock[1].At = 25000 },
	}, { // Test 8: A clock label with no words.
		WantRules: []string{"S15"}, Change: func(in *SceneCheck) { in.Scene.Chapters[0].Clock[1].Text = " " },
	}, { // Test 9: An act that comes back after another act is not contiguous.
		WantRules: []string{"S15"}, Change: func(in *SceneCheck) {
			third := in.Scene.Chapters[0]
			third.ID = "c3"
			in.Scene.Chapters = append(in.Scene.Chapters, third)
		},
	}, { // Test 10: A chapter with no act in a scene that names acts.
		WantRules: []string{"S15"}, Change: func(in *SceneCheck) {
			in.Scene.Chapters[1].Act = ""
			in.Scene.Acts = in.Scene.Acts[:1]
		},
	}, { // Test 11: Two acts and no span.
		WantRules: []string{"S15"}, Change: func(in *SceneCheck) { in.Scene.Span = "" },
	}, { // Test 12: One act needs no span.
		Change: func(in *SceneCheck) {
			in.Scene.Chapters[1].Act = "Day 1"
			in.Scene.Span = ""
			in.Scene.Acts = in.Scene.Acts[:1]
		},
	}, { // Test 13: A day card for an act no chapter reaches.
		WantRules: []string{"S15"}, Change: func(in *SceneCheck) { in.Scene.Acts[1].Name = "Day 2" },
	}, { // Test 14: Day cards listed out of the chapters' order.
		WantRules: []string{"S15"}, Change: func(in *SceneCheck) {
			a := in.Scene.Acts
			a[0], a[1] = a[1], a[0]
		},
	}, { // Test 15: A day card with no words.
		WantRules: []string{"S15"}, Change: func(in *SceneCheck) { in.Scene.Acts[0].Card = "" },
	}, { // Test 16: An act with no day card passes, so an act needs no card.
		Change: func(in *SceneCheck) { in.Scene.Acts = in.Scene.Acts[1:] },
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in := actsCheck()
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

// TestShiftSceneClock checks that a shift moves the clock labels at or after its anchor with
// the rest of the chapter.
func TestShiftSceneClock(t *testing.T) {
	t.Parallel()
	tests := []struct {
		WantAt []int
		Ms     int
	}{{ // Test 0: A later shift moves the label at the anchor and keeps the one before it.
		WantAt: []int{0, 10600}, Ms: 600,
	}, { // Test 1: An earlier shift moves it back.
		WantAt: []int{0, 9500}, Ms: -500,
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			out, err := ShiftScene(actsCheck().Scene, Shift{Chapter: "c1", Sentence: 1, Ms: test.Ms})
			if err != nil {
				t.Fatalf("shift: %v", err)
			}
			var got []int
			for _, c := range out.Chapters[0].Clock {
				got = append(got, c.At)
			}
			if diff := cmp.Diff(test.WantAt, got); diff != "" {
				t.Errorf("clock mismatch (-want +got):\n%s", diff)
			}
		})
	}
}
