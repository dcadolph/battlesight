package sheetfit

import (
	"bytes"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"
)

// update rewrites the fixture fit files from their pick files.
var update = flag.Bool("update", false, "rewrite testdata fit files") //nolint:gochecknoglobals // Test flag.

// madeImage is the made-up sheet's image SHA-1.
const madeImage = "0123456789abcdef0123456789abcdef01234567"

// madeTruth is the made-up sheet's true affine.
func madeTruth(px [2]float64) LatLon {
	return LatLon{Lat: 39.86 - 8.9e-6*px[1] + 4.0e-7*px[0], Lon: -77.28 + 1.165e-5*px[0] + 5.0e-7*px[1]}
}

// readFixturePicks reads one of the made-up sheet's pick files.
func readFixturePicks(t *testing.T, reader string) PickFile {
	t.Helper()
	p, _, err := ReadPicks(filepath.Join("testdata", "made.picks."+reader+".json"))
	if err != nil {
		t.Fatal(err)
	}
	return p
}

// pickInput writes a pick file to its bytes.
func pickInput(t *testing.T, name string, p PickFile) PickInput {
	t.Helper()
	data, err := json.MarshalIndent(p, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	return PickInput{Name: name, Data: data}
}

// fixtureFits lists the fit files go test rebuilds: the fixture's and every battle's.
func fixtureFits(t *testing.T) []string {
	t.Helper()
	var paths []string
	for _, pattern := range []string{"testdata/*.fit.json", "../../data/scenes/*/maps/*.fit.json"} {
		m, err := filepath.Glob(pattern)
		if err != nil {
			t.Fatal(err)
		}
		paths = append(paths, m...)
	}
	return paths
}

// TestRebuildFits rebuilds every published fit from its pick files and wants it byte for byte.
func TestRebuildFits(t *testing.T) {
	t.Parallel()
	if *update {
		ina, err := os.ReadFile("testdata/made.picks.a.json")
		if err != nil {
			t.Fatal(err)
		}
		inb, err := os.ReadFile("testdata/made.picks.b.json")
		if err != nil {
			t.Fatal(err)
		}
		bars, err := ReadBarPair("testdata/made.bars.a.json", "testdata/made.bars.b.json")
		if err != nil {
			t.Fatal(err)
		}
		ff, err := BuildFit(PickInput{Name: "made.picks.a.json", Data: ina}, PickInput{Name: "made.picks.b.json", Data: inb},
			&bars, DefaultBounds())
		if err != nil {
			t.Fatal(err)
		}
		data, err := MarshalFit(ff)
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile("testdata/made.fit.json", data, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	paths := fixtureFits(t)
	if len(paths) == 0 {
		t.Fatal("no fit file to rebuild")
	}
	for _, p := range paths {
		t.Run(p, func(t *testing.T) {
			t.Parallel()
			want, err := os.ReadFile(p)
			if err != nil {
				t.Fatal(err)
			}
			got, err := RebuildFit(p, DefaultBounds())
			if err != nil {
				t.Fatal(err)
			}
			if !bytes.Equal(want, got) {
				t.Errorf("rebuilt fit differs (-want +got):\n%s", cmp.Diff(string(want), string(got)))
			}
		})
	}
}

// TestKnownFit fits picks made from a known affine and wants it back.
func TestKnownFit(t *testing.T) {
	t.Parallel()
	var pa, pb PickFile
	pa = PickFile{Map: "made", Image: madeImage, Reader: "a"}
	pb = PickFile{Map: "made", Image: madeImage, Reader: "b"}
	for i := range 20 {
		px := [2]float64{float64(400 + (i%5)*1800), float64(500 + (i/5)*2600 + (i%3)*170)}
		at := madeTruth(px)
		k := Pick{
			Name: fmt.Sprintf("p%02d", i), Crop: [2]int{0, 0}, Element: Element{Type: "node", ID: int64(i + 1)},
			At: "node", Ground: "g", Lat: at.Lat, Lon: at.Lon,
		}
		k.Px = &[2]float64{px[0] + 2, px[1] - 1}
		pa.Picks = append(pa.Picks, k)
		k.Px = &[2]float64{px[0] - 2, px[1] + 1}
		pb.Picks = append(pb.Picks, k)
	}
	ff, err := BuildFit(pickInput(t, "a", pa), pickInput(t, "b", pb), nil, DefaultBounds())
	if err != nil {
		t.Fatal(err)
	}
	f, err := ParseFit(ff)
	if err != nil {
		t.Fatal(err)
	}
	want := affine{lat: [3]float64{39.86, 4.0e-7, -8.9e-6}, lon: [3]float64{-77.28, 1.165e-5, 5.0e-7}}
	for i := range 3 {
		if math.Abs(f.tf.lat[i]-want.lat[i]) > 1e-11 || math.Abs(f.tf.lon[i]-want.lon[i]) > 1e-11 {
			t.Errorf("coefficient %d: want %v %v, got %v %v", i, want.lat[i], want.lon[i], f.tf.lat[i], f.tf.lon[i])
		}
	}
	for _, px := range [][2]float64{{0, 0}, {8292, 10756}, {4100, 5300}} {
		if d := Meters(f.Apply(px), madeTruth(px)); d > 0.01 {
			t.Errorf("pixel %v lands %.4f m from the truth", px, d)
		}
	}
	if ff.All.RMSM != "0.0" || ff.Kept.RMSM != "0.0" {
		t.Errorf("leave-one-out RMS: want 0.0, got all %s kept %s", ff.All.RMSM, ff.Kept.RMSM)
	}
}

// TestFitControls checks each control a fit must refuse.
func TestFitControls(t *testing.T) { //nolint:funlen // Test function.
	t.Parallel()
	at := func(p PickFile, name string) int {
		for i, k := range p.Picks {
			if k.Name == name {
				return i
			}
		}
		panic("no pick " + name)
	}
	tests := []struct {
		Want    error
		WantMsg string
		Change  func(a, b *PickFile)
	}{{ // Test 0: The fixture fits.
		Change: func(*PickFile, *PickFile) {},
	}, { // Test 1: A control pixel moved 40 pixels in one reader's file is read again.
		Want: ErrPicks, Change: func(a, _ *PickFile) { a.Picks[at(*a, "Square")].Px[0] += 40 },
	}, { // Test 2: Eleven points are too few.
		Want: ErrFit, Change: func(a, b *PickFile) { a.Picks, b.Picks = a.Picks[:11], b.Picks[:11] },
	}, { // Test 3: x and y swapped at one point in both files fails the all-point gate.
		Want: ErrFit, Change: func(a, b *PickFile) {
			for _, p := range []*PickFile{a, b} {
				k := &p.Picks[at(*p, "Culp house")]
				k.Px[0], k.Px[1] = k.Px[1], k.Px[0]
				k.Crop[0], k.Crop[1] = k.Crop[1], k.Crop[0]
			}
		},
	}, { // Test 4: x and y swapped at one point in one file is read again.
		Want: ErrPicks, Change: func(a, _ *PickFile) {
			k := &a.Picks[at(*a, "Culp house")]
			k.Px[0], k.Px[1] = k.Px[1], k.Px[0]
			k.Crop[0], k.Crop[1] = k.Crop[1], k.Crop[0]
		},
	}, { // Test 5: A point dropped with no row is refused.
		Want: ErrPicks, Change: func(a, b *PickFile) {
			for _, p := range []*PickFile{a, b} {
				p.Picks[at(*p, "Square")].Dropped = &Drop{Reason: "Looks off."}
			}
		},
	}, { // Test 6: Two files from one reader are refused.
		Want: ErrPicks, Change: func(_, b *PickFile) { b.Reader = "a" },
	}, { // Test 7: Two files equal to the pixel are refused as a copy.
		Want: ErrPicks, Change: func(a, b *PickFile) {
			for i := range b.Picks {
				px := *a.Picks[i].Px
				b.Picks[i].Px, b.Picks[i].Crop = &px, a.Picks[i].Crop
			}
		},
	}, { // Test 8: The readers naming a point's element differently are refused.
		Want: ErrPicks, Change: func(_, b *PickFile) { b.Picks[0].Element.ID++ },
	}, { // Test 9: A point in one file only is refused.
		Want: ErrPicks, Change: func(_, b *PickFile) { b.Picks[0].Name = "Elsewhere" },
	}, { // Test 10: A node read at a way's box center is refused.
		Want: ErrPicks, Change: func(a, b *PickFile) { a.Picks[0].At, b.Picks[0].At = "box-center", "box-center" },
	}, { // Test 11: A point with no ground row is refused.
		Want: ErrPicks, Change: func(a, b *PickFile) { a.Picks[0].Ground, b.Picks[0].Ground = "", "" },
	}, { // Test 12: Picks on another image are refused.
		Want: ErrPicks, Change: func(_, b *PickFile) { b.Image = "f" + madeImage[1:] },
	}, { // Test 13: Coordinates that differ in the last digit are refused, naming the point.
		Want: ErrPicks, WantMsg: `"Square": the readers' latitude and longitude differ`,
		Change: func(_, b *PickFile) { b.Picks[at(*b, "Square")].Lat += 1e-7 },
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			a, b := readFixturePicks(t, "a"), readFixturePicks(t, "b")
			test.Change(&a, &b)
			_, err := BuildFit(pickInput(t, "a", a), pickInput(t, "b", b), nil, DefaultBounds())
			t.Logf("result: %v", err)
			if !errors.Is(err, test.Want) || (test.Want == nil) != (err == nil) {
				t.Errorf("error: want %v, got %v", test.Want, err)
			}
			if err != nil && !strings.Contains(err.Error(), test.WantMsg) {
				t.Errorf("error: want one holding %q, got %v", test.WantMsg, err)
			}
		})
	}
}

// TestIdenticalPickFiles checks two byte-equal pick files are refused.
func TestIdenticalPickFiles(t *testing.T) {
	t.Parallel()
	a := pickInput(t, "a", readFixturePicks(t, "a"))
	if _, err := BuildFit(a, a, nil, DefaultBounds()); !errors.Is(err, ErrPicks) {
		t.Errorf("error: want %v, got %v", ErrPicks, err)
	}
}

// TestDroppedPointFigures checks a dropped point counts in the all-point figures and not in the
// fit, and that the fit id changes with a pick file.
func TestDroppedPointFigures(t *testing.T) {
	t.Parallel()
	ff, err := ReadFitFile("testdata/made.fit.json")
	if err != nil {
		t.Fatal(err)
	}
	if ff.All.Count != 22 || ff.Kept.Count != 21 {
		t.Errorf("counts: want 22 and 21, got %d and %d", ff.All.Count, ff.Kept.Count)
	}
	if ff.All.Worst != "Kuhn brickyard" {
		t.Errorf("worst: want the dropped point, got %s", ff.All.Worst)
	}
	for _, p := range ff.Points {
		if (p.Dropped != nil) != (p.LooKeptM == "") {
			t.Errorf("%s: a dropped point has no kept miss and a kept point has one", p.Name)
		}
	}
	a, b := readFixturePicks(t, "a"), readFixturePicks(t, "b")
	a.Picks[0].Px[0]++
	moved, err := BuildFit(pickInput(t, "made.picks.a.json", a), pickInput(t, "made.picks.b.json", b), nil, DefaultBounds())
	if err != nil {
		t.Fatal(err)
	}
	if moved.ID == ff.ID {
		t.Error("fit id: a changed pick file kept the same id")
	}
}

// TestRelM checks rel_m from the fixture's bars and the reads it refuses.
func TestRelM(t *testing.T) {
	t.Parallel()
	ff, err := ReadFitFile("testdata/made.fit.json")
	if err != nil {
		t.Fatal(err)
	}
	f, err := ParseFit(ff)
	if err != nil {
		t.Fatal(err)
	}
	tests := []struct {
		Want   error
		Change func(p *BarPair)
	}{{ // Test 0: The fixture's bars give rel_m at its floor.
		Change: func(*BarPair) {},
	}, { // Test 1: A bar end the readers place 15 pixels apart is read again.
		Want: ErrBars, Change: func(p *BarPair) { p.B.File.Bars[0].Ends[1][0] += 15 },
	}, { // Test 2: A bar one reader did not read is read again.
		Want: ErrBars, Change: func(p *BarPair) { p.B.File.Bars = p.B.File.Bars[1:] },
	}, { // Test 3: A bar with another label is read again.
		Want: ErrBars, Change: func(p *BarPair) { p.B.File.Bars[0].Label = "1 Tset" },
	}, { // Test 4: Bar files from one reader are refused.
		Want: ErrBars, Change: func(p *BarPair) { p.B.File.Reader = p.A.File.Reader },
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			p, err := ReadBarPair("testdata/made.bars.a.json", "testdata/made.bars.b.json")
			if err != nil {
				t.Fatal(err)
			}
			test.Change(&p)
			got, err := RelM(p, f, DefaultBounds())
			t.Logf("result: %v %v", got, err)
			if !errors.Is(err, test.Want) || (test.Want == nil) != (err == nil) {
				t.Fatalf("error: want %v, got %v", test.Want, err)
			}
			if err == nil && got != DefaultBounds().MinRelM {
				t.Errorf("rel_m: want the floor %g, got %g", DefaultBounds().MinRelM, got)
			}
		})
	}
}

// TestNorthOf checks the north figure: the RMS of the all-point misses of every point north of
// the named one, dropped points included, held to the fit's gate.
func TestNorthOf(t *testing.T) {
	t.Parallel()
	tests := []struct {
		Want       error
		WantFigure Figures
		Name       string
		Change     func(ff *FitFile)
	}{{ // Test 0: Nine points lie north of the square.
		Name: "Square", Change: func(*FitFile) {},
		WantFigure: Figures{Count: 9, RMSM: "3.3", WorstM: "6.8", Worst: "Seminary"},
	}, { // Test 1: A dropped point north of the square counts, and over 30 m the figure is refused.
		Name: "Square", Want: ErrFit,
		Change: func(ff *FitFile) {
			for i := range ff.Points {
				if ff.Points[i].Name == "Seminary" {
					ff.Points[i].Dropped = &Drop{Row: "r-moved", Reason: "Rebuilt."}
					ff.Points[i].LooAllM, ff.Points[i].LooKeptM = "95.0", ""
				}
			}
		},
		WantFigure: Figures{Count: 9, RMSM: "31.8", WorstM: "95.0", Worst: "Seminary"},
	}, { // Test 2: A name the fit does not hold is refused.
		Name: "Nowhere", Want: ErrFit, Change: func(*FitFile) {},
	}, { // Test 3: No point north of the northmost point is refused.
		Name: "McPherson barn", Want: ErrFit, Change: func(*FitFile) {},
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			ff, err := ReadFitFile("testdata/made.fit.json")
			if err != nil {
				t.Fatal(err)
			}
			test.Change(&ff)
			got, err := NorthOf(ff, test.Name, DefaultBounds())
			t.Logf("result: %+v %v", got, err)
			if !errors.Is(err, test.Want) || (test.Want == nil) != (err == nil) {
				t.Errorf("error: want %v, got %v", test.Want, err)
			}
			if diff := cmp.Diff(test.WantFigure, got); diff != "" {
				t.Errorf("figure mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

// unreadPicks returns the fixture's pick file of reader with the named point's pixel and crop
// written as null, and a note when one is given, as bytes.
func unreadPicks(t *testing.T, reader, name, note string) []byte {
	t.Helper()
	data, err := os.ReadFile(filepath.Join("testdata", "made.picks."+reader+".json"))
	if err != nil {
		t.Fatal(err)
	}
	var f map[string]any
	if err := json.Unmarshal(data, &f); err != nil {
		t.Fatal(err)
	}
	for _, k := range f["picks"].([]any) {
		k := k.(map[string]any)
		if k["name"] != name {
			continue
		}
		k["px"], k["crop"] = nil, nil
		if note != "" {
			k["note"] = note
		}
	}
	out, err := json.MarshalIndent(f, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	return out
}

// TestUnreadPick checks a point a reader leaves unread, its px null, is kept as unread and
// refused by name and reader when the readers are merged, never averaged or dropped, and that
// a note round-trips.
func TestUnreadPick(t *testing.T) {
	t.Parallel()
	const note = "The lettering of the road name covers the crossing."
	tests := []struct {
		Want    error
		WantMsg string
		A, B    []byte
	}{{ // Test 0: One reader's null pixel is refused, naming the point and the reader.
		Want: ErrPicks, WantMsg: `reader b: "Square": unread, px is null`,
		A: unreadPicks(t, "a", "", ""), B: unreadPicks(t, "b", "Square", ""),
	}, { // Test 1: Both readers' null pixels are refused, not averaged at the origin.
		Want: ErrPicks, WantMsg: `"Square": unread, px is null`,
		A: unreadPicks(t, "a", "Square", ""), B: unreadPicks(t, "b", "Square", ""),
	}, { // Test 2: The refusal carries the reader's note.
		Want: ErrPicks, WantMsg: `reader a: "Culp house": unread, px is null (note: ` + note + `)`,
		A: unreadPicks(t, "a", "Culp house", note), B: unreadPicks(t, "b", "", ""),
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			_, err := BuildFit(PickInput{Name: "a", Data: test.A}, PickInput{Name: "b", Data: test.B}, nil,
				DefaultBounds())
			t.Logf("result: %v", err)
			if !errors.Is(err, test.Want) || (test.Want == nil) != (err == nil) {
				t.Fatalf("error: want %v, got %v", test.Want, err)
			}
			if !strings.Contains(err.Error(), test.WantMsg) {
				t.Errorf("error: want one holding %q, got %v", test.WantMsg, err)
			}
		})
	}
	unread, err := ParsePicks(unreadPicks(t, "b", "Square", note))
	if err != nil {
		t.Fatalf("a null pixel and a note: %v", err)
	}
	again, err := json.MarshalIndent(unread, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{`"px": null`, `"note": "` + note + `"`} {
		if !strings.Contains(string(again), want) {
			t.Errorf("written again: want it to hold %s", want)
		}
	}
	back, err := ParsePicks(again)
	if err != nil {
		t.Fatal(err)
	}
	if diff := cmp.Diff(unread, back); diff != "" {
		t.Errorf("round trip mismatch (-want +got):\n%s", diff)
	}
	a := unreadPicks(t, "a", "", "")
	noted := bytes.Replace(a, []byte(`"name": "Square",`),
		[]byte(`"name": "Square", "note": "Read at the curb.",`), 1)
	b := unreadPicks(t, "b", "", "")
	if _, err := BuildFit(PickInput{Name: "a", Data: noted}, PickInput{Name: "b", Data: b}, nil,
		DefaultBounds()); err != nil {
		t.Errorf("a note on a read point: %v", err)
	}
}
