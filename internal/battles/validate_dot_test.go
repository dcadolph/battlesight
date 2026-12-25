package battles

import (
	"fmt"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"
)

// TestValidateDot checks that a dot mark passes in a side's color, and that it fails with no side
// of the scene and another mark fails with one.
func TestValidateDot(t *testing.T) {
	t.Parallel()
	tests := []struct {
		WantRules []string
		Change    func(m *Mark)
	}{{ // Test 0: A dot in a side's color passes.
		Change: func(*Mark) {},
	}, { // Test 1: A dot about a person passes.
		Change: func(m *Mark) {
			m.Label, m.Labels = "Colonel", [][2]int{{12000, 16000}}
			m.Person = &Person{Name: "A. Colonel", Link: "https://example.org/b"}
		},
	}, { // Test 2: S3 a dot with no row and no ruling.
		WantRules: []string{"S3"}, Change: func(m *Mark) { m.Row = "" },
	}, { // Test 3: S13 a dot with no side.
		WantRules: []string{"S13"}, Change: func(m *Mark) { m.Side = "" },
	}, { // Test 4: S13 a dot of a side that is not in the scene.
		WantRules: []string{"S13"}, Change: func(m *Mark) { m.Side = "x" },
	}, { // Test 5: S13 another kind of mark with a side.
		WantRules: []string{"S13"}, Change: func(m *Mark) { m.Kind = "fell" },
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in := testCheck()
			m := Mark{ID: "m3", Kind: "dot", Side: "u", At: LatLon{39.812, -77.2365}, T: 12000, Row: "r-mark"}
			test.Change(&m)
			in.Scene.Chapters[0].Marks = append(in.Scene.Chapters[0].Marks, m)
			if diff := cmp.Diff(test.WantRules, failedRules(in), cmpopts.EquateEmpty()); diff != "" {
				t.Errorf("rules mismatch (-want +got):\n%s\nproblems: %v", diff, ValidateScene(in))
			}
		})
	}
}
