package sheetfit

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"
)

// placeAt returns the index of the named place in a places file.
func placeAt(f PlacesFile, name string) int {
	for i, p := range f.Places {
		if p.Name == name {
			return i
		}
	}
	panic("no place " + name)
}

// TestCopyPlaces checks each bar's computed place and the places file's refusals.
func TestCopyPlaces(t *testing.T) { //nolint:funlen // Test function.
	t.Parallel()
	tests := []struct {
		Want       error
		WantMsg    string
		WantPlaces []string
		Change     func(in *copyInputs)
	}{{ // Test 0: The fixture: each bar's nearest place within 750 m, and b-test with none.
		WantPlaces: []string{
			"b-test", "r-test: Test Knoll 699.6", "b-hill-1: Test Hill 153.2", "b-hill-2: Test Hill 155.3",
			"b-knoll-1: Test Knoll 609.7", "b-knoll-2: Test Knoll 515.9", "b-mcpherson-1: Test Ridge 113.2",
			"b-mcpherson-2: Test Ridge 106.4", "b-seminary-1: Test Seminary 162.6",
			"b-seminary-2: Test Seminary 151.0",
		},
		Change: func(*copyInputs) {},
	}, { // Test 1: Three places are too few.
		Want: ErrPlaces, WantMsg: "made-copy.places.json lists 3 places, the check takes 4 or more",
		Change: func(in *copyInputs) {
			in.places.File.Places = in.places.File.Places[:3]
		},
	}, { // Test 2: A place with one bar within 750 m is refused, with every bar's distance to it.
		Want: ErrCopy,
		WantMsg: `place "Test Hill" holds 1 bar within 750 m, it takes 2; each bar's primary center ` +
			`lies from it at: b-hill-1 506.6 m, b-hill-2 805.9 m`,
		Change: func(in *copyInputs) {
			p := &in.places.File.Places[placeAt(in.places.File, "Test Hill")]
			p.Lat, p.Lon = 39.8474, -77.2610
		},
	}, { // Test 3: Two places 700 m apart are refused, the knoll moved 700 m east of the ridge.
		Want: ErrPlaces, WantMsg: `"Test Knoll" and "Test Ridge" lie 700.0 m apart, under 750 m`,
		Change: func(in *copyInputs) {
			f := in.places.File
			ridge := f.Places[placeAt(f, "Test Ridge")]
			k := &f.Places[placeAt(f, "Test Knoll")]
			k.Lat, k.Lon = ridge.Lat, ridge.Lon+700/newPlane(ridge.Lat).kLon
		},
	}, { // Test 4: Ten bars all within 750 m of one place leave the other places with none.
		Want: ErrCopy, WantMsg: `place "Test Hill" holds 0 bars within 750 m, it takes 2`,
		WantPlaces: []string{
			"b-test: Test Knoll 515.4", "r-test: Test Knoll 516.9", "b-hill-1: Test Knoll 518.4",
			"b-hill-2: Test Knoll 519.9", "b-knoll-1: Test Knoll 521.5", "b-knoll-2: Test Knoll 523.2",
			"b-mcpherson-1: Test Knoll 524.9", "b-mcpherson-2: Test Knoll 526.6",
			"b-seminary-1: Test Knoll 528.4", "b-seminary-2: Test Knoll 530.2",
		},
		Change: func(in *copyInputs) {
			to := barCenter(in.primaryBars.A.File.Bars[barIndex(in.primaryBars.A.File, "b-knoll-2")])
			for i, b := range in.bars.File.Bars {
				for _, f := range []*BarFile{&in.primaryBars.A.File, &in.primaryBars.B.File} {
					r := &f.Bars[barIndex(*f, b.Body, b.Label)]
					c := barCenter(*r)
					for e := range 2 {
						r.Ends[e][0] += to[0] - c[0] + float64(5*i)
						r.Ends[e][1] += to[1] - c[1]
					}
				}
			}
		},
	}, { // Test 5: Two places 750.0 m apart pass the spacing rule and reach the bar count.
		Want: ErrCopy, WantMsg: `place "Test Seminary" holds 0 bars`,
		Change: func(in *copyInputs) {
			f := in.places.File
			hill := f.Places[placeAt(f, "Test Hill")]
			s := &f.Places[placeAt(f, "Test Seminary")]
			s.Lat, s.Lon = hill.Lat+750.001/metersPerDegLat, hill.Lon
		},
	}, { // Test 6: A places file not named by the copy's map id is refused.
		Want: ErrPlaces, WantMsg: "must be named made-copy.places.json, not places.json",
		Change: func(in *copyInputs) { in.places.Name = "places.json" },
	}, { // Test 7: A places file of another map is refused.
		Want:    ErrPlaces,
		WantMsg: `made-copy.places.json names map "made", the second copy is "made-copy"`,
		Change:  func(in *copyInputs) { in.places.File.Map = "made" },
	}, { // Test 8: A place listed twice is refused.
		Want: ErrPlaces, WantMsg: `"Test Hill" twice`,
		Change: func(in *copyInputs) {
			in.places.File.Places = append(in.places.File.Places, in.places.File.Places[0])
		},
	}, { // Test 9: A way read at a node is refused.
		Want: ErrPlaces, WantMsg: `"Test Ridge": a way is read at "node"`,
		Change: func(in *copyInputs) {
			in.places.File.Places[placeAt(in.places.File, "Test Ridge")].At = "node"
		},
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in := readCopyInputs(t)
			in.places.File.Places = append([]CopyPlace(nil), in.places.File.Places...)
			test.Change(&in)
			got, err := in.build(t)
			t.Logf("result: %v", err)
			if !errors.Is(err, test.Want) || (test.Want == nil) != (err == nil) {
				t.Fatalf("error: want %v, got %v", test.Want, err)
			}
			if err != nil && !strings.Contains(err.Error(), test.WantMsg) {
				t.Errorf("error: want one holding %q, got %v", test.WantMsg, err)
			}
			if test.WantPlaces == nil {
				return
			}
			var places []string
			for _, d := range got.Distances {
				s := d.Body
				if d.Place != "" {
					s = fmt.Sprintf("%s: %s %s", d.Body, d.Place, d.PlaceM)
				}
				places = append(places, s)
			}
			if diff := cmp.Diff(test.WantPlaces, places); diff != "" {
				t.Errorf("places mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

// barIndex returns the index of a body's bar in a bar file, the first when no label is given,
// else the one with the label.
func barIndex(f BarFile, body string, label ...string) int {
	for i, b := range f.Bars {
		if b.Body == body && (len(label) == 0 || b.Label == label[0]) {
			return i
		}
	}
	panic("no bar of " + body)
}

// TestCheckPlaces checks the places against the extract to 1e-7 degrees.
func TestCheckPlaces(t *testing.T) {
	t.Parallel()
	x, err := ReadExtract("testdata/osm.json")
	if err != nil {
		t.Fatal(err)
	}
	tests := []struct {
		Want    error
		WantMsg string
		Change  func(f *PlacesFile)
	}{{ // Test 0: The fixture's places are its extract's.
		Change: func(*PlacesFile) {},
	}, { // Test 1: A place 0.9e-7 degrees off its element passes.
		Change: func(f *PlacesFile) { f.Places[placeAt(*f, "Test Ridge")].Lat += 0.9e-7 },
	}, { // Test 2: A place whose coordinate is off its element is refused.
		Want: ErrPlaces,
		WantMsg: `"Test Ridge": point 39.8363002, -77.2488000 differs from the extract's way 2025 ` +
			`at 39.8363000, -77.2488000`,
		Change: func(f *PlacesFile) { f.Places[placeAt(*f, "Test Ridge")].Lat += 2e-7 },
	}, { // Test 3: A place on another element's point is refused.
		Want:    ErrPlaces,
		WantMsg: `"Test Hill": point 39.8476000, -77.2533000 differs from the extract's node 1001`,
		Change:  func(f *PlacesFile) { f.Places[placeAt(*f, "Test Hill")].Element.ID = 1001 },
	}, { // Test 4: An element the extract lacks is refused.
		Want: ErrPlaces, WantMsg: `"Test Knoll": map extract: way 2099 is not in the extract`,
		Change: func(f *PlacesFile) { f.Places[placeAt(*f, "Test Knoll")].Element.ID = 2099 },
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in, err := ReadPlacesFile("testdata/made-copy.places.json")
			if err != nil {
				t.Fatal(err)
			}
			test.Change(&in.File)
			err = CheckPlaces(in.File, x)
			if !errors.Is(err, test.Want) || (test.Want == nil) != (err == nil) {
				t.Fatalf("error: want %v, got %v", test.Want, err)
			}
			if err != nil && !strings.Contains(err.Error(), test.WantMsg) {
				t.Errorf("error: want one holding %q, got %v", test.WantMsg, err)
			}
		})
	}
}

// TestRebuildCopyReadsPlaces checks the rebuild computes each bar's place from the places file
// beside the check, with no extract, so a moved place no longer rebuilds the published bytes.
func TestRebuildCopyReadsPlaces(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	for _, name := range []string{
		"made.fit.json", "made.bars.a.json", "made.bars.b.json", "made-copy.picks.a.json",
		"made-copy.bars.a.json", "made-copy.places.json", "made-copy.copy.json",
	} {
		data, err := os.ReadFile(filepath.Join("testdata", name))
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, name), data, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	path := filepath.Join(dir, "made-copy.copy.json")
	want, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	got, err := RebuildCopy(path, DefaultBounds())
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(want, got) {
		t.Fatalf("rebuilt copy check differs (-want +got):\n%s", cmp.Diff(string(want), string(got)))
	}
	in, err := ReadPlacesFile(filepath.Join(dir, "made-copy.places.json"))
	if err != nil {
		t.Fatal(err)
	}
	in.File.Places[placeAt(in.File, "Test Ridge")].Lat += 0.0005
	data, err := json.MarshalIndent(in.File, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "made-copy.places.json"), data, 0o644); err != nil {
		t.Fatal(err)
	}
	got, err = RebuildCopy(path, DefaultBounds())
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Equal(want, got) {
		t.Error("a moved place rebuilt the published bytes")
	}
	if err := os.Remove(filepath.Join(dir, "made-copy.places.json")); err != nil {
		t.Fatal(err)
	}
	if _, err := RebuildCopy(path, DefaultBounds()); !errors.Is(err, ErrPlaces) {
		t.Errorf("no places file: want %v, got %v", ErrPlaces, err)
	}
}
