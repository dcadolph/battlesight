package battles

import (
	"math"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"
)

// planScenesDir holds the curated scenes, whose plans the tests lay on the ground.
const planScenesDir = "../../data/scenes"

// readTestPlan reads a curated battle's plan.
func readTestPlan(t *testing.T, id string) Plan {
	t.Helper()
	p, ok, err := ReadPlan(filepath.Join(planScenesDir, id, planFileName))
	if err != nil || !ok {
		t.Fatalf("read plan: %v %v", ok, err)
	}
	return p
}

// planScene returns a scene of three chapters whose bodies stand where the plan puts them.
func planScene(p Plan) Scene {
	sc := Scene{
		Frame: p.Placing.Origin,
		Sides: map[string]SceneSide{"r": {Name: "Rome"}, "c": {Name: "Carthage"}},
	}
	for i := range 3 {
		ch := Chapter{ID: "chapter-" + strconv.Itoa(i+1)}
		for id, u := range p.Units {
			piece := Piece{ID: id, Side: u.Side}
			for _, k := range p.ChapterKeys(id, i) {
				piece.Keys = append(piece.Keys,
					Key{T: k.T, Lat: k.Lat, Lon: k.Lon, Face: k.Face, Len: k.Len, Depth: k.Depth})
			}
			switch {
			case len(piece.Keys) == 0:
			case u.Kind == "ring":
				ch.Ring = &Ring{ID: id, Keys: piece.Keys}
			default:
				ch.Pieces = append(ch.Pieces, piece)
			}
		}
		slices.SortFunc(ch.Pieces, func(a, b Piece) int { return strings.Compare(a.ID, b.ID) })
		sc.Chapters = append(sc.Chapters, ch)
	}
	return sc
}

// TestPlanPlacing checks that a placing turns plan meters into ground and back, by hand-worked
// points.
func TestPlanPlacing(t *testing.T) {
	t.Parallel()
	north := PlanPlacing{Origin: LatLon{41, 16}, Up: 0}
	east := PlanPlacing{Origin: LatLon{41, 16}, Up: 90}
	lon := func(m float64) float64 { return 16 + m/(metersPerDegLon*math.Cos(41*math.Pi/180)) }
	lat := func(m float64) float64 { return 41 + m/metersPerDegLat }
	tests := []struct {
		At       PlanPoint
		Want     LatLon
		Placing  PlanPlacing
		Way      float64
		WantFace float64
	}{{ // Test 0: With up at north, along the line is east.
		Placing: north, At: PlanPoint{1000, 0}, Want: LatLon{41, lon(1000)}, Way: 0, WantFace: 0,
	}, { // Test 1: With up at north, up the plan is north.
		Placing: north, At: PlanPoint{0, 1000}, Want: LatLon{lat(1000), 16}, Way: 90, WantFace: 90,
	}, { // Test 2: With up at east, along the line is south.
		Placing: east, At: PlanPoint{1000, 0}, Want: LatLon{lat(-1000), 16}, Way: 0, WantFace: 270,
	}, { // Test 3: With up at east, up the plan is east.
		Placing: east, At: PlanPoint{0, 1000}, Want: LatLon{41, lon(1000)}, Way: 90, WantFace: 0,
	}}
	near := cmpopts.EquateApprox(0, 1e-9)
	for i, tt := range tests {
		t.Run(strconv.Itoa(i), func(t *testing.T) {
			t.Parallel()
			got := tt.Placing.LatLon(tt.At)
			if diff := cmp.Diff(tt.Want, got, near); diff != "" {
				t.Errorf("place mismatch (-want +got):\n%s", diff)
			}
			if diff := cmp.Diff(tt.At, tt.Placing.Point(got), cmpopts.EquateApprox(0, 1e-6)); diff != "" {
				t.Errorf("point mismatch (-want +got):\n%s", diff)
			}
			if diff := cmp.Diff(tt.WantFace, tt.Placing.Face(tt.Way), near); diff != "" {
				t.Errorf("face mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

// TestPlanUnitPlaced checks a body's key in a scene key's terms, for a body that faces down the plan
// and one that faces up it.
func TestPlanUnitPlaced(t *testing.T) {
	t.Parallel()
	placing := PlanPlacing{Origin: LatLon{41, 16}, Up: 0}
	bow := PlanKey{
		Front:  []PlanPoint{{0, 0}, {10, 5}, {20, 8}, {30, 9}, {40, 8}, {50, 5}, {70, 0}},
		Depths: []float64{1, 2, 3, 4, 5, 6, 7},
	}
	tests := []struct {
		Want    PlacedKey
		Unit    PlanUnit
		Key     PlanKey
		WantOut bool
	}{{ // Test 0: A body whose rear is up faces down, and its right end is the plan's first point.
		Unit: PlanUnit{Behind: "up"}, Key: bow, WantOut: true,
		Want: PlacedKey{
			Face: 270, Len: 70, Depth: 7, Depths: []float64{1, 2, 3, 4, 5, 6, 7},
			Front: [][2]float64{{-30, 9}, {-20, 4}, {-10, 1}, {0, 0}, {10, 1}, {20, 4}, {40, 9}},
		},
	}, { // Test 1: A body whose rear is down faces up, and its right end is the plan's last point.
		Unit: PlanUnit{Behind: "down"}, Key: bow, WantOut: true,
		Want: PlacedKey{
			Face: 90, Len: 70, Depth: 7, Depths: []float64{7, 6, 5, 4, 3, 2, 1},
			Front: [][2]float64{{-40, -9}, {-20, -4}, {-10, -1}, {0, 0}, {10, -1}, {20, -4}, {30, -9}},
		},
	}, { // Test 2: A turned rectangle faces as far round as it is turned.
		Unit: PlanUnit{Behind: "down"}, Key: PlanKey{Wide: 300, Deep: 90, Turn: 8}, WantOut: true,
		Want: PlacedKey{Face: 98, Len: 300, Depth: 90},
	}, { // Test 3: An oval is as wide and as high as its whole width and height, and stands up the plan.
		Unit: PlanUnit{}, Key: PlanKey{Oval: PlanPoint{600, 200}}, WantOut: true,
		Want: PlacedKey{Face: 90, Len: 1200, Depth: 400},
	}, { // Test 4: An oval of no size is gone.
		Unit: PlanUnit{}, Key: PlanKey{},
	}}
	for i, tt := range tests {
		t.Run(strconv.Itoa(i), func(t *testing.T) {
			t.Parallel()
			got, ok := tt.Unit.Placed(placing, tt.Key)
			if ok != tt.WantOut {
				t.Fatalf("placed: got %v, want %v", ok, tt.WantOut)
			}
			got.Lat, got.Lon = 0, 0
			if diff := cmp.Diff(tt.Want, got); diff != "" {
				t.Errorf("key mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

// TestPlanMovesAsOne checks that the placing moves the whole plan as one piece: every two bodies stay
// as far apart on the ground as on the plan, and every body turns by the same angle.
func TestPlanMovesAsOne(t *testing.T) {
	t.Parallel()
	p := readTestPlan(t, "cannae-216bc")
	type body struct {
		At   PlanPoint
		Land PlacedKey
		Way  float64
	}
	var all []body
	for _, u := range p.Units {
		way := 90.0
		if u.Behind == "up" {
			way = 270
		}
		for _, ks := range u.Keys {
			for _, k := range ks {
				land, ok := u.Placed(p.Placing, k)
				if !ok {
					continue
				}
				at := k.At
				if n := len(k.Front); n > 0 {
					at = k.Front[n/2]
				}
				all = append(all, body{At: at, Land: land, Way: way + k.Turn})
			}
		}
	}
	if len(all) < 30 {
		t.Fatalf("read %d keys, under 30", len(all))
	}
	for i, a := range all {
		if turned := math.Remainder(a.Way-a.Land.Face-p.Placing.Up, 360); math.Abs(turned) > 1e-9 {
			t.Errorf("key %d turned %.3f degrees off the plan's turn", i, turned)
		}
		for j, b := range all[:i] {
			plan := math.Hypot(a.At[0]-b.At[0], a.At[1]-b.At[1])
			land := distanceM(LatLon{a.Land.Lat, a.Land.Lon}, LatLon{b.Land.Lat, b.Land.Lon})
			// A map's meters stretch a little from one latitude to the next, by 1 m in over 4 km here.
			if math.Abs(plan-land) > max(planNearM, plan/4000) {
				t.Errorf("keys %d and %d stand %.1f m apart on the ground and %.1f on the plan", i, j, land, plan)
			}
		}
	}
}

// TestValidatePlan checks that bodies standing where the plan puts them pass, and that a body moved
// or turned on its own, a placing past its limits, and a broken front each fail by their rule.
func TestValidatePlan(t *testing.T) { //nolint:funlen // Test function.
	t.Parallel()
	tests := []struct {
		Break     func(p *Plan, sc *Scene)
		WantRules []string
	}{{ // Test 0: Every body stands where the plan puts it.
		Break: func(*Plan, *Scene) {},
	}, { // Test 1: One body moved 20 m on its own.
		Break: func(_ *Plan, sc *Scene) {
			sc.Chapters[1].Pieces[0].Keys[0].Lat += 20 / metersPerDegLat
		},
		WantRules: []string{"P3"},
	}, { // Test 2: One body turned by one degree on its own.
		Break: func(_ *Plan, sc *Scene) {
			sc.Chapters[2].Pieces[1].Keys[0].Face++
		},
		WantRules: []string{"P3"},
	}, { // Test 3: A body the plan does not have.
		Break: func(_ *Plan, sc *Scene) {
			sc.Chapters[0].Pieces[0].ID = "elephants"
		},
		WantRules: []string{"P3"},
	}, { // Test 4: A slide past 1 km.
		Break: func(p *Plan, _ *Scene) {
			p.Placing.SlideM = 1200
		},
		WantRules: []string{"P1"},
	}, { // Test 5: An up that is not the start's with the turn.
		Break: func(p *Plan, sc *Scene) {
			p.Placing.TurnDeg = 5
		},
		WantRules: []string{"P1"},
	}, { // Test 6: A point farther from the start than its slide and bank.
		Break: func(p *Plan, _ *Scene) {
			p.Placing.Start[0] += 500 / metersPerDegLat
		},
		WantRules: []string{"P1"},
	}, { // Test 7: A front of six points.
		Break: func(p *Plan, sc *Scene) {
			k := &p.Units["legions"].Keys["1"][0]
			k.Front, k.Depths = k.Front[:6], k.Depths[:6]
			sc.Chapters[0].Pieces = nil
		},
		WantRules: []string{"P2"},
	}, { // Test 8: A side the scene does not have.
		Break: func(p *Plan, sc *Scene) {
			p.Units = map[string]PlanUnit{"legions": p.Units["legions"]}
			for i := range sc.Chapters {
				sc.Chapters[i].Pieces, sc.Chapters[i].Ring = nil, nil
			}
			sc.Sides = map[string]SceneSide{"c": {Name: "Carthage"}}
		},
		WantRules: []string{"P2"},
	}, { // Test 9: A ring drawn 10 m wider than the plan's.
		Break: func(_ *Plan, sc *Scene) {
			sc.Chapters[2].Ring.Keys[0].Len += 10
		},
		WantRules: []string{"P3"},
	}, { // Test 10: A ring moved 20 m on its own.
		Break: func(_ *Plan, sc *Scene) {
			sc.Chapters[2].Ring.Keys[1].Lat += 20 / metersPerDegLat
		},
		WantRules: []string{"P3"},
	}}
	for i, tt := range tests {
		t.Run(strconv.Itoa(i), func(t *testing.T) {
			t.Parallel()
			p := readTestPlan(t, "cannae-216bc")
			sc := planScene(p)
			tt.Break(&p, &sc)
			var got []string
			for _, q := range ValidatePlan(p, sc) {
				got = append(got, q.Rule)
			}
			if diff := cmp.Diff(tt.WantRules, got); diff != "" {
				t.Errorf("rules mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

// TestReadPlan checks a battle with no plan and a file that is not one.
func TestReadPlan(t *testing.T) {
	t.Parallel()
	if _, ok, err := ReadPlan(filepath.Join(planScenesDir, "gettysburg-1863", planFileName)); ok || err != nil {
		t.Errorf("no plan: got %v %v, want false and no error", ok, err)
	}
	_, _, err := ReadPlan(filepath.Join(planScenesDir, "gettysburg-1863", sceneFileName))
	if diff := cmp.Diff(ErrScene, err, cmpopts.EquateErrors()); diff != "" {
		t.Errorf("error mismatch (-want +got):\n%s", diff)
	}
}
