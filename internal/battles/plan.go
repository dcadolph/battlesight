package battles

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"os"
	"strconv"
)

// planFileName is the plan file's name inside a battle's folder.
const planFileName = "plan.json"

// Plan is a battle drawn in meters about one point, for a field nobody has found. It is laid on the
// ground by one placing, which every body takes, so the plan moves as one piece.
type Plan struct {
	// Note says what the meters and times mean and what in the plan is ours.
	Note string `json:"note"`
	// Placing is where the plan lies on the ground.
	Placing PlanPlacing `json:"placing"`
	// Camps holds each camp's place in the plan.
	Camps map[string]PlanPoint `json:"camps,omitempty"`
	// Crossings holds the places in the plan where each army crosses the river.
	Crossings map[string][]PlanPoint `json:"crossings,omitempty"`
	// Units holds the plan's bodies by the id their pieces take in the scene.
	Units map[string]PlanUnit `json:"units"`
}

// PlanPoint is a point of a plan in meters: along the battle line, then up the plan.
type PlanPoint [2]float64

// PlanPlacing is one slide along a river's bank and one turn, from scripts/fit_plan.py.
type PlanPlacing struct {
	// Start is the point the plan was slid from.
	Start LatLon `json:"start"`
	// StartUp is the bearing the plan's up had before the turn, in degrees from north.
	StartUp float64 `json:"startUp"`
	// SlideM is how far down the bank the plan was slid, in meters.
	SlideM float64 `json:"slideM"`
	// TurnDeg is how far the plan was turned clockwise, in degrees.
	TurnDeg float64 `json:"turnDeg"`
	// BankM is how far the plan's point stands from the middle of the river, in meters.
	BankM float64 `json:"bankM"`
	// Origin is where the plan's point lies after the slide.
	Origin LatLon `json:"origin"`
	// Up is the bearing of the plan's up after the turn, in degrees from north.
	Up float64 `json:"up"`
	// Steepest is the steepest ground under each part of the line, in percent.
	Steepest map[string]float64 `json:"steepest,omitempty"`
}

// PlanUnit is one body of a plan.
type PlanUnit struct {
	// Name is the body's display name.
	Name string `json:"name"`
	// Side is the side key, or empty for a shape both sides stand in.
	Side string `json:"side"`
	// Kind is how the body stands, such as close-order or horse.
	Kind string `json:"kind"`
	// Behind is which way the body's rear lies on the plan, up or down.
	Behind string `json:"behind,omitempty"`
	// Basis says what the body's size is read from.
	Basis string `json:"basis"`
	// Keys holds the body's places by the number of the chapter, from 1.
	Keys map[string][]PlanKey `json:"keys"`
}

// PlanKey is a body's shape at one time: a front of seven points, a turned rectangle, or an oval.
type PlanKey struct {
	// T is the time in ms of the chapter.
	T int `json:"t"`
	// Front holds the front's points in order along the plan.
	Front []PlanPoint `json:"front,omitempty"`
	// Depths holds how deep the body is behind each point, in meters.
	Depths []float64 `json:"depths,omitempty"`
	// At is the middle of a rectangle or an oval.
	At PlanPoint `json:"at,omitzero"`
	// Wide is a rectangle's length along its front in meters.
	Wide float64 `json:"wide,omitempty"`
	// Deep is a rectangle's depth in meters.
	Deep float64 `json:"deep,omitempty"`
	// Turn is how far a rectangle is turned counterclockwise on the plan, in degrees.
	Turn float64 `json:"turn,omitempty"`
	// Alpha is how strongly the body shows, whole when absent.
	Alpha *float64 `json:"alpha,omitempty"`
	// Faces is in when the body has turned toward the middle of the plan.
	Faces string `json:"faces,omitempty"`
	// Oval holds an oval's half width and half height in meters.
	Oval PlanPoint `json:"oval,omitzero"`
}

// PlacedKey is a plan key laid on the ground, in a scene key's own terms.
type PlacedKey struct {
	// T is the time in ms of the chapter.
	T int `json:"t"`
	// Lat is the latitude of the body's place: the middle point of its front, or of its rectangle.
	Lat float64 `json:"lat"`
	// Lon is the longitude of the body's place.
	Lon float64 `json:"lon"`
	// Face is the way the body faces, in degrees: 0 east and 90 north.
	Face float64 `json:"face"`
	// Len is the length of the body's front in meters.
	Len float64 `json:"len"`
	// Depth is the body's greatest depth in meters.
	Depth float64 `json:"depth"`
	// Front holds the front's points from the body's right end to its left as it faces, each as
	// meters toward its left and meters ahead of its place.
	Front [][2]float64 `json:"front,omitempty"`
	// Depths holds how deep the body is behind each of those points, in meters.
	Depths []float64 `json:"depths,omitempty"`
}

// LatLon returns where a point of the plan lies on the ground.
func (p PlanPlacing) LatLon(at PlanPoint) LatLon {
	sin, cos := math.Sincos(p.Up * math.Pi / 180)
	east, north := at[0]*cos+at[1]*sin, at[1]*cos-at[0]*sin
	return LatLon{
		p.Origin[0] + north/metersPerDegLat,
		p.Origin[1] + east/(metersPerDegLon*math.Cos(p.Origin[0]*math.Pi/180)),
	}
}

// Point returns the point of the plan that lies at a place on the ground.
func (p PlanPlacing) Point(at LatLon) PlanPoint {
	sin, cos := math.Sincos(p.Up * math.Pi / 180)
	m := toXY(p.Origin, at)
	return PlanPoint{m[0]*cos - m[1]*sin, m[0]*sin + m[1]*cos}
}

// Face returns the way on the ground, 0 east and 90 north, of a way on the plan, which is 0 along
// the line and 90 up.
func (p PlanPlacing) Face(deg float64) float64 {
	return math.Mod(math.Mod(deg-p.Up, 360)+360, 360)
}

// Placed lays one key of a body on the ground. An oval is as wide and as high as its whole width and
// height, and its height runs up the plan. It reports false for one of no size, which is gone.
func (u PlanUnit) Placed(p PlanPlacing, k PlanKey) (PlacedKey, bool) {
	ahead, way := 1.0, 90.0
	if u.Behind == "up" {
		ahead, way = -1, 270
	}
	out := PlacedKey{T: k.T, Len: k.Wide, Depth: k.Deep, Face: p.Face(way + k.Turn)}
	at := k.At
	switch n := len(k.Front); {
	case n > 0:
		at = k.Front[n/2]
		out.Len = k.Front[n-1][0] - k.Front[0][0]
		for i := range n {
			// The plan's points run along the line. A body's own run from its right end to its left,
			// which is the same way when it faces down the plan and the other way when it faces up.
			j := i
			if ahead > 0 {
				j = n - 1 - i
			}
			out.Front = append(out.Front,
				[2]float64{-ahead * (k.Front[j][0] - at[0]), ahead * (k.Front[j][1] - at[1])})
			out.Depths = append(out.Depths, k.Depths[j])
			out.Depth = max(out.Depth, k.Depths[j])
		}
	case k.Oval[0] > 0 && k.Oval[1] > 0:
		out.Len, out.Depth, out.Face = 2*k.Oval[0], 2*k.Oval[1], p.Face(90+k.Turn)
	case k.Wide == 0:
		return PlacedKey{}, false
	}
	// Seven decimals are about a centimeter.
	ll := p.LatLon(at)
	out.Lat, out.Lon = math.Round(ll[0]*1e7)/1e7, math.Round(ll[1]*1e7)/1e7
	return out, true
}

// ChapterKeys returns a body's keys in a chapter, counted from 0, laid on the ground.
func (p Plan) ChapterKeys(id string, chapter int) []PlacedKey {
	u := p.Units[id]
	var out []PlacedKey
	for _, k := range u.Keys[strconv.Itoa(chapter+1)] {
		if placed, ok := u.Placed(p.Placing, k); ok {
			out = append(out, placed)
		}
	}
	return out
}

// ReadPlan reads a battle's plan.json from its folder. It reports false when the battle has none.
func ReadPlan(path string) (Plan, bool, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return Plan{}, false, nil
		}
		return Plan{}, false, fmt.Errorf("read plan: %w", err)
	}
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	var p Plan
	if err := dec.Decode(&p); err != nil {
		return Plan{}, false, fmt.Errorf("%w: %s: %w", ErrScene, path, err)
	}
	return p, true, nil
}
