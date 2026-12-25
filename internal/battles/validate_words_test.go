package battles

import (
	"fmt"
	"slices"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"
)

// wordsCheck returns actsCheck with the clock of both chapters told in words.
func wordsCheck() SceneCheck {
	in := actsCheck()
	first, second := &in.Scene.Chapters[0], &in.Scene.Chapters[1]
	first.Day, second.Day = "216 BC", "216 BC"
	first.Clock = []ClockLabel{
		{At: 0, Text: "216 BC · Sunrise", Row: "r-blue", FromSunrise: new(0)},
		{At: 10000, Text: "216 BC · Morning", Row: "r-gray", FromSunrise: new(120)},
	}
	second.Clock = []ClockLabel{
		{At: 0, Text: "216 BC · Morning", Row: "r-blue", FromSunrise: new(120)},
		{At: 10000, Text: "216 BC · Toward evening", Row: "r-gray", FromSunrise: new(720)},
	}
	return in
}

// TestValidateWordClock checks that a clock told in words passes and that each S15 control on it
// fails by S15.
func TestValidateWordClock(t *testing.T) { //nolint:funlen // Test function.
	t.Parallel()
	// say returns a change that gives the second chapter's first caption the words s.
	say := func(s string) func(*SceneCheck) {
		return func(in *SceneCheck) { in.Scene.Chapters[1].Sentences[0].Text = s }
	}
	tests := []struct {
		WantRules []string
		Change    func(in *SceneCheck)
	}{{ // Test 0: The good clock passes.
		Change: func(*SceneCheck) {},
	}, { // Test 1: A time before the day's sunrise passes.
		Change: func(in *SceneCheck) { in.Scene.Chapters[0].Clock[0].FromSunrise = new(-43200) },
	}, { // Test 2: One label with no time from sunrise among those with one.
		WantRules: []string{"S15"},
		Change:    func(in *SceneCheck) { in.Scene.Chapters[1].Clock[0].FromSunrise = nil },
	}, { // Test 3: Times that fall inside a chapter.
		WantRules: []string{"S15"},
		Change:    func(in *SceneCheck) { in.Scene.Chapters[1].Clock[1].FromSunrise = new(60) },
	}, { // Test 4: Two labels of a chapter at one time from sunrise.
		WantRules: []string{"S15"},
		Change:    func(in *SceneCheck) { in.Scene.Chapters[0].Clock[1].FromSunrise = new(0) },
	}, { // Test 5: A chapter that opens earlier than the last one ended.
		WantRules: []string{"S15"},
		Change:    func(in *SceneCheck) { in.Scene.Chapters[1].Clock[0].FromSunrise = new(90) },
	}, { // Test 6: A label with an hour.
		WantRules: []string{"S15"},
		Change:    func(in *SceneCheck) { in.Scene.Chapters[0].Clock[1].Text = "216 BC · 7 a.m." },
	}, { // Test 7: A label with a bare digit.
		WantRules: []string{"S15"},
		Change:    func(in *SceneCheck) { in.Scene.Chapters[0].Clock[1].Text = "216 BC · about 7" },
	}, { // Test 8: A caption with an hour.
		WantRules: []string{"S15"}, Change: say("At 7 a.m. the lines close."),
	}, { // Test 9: A caption with an hour and minutes.
		WantRules: []string{"S15"}, Change: say("By 10:30 the lines close."),
	}, { // Test 10: A caption with an hour in four digits.
		WantRules: []string{"S15"}, Change: say("By 0630 the lines close."),
	}, { // Test 11: A caption with a numbered hour.
		WantRules: []string{"S15"}, Change: say("After the 2nd hour the lines close."),
	}, { // Test 12: A caption with an hour in words.
		WantRules: []string{"S15"}, Change: say("At noon the lines close."),
	}, { // Test 13: A voice line with an hour the caption leaves out, which S22 stops too.
		WantRules: []string{"S22", "S15"},
		Change:    func(in *SceneCheck) { in.Scene.Chapters[1].Sentences[0].Say = "At 7 p.m. they close." },
	}, { // Test 14: A chapter title with an hour.
		WantRules: []string{"S15"},
		Change:    func(in *SceneCheck) { in.Scene.Chapters[1].Title = "The Lines at 7:15" },
	}, { // Test 15: Counts, years, and sources with digits pass.
		Change: say("In 216 BC 6,000 men passed 57,000 more in the afternoon, by Livy 22.46."),
	}, { // Test 16: The same caption passes when the clock gives hours.
		Change: func(in *SceneCheck) {
			for i := range in.Scene.Chapters {
				in.Scene.Chapters[i].Clock = nil
			}
			say("At 7 a.m. the lines close.")(in)
		},
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in := wordsCheck()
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
