package battles

import (
	"fmt"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"
)

// TestValidateCamps checks a camp that draws itself and goes passes, and that each broken one fails.
func TestValidateCamps(t *testing.T) {
	t.Parallel()
	tests := []struct {
		Change    func(f *Fixture)
		WantRules []string
	}{{ // Test 0: A camp that draws itself across a window passes.
		Change: func(*Fixture) {},
	}, { // Test 1: A camp there from the start, placed by a ruling, passes.
		Change: func(f *Fixture) { f.Laid, f.Row, f.Ruling = nil, "", "test" },
	}, { // Test 2: A camp that fades once it is drawn passes.
		Change: func(f *Fixture) { f.Gone = &[2]int{4000, 5000} },
	}, { // Test 3: S12 a camp that fades before it is drawn fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Gone = &[2]int{2000, 5000} },
	}, { // Test 4: S12 a camp with no name fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Label = "" },
	}, { // Test 5: S12 a camp of a side the scene does not have fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Side = "x" },
	}, { // Test 6: S12 a camp with no size fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Size = nil },
	}, { // Test 7: S12 a camp too small to be one fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Size = &[2]float64{640, 5} },
	}, { // Test 8: S12 a camp larger than any fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Size = &[2]float64{2400, 480} },
	}, { // Test 9: S12 a camp along a line fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Line = []LatLon{*f.At} },
	}, { // Test 10: S12 a camp that draws itself backward fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Laid = &[2]int{3000, 1000} },
	}, { // Test 11: S1 a camp that draws itself after the chapter fails.
		WantRules: []string{"S1"}, Change: func(f *Fixture) { f.Laid = &[2]int{4000, 90000} },
	}, { // Test 12: S3 a camp with no row and no ruling fails.
		WantRules: []string{"S3"}, Change: func(f *Fixture) { f.Row = "" },
	}, { // Test 13: S12 a size on another kind of fixture fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) {
			*f = Fixture{ID: "house", Kind: "house", At: f.At, Size: f.Size, Row: f.Row}
		},
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in := plotDrill(t)
			f := Fixture{ID: "camp", Kind: campKind, At: &LatLon{39.83, -77.24}, Label: "The camp",
				Side: "u", Size: &[2]float64{640, 480}, Facing: 52.5, Laid: &[2]int{1000, 3000},
				Row: "d-carlisle"}
			test.Change(&f)
			field(&in).Fixtures = append(field(&in).Fixtures, f)
			if diff := cmp.Diff(test.WantRules, rulesOf(in), cmpopts.EquateEmpty()); diff != "" {
				t.Errorf("rules mismatch (-want +got):\n%s\nproblems: %v", diff, ValidateScene(in))
			}
		})
	}
}

// TestValidateRuins checks the mark of a town in ruins passes, and that each broken one fails.
func TestValidateRuins(t *testing.T) {
	t.Parallel()
	tests := []struct {
		Change    func(f *Fixture)
		WantRules []string
	}{{ // Test 0: A ruin at a place its row gives passes.
		Change: func(*Fixture) {},
	}, { // Test 1: S12 a ruin placed by a ruling alone fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Row, f.Ruling = "", "test" },
	}, { // Test 2: S12 a ruin with a name of its own fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Label = "The town" },
	}, { // Test 3: S12 a ruin that belongs to a side fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Side = "u" },
	}, { // Test 4: S20 a ruin that draws itself fails.
		WantRules: []string{"S20"}, Change: func(f *Fixture) { f.Laid = &[2]int{1000, 3000} },
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in := plotDrill(t)
			f := Fixture{ID: "ruin", Kind: ruinKind, At: &LatLon{39.83, -77.24}, Row: "d-carlisle"}
			test.Change(&f)
			field(&in).Fixtures = append(field(&in).Fixtures, f)
			if diff := cmp.Diff(test.WantRules, rulesOf(in), cmpopts.EquateEmpty()); diff != "" {
				t.Errorf("rules mismatch (-want +got):\n%s\nproblems: %v", diff, ValidateScene(in))
			}
		})
	}
}

// TestValidateCities checks a city's dot and its ring pass, and that each broken one fails.
func TestValidateCities(t *testing.T) {
	t.Parallel()
	tests := []struct {
		Change    func(f *Fixture)
		WantRules []string
	}{{ // Test 0: A city whose ring runs out once passes.
		Change: func(*Fixture) {},
	}, { // Test 1: A city with no ring passes.
		Change: func(f *Fixture) { f.Lit = nil },
	}, { // Test 2: S12 a city placed by a ruling alone fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Row, f.Ruling = "", "test" },
	}, { // Test 3: S12 a city of a side the scene does not have fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Side = "x" },
	}, { // Test 4: S12 a city with a name of its own fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Label = "The city" },
	}, { // Test 5: S12 a ring too quick to see fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Lit = [][2]int{{1000, 1500}} },
	}, { // Test 6: S12 a ruin that sends out a ring fails.
		WantRules: []string{"S12"}, Change: func(f *Fixture) { f.Kind, f.Side = ruinKind, "" },
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in := plotDrill(t)
			f := Fixture{ID: "city", Kind: cityKind, At: &LatLon{39.83, -77.24}, Side: "u",
				Lit: [][2]int{{1000, 3000}}, Row: "d-carlisle"}
			test.Change(&f)
			field(&in).Fixtures = append(field(&in).Fixtures, f)
			if diff := cmp.Diff(test.WantRules, rulesOf(in), cmpopts.EquateEmpty()); diff != "" {
				t.Errorf("rules mismatch (-want +got):\n%s\nproblems: %v", diff, ValidateScene(in))
			}
		})
	}
}
