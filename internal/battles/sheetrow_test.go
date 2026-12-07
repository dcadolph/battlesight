package battles

import (
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/dcadolph/battlesight/internal/sheetfit"
)

// TestRewriteSheetRows checks a draft sheet row is rewritten through the sheet rules and passes
// their check, and that a row with another derive is left as it was.
func TestRewriteSheetRows(t *testing.T) {
	t.Parallel()
	const dir = "../sheetfit/testdata"
	rows, err := ReadRowsDraft(dir + "/rows.json")
	if err != nil {
		t.Fatal(err)
	}
	fits, err := sheetfit.LoadFits(dir)
	if err != nil {
		t.Fatal(err)
	}
	other := SourceRow{ID: "f-ground", Derive: "map-element", Lat: ptrTo(39.8), Lon: ptrTo(-77.2)}
	out, n, err := RewriteSheetRows(append(rows, other), fits, sheetfit.DefaultBounds())
	if err != nil {
		t.Fatal(err)
	}
	if n != 2 {
		t.Errorf("rewritten: want 2, got %d", n)
	}
	for _, r := range out[:len(rows)] {
		if err := sheetfit.VerifyRow(r.SheetRow(), fits["made"], sheetfit.DefaultBounds()); err != nil {
			t.Errorf("%s: %v", r.ID, err)
		}
		if rows[0].Lat != nil || r.Lat == nil {
			t.Errorf("%s: want the draft untouched and the copy given a point", r.ID)
		}
	}
	if diff := cmp.Diff(other, out[len(rows)]); diff != "" {
		t.Errorf("other row mismatch (-want +got):\n%s", diff)
	}
	if _, _, err := RewriteSheetRows(rows, nil, sheetfit.DefaultBounds()); err == nil {
		t.Error("no fits: want an error")
	}
}

// ptrTo returns a pointer to v.
func ptrTo[T any](v T) *T {
	return &v
}
