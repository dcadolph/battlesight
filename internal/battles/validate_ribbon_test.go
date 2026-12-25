package battles

import (
	"fmt"
	"math"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"
)

// makeRibbon turns a foot body of the test scene into a ribbon with a straight front, 300 m long
// and 40 m deep.
func makeRibbon(p *Piece) {
	p.Kind, p.Grain = ribbonKind, "files"
	for i := range p.Keys {
		setFront(&p.Keys[i], 0, 0, 0, 0)
	}
}

// setFront gives a key of a ribbon a front even about its middle: the meters ahead at its middle,
// and then at each point out to its ends.
func setFront(k *Key, mid, near, far, end float64) {
	k.Front = [][2]float64{{-150, end}, {-100, far}, {-50, near}, {0, mid}, {50, near}, {100, far}, {150, end}}
	k.Depths = []float64{40, 40, 40, 40, 40, 40, 40}
}

// addTurn makes a ribbon face its left from ms, the turn ending ms after its last key.
func addTurn(p *Piece, ms int) {
	k := p.Keys[len(p.Keys)-1]
	k.T, k.Faces = k.T+ms, "left"
	p.Keys = append(p.Keys, k)
}

// TestValidateRibbon checks that two enemy ribbons that meet front to front pass, and that each way
// one can break a rule fails by that rule.
func TestValidateRibbon(t *testing.T) { //nolint:funlen // Test function.
	t.Parallel()
	tests := []struct {
		WantRules []string
		Change    func(blue, gray *Piece)
	}{{ // Test 0: Two ribbons that fight 127 m apart pass.
		Change: func(_, _ *Piece) {},
	}, { // Test 1: A front that bows out to the enemy and does not reach him passes.
		Change: func(blue, _ *Piece) { setFront(&blue.Keys[1], 120, 90, 40, 0) },
	}, { // Test 2: S23 a front that bows out through the enemy's, in a fight.
		WantRules: []string{"S23"}, Change: func(blue, _ *Piece) {
			k := blue.Keys[1]
			k.T = 11500
			setFront(&k, 180, 120, 40, 0)
			blue.Keys = append(blue.Keys, k)
			k.T = 13500
			setFront(&k, 0, 0, 0, 0)
			blue.Keys = append(blue.Keys, k)
		},
	}, { // Test 3: Such a front passes while the enemy does not show.
		Change: func(blue, gray *Piece) {
			setFront(&blue.Keys[1], 180, 120, 40, 0)
			gray.Alpha = [][2]float64{{0, 1}, {1000, 1}, {1500, 0}}
			gray.States = nil
		},
	}, { // Test 4: S23 and S5 a small body that stands inside its enemy, whose fronts never cross.
		WantRules: []string{"S23", "S5"}, Change: func(blue, gray *Piece) {
			blue.Keys, gray.Keys = blue.Keys[:1], gray.Keys[:1]
			blue.Keys[0].Depth, blue.Keys[0].Depths = 200, []float64{200, 200, 200, 200, 200, 200, 200}
			gray.Keys[0].Lat, gray.Keys[0].Len = blue.Keys[0].Lat-0.0005, 60
			for i := range gray.Keys[0].Front {
				gray.Keys[0].Front[i][0] /= 5
			}
		},
	}, { // Test 5: A small body in the hollow of a crescent overlaps nothing, though its place is inside.
		Change: func(blue, gray *Piece) {
			blue.Keys, gray.Keys = blue.Keys[:1], gray.Keys[:1]
			setFront(&blue.Keys[0], -150, -120, -60, 40)
			gray.Keys[0].Lat, gray.Keys[0].Len = blue.Keys[0].Lat, 30
			for i := range gray.Keys[0].Front {
				gray.Keys[0].Front[i][0] /= 10
				gray.Keys[0].Front[i][1] = 30
			}
		},
	}, { // Test 6: S4 a front that jumps while its place holds.
		WantRules: []string{"S4"}, Change: func(blue, _ *Piece) {
			k := blue.Keys[1]
			k.T += 100
			setFront(&k, -40, 0, 0, 0)
			blue.Keys = append(blue.Keys, k)
		},
	}, { // Test 7: A body that turns to its left in place and then steps off passes.
		Change: func(blue, _ *Piece) {
			addTurn(blue, 1500)
			k := blue.Keys[len(blue.Keys)-1]
			k.T, k.Lon = k.T+3000, k.Lon-0.0004
			blue.Keys = append(blue.Keys, k)
		},
	}, { // Test 8: S23 a turn too quick for its light line.
		WantRules: []string{"S23"}, Change: func(blue, _ *Piece) { addTurn(blue, 1400) },
	}, { // Test 9: S23 a body that turns as it steps off.
		WantRules: []string{"S23"}, Change: func(blue, _ *Piece) {
			addTurn(blue, 1500)
			blue.Keys[len(blue.Keys)-1].Lon -= 0.0004
		},
	}, { // Test 10: S23 a side no body has.
		WantRules: []string{"S23"}, Change: func(blue, _ *Piece) {
			addTurn(blue, 1500)
			blue.Keys[len(blue.Keys)-1].Faces = "rear"
		},
	}, { // Test 11: S23 a front of six points.
		WantRules: []string{"S23"}, Change: func(blue, _ *Piece) { blue.Keys[0].Front = blue.Keys[0].Front[:6] },
	}, { // Test 12: S23 a ribbon with no depths.
		WantRules: []string{"S23"}, Change: func(blue, _ *Piece) { blue.Keys[0].Depths = nil },
	}, { // Test 13: S23 points that double back.
		WantRules: []string{"S23"}, Change: func(blue, _ *Piece) { blue.Keys[0].Front[3][0] = -60 },
	}, { // Test 14: S23 a depth of nothing.
		WantRules: []string{"S23"}, Change: func(blue, _ *Piece) { blue.Keys[0].Depths[2] = 0 },
	}, { // Test 15: S23 a len that is not its points' span.
		WantRules: []string{"S23"}, Change: func(blue, _ *Piece) { blue.Keys[1].Len = 320 },
	}, { // Test 16: S23 a depth that is not its deepest.
		WantRules: []string{"S23"}, Change: func(blue, _ *Piece) { blue.Keys[1].Depth = 50 },
	}, { // Test 17: S23 a grain it cannot show.
		WantRules: []string{"S23"}, Change: func(blue, _ *Piece) { blue.Grain = "crowd" },
	}, { // Test 18: S23 a foot body with a front of points.
		WantRules: []string{"S23"}, Change: func(blue, _ *Piece) { blue.Kind, blue.Grain = "foot", "" },
	}, { // Test 19: S23 a foot body with a grain.
		WantRules: []string{"S23"}, Change: func(blue, _ *Piece) {
			blue.Kind = "foot"
			for i := range blue.Keys {
				blue.Keys[i].Front, blue.Keys[i].Depths = nil, nil
			}
		},
	}, { // Test 20: S23 a ribbon that rocks as a line does.
		WantRules: []string{"S23"}, Change: func(_, gray *Piece) {
			gray.States = append(gray.States, PieceState{Kind: "waver", From: 11000, To: 14000, Sway: 3})
		},
	}, { // Test 21: S23 a ribbon that fires from part of its front.
		WantRules: []string{"S23"}, Change: func(_, gray *Piece) { gray.States[0].Firing = []float64{-0.5, 0} },
	}, { // Test 22: A ribbon that breaks, with an edge to light, passes.
		Change: func(_, gray *Piece) {
			gray.Lit = [][2]int{{1000, 4000}}
			gray.States = append(gray.States, PieceState{Kind: "broken", From: 15500, To: 18000})
		},
	}, { // Test 23: A body of files that closes up from an open gap passes.
		Change: func(blue, _ *Piece) { blue.Grain, blue.Keys[0].Gap = "files", 0.5 },
	}, { // Test 24: S23 a gap with no company left between.
		WantRules: []string{"S23"}, Change: func(blue, _ *Piece) { blue.Keys[0].Gap = 0.9 },
	}, { // Test 25: S23 a gap in a solid body.
		WantRules: []string{"S23"}, Change: func(blue, _ *Piece) {
			blue.Grain, blue.Keys[0].Gap = "parts", 0.5
		},
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in := testCheck()
			ps := in.Scene.Chapters[0].Pieces
			makeRibbon(&ps[0])
			makeRibbon(&ps[1])
			test.Change(&ps[0], &ps[1])
			if diff := cmp.Diff(test.WantRules, rulesOf(in), cmpopts.EquateEmpty()); diff != "" {
				t.Errorf("rules mismatch (-want +got):\n%s\nproblems: %v", diff, ValidateScene(in))
			}
		})
	}
}

// TestRibbonCurve checks the curve through seven uneven points against the figures the stage's own
// test holds, so the rule and the picture read one front.
func TestRibbonCurve(t *testing.T) {
	t.Parallel()
	got := ribbonCurve([]float64{-420, -300, -150, 0, 130, 290, 420}, []float64{0, 60, 150, 190, 140, 70, -10})
	if len(got) != 49 {
		t.Fatalf("curve has %d steps, want 49", len(got))
	}
	want := map[int]float64{
		0: 0, 4: 29, 8: 60, 12: 107.083, 20: 179.667, 24: 190, 29: 162.656, 44: 31.944, 48: -10,
	}
	for k, w := range want {
		if math.Abs(got[k]-w) > 0.001 {
			t.Errorf("step %d is %.3f, want %.3f", k, got[k], w)
		}
	}
}

// TestRibbonAt checks that a ribbon's points ease between keys as its place does, that along runs
// to the left of its facing, and that its far edge stands back from its front.
func TestRibbonAt(t *testing.T) {
	t.Parallel()
	frame := LatLon{39.81, -77.24}
	from := Key{T: 0, Lat: 39.81, Lon: -77.24, Face: 0, Len: 300, Depth: 40}
	to := from
	to.T = 1000
	setFront(&from, 0, 0, 0, 0)
	setFront(&to, 80, 80, 80, 80)
	p := Piece{Kind: ribbonKind, Keys: []Key{from, to}}
	tests := []struct {
		T     int
		WantX float64
	}{
		{T: 0, WantX: 0},     // Test 0: At the first key.
		{T: 250, WantX: 10},  // Test 1: A quarter in, eased to an eighth.
		{T: 500, WantX: 40},  // Test 2: Halfway.
		{T: 2000, WantX: 80}, // Test 3: After the last key.
	}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			front, rear := ribbonAt(frame, p, test.T)
			for i := range front {
				y := -150 + 300*float64(i)/float64(len(front)-1)
				if math.Hypot(front[i][0]-test.WantX, front[i][1]-y) > 1e-6 ||
					math.Hypot(rear[i][0]-(test.WantX-40), rear[i][1]-y) > 1e-6 {
					t.Fatalf("step %d is %v to %v, want x %.0f and y %.1f", i, front[i], rear[i], test.WantX, y)
				}
			}
			if area := partsArea(bodyParts(frame, p, test.T)); math.Abs(area-12000) > 1e-6 {
				t.Errorf("body covers %.1f square meters, want 12000", area)
			}
		})
	}
}

// TestValidateRibbonColors checks that each color a side gives its ribbons is written as #rrggbb.
func TestValidateRibbonColors(t *testing.T) {
	t.Parallel()
	tests := []struct {
		WantRules []string
		Side      SceneSide
	}{
		// Test 0: Three colors written in full pass.
		{Side: SceneSide{Name: "Union", Edge: "#1E0A26", Light: "#E3CDEE", Second: "#B98BD0"}},
		// Test 1: S12 an edge by name.
		{WantRules: []string{"S12"}, Side: SceneSide{Name: "Union", Edge: "black"}},
		// Test 2: S12 a light written short.
		{WantRules: []string{"S12"}, Side: SceneSide{Name: "Union", Light: "#fff"}},
		// Test 3: S12 a second tone with no sign before it.
		{WantRules: []string{"S12"}, Side: SceneSide{Name: "Union", Second: "B98BD0"}},
	}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in := testCheck()
			in.Scene.Sides["u"] = test.Side
			if diff := cmp.Diff(test.WantRules, rulesOf(in), cmpopts.EquateEmpty()); diff != "" {
				t.Errorf("rules mismatch (-want +got):\n%s\nproblems: %v", diff, ValidateScene(in))
			}
		})
	}
}
