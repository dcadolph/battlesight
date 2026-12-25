package main

import (
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/dcadolph/battlesight/internal/battles"
)

// TestPut checks the camps and crossings come first, by name, and each body's keys follow by chapter,
// all from the one placing. An oval of no size is left out.
func TestPut(t *testing.T) {
	t.Parallel()
	plan := battles.Plan{
		Placing:   battles.PlanPlacing{Origin: battles.LatLon{41, 16}},
		Camps:     map[string]battles.PlanPoint{"west": {0, 0}, "east": {0, 111.132}},
		Crossings: map[string][]battles.PlanPoint{"ford": {{0, 0}, {0, -111.132}}},
		Units: map[string]battles.PlanUnit{"horse": {Side: "a", Behind: "down", Keys: map[string][]battles.PlanKey{
			"2": {{T: 500, Wide: 200, Deep: 60}},
			"1": {{T: 0, Wide: 200, Deep: 60}, {T: 900, At: battles.PlanPoint{0, 111.132}, Wide: 200, Deep: 60}},
		}}, "ring": {Kind: "ring", Keys: map[string][]battles.PlanKey{
			"2": {{T: 700, Oval: battles.PlanPoint{60, 20}}, {T: 900}},
		}}},
	}
	var b strings.Builder
	if err := put(&b, plan); err != nil {
		t.Fatalf("put: %v", err)
	}
	want := strings.Join([]string{
		`camp east: [41.001000, 16.000000]`,
		`camp west: [41.000000, 16.000000]`,
		`crossing ford 1: [41.000000, 16.000000]`,
		`crossing ford 2: [40.999000, 16.000000]`,
		`horse 1: {"t":0,"lat":41,"lon":16,"face":90,"len":200,"depth":60}`,
		`horse 1: {"t":900,"lat":41.001,"lon":16,"face":90,"len":200,"depth":60}`,
		`horse 2: {"t":500,"lat":41,"lon":16,"face":90,"len":200,"depth":60}`,
		`ring 2: {"t":700,"lat":41,"lon":16,"face":90,"len":120,"depth":40}`,
		``,
	}, "\n")
	if diff := cmp.Diff(want, b.String()); diff != "" {
		t.Errorf("output mismatch (-want +got):\n%s", diff)
	}
}

// TestPutBadChapter checks a chapter that is not a number is refused by the body that holds it.
func TestPutBadChapter(t *testing.T) {
	t.Parallel()
	plan := battles.Plan{Units: map[string]battles.PlanUnit{
		"horse": {Keys: map[string][]battles.PlanKey{"first": {{T: 0}}}},
	}}
	err := put(&strings.Builder{}, plan)
	if err == nil || !strings.Contains(err.Error(), `horse: chapter "first"`) {
		t.Fatalf("put: got %v, want the body and its chapter", err)
	}
}
