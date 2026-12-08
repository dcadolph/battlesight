package sheetfit

import (
	"bytes"
	"cmp"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
)

// PlacesFile is the hand-written list of places a ruling names for one second copy's check.
// Each place is an extract element, so every bar's place is computed from it, never typed.
type PlacesFile struct {
	// Map is the second copy's map id.
	Map string `json:"map"`
	// Places holds the places the ruling names.
	Places []CopyPlace `json:"places"`
}

// CopyPlace is one place a ruling names: a standing structure on the ground it names, carried
// as a pick carries its element.
type CopyPlace struct {
	// Name is the place's name, such as Oak Hill.
	Name string `json:"name"`
	// Element is the map element that stands for the place.
	Element Element `json:"element"`
	// At says which point of the element: node for a node, or box-center for a way.
	At string `json:"at"`
	// Lat is the element point's latitude as the pinned extract gives it.
	Lat float64 `json:"lat"`
	// Lon is the element point's longitude as the pinned extract gives it.
	Lon float64 `json:"lon"`
}

// PlacesInput is a places file and its name.
type PlacesInput struct {
	// Name is the file's name, as the copy check records it.
	Name string
	// File is the file's places.
	File PlacesFile
}

// point returns the place's point on the ground.
func (p CopyPlace) point() LatLon {
	return LatLon{Lat: p.Lat, Lon: p.Lon}
}

// ReadPlacesFile reads a places file and names it by its base name. Unknown fields are refused.
func ReadPlacesFile(path string) (PlacesInput, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return PlacesInput{}, fmt.Errorf("%w: %w", ErrPlaces, err)
	}
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	var f PlacesFile
	if err := dec.Decode(&f); err != nil {
		return PlacesInput{}, fmt.Errorf("%w: %s: does not parse: %w", ErrPlaces, path, err)
	}
	return PlacesInput{Name: filepath.Base(path), File: f}, nil
}

// CheckPlaces checks each place's latitude and longitude against the pinned extract, to 1e-7
// degrees, the same as a pick's.
func CheckPlaces(f PlacesFile, x *Extract) error {
	var errs []error
	for _, p := range f.Places {
		at, err := x.Coord(p.Element.Type, strconv.FormatInt(p.Element.ID, 10))
		if err != nil {
			errs = append(errs, fmt.Errorf("%w: %q: %w", ErrPlaces, p.Name, err))
			continue
		}
		if math.Abs(at.Lat-p.Lat) > 1e-7 || math.Abs(at.Lon-p.Lon) > 1e-7 {
			errs = append(errs, fmt.Errorf("%w: %q: point %.7f, %.7f differs from the extract's "+
				"%s %d at %.7f, %.7f",
				ErrPlaces, p.Name, p.Lat, p.Lon, p.Element.Type, p.Element.ID, at.Lat, at.Lon))
		}
	}
	return errors.Join(errs...)
}

// checkPlaces checks a places file on its own: named for the copy's map id, the bound's count
// of places or more, each well formed and named once, and no two closer than the bound's
// radius, so no bar can lie within reach of two places.
func checkPlaces(in PlacesInput, mapID string, bd Bounds) error {
	f := in.File
	switch {
	case in.Name != mapID+".places.json":
		return fmt.Errorf("%w: the places file of map %s must be named %s.places.json, not %s",
			ErrPlaces, mapID, mapID, in.Name)
	case f.Map != mapID:
		return fmt.Errorf("%w: %s names map %q, the second copy is %q", ErrPlaces, in.Name, f.Map, mapID)
	case len(f.Places) < bd.CopyPlaces:
		return fmt.Errorf("%w: %s lists %d places, the check takes %d or more",
			ErrPlaces, in.Name, len(f.Places), bd.CopyPlaces)
	}
	var names []string
	for _, p := range f.Places {
		if slices.Contains(names, p.Name) {
			return fmt.Errorf("%w: %q twice", ErrPlaces, p.Name)
		}
		names = append(names, p.Name)
		if err := p.check(); err != nil {
			return fmt.Errorf("%w: %q: %w", ErrPlaces, p.Name, err)
		}
	}
	var errs []error
	for i, a := range f.Places {
		for _, b := range f.Places[i+1:] {
			if d := Meters(a.point(), b.point()); d < bd.CopyPlaceM {
				errs = append(errs, fmt.Errorf("%w: %q and %q lie %s m apart, under %g m",
					ErrPlaces, a.Name, b.Name, fixed(d, 1), bd.CopyPlaceM))
			}
		}
	}
	return errors.Join(errs...)
}

// check checks one place on its own.
func (p CopyPlace) check() error {
	switch {
	case p.Name == "":
		return errors.New("no name")
	case p.Element.Type != "node" && p.Element.Type != "way":
		return fmt.Errorf("element type %q is not node or way", p.Element.Type)
	case p.Element.Type == "node" && p.At != "node", p.Element.Type == "way" && p.At != "box-center":
		return fmt.Errorf("a %s is read at %q", p.Element.Type, p.At)
	case p.Element.ID <= 0:
		return fmt.Errorf("element id %d", p.Element.ID)
	case p.Lat == 0 || p.Lon == 0:
		return errors.New("no point")
	}
	return nil
}

// placeBars gives each bar its place: the nearest listed place to its primary center, when that
// place lies within the bound's radius, and otherwise none. A place with fewer than the bound's
// count of bars is refused, with every bar's distance to it.
func placeBars(dists []CopyDistance, centers []LatLon, places []CopyPlace, bd Bounds) error {
	count := make([]int, len(places))
	for i, c := range centers {
		best, bestM := -1, math.Inf(1)
		for j, p := range places {
			if d := Meters(c, p.point()); d < bestM {
				best, bestM = j, d
			}
		}
		if best >= 0 && bestM <= bd.CopyPlaceM {
			dists[i].Place, dists[i].PlaceM = places[best].Name, fixed(bestM, 1)
			count[best]++
		}
	}
	var errs []error
	for j, p := range places {
		if count[j] >= bd.CopyPerPlace {
			continue
		}
		far := make([]string, len(centers))
		order := make([]int, len(centers))
		ms := make([]float64, len(centers))
		for i, c := range centers {
			order[i], ms[i] = i, Meters(c, p.point())
		}
		slices.SortStableFunc(order, func(a, b int) int { return cmp.Compare(ms[a], ms[b]) })
		for k, i := range order {
			far[k] = fmt.Sprintf("%s %s m", dists[i].Body, fixed(ms[i], 1))
		}
		bars := fmt.Sprintf("%d bars", count[j])
		if count[j] == 1 {
			bars = "1 bar"
		}
		errs = append(errs, fmt.Errorf("%w: place %q holds %s within %g m, it takes %d; "+
			"each bar's primary center lies from it at: %s",
			ErrCopy, p.Name, bars, bd.CopyPlaceM, bd.CopyPerPlace, strings.Join(far, ", ")))
	}
	return errors.Join(errs...)
}
