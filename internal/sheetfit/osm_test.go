package sheetfit

import (
	"errors"
	"fmt"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"
)

// TestExtractCoord checks a node's point, a way's box center, and the failures.
func TestExtractCoord(t *testing.T) {
	t.Parallel()
	x, err := ParseExtract([]byte(`[{"t":"n","id":7,"lat":39.8,"lon":-77.2,"tags":{}},` +
		`{"t":"w","id":9,"pts":[[39.81,-77.25],[39.83,-77.24],[39.82,-77.20]],"nodes":[1,2,3],"tags":{}},` +
		`{"t":"w","id":10,"pts":[[39.83,-77.24],[39.84,-77.23]],"nodes":[2,4],"tags":{}},` +
		`{"t":"w","id":11,"pts":[[39.85,-77.22],[39.86,-77.21]],"nodes":[5,3],"tags":{}}]`))
	if err != nil {
		t.Fatal(err)
	}
	tests := []struct {
		WantAt  LatLon
		Want    error
		Kind    string
		ID      string
		WantHas bool
	}{{ // Test 0: A node.
		Kind: "node", ID: "7", WantAt: LatLon{Lat: 39.8, Lon: -77.2}, WantHas: true,
	}, { // Test 1: A way is the center of the box around its nodes.
		Kind: "way", ID: "9", WantAt: LatLon{Lat: 39.82, Lon: -77.225}, WantHas: true,
	}, { // Test 2: A node that is not in the extract.
		Kind: "node", ID: "9", Want: ErrExtract,
	}, { // Test 3: A way that is not in the extract.
		Kind: "way", ID: "7", Want: ErrExtract,
	}, { // Test 4: A kind that is neither.
		Kind: "relation", ID: "7", Want: ErrExtract,
	}, { // Test 5: An id that is not a number.
		Kind: "node", ID: "seven", Want: ErrExtract,
	}, { // Test 6: An untagged way node, a crossing of two ways, is read from the ways.
		Kind: "node", ID: "2", WantAt: LatLon{Lat: 39.83, Lon: -77.24}, WantHas: true,
	}, { // Test 7: An untagged node at one way's end is read from that way.
		Kind: "node", ID: "1", WantAt: LatLon{Lat: 39.81, Lon: -77.25}, WantHas: true,
	}, { // Test 8: A way node two ways place apart is refused.
		Kind: "node", ID: "3", Want: ErrExtract,
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			got, err := x.Coord(test.Kind, test.ID)
			if !errors.Is(err, test.Want) || (test.Want == nil) != (err == nil) {
				t.Fatalf("error: want %v, got %v", test.Want, err)
			}
			if diff := cmp.Diff(test.WantAt, got, cmpopts.EquateApprox(0, 1e-12)); diff != "" {
				t.Errorf("point mismatch (-want +got):\n%s", diff)
			}
			if got := x.Has(test.Kind, test.ID); got != test.WantHas {
				t.Errorf("has: want %v, got %v", test.WantHas, got)
			}
		})
	}
	if _, err := ParseExtract([]byte(`{}`)); !errors.Is(err, ErrExtract) {
		t.Errorf("parse: want %v, got %v", ErrExtract, err)
	}
	for node, want := range map[int64][]int64{2: {9, 10}, 1: {9}, 3: {9, 11}, 7: nil} {
		if diff := cmp.Diff(want, x.WaysAt(node), cmpopts.EquateEmpty()); diff != "" {
			t.Errorf("ways at node %d mismatch (-want +got):\n%s", node, diff)
		}
	}
	short := `[{"t":"w","id":9,"pts":[[39.81,-77.25],[39.83,-77.24]],"nodes":[1]}]`
	if _, err := ParseExtract([]byte(short)); !errors.Is(err, ErrExtract) {
		t.Errorf("way with fewer nodes than points: want %v, got %v", ErrExtract, err)
	}
}

// TestCheckAgainstExtract checks the fixture's points against its extract, and a moved point.
func TestCheckAgainstExtract(t *testing.T) {
	t.Parallel()
	x, err := ReadExtract("testdata/osm.json")
	if err != nil {
		t.Fatal(err)
	}
	points, err := MergePicks(readFixturePicks(t, "a"), readFixturePicks(t, "b"), DefaultBounds())
	if err != nil {
		t.Fatal(err)
	}
	if err := CheckAgainstExtract(points, x); err != nil {
		t.Errorf("fixture: %v", err)
	}
	points[3].At.Lat += 0.00001
	if err := CheckAgainstExtract(points, x); !errors.Is(err, ErrPicks) {
		t.Errorf("moved point: want %v, got %v", ErrPicks, err)
	}
}

// TestExtractRecord checks the record each element is read against: its id, its tags sorted by
// key, and for a node the ways that hold it in id order with their tags.
func TestExtractRecord(t *testing.T) {
	t.Parallel()
	x, err := ParseExtract([]byte(`[` +
		`{"t":"n","id":7,"lat":39.83,"lon":-77.24,"tags":{"place":"locality","name":"Oak Hill"}},` +
		`{"t":"w","id":20,"pts":[[39.83,-77.24],[39.84,-77.23]],"nodes":[7,4],` +
		`"tags":{"name":"Howard Avenue","highway":"residential"}},` +
		`{"t":"w","id":9,"pts":[[39.81,-77.25],[39.83,-77.24],[39.81,-77.25]],"nodes":[1,7,1],` +
		`"tags":{"name":"Mummasburg Road","highway":"tertiary"}},` +
		`{"t":"w","id":11,"pts":[[39.85,-77.22],[39.84,-77.23]],"nodes":[5,4],"tags":{}}]`))
	if err != nil {
		t.Fatal(err)
	}
	tests := []struct {
		Want       error
		WantRecord string
		Kind       string
		ID         string
	}{{ // Test 0: A way: its id, then its tags sorted by key.
		Kind: "way", ID: "20", WantRecord: "way 20\nhighway=residential\nname=Howard Avenue\n",
	}, { // Test 1: A tagged node: its tags, then the ways that hold it in id order, a closed way once.
		Kind: "node", ID: "7",
		WantRecord: "node 7\nname=Oak Hill\nplace=locality\n" +
			"way 9\nhighway=tertiary\nname=Mummasburg Road\n" +
			"way 20\nhighway=residential\nname=Howard Avenue\n",
	}, { // Test 2: An untagged way node: no tags, then its ways, an untagged way as its id alone.
		Kind: "node", ID: "4",
		WantRecord: "node 4\nway 11\nway 20\nhighway=residential\nname=Howard Avenue\n",
	}, { // Test 3: A way with no tags.
		Kind: "way", ID: "11", WantRecord: "way 11\n",
	}, { // Test 4: A node the extract lacks has no record.
		Kind: "node", ID: "8", Want: ErrExtract,
	}, { // Test 5: A way the extract lacks has no record.
		Kind: "way", ID: "7", Want: ErrExtract,
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			got, err := x.Record(test.Kind, test.ID)
			if !errors.Is(err, test.Want) || (test.Want == nil) != (err == nil) {
				t.Fatalf("error: want %v, got %v", test.Want, err)
			}
			if diff := cmp.Diff(test.WantRecord, got); diff != "" {
				t.Errorf("record mismatch (-want +got):\n%s", diff)
			}
		})
	}
}
