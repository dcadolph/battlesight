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

// copyInputs holds the inputs of a second copy's check, read from the fixture.
type copyInputs struct {
	// primary is the primary's published fit.
	primary FitFile
	// primaryBars is the primary's two bar files.
	primaryBars BarPair
	// picks is the reader's pick file on the second copy.
	picks PickFile
	// bars is the reader's bar file on the second copy.
	bars BarInput
	// places is the second copy's places file.
	places PlacesInput
}

// readCopyInputs reads the fixture's second copy and its primary.
func readCopyInputs(t *testing.T) copyInputs {
	t.Helper()
	ff, err := ReadFitFile("testdata/made.fit.json")
	if err != nil {
		t.Fatal(err)
	}
	pb, err := ReadBarPair("testdata/made.bars.a.json", "testdata/made.bars.b.json")
	if err != nil {
		t.Fatal(err)
	}
	pf, _, err := ReadPicks("testdata/made-copy.picks.a.json")
	if err != nil {
		t.Fatal(err)
	}
	bars, err := ReadBarInput("testdata/made-copy.bars.a.json")
	if err != nil {
		t.Fatal(err)
	}
	places, err := ReadPlacesFile("testdata/made-copy.places.json")
	if err != nil {
		t.Fatal(err)
	}
	return copyInputs{primary: ff, primaryBars: pb, picks: pf, bars: bars, places: places}
}

// build runs the check on the inputs, writing the pick file to bytes under its proper name.
func (in copyInputs) build(t *testing.T) (CopyFile, error) {
	t.Helper()
	data, err := json.MarshalIndent(in.picks, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	name := in.picks.Map + ".picks." + in.picks.Reader + ".json"
	pi := PickInput{Name: name, Data: data}
	return BuildCopy(in.primary, in.primaryBars, pi, in.bars, in.places, DefaultBounds())
}

// fixtureCopies lists the copy checks go test rebuilds: the fixture's and every battle's.
func fixtureCopies(t *testing.T) []string {
	t.Helper()
	var paths []string
	for _, pattern := range []string{"testdata/*.copy.json", "../../data/scenes/*/maps/*.copy.json"} {
		m, err := filepath.Glob(pattern)
		if err != nil {
			t.Fatal(err)
		}
		paths = append(paths, m...)
	}
	return paths
}

// TestRebuildCopies rebuilds every published copy check from the files it names and wants it
// byte for byte.
func TestRebuildCopies(t *testing.T) {
	t.Parallel()
	paths := fixtureCopies(t)
	if len(paths) == 0 {
		t.Fatal("no copy check to rebuild")
	}
	for _, p := range paths {
		t.Run(p, func(t *testing.T) {
			t.Parallel()
			want, err := os.ReadFile(p)
			if err != nil {
				t.Fatal(err)
			}
			got, err := RebuildCopy(p, DefaultBounds())
			if err != nil {
				t.Fatal(err)
			}
			if !bytes.Equal(want, got) {
				t.Errorf("rebuilt copy check differs (-want +got):\n%s", cmp.Diff(string(want), string(got)))
			}
		})
	}
}

// TestCopyControls checks the second copy's check: what it computes, what the Sources sheet may
// say, each control it must refuse, and its two stops.
func TestCopyControls(t *testing.T) { //nolint:funlen // Test function.
	t.Parallel()
	pickAt := func(p PickFile, name string) int {
		for i, k := range p.Picks {
			if k.Name == name {
				return i
			}
		}
		panic("no pick " + name)
	}
	barAt := func(b BarFile, body string) int {
		for i, r := range b.Bars {
			if r.Body == body {
				return i
			}
		}
		panic("no bar of " + body)
	}
	shiftBars := func(in *copyInputs, dx float64) {
		for i := range in.bars.File.Bars {
			for e := range 2 {
				in.bars.File.Bars[i].Ends[e][0] += dx
			}
		}
	}
	tests := []struct {
		Want        error
		WantMsg     string
		WantSources CopySources
		Change      func(in *copyInputs)
	}{{ // Test 0: The fixture's copies agree within the primary's rel_m, and only the bound is said.
		WantSources: CopySources{Says: SaysAgree, BoundM: "10.0"}, Change: func(*copyInputs) {},
	}, { // Test 1: A pick file with a point the primary lacks is refused.
		Want: ErrCopy, WantMsg: `"Elsewhere" is not a point of the primary fit`,
		Change: func(in *copyInputs) {
			k := in.picks.Picks[0]
			k.Name = "Elsewhere"
			in.picks.Picks = append(in.picks.Picks, k)
		},
	}, { // Test 2: Eleven kept points are too few, the drops matching the primary's.
		Want: ErrCopy, WantMsg: "11 kept points, the second fit takes 12 or more",
		Change: func(in *copyInputs) {
			for i := 11; i < len(in.primary.Points); i++ {
				fp := &in.primary.Points[i]
				if fp.Dropped == nil {
					fp.Dropped, fp.LooKeptM = &Drop{Row: "g-test-moved", Reason: "Moved."}, ""
					in.picks.Picks[pickAt(in.picks, fp.Name)].Dropped = fp.Dropped
				}
			}
		},
	}, { // Test 3: Nine bars are too few.
		Want: ErrCopy, WantMsg: "the second copy holds 9 bars, the check takes 10 front bars",
		Change: func(in *copyInputs) { in.bars.File.Bars = in.bars.File.Bars[:9] },
	}, { // Test 4: A bar the primary does not hold is refused.
		Want: ErrCopy, WantMsg: `bar b-hill-1 "19 Test" (First Position, front) pairs with 0 bars`,
		Change: func(in *copyInputs) {
			in.bars.File.Bars[barAt(in.bars.File, "b-hill-1")].Label = "19 Test"
		},
	}, { // Test 5: A bar end outside the second fit's hull is refused.
		Want: ErrCopy, WantMsg: `bar b-hill-1 "11 Test" end 1 [100 100] lies outside the hull`,
		Change: func(in *copyInputs) {
			in.bars.File.Bars[barAt(in.bars.File, "b-hill-1")].Ends[0] = [2]float64{100, 100}
		},
	}, { // Test 6: A reserve bar is refused, though the primary holds it.
		Want: ErrCopy, WantMsg: `bar b-test "4 Test" is "reserve", the check takes front bars`,
		Change: func(in *copyInputs) {
			b := &in.bars.File.Bars[barAt(in.bars.File, "b-test")]
			b.Label, b.Place = "4 Test", "reserve"
		},
	}, { // Test 7: A second bar of one body is refused.
		Want: ErrCopy, WantMsg: "is a second bar of body b-test",
		Change: func(in *copyInputs) {
			b := &in.bars.File.Bars[barAt(in.bars.File, "r-test")]
			b.Body, b.Class, b.Label = "b-test", "First Position", "1 Test"
		},
	}, { // Test 8: A reader who read neither primary bar file is refused.
		Want: ErrCopy, WantMsg: "reader c is not one of the primary's readers, a and b",
		Change: func(in *copyInputs) {
			in.picks.Reader, in.bars.File.Reader, in.bars.Name = "c", "c", "made-copy.bars.c.json"
		},
	}, { // Test 9: The primary's own map id is refused.
		Want: ErrCopy, WantMsg: `the second copy has the primary's map id "made"`,
		Change: func(in *copyInputs) {
			in.picks.Map, in.bars.File.Map, in.bars.Name = "made", "made", "made.bars.a.json"
		},
	}, { // Test 10: A bar file not named by the copy's map id and reader is refused.
		Want: ErrCopy, WantMsg: "must be named made-copy.bars.a.json",
		Change: func(in *copyInputs) { in.bars.Name = "bars.json" },
	}, { // Test 11: A point at another latitude than the primary's is refused.
		Want: ErrCopy, WantMsg: `"Square" lies at`,
		Change: func(in *copyInputs) { in.picks.Picks[pickAt(in.picks, "Square")].Lat += 1e-7 },
	}, { // Test 12: A point dropped differently from the primary is refused.
		Want: ErrCopy, WantMsg: `"Kuhn brickyard" is dropped differently from the primary`,
		Change: func(in *copyInputs) { in.picks.Picks[pickAt(in.picks, "Kuhn brickyard")].Dropped = nil },
	}, { // Test 13: Primary bar files other than the ones its rel_m was measured from are refused.
		Want: ErrCopy, WantMsg: "its fit measured rel_m from",
		Change: func(in *copyInputs) { in.primaryBars.A.Name = "other.bars.a.json" },
	}, { // Test 14: A primary with no rel_m gives no bound and is refused.
		Want: ErrCopy, WantMsg: "has no rel_m",
		Change: func(in *copyInputs) { in.primary.RelM, in.primary.Bars = "", nil },
	}, { // Test 15: A second fit that fails its gate is read again once, then stops for the top tier.
		Want: ErrCopy, WantMsg: "read it again once, and if it still fails, stop for the top tier",
		Change: func(in *copyInputs) {
			k := &in.picks.Picks[pickAt(in.picks, "Culp house")]
			k.Px[0], k.Px[1] = k.Px[1], k.Px[0]
			k.Crop = [2]int{0, 0}
		},
	}, { // Test 18: A point the reader left unread is refused, naming it.
		Want: ErrPicks, WantMsg: `reader a: "Square": unread, px is null`,
		Change: func(in *copyInputs) { in.picks.Picks[pickAt(in.picks, "Square")].Px = nil },
	}, { // Test 16: A spread over rel_m is said as the figure, read by one reader.
		WantSources: CopySources{Says: SaysSpread, SpreadM: "13.0", Readers: 1},
		Change:      func(in *copyInputs) { shiftBars(in, 12) },
	}, { // Test 17: A spread over 30 m stops for the top tier.
		Want: ErrCopy, WantMsg: "38.4 m, is over 30 m (worst b-knoll-2, 41.8 m): stop for the top tier",
		Change: func(in *copyInputs) { shiftBars(in, 36) },
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in := readCopyInputs(t)
			test.Change(&in)
			got, err := in.build(t)
			t.Logf("result: %+v %v", got.Spread, err)
			if !errors.Is(err, test.Want) || (test.Want == nil) != (err == nil) {
				t.Fatalf("error: want %v, got %v", test.Want, err)
			}
			if err != nil && !strings.Contains(err.Error(), test.WantMsg) {
				t.Errorf("error: want one holding %q, got %v", test.WantMsg, err)
			}
			if diff := cmp.Diff(test.WantSources, got.Sources); diff != "" {
				t.Errorf("sources mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

// TestWriteCopy checks the copy part writes only <map>.copy.json, never a fit, and that what it
// writes is no fit.
func TestWriteCopy(t *testing.T) {
	t.Parallel()
	c, err := ReadCopyFile("testdata/made-copy.copy.json")
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	refused := []string{"made-copy.fit.json", "made.fit.json", "made.copy.json", "made-copy.json"}
	for _, name := range refused {
		if err := WriteCopy(filepath.Join(dir, name), c); !errors.Is(err, ErrCopy) {
			t.Errorf("%s: want %v, got %v", name, ErrCopy, err)
		}
	}
	c.Map = "made.fit"
	if err := WriteCopy(filepath.Join(dir, "made.fit.copy.json"), c); !errors.Is(err, ErrCopy) {
		t.Errorf("map id made.fit: want %v, got %v", ErrCopy, err)
	}
	c.Map = "made-copy"
	if m, _ := filepath.Glob(filepath.Join(dir, "*")); len(m) != 0 {
		t.Fatalf("refused writes left files: %v", m)
	}
	path := CopyPath(dir, c.Map)
	if err := WriteCopy(path, c); err != nil {
		t.Fatal(err)
	}
	want, err := os.ReadFile("testdata/made-copy.copy.json")
	if err != nil {
		t.Fatal(err)
	}
	got, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(want, got) {
		t.Errorf("written copy check differs (-want +got):\n%s", cmp.Diff(string(want), string(got)))
	}
	if _, err := ReadFitFile(path); !errors.Is(err, ErrFit) {
		t.Errorf("a copy check read as a fit: want %v, got %v", ErrFit, err)
	}
	if fits, err := LoadFits(dir); err != nil || len(fits) != 0 {
		t.Errorf("fits beside a copy check: want none, got %v %v", fits, err)
	}
}

// TestRebuildCopyStale checks a copy check whose primary fit has changed is not rebuilt.
func TestRebuildCopyStale(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	for _, name := range []string{
		"made.fit.json", "made.picks.a.json", "made.picks.b.json", "made.bars.a.json", "made.bars.b.json",
		"made-copy.picks.a.json", "made-copy.bars.a.json", "made-copy.places.json", "made-copy.copy.json",
	} {
		data, err := os.ReadFile(filepath.Join("testdata", name))
		if err != nil {
			t.Fatal(err)
		}
		if name == "made-copy.copy.json" {
			data = bytes.Replace(data, []byte(`"fit": "9a57`), []byte(`"fit": "0a57`), 1)
		}
		if err := os.WriteFile(filepath.Join(dir, name), data, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	_, err := RebuildCopy(filepath.Join(dir, "made-copy.copy.json"), DefaultBounds())
	if !errors.Is(err, ErrCopy) || !strings.Contains(err.Error(), "the check is stale") {
		t.Errorf("want a stale check refused, got %v", err)
	}
}
