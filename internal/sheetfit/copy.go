package sheetfit

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
)

// CopyFile is a second copy's check against the primary sheet as it is published: generated,
// never typed. It holds the second fit's figures and no coefficients, so no row can be computed
// through the second copy.
type CopyFile struct {
	// Map is the second copy's map id.
	Map string `json:"map"`
	// Image is the SHA-1 of the second copy's image.
	Image string `json:"image"`
	// Reader is the one reader who read the second copy.
	Reader string `json:"reader"`
	// Picks names the reader's pick file on the second copy.
	Picks string `json:"picks"`
	// Bars names the reader's bar file on the second copy.
	Bars string `json:"bars"`
	// Places names the places file the bars are held to.
	Places string `json:"places"`
	// SecondFit holds the second fit's leave-one-out figures over every point.
	SecondFit Figures `json:"second_fit"`
	// Distances holds, for each bar, how far its center on the second copy lies from its mean
	// center on the primary.
	Distances []CopyDistance `json:"distances"`
	// Spread holds the RMS of the distances and the worst, named by body.
	Spread Figures `json:"spread"`
	// Primary names the primary's fit and its rel_m.
	Primary CopyPrimary `json:"primary"`
	// Sources holds what the Sources sheet may say of the two copies.
	Sources CopySources `json:"sources"`
}

// CopyDistance is one bar's distance between the two copies.
type CopyDistance struct {
	// Body is the id of the body the bar belongs to.
	Body string `json:"body"`
	// Class is the bar's legend class.
	Class string `json:"class"`
	// Label is the bar's label as printed.
	Label string `json:"label"`
	// M is the distance in meters.
	M json.Number `json:"m"`
	// Place is the nearest listed place to the bar's primary center, when it lies within the
	// bound's radius. It is empty when no place does.
	Place string `json:"place,omitempty"`
	// PlaceM is the distance in meters from the bar's primary center to its place.
	PlaceM json.Number `json:"place_m,omitempty"`
}

// CopyPrimary names the primary fit a second copy is checked against.
type CopyPrimary struct {
	// Fit is the primary's fit id.
	Fit string `json:"fit"`
	// RelM is the primary's rel_m, in meters.
	RelM json.Number `json:"rel_m"`
}

// What the Sources sheet may say of a second copy.
const (
	// SaysAgree means the two copies agree within reading error, with rel_m as the bound and no
	// other number.
	SaysAgree = "agree"
	// SaysSpread means the spread is shown, with the note that one reader read the second copy.
	SaysSpread = "spread"
)

// CopySources is what the Sources sheet may say of a second copy. With SaysAgree it carries the
// bound and no other number. With SaysSpread it carries the spread and how many readers read
// the second copy.
type CopySources struct {
	// Says is SaysAgree or SaysSpread.
	Says string `json:"says"`
	// BoundM is the primary's rel_m, the bound the copies agree within, when they agree.
	BoundM json.Number `json:"bound_m,omitempty"`
	// SpreadM is the spread, when it is over the bound.
	SpreadM json.Number `json:"spread_m,omitempty"`
	// Readers is how many readers read the second copy, when the spread is shown.
	Readers int `json:"readers,omitempty"`
}

// copyMapID matches a map id a second copy may carry: lowercase words joined by hyphens.
var copyMapID = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)

// Points returns each pick as a point at the reader's own pixel. A point the reader left
// unread is refused, naming the point and the reader.
func (p PickFile) Points() ([]Point, error) {
	out := make([]Point, 0, len(p.Picks))
	for _, k := range p.Picks {
		if k.Px == nil {
			return nil, fmt.Errorf("%w: reader %s: %q: unread, px is null", ErrPicks, p.Reader, k.Name)
		}
		out = append(out, Point{
			Name: k.Name, Px: *k.Px, At: LatLon{Lat: k.Lat, Lon: k.Lon}, Element: k.Element, Ground: k.Ground,
			Dropped: k.Dropped,
		})
	}
	return out, nil
}

// ReadBarInput reads one bar file and names it by its base name.
func ReadBarInput(path string) (BarInput, error) {
	f, err := readBarFile(path)
	if err != nil {
		return BarInput{}, err
	}
	return BarInput{Name: filepath.Base(path), File: f}, nil
}

// BuildCopy checks a second copy of a published sheet against the primary. One reader's pick
// file on the second copy must hold the primary fit's points and no others, and fits them by
// the same least squares. The reader's bars on the second copy, each through the second fit,
// are measured against the mean of the primary's two reads of the same bar through the primary
// fit. Each bar takes the nearest listed place to that primary center within the bound's
// radius, and each place must hold the bound's count of bars. When the second fit's figures are
// computed but a later rule refuses, the result is returned with the error so its figures can
// be shown.
func BuildCopy(
	primary FitFile, primaryBars BarPair, picks PickInput, bars BarInput, places PlacesInput,
	bd Bounds,
) (CopyFile, error) {
	pf, err := ParsePicks(picks.Data)
	if err != nil {
		return CopyFile{}, fmt.Errorf("%s: %w", picks.Name, err)
	}
	if err := pf.checkFile(); err != nil {
		return CopyFile{}, fmt.Errorf("%s: %w", picks.Name, err)
	}
	pub, err := checkCopyInputs(primary, primaryBars, pf, picks.Name, bars, bd)
	if err != nil {
		return CopyFile{}, err
	}
	if err := checkPlaces(places, pf.Map, bd); err != nil {
		return CopyFile{}, err
	}
	points, err := pf.Points()
	if err != nil {
		return CopyFile{}, err
	}
	if err := matchPrimary(primary, points); err != nil {
		return CopyFile{}, err
	}
	var kept []Point
	for _, p := range points {
		if p.Dropped == nil {
			kept = append(kept, p)
		}
	}
	if len(kept) < bd.MinPoints {
		return CopyFile{}, fmt.Errorf("%w: %d kept points, the second fit takes %d or more",
			ErrCopy, len(kept), bd.MinPoints)
	}
	second, err := secondFit(kept)
	if err != nil {
		return CopyFile{}, err
	}
	allMiss, err := leaveOneOut(points)
	if err != nil {
		return CopyFile{}, err
	}
	names := make([]string, len(points))
	for i, p := range points {
		names[i] = p.Name
	}
	out := CopyFile{
		Map: pf.Map, Image: pf.Image, Reader: pf.Reader, Picks: picks.Name, Bars: bars.Name,
		Places: places.Name, SecondFit: figures(names, allMiss),
		Primary: CopyPrimary{Fit: primary.ID, RelM: primary.RelM},
	}
	if rms, _ := out.SecondFit.RMSM.Float64(); rms > bd.MaxRMSM {
		return out, fmt.Errorf("%w: the second fit's all-point leave-one-out RMS %s m is over %g m "+
			"(worst %s, %s m): read it again once, and if it still fails, stop for the top tier: "+
			"which copy do the rows stand on", ErrCopy, out.SecondFit.RMSM, bd.MaxRMSM,
			out.SecondFit.Worst, out.SecondFit.WorstM)
	}
	dists, centers, err := copyDistances(primaryBars, pub, bars.File, second, bd)
	if err != nil {
		return out, err
	}
	err = placeBars(dists, centers, places.File.Places, bd)
	out.Distances = dists
	if err != nil {
		return out, err
	}
	bodies := make([]string, len(dists))
	ms := make([]float64, len(dists))
	for i, d := range dists {
		bodies[i] = d.Body
		ms[i], _ = d.M.Float64()
	}
	out.Spread = figures(bodies, ms)
	spread, _ := out.Spread.RMSM.Float64()
	if spread > bd.MaxSpreadM {
		return out, fmt.Errorf("%w: the spread between the two copies, %s m, is over %g m "+
			"(worst %s, %s m): stop for the top tier: which copy do the rows stand on",
			ErrCopy, out.Spread.RMSM, bd.MaxSpreadM, out.Spread.Worst, out.Spread.WorstM)
	}
	rel, err := primary.RelM.Float64()
	if err != nil {
		return out, fmt.Errorf("%w: the primary's rel_m %q: %w", ErrCopy, primary.RelM, err)
	}
	if spread <= rel {
		out.Sources = CopySources{Says: SaysAgree, BoundM: primary.RelM}
	} else {
		out.Sources = CopySources{Says: SaysSpread, SpreadM: out.Spread.RMSM, Readers: 1}
	}
	return out, nil
}

// checkCopyInputs checks the second copy's files against each other and against the primary,
// and returns the primary fit read back for use. The second copy has its own map id and image,
// its files are named by its map id and reader, the reader is one of the primary's bar readers,
// and the primary's bar files are the ones its rel_m was measured from.
func checkCopyInputs(
	primary FitFile, primaryBars BarPair, pf PickFile, picksName string, bars BarInput, bd Bounds,
) (*Fit, error) {
	bf := bars.File
	switch {
	case !copyMapID.MatchString(pf.Map):
		return nil, fmt.Errorf("%w: map id %q is not lowercase words joined by hyphens", ErrCopy, pf.Map)
	case pf.Map == primary.Map:
		return nil, fmt.Errorf("%w: the second copy has the primary's map id %q; it takes its own",
			ErrCopy, pf.Map)
	case pf.Image == primary.Image:
		return nil, fmt.Errorf("%w: the second copy's image is the primary's", ErrCopy)
	case picksName != pf.Map+".picks."+pf.Reader+".json":
		return nil, fmt.Errorf("%w: the pick file of map %s, reader %s, must be named "+
			"%s.picks.%s.json, not %s", ErrCopy, pf.Map, pf.Reader, pf.Map, pf.Reader, picksName)
	case bars.Name != pf.Map+".bars."+pf.Reader+".json":
		return nil, fmt.Errorf("%w: the bar file of map %s, reader %s, must be named "+
			"%s.bars.%s.json, not %s", ErrCopy, pf.Map, pf.Reader, pf.Map, pf.Reader, bars.Name)
	case bf.Map != pf.Map || bf.Image != pf.Image || bf.Reader != pf.Reader:
		return nil, fmt.Errorf("%w: the bar file names map %s, image %s, reader %s; "+
			"the pick file names %s, %s, %s",
			ErrCopy, bf.Map, bf.Image, bf.Reader, pf.Map, pf.Image, pf.Reader)
	case primary.RelM == "" || len(primary.Bars) != 2:
		return nil, fmt.Errorf("%w: the primary fit %s has no rel_m, so a copy has no bound "+
			"to be held to", ErrCopy, primary.ID)
	case primaryBars.A.Name != primary.Bars[0] || primaryBars.B.Name != primary.Bars[1]:
		return nil, fmt.Errorf("%w: the primary's bar files are %v, its fit measured rel_m from %v",
			ErrCopy, []string{primaryBars.A.Name, primaryBars.B.Name}, primary.Bars)
	case pf.Reader != primaryBars.A.File.Reader && pf.Reader != primaryBars.B.File.Reader:
		return nil, fmt.Errorf("%w: reader %s is not one of the primary's readers, %s and %s",
			ErrCopy, pf.Reader, primaryBars.A.File.Reader, primaryBars.B.File.Reader)
	}
	pub, err := ParseFit(primary)
	if err != nil {
		return nil, err
	}
	rel, err := RelM(primaryBars, pub, bd)
	if err != nil {
		return nil, err
	}
	if got := fixed(rel, 1); got != primary.RelM {
		return nil, fmt.Errorf("%w: the primary's bar files give rel_m %s m, its fit publishes %s m",
			ErrCopy, got, primary.RelM)
	}
	return pub, nil
}

// matchPrimary checks the second copy's points are the primary fit's and no others: the same
// names, elements, ground rows, latitude and longitude, and drops.
func matchPrimary(primary FitFile, points []Point) error {
	byName := make(map[string]Point, len(points))
	for _, p := range points {
		byName[p.Name] = p
	}
	inPrimary := make(map[string]bool, len(primary.Points))
	var errs []error
	for _, fp := range primary.Points {
		inPrimary[fp.Name] = true
		p, ok := byName[fp.Name]
		switch {
		case !ok:
			errs = append(errs, fmt.Errorf("%w: %q is a point of the primary fit the pick file lacks",
				ErrCopy, fp.Name))
		case p.Element != fp.Element:
			errs = append(errs, fmt.Errorf("%w: %q names %s %d, the primary %s %d",
				ErrCopy, fp.Name, p.Element.Type, p.Element.ID, fp.Element.Type, fp.Element.ID))
		case p.Ground != fp.Ground:
			errs = append(errs, fmt.Errorf("%w: %q names ground row %q, the primary %q",
				ErrCopy, fp.Name, p.Ground, fp.Ground))
		case fixed(p.At.Lat, 7) != fp.Lat || fixed(p.At.Lon, 7) != fp.Lon:
			errs = append(errs, fmt.Errorf("%w: %q lies at %v, %v, the primary at %s, %s; "+
				"copy both from the primary's control list",
				ErrCopy, fp.Name, p.At.Lat, p.At.Lon, fp.Lat, fp.Lon))
		case (p.Dropped == nil) != (fp.Dropped == nil) || p.Dropped != nil && *p.Dropped != *fp.Dropped:
			errs = append(errs, fmt.Errorf("%w: %q is dropped differently from the primary",
				ErrCopy, fp.Name))
		}
	}
	for _, p := range points {
		if !inPrimary[p.Name] {
			errs = append(errs, fmt.Errorf("%w: %q is not a point of the primary fit", ErrCopy, p.Name))
		}
	}
	return errors.Join(errs...)
}

// secondFit fits the kept points and reads the coefficients back from the fixed decimal strings
// a published fit would carry, so the second fit's arithmetic is the primary's. Its hull is the
// hull of the kept points' pixels.
func secondFit(kept []Point) (*Fit, error) {
	f, err := solveAffine(kept)
	if err != nil {
		return nil, err
	}
	lat, err := parseCoef(coef(f.lat))
	if err != nil {
		return nil, err
	}
	lon, err := parseCoef(coef(f.lon))
	if err != nil {
		return nil, err
	}
	return &Fit{tf: affine{lat: lat, lon: lon}, Hull: hull(kept)}, nil
}

// copyDistances measures each of the second copy's bars against the primary: its center through
// the second fit against the mean center of the primary's two reads through the primary fit. The
// bars must be the bound's count of front bars of as many bodies, each pairing with exactly one
// bar the primary's two readers both read, by body, class, label, and place, and each end inside
// the second fit's hull. It returns each bar's primary center beside its distance.
func copyDistances(
	primaryBars BarPair, pub *Fit, copyBars BarFile, second *Fit, bd Bounds,
) ([]CopyDistance, []LatLon, error) {
	matches, err := pairBars(primaryBars)
	if err != nil {
		return nil, nil, err
	}
	byKey := map[barKey][]barMatch{}
	for _, m := range matches {
		k := barKey{body: m.a.Body, class: m.a.Class, label: m.a.Label, place: m.a.Place}
		byKey[k] = append(byKey[k], m)
	}
	var errs []error
	bad := func(format string, a ...any) {
		errs = append(errs, fmt.Errorf("%w: %s", ErrCopy, fmt.Sprintf(format, a...)))
	}
	if n := len(copyBars.Bars); n != bd.CopyBars {
		bad("the second copy holds %d bars, the check takes %d front bars of %d bodies",
			n, bd.CopyBars, bd.CopyBars)
	}
	var (
		bodies  []string
		out     []CopyDistance
		centers []LatLon
	)
	for _, b := range copyBars.Bars {
		name := fmt.Sprintf("bar %s %q", b.Body, b.Label)
		if b.Place != "front" {
			bad("%s is %q, the check takes front bars", name, b.Place)
		}
		if slices.Contains(bodies, b.Body) {
			bad("%s is a second bar of body %s, the check takes one bar a body", name, b.Body)
		}
		bodies = append(bodies, b.Body)
		for e, px := range b.Ends {
			if !second.InHull(px) {
				bad("%s end %d %v lies outside the hull of the second fit's control points", name, e+1, px)
			}
		}
		ms := byKey[barKey{body: b.Body, class: b.Class, label: b.Label, place: b.Place}]
		if len(ms) != 1 {
			bad("%s (%s, %s) pairs with %d bars the primary's readers both read, it must pair with one",
				name, b.Class, b.Place, len(ms))
			continue
		}
		ca, cb := barCenter(ms[0].a), barCenter(ms[0].b)
		primaryAt := pub.Apply([2]float64{(ca[0] + cb[0]) / 2, (ca[1] + cb[1]) / 2})
		d := Meters(second.Apply(barCenter(b)), primaryAt)
		out = append(out, CopyDistance{Body: b.Body, Class: b.Class, Label: b.Label, M: fixed(d, 1)})
		centers = append(centers, primaryAt)
	}
	if len(errs) > 0 {
		return nil, nil, errors.Join(errs...)
	}
	return out, centers, nil
}

// MarshalCopy writes a copy check the one way copy files are written: two-space indent, no HTML
// escaping, and a closing newline.
func MarshalCopy(c CopyFile) ([]byte, error) {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	if err := enc.Encode(c); err != nil {
		return nil, fmt.Errorf("%w: encode: %w", ErrCopy, err)
	}
	return buf.Bytes(), nil
}

// CopyPath returns where a second copy's check is written: <map>.copy.json in dir.
func CopyPath(dir, mapID string) string {
	return filepath.Join(dir, mapID+".copy.json")
}

// WriteCopy writes a copy check to path, which must be named <map>.copy.json for the copy's own
// map id, so the copy part can write no other file and never a fit.
func WriteCopy(path string, c CopyFile) error {
	if want := c.Map + ".copy.json"; filepath.Base(path) != want || !copyMapID.MatchString(c.Map) {
		return fmt.Errorf("%w: a copy check of map %q is written only as %s, not %s",
			ErrCopy, c.Map, want, filepath.Base(path))
	}
	data, err := MarshalCopy(c)
	if err != nil {
		return err
	}
	if err := os.WriteFile(path, data, 0o644); err != nil {
		return fmt.Errorf("%w: %w", ErrCopy, err)
	}
	return nil
}

// ReadCopyFile reads a published copy check. Unknown fields are refused.
func ReadCopyFile(path string) (CopyFile, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return CopyFile{}, fmt.Errorf("%w: %w", ErrCopy, err)
	}
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	dec.UseNumber()
	var c CopyFile
	if err := dec.Decode(&c); err != nil {
		return CopyFile{}, fmt.Errorf("%w: %s: %w", ErrCopy, path, err)
	}
	if want := c.Map + ".copy.json"; filepath.Base(path) != want {
		return CopyFile{}, fmt.Errorf("%w: %s holds map %q, so it must be named %s",
			ErrCopy, path, c.Map, want)
	}
	return c, nil
}

// RebuildCopy rebuilds the copy check at path from the files beside it: the second copy's
// pick, bar, and places files it names, the fit in the same folder whose id it names, and the
// bar files that fit names. It returns the rebuilt bytes. A primary fit that has changed since
// the check was made is not found, so a stale check fails. It reads no extract.
func RebuildCopy(path string, bd Bounds) ([]byte, error) {
	c, err := ReadCopyFile(path)
	if err != nil {
		return nil, err
	}
	dir := filepath.Dir(path)
	fitPaths, err := filepath.Glob(filepath.Join(dir, "*.fit.json"))
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrCopy, err)
	}
	var (
		primary FitFile
		found   bool
	)
	for _, p := range fitPaths {
		ff, err := ReadFitFile(p)
		if err != nil {
			return nil, err
		}
		if ff.ID == c.Primary.Fit {
			primary, found = ff, true
		}
	}
	if !found {
		return nil, fmt.Errorf("%w: %s: no fit beside it has id %s; the check is stale",
			ErrCopy, path, c.Primary.Fit)
	}
	if len(primary.Bars) != 2 {
		return nil, fmt.Errorf("%w: the primary fit %s names no bar files", ErrCopy, primary.ID)
	}
	pa, pb := filepath.Join(dir, primary.Bars[0]), filepath.Join(dir, primary.Bars[1])
	primaryBars, err := ReadBarPair(pa, pb)
	if err != nil {
		return nil, err
	}
	data, err := os.ReadFile(filepath.Join(dir, c.Picks))
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrPicks, err)
	}
	bars, err := ReadBarInput(filepath.Join(dir, c.Bars))
	if err != nil {
		return nil, err
	}
	places, err := ReadPlacesFile(filepath.Join(dir, c.Places))
	if err != nil {
		return nil, err
	}
	in := PickInput{Name: c.Picks, Data: data}
	rebuilt, err := BuildCopy(primary, primaryBars, in, bars, places, bd)
	if err != nil {
		return nil, err
	}
	return MarshalCopy(rebuilt)
}
