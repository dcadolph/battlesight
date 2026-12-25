package battles

import (
	"fmt"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"
)

// TestValidateChart checks that a size chart of two sides passes, and that each thing it needs is
// asked for.
func TestValidateChart(t *testing.T) {
	t.Parallel()
	tests := []struct {
		WantRules []string
		Change    func(c *SizeChart)
	}{{ // Test 0: Two sides, foot and horse, pass.
		Change: func(*SizeChart) {},
	}, { // Test 1: S1 a chart that ends after its chapter.
		WantRules: []string{"S1"}, Change: func(c *SizeChart) { c.To = 100000000 },
	}, { // Test 2: S1 a body that comes in once the chart is gone.
		WantRules: []string{"S1"}, Change: func(c *SizeChart) { c.Bodies[1].At = c.To },
	}, { // Test 3: S3 a number with no row and no ruling.
		WantRules: []string{"S3"}, Change: func(c *SizeChart) { c.Bodies[0].Row = "" },
	}, { // Test 4: S25 a side that is not in the scene.
		WantRules: []string{"S25"}, Change: func(c *SizeChart) { c.Bodies[1].Side = "x" },
	}, { // Test 5: S25 a kind the chart has no row for.
		WantRules: []string{"S25"}, Change: func(c *SizeChart) { c.Bodies[1].Kind = "guns" },
	}, { // Test 6: S25 nobody in a body.
		WantRules: []string{"S25"}, Change: func(c *SizeChart) { c.Bodies[1].People = 0 },
	}, { // Test 7: S25 two bodies of a kind on one side, and one side alone.
		WantRules: []string{"S25"}, Change: func(c *SizeChart) { c.Bodies[1].Side = "u" },
	}, { // Test 8: S25 one body deeper than the other of its kind.
		WantRules: []string{"S25"}, Change: func(c *SizeChart) { c.Bodies[1].Deep = 200 },
	}, { // Test 9: S25 no ground a person.
		WantRules: []string{"S25"}, Change: func(c *SizeChart) { c.PersonM2 = 0 },
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in := testCheck()
			c := &SizeChart{From: 2000, To: 9000, PersonM2: 8, Bodies: []SizeBody{
				{Name: "One", Side: "u", Kind: "foot", People: 8000, Deep: 100, At: 3000, Row: "r-mark"},
				{Name: "Two", Side: "c", Kind: "foot", People: 4000, Deep: 100, At: 4000, Row: "r-mark"},
			}}
			test.Change(c)
			in.Scene.Chapters[0].Chart = c
			if diff := cmp.Diff(test.WantRules, failedRules(in), cmpopts.EquateEmpty()); diff != "" {
				t.Errorf("rules mismatch (-want +got):\n%s\nproblems: %v", diff, ValidateScene(in))
			}
		})
	}
}
