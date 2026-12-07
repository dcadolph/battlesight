package sheetfit

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"os"
	"regexp"
	"strconv"
)

// PickFile is one reader's control picks on one map sheet.
type PickFile struct {
	// Map is the map sheet's id.
	Map string `json:"map"`
	// Image is the SHA-1 of the sheet image the picks were read on.
	Image string `json:"image"`
	// Reader is the reader's id.
	Reader string `json:"reader"`
	// Picks holds one pick a control point.
	Picks []Pick `json:"picks"`
}

// Pick is one control point as one reader placed it.
type Pick struct {
	// Name is the control point's name, the same in every reader's file.
	Name string `json:"name"`
	// Px is the full-image pixel, x then y, origin top left. It is null when the reader left the
	// point unread, and an unread point is refused, never averaged or dropped.
	Px *[2]float64 `json:"px"`
	// Crop is the full-image offset of the crop the pick was read on.
	Crop [2]int `json:"crop"`
	// Element is the map element the point stands for.
	Element Element `json:"element"`
	// At says which point of the element: node for a node, which for a crossing is the node two
	// named ways share, or box-center for the center of the box around a way's nodes.
	At string `json:"at"`
	// Ground is the id of the ground row that sources the feature's existence at the map's date.
	Ground string `json:"ground"`
	// Lat is the element point's latitude as the pinned extract gives it.
	Lat float64 `json:"lat"`
	// Lon is the element point's longitude as the pinned extract gives it.
	Lon float64 `json:"lon"`
	// Dropped names the row that sources the feature's move or rebuild, when the point is kept
	// out of the fit.
	Dropped *Drop `json:"dropped,omitempty"`
	// Note is the reader's own word on the pick, such as why a point is unread.
	Note string `json:"note,omitempty"`
}

// Element names an OpenStreetMap element.
type Element struct {
	// Type is node or way.
	Type string `json:"type"`
	// ID is the element id.
	ID int64 `json:"id"`
}

// Drop is why a control point is kept out of the fit.
type Drop struct {
	// Row is the id of the row that sources the move or rebuild.
	Row string `json:"row"`
	// Reason says what moved or was rebuilt.
	Reason string `json:"reason"`
}

// Point is one control point with the mean of two readers' pixels.
type Point struct {
	// Name is the control point's name.
	Name string
	// Px is the mean full-image pixel.
	Px [2]float64
	// At is the point on the ground.
	At LatLon
	// Element is the map element the point stands for.
	Element Element
	// Ground is the ground row that sources the feature's existence.
	Ground string
	// Dropped is set when the point is kept out of the fit.
	Dropped *Drop
}

// sha1Hex matches a SHA-1 in hex.
var sha1Hex = regexp.MustCompile(`^[0-9a-f]{40}$`)

// ParsePicks reads a pick file from its bytes. Unknown fields are refused.
func ParsePicks(data []byte) (PickFile, error) {
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	var p PickFile
	if err := dec.Decode(&p); err != nil {
		return PickFile{}, fmt.Errorf("%w: does not parse: %w", ErrPicks, err)
	}
	return p, nil
}

// ReadPicks reads a pick file and returns it with its bytes.
func ReadPicks(path string) (PickFile, []byte, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return PickFile{}, nil, fmt.Errorf("%w: %w", ErrPicks, err)
	}
	p, err := ParsePicks(data)
	if err != nil {
		return PickFile{}, nil, fmt.Errorf("%s: %w", path, err)
	}
	return p, data, nil
}

// checkFile checks one pick file on its own.
func (p PickFile) checkFile() error {
	switch {
	case p.Map == "":
		return fmt.Errorf("%w: no map id", ErrPicks)
	case !sha1Hex.MatchString(p.Image):
		return fmt.Errorf("%w: image %q is not a SHA-1", ErrPicks, p.Image)
	case p.Reader == "":
		return fmt.Errorf("%w: no reader id", ErrPicks)
	}
	seen := map[string]bool{}
	for _, k := range p.Picks {
		if k.Name == "" {
			return fmt.Errorf("%w: reader %s: a pick has no name", ErrPicks, p.Reader)
		}
		if seen[k.Name] {
			return fmt.Errorf("%w: reader %s: %q twice", ErrPicks, p.Reader, k.Name)
		}
		seen[k.Name] = true
		if err := k.check(); err != nil {
			return fmt.Errorf("%w: reader %s: %q: %w", ErrPicks, p.Reader, k.Name, err)
		}
	}
	return nil
}

// check checks one pick on its own.
func (k Pick) check() error {
	if k.Px == nil {
		if k.Note != "" {
			return fmt.Errorf("unread, px is null (note: %s)", k.Note)
		}
		return errors.New("unread, px is null")
	}
	switch {
	case k.Px[0] < 0 || k.Px[1] < 0:
		return fmt.Errorf("pixel %v is off the image", *k.Px)
	case k.Crop[0] < 0 || k.Crop[1] < 0 || k.Px[0] < float64(k.Crop[0]) || k.Px[1] < float64(k.Crop[1]):
		return fmt.Errorf("pixel %v lies before its crop's offset %v", *k.Px, k.Crop)
	case k.Element.Type == "node" && k.At != "node", k.Element.Type == "way" && k.At != "box-center":
		return fmt.Errorf("a %s is read at %q", k.Element.Type, k.At)
	case k.Element.Type != "node" && k.Element.Type != "way":
		return fmt.Errorf("element type %q is not node or way", k.Element.Type)
	case k.Element.ID <= 0:
		return fmt.Errorf("element id %d", k.Element.ID)
	case k.Ground == "":
		return fmt.Errorf("no ground row sources the feature")
	case k.Lat == 0 || k.Lon == 0:
		return fmt.Errorf("no point")
	case k.Dropped != nil && k.Dropped.Row == "":
		return fmt.Errorf("dropped with no row")
	case k.Dropped != nil && k.Dropped.Reason == "":
		return fmt.Errorf("dropped with no reason")
	}
	return nil
}

// pickDiff says how two readers' picks of one point differ in what they name, or is empty.
// Latitude and longitude are compared exactly, since both readers copy them from the control
// list the lister writes from the pinned extract and neither types one.
func pickDiff(a, b Pick) string {
	switch {
	case a.Element != b.Element:
		return fmt.Sprintf("the readers name elements %s %d and %s %d",
			a.Element.Type, a.Element.ID, b.Element.Type, b.Element.ID)
	case a.At != b.At:
		return fmt.Sprintf("the readers read it at %q and %q", a.At, b.At)
	case a.Ground != b.Ground:
		return fmt.Sprintf("the readers name ground rows %q and %q", a.Ground, b.Ground)
	case a.Lat != b.Lat || a.Lon != b.Lon:
		return fmt.Sprintf("the readers' latitude and longitude differ, %v, %v and %v, %v; "+
			"copy both from the control list", a.Lat, a.Lon, b.Lat, b.Lon)
	case (a.Dropped == nil) != (b.Dropped == nil) || a.Dropped != nil && *a.Dropped != *b.Dropped:
		return "the readers drop it differently"
	}
	return ""
}

// MergePicks checks two readers' pick files against each other and returns each point at the
// mean of the two readers' pixels, in the first file's order. Files from one reader, files
// equal to the pixel, a point either reader left unread, and a point the readers place more
// than the bound apart are refused.
func MergePicks(a, b PickFile, bd Bounds) ([]Point, error) {
	for _, p := range []PickFile{a, b} {
		if err := p.checkFile(); err != nil {
			return nil, err
		}
	}
	switch {
	case a.Reader == b.Reader:
		return nil, fmt.Errorf("%w: both files are reader %s", ErrPicks, a.Reader)
	case a.Map != b.Map:
		return nil, fmt.Errorf("%w: maps %s and %s differ", ErrPicks, a.Map, b.Map)
	case a.Image != b.Image:
		return nil, fmt.Errorf("%w: images %s and %s differ", ErrPicks, a.Image, b.Image)
	case len(a.Picks) != len(b.Picks):
		return nil, fmt.Errorf("%w: reader %s has %d points and reader %s has %d",
			ErrPicks, a.Reader, len(a.Picks), b.Reader, len(b.Picks))
	}
	byName := make(map[string]Pick, len(b.Picks))
	for _, k := range b.Picks {
		byName[k.Name] = k
	}
	points := make([]Point, 0, len(a.Picks))
	samePixels := true
	var far []string
	for _, ka := range a.Picks {
		kb, ok := byName[ka.Name]
		if !ok {
			return nil, fmt.Errorf("%w: %q is in reader %s's file only", ErrPicks, ka.Name, a.Reader)
		}
		if d := pickDiff(ka, kb); d != "" {
			return nil, fmt.Errorf("%w: %q: %s", ErrPicks, ka.Name, d)
		}
		pa, pb := *ka.Px, *kb.Px
		if pa != pb {
			samePixels = false
		}
		if d := math.Hypot(pa[0]-pb[0], pa[1]-pb[1]); d > bd.ReaderPx {
			far = append(far, fmt.Sprintf("%s %.1f px", ka.Name, d))
		}
		points = append(points, Point{
			Name: ka.Name, Px: [2]float64{(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2},
			At: LatLon{Lat: ka.Lat, Lon: ka.Lon}, Element: ka.Element, Ground: ka.Ground, Dropped: ka.Dropped,
		})
	}
	if samePixels {
		return nil, fmt.Errorf("%w: the two files are equal to the pixel, so one is a copy", ErrPicks)
	}
	if len(far) > 0 {
		return nil, fmt.Errorf("%w: read again, the readers differ by more than %g px at: %v",
			ErrPicks, bd.ReaderPx, far)
	}
	return points, nil
}

// CheckAgainstExtract checks each point's latitude and longitude against the pinned extract.
func CheckAgainstExtract(points []Point, x *Extract) error {
	for _, p := range points {
		at, err := x.Coord(p.Element.Type, strconv.FormatInt(p.Element.ID, 10))
		if err != nil {
			return fmt.Errorf("%w: %q: %w", ErrPicks, p.Name, err)
		}
		if math.Abs(at.Lat-p.At.Lat) > 1e-7 || math.Abs(at.Lon-p.At.Lon) > 1e-7 {
			return fmt.Errorf("%w: %q: point %v differs from the extract's %v", ErrPicks, p.Name, p.At, at)
		}
	}
	return nil
}
