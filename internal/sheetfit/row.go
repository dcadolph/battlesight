package sheetfit

import (
	"errors"
	"fmt"
	"math"
	"slices"
	"sort"
	"strings"
)

// HullReachM is how far outside the hull of a fit's control points a sheet row's bar end may
// lie, in meters on the ground. A row past it is refused. A row within it is drawn with its
// err_m widened by the distance on top of the fit's own margin, and a grade 1 row drops to 2.
const HullReachM = 100

// HullNote opens the sentence a row graded one lower under the hull reach rule carries at the
// end of its note.
const HullNote = "Hull reach rule:"

// hullFrom precedes the earlier grade at the end of the hull reach sentence.
const hullFrom = ", from grade "

// Body is what a sheet row's bars give through a fit.
type Body struct {
	// At is the body's center.
	At LatLon
	// FrontageM is the chord's length in meters, for a brigade. A regiment, a battery, or a
	// company has none, since one bar's length is never a frontage.
	FrontageM *float64
	// AxisDeg is the chord's compass bearing, from 0 up to 180.
	AxisDeg float64
	// ErrM is the row's placement error in meters.
	ErrM float64
	// OutsideM is how far the bar end farthest outside the hull of the fit's control points
	// lies outside it, in meters on the ground, or 0 when every end lies inside.
	OutsideM float64
}

// Echelons a sheet row may stand for.
var (
	lineEchelons   = []string{"brigade"}
	singleEchelons = []string{"regiment", "battery", "company"}
)

// ComputeRow computes a sheet row's body from its end pixels through the published fit: the
// chord between the two front bar ends farthest apart gives the center, frontage, and axis, and
// the chord is refused when the line bends. Every problem is returned, joined.
func ComputeRow(r Row, f *Fit, bd Bounds) (Body, error) {
	s := r.Sheet
	if s == nil {
		return Body{}, fmt.Errorf("%w: %s: no sheet block", ErrRow, r.ID)
	}
	var errs []error
	bad := func(format string, a ...any) {
		errs = append(errs, fmt.Errorf("%w: %s: %s", ErrRow, r.ID, fmt.Sprintf(format, a...)))
	}
	if s.Map != f.Map {
		bad("map %q is not the fit's map %q", s.Map, f.Map)
	}
	if s.Image != f.Image {
		bad("image %s is not the fit's image %s", s.Image, f.Image)
	}
	if s.Class == "" {
		bad("no legend class")
	}
	if readers := distinct(s.Readers); len(readers) < 2 {
		bad("bars need two readers, the row names %v", s.Readers)
	}
	switch {
	case len(s.Bars) == 0:
		bad("no front bar")
	case slices.Contains(lineEchelons, r.Echelon):
	case slices.Contains(singleEchelons, r.Echelon):
		if len(s.Bars) != 1 || len(s.Reserve) != 0 {
			bad("a %s is one bar, the row holds %d front and %d reserve",
				r.Echelon, len(s.Bars), len(s.Reserve))
		}
	default:
		bad("echelon %q cannot stand on a sheet row", r.Echelon)
	}
	var outside float64
	for _, b := range slices.Concat(s.Bars, s.Reserve) {
		for e, px := range b.Ends {
			d := outsideM(f, px)
			if d > HullReachM {
				bad("bar %q end %d %v lies %.0f m outside the hull of the fit's control points, past the %d m reach",
					b.Label, e+1, px, d, HullReachM)
			}
			outside = max(outside, d)
		}
	}
	if len(errs) > 0 {
		return Body{}, errors.Join(errs...)
	}
	body, err := chord(r.ID, s, f, bd)
	if err != nil {
		return Body{}, err
	}
	if slices.Contains(singleEchelons, r.Echelon) {
		body.FrontageM = nil
	}
	near := nearest(f.Kept, body.At)
	within := 0
	for _, k := range near {
		if Meters(k.At, body.At) <= bd.NearM {
			within++
		}
	}
	if within < bd.NearPoints {
		return Body{}, fmt.Errorf("%w: %s: %d kept control points lie within %g m of the center, the row needs %d",
			ErrRow, r.ID, within, bd.NearM, bd.NearPoints)
	}
	var sum float64
	for _, k := range near[:bd.NearPoints] {
		sum += k.MissM * k.MissM
	}
	local := 2 * math.Sqrt(sum/float64(bd.NearPoints))
	stepped := math.Ceil(math.Max(2*f.KeptRMSM, local)/bd.ErrStepM-1e-9) * bd.ErrStepM
	body.ErrM = math.Max(stepped, bd.MinErrM)
	if outside > 0 {
		body.OutsideM = outside
		body.ErrM = math.Ceil((body.ErrM+outside)/bd.ErrStepM-1e-9) * bd.ErrStepM
	}
	return body, nil
}

// outsideM returns how far a pixel lies outside the hull of the fit's control points, in meters
// on the ground through the fit, or 0 when it lies inside or on the edge. A fit with no hull
// puts every pixel infinitely far outside.
func outsideM(f *Fit, px [2]float64) float64 {
	if f.InHull(px) {
		return 0
	}
	at := f.Apply(px)
	pl := newPlane(at.Lat)
	p := pl.to(at)
	best := math.Inf(1)
	for i := range f.Hull {
		a := pl.to(f.Apply(f.Hull[i]))
		b := pl.to(f.Apply(f.Hull[(i+1)%len(f.Hull)]))
		best = min(best, segmentDist(p, a, b))
	}
	return best
}

// segmentDist returns the distance from p to the segment from a to b.
func segmentDist(p, a, b vec) float64 {
	de, dn := b.e-a.e, b.n-a.n
	l2 := de*de + dn*dn
	if l2 == 0 {
		return dist(p, a)
	}
	t := math.Max(0, math.Min(1, ((p.e-a.e)*de+(p.n-a.n)*dn)/l2))
	return dist(p, vec{e: a.e + t*de, n: a.n + t*dn})
}

// HullGrade returns the grade and note a sheet row carries for a body outsideM meters outside
// the hull of its fit's control points. A row within the hull reach is drawn with its err_m
// widened by the distance: grade 1 drops to 2 and grade 2 stays 2. Its note ends with a sentence
// naming the rule, the distance, and the grade it came from. A row that already carries that
// sentence first gets its earlier grade back and the sentence taken off, so a second rewrite
// never drops it twice, and a row now inside the hull returns to its earlier grade. Any other
// grade is refused.
func HullGrade(grade, note string, outsideM float64) (string, string, error) {
	if i := strings.Index(note, HullNote); i >= 0 {
		line := strings.TrimSuffix(strings.TrimSpace(note[i:]), ".")
		j := strings.LastIndex(line, hullFrom)
		if j < 0 {
			return "", "", fmt.Errorf("%w: the hull reach note names no earlier grade", ErrRow)
		}
		grade, note = line[j+len(hullFrom):], strings.TrimSpace(note[:i])
	}
	if outsideM <= 0 {
		return grade, note, nil
	}
	down, ok := map[string]string{"1": "2", "2": "2"}[grade]
	if !ok {
		return "", "", fmt.Errorf("%w: grade %q cannot stand within the hull reach rule", ErrRow, grade)
	}
	line := fmt.Sprintf("%s the sheet point lies %.0f m outside the hull of the fit's control points, "+
		"within the %d m reach, so its err_m carries that distance and its grade is %s%s%s.",
		HullNote, outsideM, HullReachM, down, hullFrom, grade)
	return down, strings.TrimSpace(note + " " + line), nil
}

// distinct returns the non-empty values of list without repeats.
func distinct(list []string) []string {
	var out []string
	for _, s := range list {
		if s != "" && !slices.Contains(out, s) {
			out = append(out, s)
		}
	}
	return out
}

// nearest returns the kept points sorted by distance from at, nearest first.
func nearest(kept []KeptPoint, at LatLon) []KeptPoint {
	out := slices.Clone(kept)
	sort.SliceStable(out, func(i, j int) bool { return Meters(out[i].At, at) < Meters(out[j].At, at) })
	return out
}

// groundBar is a bar on the ground plane.
type groundBar struct {
	// label is the bar's label as printed.
	label string
	// ends holds the bar's two ends in meters.
	ends [2]vec
}

// center returns the bar's midpoint.
func (b groundBar) center() vec {
	return mid(b.ends[0], b.ends[1])
}

// chord applies the chord, bend, and reserve rules to a row's bars on the ground.
func chord(id string, s *Sheet, f *Fit, bd Bounds) (Body, error) {
	var lat0 float64
	all := slices.Concat(s.Bars, s.Reserve)
	for _, b := range all {
		lat0 += f.Apply(b.Ends[0]).Lat + f.Apply(b.Ends[1]).Lat
	}
	pl := newPlane(lat0 / float64(2*len(all)))
	toGround := func(bars []Bar) []groundBar {
		out := make([]groundBar, 0, len(bars))
		for _, b := range bars {
			ends := [2]vec{pl.to(f.Apply(b.Ends[0])), pl.to(f.Apply(b.Ends[1]))}
			out = append(out, groundBar{label: b.Label, ends: ends})
		}
		return out
	}
	front, reserve := toGround(s.Bars), toGround(s.Reserve)
	var ends []vec
	for _, b := range front {
		ends = append(ends, b.ends[0], b.ends[1])
	}
	a, b, length := ends[0], ends[1], -1.0
	for i := range ends {
		for j := i + 1; j < len(ends); j++ {
			if d := dist(ends[i], ends[j]); d > length {
				a, b, length = ends[i], ends[j], d
			}
		}
	}
	if length <= 0 {
		return Body{}, fmt.Errorf("%w: %s: the front has no length", ErrRow, id)
	}
	axis := axisDeg(a, b)
	var bends []string
	for _, g := range front {
		if off := offLine(g.center(), a, b); off > bd.BendShare*length {
			bends = append(bends, fmt.Sprintf("bar %q center lies %.0f m off the %.0f m chord", g.label, off, length))
		}
		if d := axisDiff(axisDeg(g.ends[0], g.ends[1]), axis); d > bd.BendDeg {
			bends = append(bends, fmt.Sprintf("bar %q lies %.0f degrees off the chord", g.label, d))
		}
	}
	if len(bends) > 0 {
		return Body{}, fmt.Errorf("%w: %s: the chord is refused, the line bends: %v; %s",
			ErrRow, id, bends, splitAdvice(front, a, b))
	}
	for _, g := range reserve {
		if off := offLine(g.center(), a, b); off <= bd.ReserveM {
			return Body{}, fmt.Errorf("%w: %s: reserve bar %q lies %.0f m off the front line, within %g m",
				ErrRow, id, g.label, off, bd.ReserveM)
		}
	}
	frontage := length
	return Body{At: pl.from(mid(a, b)), FrontageM: &frontage, AxisDeg: axis}, nil
}

// splitAdvice names where a bent line splits into two wings: between the two neighboring
// front bars, in order along the chord, whose bearings differ most.
func splitAdvice(front []groundBar, a, b vec) string {
	if len(front) < 2 {
		return "the bar is drawn alone"
	}
	ordered := slices.Clone(front)
	sort.SliceStable(ordered, func(i, j int) bool {
		return along(ordered[i].center(), a, b) < along(ordered[j].center(), a, b)
	})
	at, most := 0, -1.0
	for i := 0; i+1 < len(ordered); i++ {
		this, next := ordered[i].ends, ordered[i+1].ends
		d := axisDiff(axisDeg(this[0], this[1]), axisDeg(next[0], next[1]))
		if d > most {
			at, most = i, d
		}
	}
	var left, right []string
	for i, g := range ordered {
		if i <= at {
			left = append(left, g.label)
		} else {
			right = append(right, g.label)
		}
	}
	return fmt.Sprintf("write it as two wing rows, %q and %q", left, right)
}

// round7 rounds a coordinate to seven decimal places.
func round7(v float64) float64 {
	return roundTo(v, 7)
}

// ApplyRow writes a computed body into a sheet row: its point, axis, err_m, the fit id, and for
// a brigade its frontage on the sheet basis. A regiment, battery, or company row that claims a
// sheet frontage is refused.
func ApplyRow(r *Row, body Body, f *Fit) error {
	lat, lon := round7(body.At.Lat), round7(body.At.Lon)
	axis := roundTo(body.AxisDeg, 1)
	if axis >= 180 {
		axis -= 180
	}
	errM := body.ErrM
	r.Lat, r.Lon, r.AxisDeg, r.ErrM = &lat, &lon, &axis, &errM
	r.Sheet.Fit = f.ID
	if body.FrontageM == nil {
		if r.FrontageBasis == "sheet" {
			return fmt.Errorf("%w: %s: a %s takes no sheet frontage", ErrRow, r.ID, r.Echelon)
		}
		return nil
	}
	fr := roundTo(*body.FrontageM, 1)
	r.FrontageM, r.FrontageBasis = &fr, "sheet"
	return nil
}

// VerifyRow recomputes a sheet row from its end pixels and the published fit, and refuses a
// stale fit id, a point or frontage off by more than the bound in meters, an axis off by more
// than the bound in degrees, and an err_m that is not the computed one.
func VerifyRow(r Row, f *Fit, bd Bounds) error {
	if r.Sheet == nil {
		return fmt.Errorf("%w: %s: no sheet block", ErrRow, r.ID)
	}
	if r.Sheet.Fit != f.ID {
		return fmt.Errorf("%w: %s: fit id %s is stale, the map's current fit is %s",
			ErrRow, r.ID, r.Sheet.Fit, f.ID)
	}
	body, err := ComputeRow(r, f, bd)
	if err != nil {
		return err
	}
	var errs []error
	bad := func(format string, a ...any) {
		errs = append(errs, fmt.Errorf("%w: %s: %s", ErrRow, r.ID, fmt.Sprintf(format, a...)))
	}
	if r.Lat == nil || r.Lon == nil {
		bad("no point")
	} else if d := Meters(LatLon{Lat: *r.Lat, Lon: *r.Lon}, body.At); d > bd.RowM {
		bad("point lies %.2f m from what the pixels and the fit give", d)
	}
	switch {
	case body.FrontageM == nil && r.FrontageBasis == "sheet":
		bad("a %s takes no sheet frontage", r.Echelon)
	case body.FrontageM != nil && (r.FrontageM == nil || r.FrontageBasis != "sheet"):
		bad("no sheet frontage")
	case body.FrontageM != nil && math.Abs(*r.FrontageM-*body.FrontageM) > bd.RowM:
		bad("frontage %.1f m differs from the computed %.1f m", *r.FrontageM, *body.FrontageM)
	}
	switch {
	case r.AxisDeg == nil:
		bad("no axis")
	case *r.AxisDeg < 0 || *r.AxisDeg >= 180:
		bad("axis %g is outside 0 up to 180", *r.AxisDeg)
	case axisDiff(*r.AxisDeg, body.AxisDeg) > bd.RowDeg:
		bad("axis %.1f differs from the computed %.1f", *r.AxisDeg, body.AxisDeg)
	}
	if r.ErrM == nil || *r.ErrM != body.ErrM {
		bad("err_m %v is not the computed %g", deref(r.ErrM), body.ErrM)
	}
	return errors.Join(errs...)
}

// deref returns *p, or nil.
func deref(p *float64) any {
	if p == nil {
		return nil
	}
	return *p
}

// RewriteRows computes every sheet row through its map's current fit and writes the results
// into a copy of the rows. When any row fails, nothing is returned but the joined problems.
func RewriteRows(rows []Row, fits map[string]*Fit, bd Bounds) ([]Row, int, error) {
	out := make([]Row, len(rows))
	var errs []error
	n := 0
	for i, r := range rows {
		out[i] = r
		if r.Derive != "sheet" {
			continue
		}
		if r.Sheet == nil {
			errs = append(errs, fmt.Errorf("%w: %s: derive sheet with no sheet block", ErrRow, r.ID))
			continue
		}
		f, ok := fits[r.Sheet.Map]
		if !ok {
			errs = append(errs, fmt.Errorf("%w: %s: no fit for map %q", ErrRow, r.ID, r.Sheet.Map))
			continue
		}
		body, err := ComputeRow(r, f, bd)
		if err != nil {
			errs = append(errs, err)
			continue
		}
		sheet := *r.Sheet
		out[i].Sheet = &sheet
		if err := ApplyRow(&out[i], body, f); err != nil {
			errs = append(errs, err)
			continue
		}
		n++
	}
	if len(errs) > 0 {
		return nil, 0, errors.Join(errs...)
	}
	return out, n, nil
}
