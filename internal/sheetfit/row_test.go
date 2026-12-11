package sheetfit

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"os"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"
)

// readFixtureRows reads the made-up sheet's draft rows.
func readFixtureRows(t *testing.T) []Row {
	t.Helper()
	data, err := os.ReadFile("testdata/rows.json")
	if err != nil {
		t.Fatal(err)
	}
	var rows []Row
	if err := json.Unmarshal(data, &rows); err != nil {
		t.Fatal(err)
	}
	return rows
}

// fixtureFit reads the made-up sheet's published fit.
func fixtureFit(t *testing.T) *Fit {
	t.Helper()
	ff, err := ReadFitFile("testdata/made.fit.json")
	if err != nil {
		t.Fatal(err)
	}
	f, err := ParseFit(ff)
	if err != nil {
		t.Fatal(err)
	}
	return f
}

// rewrittenRows reads the fixture's draft rows and rewrites them through the fixture fit.
func rewrittenRows(t *testing.T) (map[string]Row, *Fit) {
	t.Helper()
	rows := readFixtureRows(t)
	f := fixtureFit(t)
	out, n, err := RewriteRows(rows, map[string]*Fit{"made": f}, DefaultBounds())
	if err != nil {
		t.Fatal(err)
	}
	if n != 2 {
		t.Fatalf("rewritten: want 2, got %d", n)
	}
	byID := map[string]Row{}
	for _, r := range out {
		byID[r.ID] = r
	}
	return byID, f
}

// TestRewriteRows checks the computed fields of a brigade and a regiment row.
func TestRewriteRows(t *testing.T) {
	t.Parallel()
	rows, f := rewrittenRows(t)
	brig, reg := rows["u-test-brigade"], rows["u-test-regiment"]
	for _, r := range []Row{brig, reg} {
		if err := VerifyRow(r, f, DefaultBounds()); err != nil {
			t.Errorf("%s: %v", r.ID, err)
		}
		if r.Sheet.Fit != f.ID {
			t.Errorf("%s: fit id not written", r.ID)
		}
		if *r.ErrM != 10 {
			t.Errorf("%s: err_m %g, want the 10 m floor over the computed 5 m", r.ID, *r.ErrM)
		}
		if *r.ErrM < 2*f.KeptRMSM || math.Mod(*r.ErrM, 5) != 0 {
			t.Errorf("%s: err_m %g is not a step of 5 at or above twice %g", r.ID, *r.ErrM, f.KeptRMSM)
		}
	}
	if brig.FrontageM == nil || *brig.FrontageM < 600 || *brig.FrontageM > 625 || brig.FrontageBasis != "sheet" {
		t.Errorf("brigade frontage: want about 612 m on the sheet basis, got %v %q", deref(brig.FrontageM), brig.FrontageBasis)
	}
	if *brig.AxisDeg < 85 || *brig.AxisDeg > 95 {
		t.Errorf("brigade axis: want about 90, got %g", *brig.AxisDeg)
	}
	if reg.FrontageM != nil || reg.FrontageBasis != "" {
		t.Errorf("regiment frontage: want none, got %v %q", deref(reg.FrontageM), reg.FrontageBasis)
	}
	want := f.Apply([2]float64{4105, 5006})
	if d := Meters(LatLon{Lat: *brig.Lat, Lon: *brig.Lon}, want); d > 5 {
		t.Errorf("brigade center lies %.1f m from the chord's midpoint", d)
	}
}

// TestErrMKeptFit checks the whole-fit term of err_m is the kept-point figure: a dropped
// point's miss, which only the all-point figure holds, does not move a row's err_m.
func TestErrMKeptFit(t *testing.T) {
	t.Parallel()
	want, _ := rewrittenRows(t)
	rows := readFixtureRows(t)
	f := fixtureFit(t)
	f.AllRMSM = 100
	out, _, err := RewriteRows(rows, map[string]*Fit{"made": f}, DefaultBounds())
	if err != nil {
		t.Fatal(err)
	}
	for _, r := range out {
		if r.ErrM == nil {
			continue
		}
		if diff := cmp.Diff(*want[r.ID].ErrM, *r.ErrM); diff != "" {
			t.Errorf("%s: err_m moved with the all-point figure (-want +got):\n%s", r.ID, diff)
		}
	}
}

// TestErrMFloor checks the 10 m floor is the bound's: with no floor the fixture's computed
// err_m is 5 m.
func TestErrMFloor(t *testing.T) {
	t.Parallel()
	bd := DefaultBounds()
	bd.MinErrM = 0
	for _, r := range readFixtureRows(t) {
		body, err := ComputeRow(r, fixtureFit(t), bd)
		if err != nil {
			t.Fatal(err)
		}
		if body.ErrM != 5 {
			t.Errorf("%s: err_m with no floor: want 5, got %g", r.ID, body.ErrM)
		}
	}
}

// rotate turns a bar about its center by deg degrees on the image.
func rotate(b *Bar, deg float64) {
	cx, cy := (b.Ends[0][0]+b.Ends[1][0])/2, (b.Ends[0][1]+b.Ends[1][1])/2
	s, c := math.Sincos(deg * math.Pi / 180)
	for i := range b.Ends {
		x, y := b.Ends[i][0]-cx, b.Ends[i][1]-cy
		b.Ends[i] = [2]float64{cx + x*c - y*s, cy + x*s + y*c}
	}
}

// TestRowControls checks each change a sheet row must fail on, and two it must pass.
func TestRowControls(t *testing.T) { //nolint:funlen // Test function.
	t.Parallel()
	tests := []struct {
		WantErr string
		Row     string
		Bounds  func(b *Bounds)
		Change  func(r *Row)
	}{{ // Test 0: The rewritten brigade passes.
		Row: "u-test-brigade", Change: func(*Row) {},
	}, { // Test 1: A row moved 2 m fails.
		Row: "u-test-brigade", WantErr: "point lies 2.00 m",
		Change: func(r *Row) { *r.Lat += 2 / metersPerDegLat },
	}, { // Test 2: A row moved half a meter passes.
		Row: "u-test-brigade", Change: func(r *Row) { *r.Lat += 0.5 / metersPerDegLat },
	}, { // Test 3: A bar end outside the hull fails.
		Row: "u-test-brigade", WantErr: "outside the hull",
		Change: func(r *Row) { r.Sheet.Bars[0].Ends[0] = [2]float64{100, 100} },
	}, { // Test 4: A stale fit id fails.
		Row: "u-test-brigade", WantErr: "is stale",
		Change: func(r *Row) { r.Sheet.Fit = strings.Repeat("0", 64) },
	}, { // Test 5: A brigade with a bar turned 30 degrees on the image, 29 on the ground, fails.
		Row: "u-test-brigade", WantErr: `bar "2 Test" lies 29 degrees off the chord`,
		Change: func(r *Row) { rotate(&r.Sheet.Bars[1], 30) },
	}, { // Test 6: A frontage 2 m off fails.
		Row: "u-test-brigade", WantErr: "frontage",
		Change: func(r *Row) { *r.FrontageM += 2 },
	}, { // Test 7: An axis 2 degrees off fails.
		Row: "u-test-brigade", WantErr: "axis",
		Change: func(r *Row) { *r.AxisDeg += 2 },
	}, { // Test 8: An err_m that is not the computed one fails.
		Row: "u-test-brigade", WantErr: "err_m",
		Change: func(r *Row) { *r.ErrM += 5 },
	}, { // Test 9: A regiment with a sheet frontage fails.
		Row: "u-test-regiment", WantErr: "no sheet frontage",
		Change: func(r *Row) { r.FrontageM, r.FrontageBasis = ptr(110.0), "sheet" },
	}, { // Test 10: A reserve bar within 40 m of the front fails.
		Row: "u-test-brigade", WantErr: "reserve bar",
		Change: func(r *Row) {
			for i := range r.Sheet.Reserve[0].Ends {
				r.Sheet.Reserve[0].Ends[i][1] -= 120
			}
		},
	}, { // Test 11: A division cannot stand on a sheet row.
		Row: "u-test-brigade", WantErr: "echelon", Change: func(r *Row) { r.Echelon = "division" },
	}, { // Test 12: Bars from one reader fail.
		Row: "u-test-brigade", WantErr: "two readers", Change: func(r *Row) { r.Sheet.Readers = []string{"a"} },
	}, { // Test 13: Fewer than three control points near the center fail.
		Row: "u-test-brigade", WantErr: "kept control points lie within",
		Bounds: func(b *Bounds) { b.NearM = 500 }, Change: func(*Row) {},
	}, { // Test 14: A regiment with two front bars fails.
		Row: "u-test-regiment", WantErr: "one bar",
		Change: func(r *Row) { r.Sheet.Bars = append(r.Sheet.Bars, r.Sheet.Bars[0]) },
	}, { // Test 15: A row read on another image fails.
		Row: "u-test-regiment", WantErr: "not the fit's image",
		Change: func(r *Row) { r.Sheet.Image = strings.Repeat("e", 40) },
	}, { // Test 16: A row with no point fails.
		Row: "u-test-regiment", WantErr: "no point", Change: func(r *Row) { r.Lat = nil },
	}, { // Test 17: A company on one bar passes.
		Row: "u-test-regiment", Change: func(r *Row) { r.Echelon = "company" },
	}, { // Test 18: A company with two front bars fails.
		Row: "u-test-regiment", WantErr: "a company is one bar",
		Change: func(r *Row) {
			r.Echelon = "company"
			r.Sheet.Bars = append(r.Sheet.Bars, r.Sheet.Bars[0])
		},
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			rows, f := rewrittenRows(t)
			r := rows[test.Row]
			test.Change(&r)
			bd := DefaultBounds()
			if test.Bounds != nil {
				test.Bounds(&bd)
			}
			err := VerifyRow(r, f, bd)
			t.Logf("result: %v", err)
			switch {
			case test.WantErr == "" && err != nil:
				t.Errorf("want no error, got %v", err)
			case test.WantErr != "" && (!errors.Is(err, ErrRow) || !strings.Contains(err.Error(), test.WantErr)):
				t.Errorf("error: want one holding %q, got %v", test.WantErr, err)
			}
		})
	}
}

// TestRewriteRowsRefuses checks a bent brigade stops the rewrite, names the split, and leaves
// no rows to write.
func TestRewriteRowsRefuses(t *testing.T) {
	t.Parallel()
	rows := readFixtureRows(t)
	rotate(&rows[0].Sheet.Bars[2], 30)
	out, n, err := RewriteRows(rows, map[string]*Fit{"made": fixtureFit(t)}, DefaultBounds())
	if !errors.Is(err, ErrRow) || out != nil || n != 0 {
		t.Fatalf("want a refusal and no rows, got %d rows and %v", n, err)
	}
	if !strings.Contains(err.Error(), `two wing rows, ["1 Test" "2 Test"] and ["3 Test"]`) {
		t.Errorf("want the split named, got %v", err)
	}
	rows[0].Sheet.Map = "other"
	if _, _, err := RewriteRows(rows, map[string]*Fit{"made": fixtureFit(t)}, DefaultBounds()); err == nil ||
		!strings.Contains(err.Error(), "no fit for map") {
		t.Errorf("want no fit for the map, got %v", err)
	}
}

// ptr returns a pointer to v.
func ptr[T any](v T) *T {
	return &v
}

// TestHullReach checks the hull reach rule on the regiment row: inside the hull the row is
// unchanged, 60 m out it is accepted with its err_m widened by the distance, a grade 1 row
// dropping to 2 and a grade 2 row staying 2, and 120 m out it is refused.
func TestHullReach(t *testing.T) {
	t.Parallel()
	tests := []struct {
		WantErr   string
		Ends      [2][2]float64
		Grade     string
		WantOut   float64
		WantErrM  float64
		WantGrade string
	}{{ // Test 0: A bar inside the hull keeps its err_m and grade.
		Ends: [2][2]float64{{7500, 3200}, {7600, 3200}}, Grade: "1", WantErrM: 10, WantGrade: "1",
	}, { // Test 1: A bar end 60 m outside the hull is accepted, graded 1 to 2, err_m widened.
		Ends: [2][2]float64{{7600, 3200}, {7700, 3200}}, Grade: "1", WantOut: 60, WantErrM: 75, WantGrade: "2",
	}, { // Test 2: The same bar on a grade 2 row stays grade 2 with the wider err_m.
		Ends: [2][2]float64{{7600, 3200}, {7700, 3200}}, Grade: "2", WantOut: 60, WantErrM: 75, WantGrade: "2",
	}, { // Test 3: A bar end 120 m outside the hull is refused.
		Ends: [2][2]float64{{7660, 3200}, {7760, 3200}}, Grade: "1", WantErr: "120 m outside the hull",
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			rows, f := rewrittenRows(t)
			r := rows["u-test-regiment"]
			sheet := *r.Sheet
			sheet.Bars = []Bar{{Label: "9 Test", Ends: test.Ends}}
			r.Sheet = &sheet
			body, err := ComputeRow(r, f, DefaultBounds())
			if test.WantErr != "" {
				if !errors.Is(err, ErrRow) || !strings.Contains(err.Error(), test.WantErr) {
					t.Errorf("error: want one holding %q, got %v", test.WantErr, err)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			t.Logf("outside %.2f m, err_m %g", body.OutsideM, body.ErrM)
			if math.Abs(body.OutsideM-test.WantOut) > 1 {
				t.Errorf("outside: want about %g m, got %.2f", test.WantOut, body.OutsideM)
			}
			if body.ErrM != test.WantErrM {
				t.Errorf("err_m: want %g, got %g", test.WantErrM, body.ErrM)
			}
			grade, note, err := HullGrade(test.Grade, "Read on the sheet.", body.OutsideM)
			if err != nil {
				t.Fatal(err)
			}
			if grade != test.WantGrade {
				t.Errorf("grade: want %s, got %s", test.WantGrade, grade)
			}
			if named := strings.Contains(note, HullNote); named != (test.WantOut > 0) {
				t.Errorf("note names the rule: want %v, got %q", test.WantOut > 0, note)
			}
			again, _, err := HullGrade(grade, note, body.OutsideM)
			if err != nil || again != grade {
				t.Errorf("second rewrite: want grade %s kept, got %s, %v", grade, again, err)
			}
			if back, rest, err := HullGrade(grade, note, 0); err != nil || back != test.Grade || rest != "Read on the sheet." {
				t.Errorf("back inside: want grade %s and the note restored, got %s %q %v", test.Grade, back, rest, err)
			}
		})
	}
	if _, _, err := HullGrade("3", "", 60); !errors.Is(err, ErrRow) {
		t.Errorf("grade 3 outside the hull: want a refusal, got %v", err)
	}
}
