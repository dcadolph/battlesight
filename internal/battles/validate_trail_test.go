package battles

import (
	"fmt"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"
)

// TestValidateTrail checks that a body may leave a trail while it moves, and that each way one can go
// wrong fails by its rule.
func TestValidateTrail(t *testing.T) {
	t.Parallel()
	tests := []struct {
		WantRules []string
		Change    func(p *Piece)
	}{{ // Test 0: A body that leaves a trail while it moves passes.
		Change: func(*Piece) {},
	}, { // Test 1: S12 one person.
		WantRules: []string{"S12"}, Change: func(p *Piece) { p.Sized = figureSize },
	}, { // Test 2: S12 a wake and a trail.
		WantRules: []string{"S12"}, Change: func(p *Piece) { p.Wake = true },
	}, { // Test 3: S12 a trail that goes before it can be followed.
		WantRules: []string{"S12"}, Change: func(p *Piece) { p.Trail.Ms = 1900 },
	}, { // Test 4: S1 a trail that runs backward.
		WantRules: []string{"S1"}, Change: func(p *Piece) { p.Trail.To = p.Trail.From },
	}, { // Test 5: S1 a trail past the chapter's end.
		WantRules: []string{"S1"}, Change: func(p *Piece) { p.Trail.To = 90000 },
	}, { // Test 6: S12 a trail once the body has stopped.
		WantRules: []string{"S12"}, Change: func(p *Piece) {
			end := p.Keys[len(p.Keys)-1].T
			p.Trail.From, p.Trail.To = end, end+1000
		},
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in := testCheck()
			p := &in.Scene.Chapters[0].Pieces[0]
			p.Trail = &Trail{From: p.Keys[0].T, To: p.Keys[1].T, Ms: 5000}
			test.Change(p)
			if diff := cmp.Diff(test.WantRules, rulesOf(in), cmpopts.EquateEmpty()); diff != "" {
				t.Errorf("rules mismatch (-want +got):\n%s\nproblems: %v", diff, ValidateScene(in))
			}
		})
	}
}

// TestShiftTrail checks that a trail moves with the rest of its chapter and leaves the first scene as it was.
func TestShiftTrail(t *testing.T) {
	t.Parallel()
	in := testScene()
	in.Chapters[0].Pieces[0].Trail = &Trail{From: 2000, To: 12000, Ms: 5000}
	out, err := ShiftScene(in, Shift{Chapter: "c1", Sentence: 1, Ms: 500})
	if err != nil {
		t.Fatalf("shift: %v", err)
	}
	got := []Trail{*out.Chapters[0].Pieces[0].Trail, *in.Chapters[0].Pieces[0].Trail}
	want := []Trail{{From: 2000, To: 12500, Ms: 5000}, {From: 2000, To: 12000, Ms: 5000}}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("trails mismatch (-want +got):\n%s", diff)
	}
}
