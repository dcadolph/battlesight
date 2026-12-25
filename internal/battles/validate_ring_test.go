package battles

import (
	"fmt"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"
)

// ringScene returns the test scene with its blue brigade in the middle of a ring of the gray brigade
// and a second gray body, which closes from 15,500 to 17,000 ms and draws in by 19,000.
func ringScene() SceneCheck {
	in := testCheck()
	ch := &in.Scene.Chapters[0]
	makeRibbon(&ch.Pieces[0])
	makeRibbon(&ch.Pieces[1])
	ch.Pieces[1].Grain = "companies"
	far := Piece{
		ID: "gray-rear", Name: "Gray Reserve", Side: "c", Kind: "horse", Look: "troops", Sized: "class",
		Keys: []Key{{Lat: 39.8105, Lon: -77.236, Face: 90, Len: 300, Depth: 40, Row: "r-gray"}},
	}
	ch.Pieces = append(ch.Pieces, far)
	oval := Key{T: 17000, Lat: 39.813, Lon: -77.236, Face: 90, Len: 320, Depth: 120, Row: "r-gray"}
	small := oval
	small.T, small.Len, small.Depth = 19000, 260, 100
	ch.Ring = &Ring{
		ID: "ring", Come: [2]int{15500, 17000}, Keys: []Key{oval, small},
		Middle: RingMiddle{Piece: "blue", Thins: &[2]int{19000, 20000}},
		Arcs:   []RingArc{{Piece: "gray", From: 20}, {Piece: "gray-rear", From: 200}},
	}
	return in
}

// TestValidateRing checks that a ring of two bodies round a third passes, and that each way one can
// break a rule fails by that rule.
func TestValidateRing(t *testing.T) { //nolint:funlen // Test function.
	t.Parallel()
	tests := []struct {
		WantRules []string
		Change    func(ch *Chapter, r *Ring)
	}{{ // Test 0: Two arcs round a middle pass.
		Change: func(*Chapter, *Ring) {},
	}, { // Test 1: A ring whose middle stays passes.
		Change: func(_ *Chapter, r *Ring) { r.Middle.Thins = nil },
	}, { // Test 2: S24 a ring with a piece's id.
		WantRules: []string{"S24"}, Change: func(_ *Chapter, r *Ring) { r.ID = "blue" },
	}, { // Test 3: S24 a middle the chapter does not have.
		WantRules: []string{"S24"}, Change: func(_ *Chapter, r *Ring) { r.Middle.Piece = "green" },
	}, { // Test 4: S24 a middle that is no close body.
		WantRules: []string{"S24"}, Change: func(ch *Chapter, _ *Ring) { ch.Pieces[0].Grain = "parts" },
	}, { // Test 5: S24 one arc.
		WantRules: []string{"S24"}, Change: func(_ *Chapter, r *Ring) { r.Arcs = r.Arcs[:1] },
	}, { // Test 6: S24 a body that stands in it twice.
		WantRules: []string{"S24"}, Change: func(_ *Chapter, r *Ring) { r.Arcs[1].Piece = "gray" },
	}, { // Test 7: S24 an arc of the middle's own side.
		WantRules: []string{"S24"}, Change: func(ch *Chapter, _ *Ring) { ch.Pieces[2].Side = "u" },
	}, { // Test 8: S24 an arc that is no line of troops.
		WantRules: []string{"S24"}, Change: func(ch *Chapter, _ *Ring) { ch.Pieces[2].Look = "" },
	}, { // Test 9: S24 arcs out of order, so the last one also passes its start.
		WantRules: []string{"S24"}, Change: func(_ *Chapter, r *Ring) { r.Arcs[0].From, r.Arcs[1].From = 200, 190 },
	}, { // Test 10: S24 a second arc of 10 degrees.
		WantRules: []string{"S24"}, Change: func(_ *Chapter, r *Ring) { r.Arcs[0].From, r.Arcs[1].From = 0, 350 },
	}, { // Test 11: S24 a middle that thins before the ring has formed.
		WantRules: []string{"S24"}, Change: func(_ *Chapter, r *Ring) { r.Middle.Thins = &[2]int{16000, 18000} },
	}, { // Test 12: S24 no key by the time it has formed.
		WantRules: []string{"S24"}, Change: func(_ *Chapter, r *Ring) { r.Keys = r.Keys[1:] },
	}, { // Test 13: S24 an oval of no height.
		WantRules: []string{"S24"}, Change: func(_ *Chapter, r *Ring) { r.Keys[1].Depth = 0 },
	}, { // Test 14: S24 an oval with a loose key.
		WantRules: []string{"S24"}, Change: func(_ *Chapter, r *Ring) { r.Keys[1].Loose = 0.5 },
	}, { // Test 15: S24 a body that moves on its own once the ring has formed.
		WantRules: []string{"S24"}, Change: func(ch *Chapter, _ *Ring) {
			k := ch.Pieces[2].Keys[0]
			k.T = 18000
			ch.Pieces[2].Keys = append(ch.Pieces[2].Keys, k)
		},
	}, { // Test 16: S1 a ring that forms in under a second.
		WantRules: []string{"S1"}, Change: func(_ *Chapter, r *Ring) { r.Come[0] = 16500 },
	}, { // Test 17: S1 keys out of order.
		WantRules: []string{"S1"}, Change: func(_ *Chapter, r *Ring) { r.Keys[1].T = 17000 },
	}, { // Test 18: S2 a place far from the frame.
		WantRules: []string{"S2", "S4"}, Change: func(_ *Chapter, r *Ring) { r.Keys[1].Lat = 45 },
	}, { // Test 19: S3 a key with no source.
		WantRules: []string{"S3"}, Change: func(_ *Chapter, r *Ring) { r.Keys[1].Row = "" },
	}, { // Test 20: S4 an edge that jumps.
		WantRules: []string{"S4"}, Change: func(_ *Chapter, r *Ring) { r.Keys[1].T = 17050 },
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in := ringScene()
			ch := &in.Scene.Chapters[0]
			test.Change(ch, ch.Ring)
			if diff := cmp.Diff(test.WantRules, rulesOf(in), cmpopts.EquateEmpty()); diff != "" {
				t.Errorf("rules mismatch (-want +got):\n%s\nproblems: %v", diff, ValidateScene(in))
			}
		})
	}
}

// TestValidateLeaks checks that men may get out through a ring's seams, and that each way a leak can go
// wrong fails by its rule.
func TestValidateLeaks(t *testing.T) {
	t.Parallel()
	good := RingLeak{Seam: 1, From: 17500, Ms: 2000, Reach: 100, Row: "r-blue"}
	tests := []struct {
		WantRules []string
		Change    func(l *RingLeak)
	}{{ // Test 0: A leak through a free seam passes.
		Change: func(*RingLeak) {},
	}, { // Test 1: S24 a seam the ring does not have.
		WantRules: []string{"S24"}, Change: func(l *RingLeak) { l.Seam = 2 },
	}, { // Test 2: S24 a seam that already leaks.
		WantRules: []string{"S24"}, Change: func(l *RingLeak) { l.Seam = 0 },
	}, { // Test 3: S24 a leak before the ring has formed.
		WantRules: []string{"S24"}, Change: func(l *RingLeak) { l.From = 16000 },
	}, { // Test 4: S24 a leak that stays inside.
		WantRules: []string{"S24"}, Change: func(l *RingLeak) { l.Reach = 0 },
	}, { // Test 5: S1 a leak too short to see.
		WantRules: []string{"S1"}, Change: func(l *RingLeak) { l.Ms = 900 },
	}, { // Test 6: S1 a leak past the chapter's end.
		WantRules: []string{"S1"}, Change: func(l *RingLeak) { l.Ms = 60000 },
	}, { // Test 7: S3 a leak with no source.
		WantRules: []string{"S3"}, Change: func(l *RingLeak) { l.Row = "" },
	}, { // Test 8: S4 men who run too fast.
		WantRules: []string{"S4"}, Change: func(l *RingLeak) { l.Reach = 400 },
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in, leak := ringScene(), good
			test.Change(&leak)
			in.Scene.Chapters[0].Ring.Leaks = []RingLeak{
				{Seam: 0, From: 17200, Ms: 2000, Reach: 100, Row: "r-blue"}, leak,
			}
			if diff := cmp.Diff(test.WantRules, rulesOf(in), cmpopts.EquateEmpty()); diff != "" {
				t.Errorf("rules mismatch (-want +got):\n%s\nproblems: %v", diff, ValidateScene(in))
			}
		})
	}
}

// TestValidateBreaks checks that part of a close body's lines may break, and that each way a break can
// go wrong fails by its rule.
func TestValidateBreaks(t *testing.T) {
	t.Parallel()
	whole := [2]float64{0, 1}
	tests := []struct {
		WantRules []string
		Grain     string
		Break     RibbonBreak
	}{{ // Test 0: One flank breaks.
		Break: RibbonBreak{From: 11000, To: 14000, Part: [2]float64{0, 0.4}, Row: "r-blue"},
	}, { // Test 1: S1 a break that ends before it starts.
		WantRules: []string{"S1"}, Break: RibbonBreak{From: 14000, To: 11000, Part: whole, Row: "r-blue"},
	}, { // Test 2: S23 a stretch past the end of the front.
		WantRules: []string{"S23"}, Break: RibbonBreak{From: 11000, To: 14000, Part: [2]float64{0.5, 1.2}, Row: "r-blue"},
	}, { // Test 3: S3 a break with no source.
		WantRules: []string{"S3"}, Break: RibbonBreak{From: 11000, To: 14000, Part: whole},
	}, { // Test 4: S23 a break in a body with no lines.
		WantRules: []string{"S23"}, Grain: "parts", Break: RibbonBreak{From: 11000, To: 14000, Part: whole, Row: "r-blue"},
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in := testCheck()
			ps := in.Scene.Chapters[0].Pieces
			makeRibbon(&ps[0])
			makeRibbon(&ps[1])
			if test.Grain != "" {
				ps[0].Grain = test.Grain
			}
			ps[0].Breaks = []RibbonBreak{test.Break}
			if diff := cmp.Diff(test.WantRules, rulesOf(in), cmpopts.EquateEmpty()); diff != "" {
				t.Errorf("rules mismatch (-want +got):\n%s\nproblems: %v", diff, ValidateScene(in))
			}
		})
	}
}

// TestShiftRing checks that a shift moves every time of a ring and of a break, and leaves the input
// alone.
func TestShiftRing(t *testing.T) {
	t.Parallel()
	in := ringScene().Scene
	in.Chapters[0].Pieces[0].Breaks = []RibbonBreak{{From: 8000, To: 12000, Part: [2]float64{0, 1}}}
	in.Chapters[0].Ring.Leaks = []RingLeak{{From: 18000, Ms: 1500}}
	out, err := ShiftScene(in, Shift{Chapter: "c1", Sentence: 1, Ms: 500})
	if err != nil {
		t.Fatalf("shift: %v", err)
	}
	r, b, was := out.Chapters[0].Ring, out.Chapters[0].Pieces[0].Breaks[0], in.Chapters[0].Ring
	got := []int{r.Come[0], r.Come[1], r.Keys[0].T, r.Keys[1].T, r.Middle.Thins[0], r.Middle.Thins[1],
		b.From, b.To, r.Leaks[0].From, was.Come[0], was.Middle.Thins[0]}
	want := []int{16000, 17500, 17500, 19500, 19500, 20500, 8000, 12500, 18500, 15500, 19000}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("times mismatch (-want +got):\n%s", diff)
	}
}
