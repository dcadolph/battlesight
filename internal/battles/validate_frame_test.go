package battles

import (
	"fmt"
	"path/filepath"
	"slices"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"
)

// testChapterDir is the folder of chapter frame drills that never ship.
const testChapterDir = "testdata/chapters"

// frameDrill reads the chapter frame drill and its rows: a region chapter with a march route and
// a far place, then a field chapter on the scene's own ground.
func frameDrill(t *testing.T) SceneCheck {
	t.Helper()
	dir := filepath.Join(testChapterDir, "frame-drill")
	sc, ok, err := ReadScene(filepath.Join(dir, sceneFileName))
	if err != nil || !ok {
		t.Fatalf("read frame drill: %v %v", ok, err)
	}
	rows, err := ReadSourceRows(filepath.Join(dir, rowsFileName))
	if err != nil {
		t.Fatalf("read frame drill rows: %v", err)
	}
	return SceneCheck{Scene: sc, Rows: rows}
}

// region returns the drill's region chapter.
func region(in *SceneCheck) *Chapter {
	return &in.Scene.Chapters[0]
}

// field returns the drill's field chapter.
func field(in *SceneCheck) *Chapter {
	return &in.Scene.Chapters[1]
}

// moveRow moves a row's point dLat degrees north.
func moveRow(in *SceneCheck, id string, dLat float64) {
	r := in.Rows[id]
	lat := *r.Lat + dLat
	r.Lat = &lat
	in.Rows[id] = r
}

// rulesOf returns the sorted distinct rules a check breaks.
func rulesOf(in SceneCheck) []string {
	var rules []string
	for _, p := range ValidateScene(in) {
		if !slices.Contains(rules, p.Rule) {
			rules = append(rules, p.Rule)
		}
	}
	slices.Sort(rules)
	return rules
}

// TestValidateCrag checks a crag closes, stands on its ground's ramp, keeps its crest inside its line,
// and cites a point inside it.
func TestValidateCrag(t *testing.T) {
	t.Parallel()
	lat, lon := 0.5, 0.5
	rows := map[string]SourceRow{
		"hill": {ID: "hill", Lat: &lat, Lon: &lon}, "words": {ID: "words"},
	}
	ring, crest := []LatLon{{0, 0}, {0, 1}, {1, 1}, {1, 0}, {0, 0}}, []LatLon{{0.2, 0.5}, {0.8, 0.5}}
	tests := []struct {
		Want int
		Crag Crag
	}{{ // Test 0: A closed line about its row's point passes.
		Crag: Crag{Foot: 1200, Line: ring, Crest: crest, Row: "hill"},
	}, { // Test 1: A line that does not close fails.
		Want: 1, Crag: Crag{Foot: 1200, Line: ring[:4], Crest: crest, Row: "hill"},
	}, { // Test 2: A foot off the ground's ramp fails.
		Want: 1, Crag: Crag{Foot: 1000, Line: ring, Crest: crest, Row: "hill"},
	}, { // Test 3: A row with no point fails.
		Want: 1, Crag: Crag{Foot: 1200, Line: ring, Crest: crest, Row: "words"},
	}, { // Test 4: A row whose point lies outside the line fails.
		Want: 1, Crag: Crag{
			Foot: 1200, Line: []LatLon{{2, 2}, {2, 3}, {3, 3}, {3, 2}, {2, 2}},
			Crest: []LatLon{{2.2, 2.5}, {2.8, 2.5}}, Row: "hill",
		},
	}, { // Test 5: A crest of one point fails.
		Want: 1, Crag: Crag{Foot: 1200, Line: ring, Crest: crest[:1], Row: "hill"},
	}, { // Test 6: A crest that runs out of the line fails.
		Want: 1, Crag: Crag{Foot: 1200, Line: ring, Crest: []LatLon{{0.2, 0.5}, {1.2, 0.5}}, Row: "hill"},
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			got := 0
			g := SceneGround{Low: 1130, High: 1330, Crag: &test.Crag}
			checkCrag(rows, "g", g, func(string, string, string, ...any) { got++ })
			if diff := cmp.Diff(test.Want, got); diff != "" {
				t.Errorf("problems mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

// TestValidateValley checks a valley band has a picture, a river to lie along, and the corners of an
// upright box in the map's own order.
func TestValidateValley(t *testing.T) {
	t.Parallel()
	box := [4]LonLat{{16, 42}, {17, 42}, {17, 41}, {16, 41}}
	tests := []struct {
		Rivers string
		Band   ValleyBand
		Want   int
	}{{ // Test 0: A picture over a box, on a ground with a river.
		Rivers: "rivers.geojson", Band: ValleyBand{URL: "valley.png", Corners: box},
	}, { // Test 1: No picture.
		Rivers: "rivers.geojson", Band: ValleyBand{Corners: box}, Want: 1,
	}, { // Test 2: No river.
		Band: ValleyBand{URL: "valley.png", Corners: box}, Want: 1,
	}, { // Test 3: Corners that start at the bottom.
		Rivers: "rivers.geojson", Want: 1,
		Band: ValleyBand{URL: "valley.png", Corners: [4]LonLat{box[3], box[2], box[1], box[0]}},
	}, { // Test 4: Corners given as latitude then longitude.
		Rivers: "rivers.geojson", Want: 1,
		Band: ValleyBand{URL: "valley.png", Corners: [4]LonLat{{42, 16}, {42, 17}, {41, 17}, {41, 16}}},
	}, { // Test 5: A box that leans.
		Rivers: "rivers.geojson", Want: 1,
		Band: ValleyBand{URL: "valley.png", Corners: [4]LonLat{{16, 42}, {17, 42.1}, {17, 41}, {16, 41}}},
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			got := 0
			g := SceneGround{Low: 1, High: 60, Rivers: test.Rivers, Valley: &test.Band}
			checkGround(nil, "g", g, false, func(string, string, string, ...any) { got++ })
			if diff := cmp.Diff(test.Want, got); diff != "" {
				t.Errorf("problems mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

// sayTown names the chapter's second route town after a bridge and has the first sentence say it.
func sayTown(ch *Chapter) {
	ch.Routes[0].Towns[1].Name = "Old Mill Bridge"
	ch.Sentences[0].Text = "The column reaches Old Mill Bridge."
}

// TestValidateChapterFrame checks the frame drill passes, and that each broken input fails by the
// rule meant to catch it.
func TestValidateChapterFrame(t *testing.T) { //nolint:funlen // Test function.
	t.Parallel()
	tests := []struct {
		WantRules []string
		Change    func(in *SceneCheck)
	}{{ // Test 0: The drill passes.
		WantRules: nil, Change: func(*SceneCheck) {},
	}, { // Test 1: S2 a region place 40 km out passes, but the same place fails once the chapter is a field.
		WantRules: []string{"S2"}, Change: func(in *SceneCheck) { region(in).Ground.Scale = "field" },
	}, { // Test 2: S2 a field chapter's place 40 km from its frame fails.
		WantRules: []string{"S2"}, Change: func(in *SceneCheck) { field(in).Places[0].At = LatLon{40.2015, -77.1889} },
	}, { // Test 3: S2 the same place passes once the field chapter takes a county ground of its own.
		WantRules: nil, Change: func(in *SceneCheck) {
			g := in.Scene.Ground
			g.Scale = "county"
			field(in).Ground = &g
			field(in).Places[0].At = LatLon{40.2015, -77.1889}
		},
	}, { // Test 4: S2 a region town 400 km from the chapter's frame fails.
		WantRules: []string{"S2"}, Change: func(in *SceneCheck) {
			region(in).Routes[0].Towns[2].At = LatLon{43.80, -77.1889}
			moveRow(in, "d-carlisle", 43.80-40.2015)
		},
	}, { // Test 5: S2 the box is measured from the chapter's frame, not the scene's.
		WantRules: []string{"S2"}, Change: func(in *SceneCheck) { region(in).Frame = &LatLon{36.5, -77.45} },
	}, { // Test 6: S4 a field piece at 1,000 m a second fails.
		WantRules: []string{"S4"}, Change: func(in *SceneCheck) {
			k := field(in).Pieces[1].Keys
			k[0].T = k[1].T - 1000
			k[1].Lon = k[0].Lon + 1000/(metersPerDegLon*0.768)
		},
	}, { // Test 7: S4 the same piece passes on a county ground, whose limit is four times the field's.
		WantRules: nil, Change: func(in *SceneCheck) {
			k := field(in).Pieces[1].Keys
			k[0].T = k[1].T - 1000
			k[1].Lon = k[0].Lon + 1000/(metersPerDegLon*0.768)
			g := in.Scene.Ground
			g.Scale = "county"
			field(in).Ground = &g
		},
	}, { // Test 8: S12 a scale outside the vocabulary fails, and S2 as it takes the field's box.
		WantRules: []string{"S12", "S2"}, Change: func(in *SceneCheck) { region(in).Ground.Scale = "planet" },
	}, { // Test 9: S12 a chapter ground with no credit fails.
		WantRules: []string{"S12"}, Change: func(in *SceneCheck) { region(in).Ground.Credit = "" },
	}, { // Test 10: S12 a wide ramp that does not rise fails, and one that rises passes on a region.
		WantRules: []string{"S12"}, Change: func(in *SceneCheck) {
			region(in).Ground.Wide = &HeightRamp{Low: 700, High: 700}
		},
	}, { // Test 11: A region with a wide ramp that rises passes.
		Change: func(in *SceneCheck) { region(in).Ground.Wide = &HeightRamp{Low: 20, High: 1400} },
	}, { // Test 12: S12 a field with a wide ramp fails.
		WantRules: []string{"S12"}, Change: func(in *SceneCheck) {
			g := in.Scene.Ground
			g.Wide = &HeightRamp{Low: 20, High: 1400}
			field(in).Ground = &g
		},
	}, { // Test 13: S12 a quiet far view with no wide ramp fails.
		WantRules: []string{"S12"}, Change: func(in *SceneCheck) { region(in).Ground.QuietFar = true },
	}, { // Test 14: A quiet far view on a wide ramp passes.
		Change: func(in *SceneCheck) {
			region(in).Ground.Wide, region(in).Ground.QuietFar = &HeightRamp{Low: 20, High: 1400}, true
		},
	}, { // Test 15: S16 a town with no row fails.
		WantRules: []string{"S16"}, Change: func(in *SceneCheck) { region(in).Routes[0].Towns[1].Row = "" },
	}, { // Test 16: S16 a town whose row does not resolve fails.
		WantRules: []string{"S16"}, Change: func(in *SceneCheck) { region(in).Routes[0].Towns[1].Row = "d-nowhere" },
	}, { // Test 17: S16 a town whose row is a grade 3 gap fails, and S15 for the chip that reads it.
		WantRules: []string{"S15", "S16"}, Change: func(in *SceneCheck) {
			r := in.Rows["d-chambersburg"]
			r.Grade, r.Note = "3", "Gap."
			in.Rows["d-chambersburg"] = r
		},
	}, { // Test 18: S16 a town whose row gives no day fails.
		WantRules: []string{"S16"}, Change: func(in *SceneCheck) {
			r := in.Rows["d-chambersburg"]
			r.When = &RowWhen{Part: "morning", Precision: "part"}
			in.Rows["d-chambersburg"] = r
		},
	}, { // Test 19: S16 a town drawn 5 km from its row's point fails.
		WantRules: []string{"S16"}, Change: func(in *SceneCheck) { region(in).Routes[0].Towns[1].At[0] += 0.045 },
	}, { // Test 20: S16 a leg that runs back in time fails.
		WantRules: []string{"S16"}, Change: func(in *SceneCheck) {
			r := in.Rows["d-carlisle"]
			r.When = &RowWhen{Day: "1863-06-20", Precision: "day"}
			in.Rows["d-carlisle"] = r
		},
	}, { // Test 21: S16 a chip that reads a different day from the town the head reaches fails.
		WantRules: []string{"S16"}, Change: func(in *SceneCheck) { region(in).Clock[1].At = 15000 },
	}, { // Test 22: S16 a route with one town fails, and S7 for the sentences its towns started.
		WantRules: []string{"S16", "S7"}, Change: func(in *SceneCheck) {
			region(in).Routes[0].Towns = region(in).Routes[0].Towns[:1]
		},
	}, { // Test 23: S16 towns out of time order fail, each where the chip reads another day.
		WantRules: []string{"S16"}, Change: func(in *SceneCheck) {
			tw := region(in).Routes[0].Towns
			tw[0].T, tw[1].T = tw[1].T, tw[0].T
		},
	}, { // Test 24: S16 a route for a side the scene lacks fails.
		WantRules: []string{"S16"}, Change: func(in *SceneCheck) { region(in).Routes[0].Side = "x" },
	}, { // Test 25: S16 a town whose row is about the other side fails.
		WantRules: []string{"S16"}, Change: func(in *SceneCheck) {
			r := in.Rows["d-carlisle"]
			r.Side = "u"
			in.Rows["d-carlisle"] = r
		},
	}, { // Test 26: S16 a route with no name fails.
		WantRules: []string{"S16"}, Change: func(in *SceneCheck) { region(in).Routes[0].Name = "" },
	}, { // Test 27: S1 a town reached after the chapter ends fails. Its sentence still has the camera's arrival.
		WantRules: []string{"S1"}, Change: func(in *SceneCheck) { region(in).Routes[0].Towns[2].T = 40000 },
	}, { // Test 28: S17 a far place inside the chapter's box fails.
		WantRules: []string{"S17"}, Change: func(in *SceneCheck) { region(in).Far.At = LatLon{39.0, -77.0} },
	}, { // Test 29: S17 a far place with no date fails.
		WantRules: []string{"S17"}, Change: func(in *SceneCheck) { region(in).Far.Date = "" },
	}, { // Test 30: S17 a far place whose window runs backward fails.
		WantRules: []string{"S17"}, Change: func(in *SceneCheck) { region(in).Far.Until = region(in).Far.From },
	}, { // Test 31: S3 a far place with no row and no ruling fails.
		WantRules: []string{"S3"}, Change: func(in *SceneCheck) { region(in).Far.Ruling = "" },
	}, { // Test 32: S1 a far place shown past the chapter's end fails.
		WantRules: []string{"S1"}, Change: func(in *SceneCheck) { region(in).Far.Until = 40000 },
	}, { // Test 33: A route that takes a new name with a row passes.
		WantRules: nil, Change: func(in *SceneCheck) {
			r := &region(in).Routes[0]
			r.Renamed = &RouteName{T: r.Towns[1].T, Name: "Another army", Row: r.Towns[1].Row}
		},
	}, { // Test 34: S16 a new name that is the old one fails.
		WantRules: []string{"S16"}, Change: func(in *SceneCheck) {
			r := &region(in).Routes[0]
			r.Renamed = &RouteName{T: r.Towns[1].T, Name: r.Name, Row: r.Towns[1].Row}
		},
	}, { // Test 35: S16 a new name whose row does not resolve fails.
		WantRules: []string{"S16"}, Change: func(in *SceneCheck) {
			r := &region(in).Routes[0]
			r.Renamed = &RouteName{T: r.Towns[1].T, Name: "Another army", Row: "d-nowhere"}
		},
	}, { // Test 36: A route that fades to a faint ribbon passes.
		WantRules: nil, Change: func(in *SceneCheck) {
			r := &region(in).Routes[0]
			r.Alpha = [][2]float64{{float64(r.Towns[0].T), 1}, {float64(r.Towns[1].T), 0.35}}
		},
	}, { // Test 37: S16 a route's opacity over 1 fails.
		WantRules: []string{"S16"}, Change: func(in *SceneCheck) {
			r := &region(in).Routes[0]
			r.Alpha = [][2]float64{{float64(r.Towns[1].T), 1.5}}
		},
	}, { // Test 38: S1 a route's opacity keys out of order fail.
		WantRules: []string{"S1"}, Change: func(in *SceneCheck) {
			r := &region(in).Routes[0]
			r.Alpha = [][2]float64{{float64(r.Towns[1].T), 1}, {float64(r.Towns[0].T), 0.35}}
		},
	}, { // Test 37: A town the sentence says is named by its route.
		WantRules: nil, Change: func(in *SceneCheck) { sayTown(region(in)) },
	}, { // Test 38: S8 a bare route draws no town names, so the same town fails.
		WantRules: []string{"S8"}, Change: func(in *SceneCheck) {
			sayTown(region(in))
			region(in).Routes[0].Bare = true
		},
	}, { // Test 39: A bare route passes once the chapter's places name the town.
		WantRules: nil, Change: func(in *SceneCheck) {
			ch := region(in)
			sayTown(ch)
			ch.Routes[0].Bare = true
			ch.Places = append(ch.Places, Place{At: ch.Routes[0].Towns[1].At, Text: ch.Routes[0].Towns[1].Name})
		},
	}, { // Test 40: S2 a place whose wide point is far off the field.
		WantRules: []string{"S2"}, Change: func(in *SceneCheck) { field(in).Places[0].WideAt = &LatLon{40.2015, -77.1889} },
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			in := frameDrill(t)
			test.Change(&in)
			got := rulesOf(in)
			if diff := cmp.Diff(test.WantRules, got, cmpopts.EquateEmpty()); diff != "" {
				t.Errorf("rules mismatch (-want +got):\n%s\nproblems: %v", diff, ValidateScene(in))
			}
		})
	}
}

// TestRouteSpeed checks that a march route is not held to a piece's speed limit: a leg of 50 km
// in 100 ms passes S4, while the same move made by a piece fails it.
func TestRouteSpeed(t *testing.T) {
	t.Parallel()
	in := frameDrill(t)
	ch := region(&in)
	ch.Routes[0].Towns[1].T, ch.Clock[1].At = 20900, 20900
	if got := rulesOf(in); slices.Contains(got, "S4") || slices.Contains(got, "S16") {
		t.Errorf("a fast route leg broke %v: %v", got, ValidateScene(in))
	}
	a, b := ch.Routes[0].Towns[1], ch.Routes[0].Towns[2]
	piece := Piece{ID: "column", Keys: []Key{{T: a.T, Lat: a.At[0], Lon: a.At[1]}, {T: b.T, Lat: b.At[0], Lon: b.At[1]}}}
	var got []string
	checkSpeed(Chapter{ID: "march", Pieces: []Piece{piece}}, speedLimit("region"), func(rule, _, _ string, _ ...any) {
		got = append(got, rule)
	})
	if diff := cmp.Diff([]string{"S4"}, got); diff != "" {
		t.Errorf("the same move as a piece (-want +got):\n%s", diff)
	}
}

// TestChapterFrameGround checks that a chapter takes its own frame and ground, and the scene's
// when it has none.
func TestChapterFrameGround(t *testing.T) {
	t.Parallel()
	in := frameDrill(t)
	sc := in.Scene
	tests := []struct {
		WantFrame LatLon
		WantScale string
		Ch        Chapter
	}{{ // Test 0: The region chapter's own frame and ground.
		WantFrame: LatLon{39.85, -77.45}, WantScale: "region", Ch: sc.Chapters[0],
	}, { // Test 1: The field chapter falls back to the scene's.
		WantFrame: sc.Frame, WantScale: "", Ch: sc.Chapters[1],
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			if diff := cmp.Diff(test.WantFrame, sc.ChapterFrame(test.Ch)); diff != "" {
				t.Errorf("frame mismatch (-want +got):\n%s", diff)
			}
			if diff := cmp.Diff(test.WantScale, sc.ChapterGround(test.Ch).Scale); diff != "" {
				t.Errorf("scale mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

// TestShiftRouteAndFar checks that a time shift moves route towns and the far place's window.
func TestShiftRouteAndFar(t *testing.T) {
	t.Parallel()
	in := frameDrill(t)
	got, err := ShiftScene(in.Scene, Shift{Chapter: "march", Sentence: 2, Ms: 500})
	if err != nil {
		t.Fatalf("shift: %v", err)
	}
	ch := got.Chapters[0]
	gotTimes := []int{ch.Routes[0].Towns[0].T, ch.Routes[0].Towns[1].T, ch.Routes[0].Towns[2].T, ch.Far.From, ch.Far.Until}
	if diff := cmp.Diff([]int{3000, 12000, 21500, 26500, 34500}, gotTimes); diff != "" {
		t.Errorf("times mismatch (-want +got):\n%s", diff)
	}
}
