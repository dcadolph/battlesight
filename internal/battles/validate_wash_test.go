package battles

import (
	"fmt"
	"slices"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"
)

// failedRules returns each rule that a scene fails, once, in the order the checker reports them.
func failedRules(in SceneCheck) []string {
	var got []string
	for _, p := range ValidateScene(in) {
		if !slices.Contains(got, p.Rule) {
			got = append(got, p.Rule)
		}
	}
	return got
}

// TestValidateWash checks that a wash passes and that each control on it fails by its own rule
// alone.
func TestValidateWash(t *testing.T) {
	t.Parallel()
	tests := []struct {
		WantRules []string
		Change    func(e *Effect)
	}{{ // Test 0: A wash that stays to the chapter's end passes.
		Change: func(*Effect) {},
	}, { // Test 1: A wash that fades out passes.
		Change: func(e *Effect) { e.Ms = 5000 },
	}, { // Test 2: A wash on an owner ruling passes.
		Change: func(e *Effect) { e.Row, e.Ruling = "", "test ruling" },
	}, { // Test 3: S3 a wash with no row and no ruling.
		WantRules: []string{"S3"}, Change: func(e *Effect) { e.Row = "" },
	}, { // Test 4: S13 a wash in the color of no side.
		WantRules: []string{"S13"}, Change: func(e *Effect) { e.Side = "x" },
	}, { // Test 5: S13 a wash over a line.
		WantRules: []string{"S13"}, Change: func(e *Effect) { e.Route = e.Route[:2] },
	}, { // Test 6: S13 a wash whose outline crosses itself.
		WantRules: []string{"S13"}, Change: func(e *Effect) {
			e.Route[2], e.Route[3] = e.Route[3], e.Route[2]
		},
	}, { // Test 7: S13 a wash that lasts under no time.
		WantRules: []string{"S13"}, Change: func(e *Effect) { e.Ms = -1 },
	}, { // Test 8: S13 a wash that rises like a tide.
		WantRules: []string{"S13"}, Change: func(e *Effect) {
			e.Rise = []SurfRise{{T: 3000, Route: e.Route}}
		},
	}, { // Test 9: S1 a wash past the chapter's end.
		WantRules: []string{"S1"}, Change: func(e *Effect) { e.Ms = 30000 },
	}, { // Test 10: S2 a wash that leaves the chapter's box.
		WantRules: []string{"S2"}, Change: func(e *Effect) { e.Route[1] = LatLon{41.2, -77.232} },
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in := testCheck()
			e := Effect{Kind: "wash", Side: "c", From: 2000, Row: "r-gray",
				Route: []LatLon{{39.816, -77.240}, {39.816, -77.232}, {39.810, -77.232}, {39.810, -77.240}}}
			test.Change(&e)
			in.Scene.Chapters[0].Effects = append(in.Scene.Chapters[0].Effects, e)
			if diff := cmp.Diff(test.WantRules, failedRules(in), cmpopts.EquateEmpty()); diff != "" {
				t.Errorf("rules mismatch (-want +got):\n%s\nproblems: %v", diff, ValidateScene(in))
			}
		})
	}
}
