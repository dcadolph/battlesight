package battles

import (
	"fmt"
	"slices"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"
)

// TestValidateDust checks that dust passes and that each control on it fails by its own rule
// alone.
func TestValidateDust(t *testing.T) {
	t.Parallel()
	tests := []struct {
		WantRules []string
		Change    func(e *Effect)
	}{{ // Test 0: Good dust passes.
		Change: func(*Effect) {},
	}, { // Test 1: Dust on an owner ruling passes.
		Change: func(e *Effect) { e.Row, e.Ruling = "", "test ruling" },
	}, { // Test 2: Dust along a bent line passes.
		Change: func(e *Effect) { e.Route = append(e.Route, LatLon{39.809, -77.230}) },
	}, { // Test 3: S3 dust with no row and no ruling.
		WantRules: []string{"S3"}, Change: func(e *Effect) { e.Row = "" },
	}, { // Test 4: S13 dust that rises at one point.
		WantRules: []string{"S13"}, Change: func(e *Effect) { e.Route = e.Route[:1] },
	}, { // Test 5: S13 dust that drifts toward no point.
		WantRules: []string{"S13"}, Change: func(e *Effect) { e.At = nil },
	}, { // Test 6: S13 dust that goes nowhere.
		WantRules: []string{"S13"}, Change: func(e *Effect) { e.At = &LatLon{39.8102, -77.236} },
	}, { // Test 7: S13 dust that lasts no time.
		WantRules: []string{"S13"}, Change: func(e *Effect) { e.Ms = 0 },
	}, { // Test 8: S13 dust that rises like a tide.
		WantRules: []string{"S13"}, Change: func(e *Effect) {
			e.Rise = []SurfRise{{T: 3000, Route: e.Route}}
		},
	}, { // Test 9: S1 dust past the chapter's end.
		WantRules: []string{"S1"}, Change: func(e *Effect) { e.Ms = 30000 },
	}, { // Test 10: S2 dust that drifts out of the chapter's box.
		WantRules: []string{"S2"}, Change: func(e *Effect) { e.At = &LatLon{41.2, -77.236} },
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in := testCheck()
			e := Effect{Kind: "dust", Route: []LatLon{{39.810, -77.240}, {39.810, -77.232}},
				At: &LatLon{39.816, -77.236}, From: 2000, Ms: 15000, Row: "r-blue"}
			test.Change(&e)
			in.Scene.Chapters[0].Effects = append(in.Scene.Chapters[0].Effects, e)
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
