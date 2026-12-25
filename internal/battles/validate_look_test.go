package battles

import (
	"fmt"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"
)

// TestValidateLook checks that a body may ask for a look that goes with its kind, and that each way
// one can break a rule fails by that rule.
func TestValidateLook(t *testing.T) {
	t.Parallel()
	tests := []struct {
		WantRules []string
		Change    func(blue, gray *Piece)
	}{{ // Test 0: Two bodies of horse with a look that fight pass.
		Change: func(_, _ *Piece) {},
	}, { // Test 1: One that breaks, with an edge to light, passes.
		Change: func(_, gray *Piece) {
			gray.Lit = [][2]int{{1000, 4000}}
			gray.States = append(gray.States, PieceState{Kind: "broken", From: 15500, To: 18000})
		},
	}, { // Test 2: Loose riders that fight pass.
		Change: func(blue, _ *Piece) { blue.Look = "riders" },
	}, { // Test 3: Light troops on foot that fight pass.
		Change: func(blue, gray *Piece) {
			blue.Kind, blue.Look, gray.Kind, gray.Look = "foot", "skirmishers", "foot", "skirmishers"
		},
	}, { // Test 4: S12 a body of horse with the look of light troops.
		WantRules: []string{"S12"}, Change: func(blue, _ *Piece) { blue.Look = "skirmishers" },
	}, { // Test 5: S12 a look the engine does not have.
		WantRules: []string{"S12"}, Change: func(blue, _ *Piece) { blue.Look = "knights" },
	}, { // Test 6: S12 a foot body with a look for horse.
		WantRules: []string{"S12"}, Change: func(blue, _ *Piece) { blue.Kind = "foot" },
	}, { // Test 7: S12 one rider with the look of a body.
		WantRules: []string{"S12"}, Change: func(blue, _ *Piece) { blue.Sized = figureSize },
	}, { // Test 8: S12 a body with a look that rocks as a line does.
		WantRules: []string{"S12"}, Change: func(_, gray *Piece) {
			gray.States = append(gray.States, PieceState{Kind: "waver", From: 11000, To: 14000, Sway: 3})
		},
	}, { // Test 9: S12 a body with a look that fires from part of its front.
		WantRules: []string{"S12"}, Change: func(_, gray *Piece) { gray.States[0].Firing = []float64{-0.5, 0} },
	}, { // Test 10: S12 a body with a look that splits as it breaks.
		WantRules: []string{"S12"}, Change: func(_, gray *Piece) {
			gray.States = append(gray.States, PieceState{Kind: "broken", From: 15500, To: 18000, Shards: 3})
		},
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in := testCheck()
			ps := in.Scene.Chapters[0].Pieces
			for i := range 2 {
				ps[i].Kind, ps[i].Look = "horse", "troops"
			}
			test.Change(&ps[0], &ps[1])
			if diff := cmp.Diff(test.WantRules, rulesOf(in), cmpopts.EquateEmpty()); diff != "" {
				t.Errorf("rules mismatch (-want +got):\n%s\nproblems: %v", diff, ValidateScene(in))
			}
		})
	}
}
