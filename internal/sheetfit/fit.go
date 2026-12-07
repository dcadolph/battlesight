package sheetfit

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
)

// coefPlaces is how many decimal places a published coefficient carries.
const coefPlaces = 12

// FitFile is a fit as it is published: generated, never typed.
type FitFile struct {
	// ID is the fit id: the SHA-256 of the image's SHA-1 and both pick files.
	ID string `json:"id"`
	// Map is the map sheet's id.
	Map string `json:"map"`
	// Image is the SHA-1 of the sheet image.
	Image string `json:"image"`
	// Picks names the two pick files, in reader order.
	Picks []string `json:"picks"`
	// Bars names the two bar files rel_m was measured from, when there are any.
	Bars []string `json:"bars,omitempty"`
	// Lat gives latitude from a full-image pixel.
	Lat Coef `json:"lat"`
	// Lon gives longitude from a full-image pixel.
	Lon Coef `json:"lon"`
	// All holds the leave-one-out figures over every point, dropped points included.
	All Figures `json:"all"`
	// Kept holds the leave-one-out figures over the points the fit was made from.
	Kept Figures `json:"kept"`
	// RelM is twice the RMS of two readers' differences at bar ends, at least the bound, in
	// meters. It is absent until bars have been read.
	RelM json.Number `json:"rel_m,omitempty"`
	// Points holds each control point and its leave-one-out miss.
	Points []FitPoint `json:"points"`
	// Hull holds the corners of the hull of the kept points' pixels, counterclockwise with y
	// taken as up.
	Hull [][2]json.Number `json:"hull"`
}

// Coef is one output of the fit: C plus X times the pixel's x plus Y times its y, each a fixed
// decimal string.
type Coef struct {
	// C is the constant.
	C string `json:"c"`
	// X is the step for one pixel of x.
	X string `json:"x"`
	// Y is the step for one pixel of y.
	Y string `json:"y"`
}

// Figures are a fit's leave-one-out figures over a set of points.
type Figures struct {
	// Count is how many points.
	Count int `json:"count"`
	// RMSM is the RMS of the leave-one-out misses, in meters.
	RMSM json.Number `json:"rms_m"`
	// WorstM is the largest miss, in meters.
	WorstM json.Number `json:"worst_m"`
	// Worst names the point with the largest miss.
	Worst string `json:"worst"`
}

// FitPoint is one control point in a published fit.
type FitPoint struct {
	// Name is the control point's name.
	Name string `json:"name"`
	// Px is the mean full-image pixel.
	Px [2]json.Number `json:"px"`
	// Lat is the point's latitude.
	Lat json.Number `json:"lat"`
	// Lon is the point's longitude.
	Lon json.Number `json:"lon"`
	// Element is the map element the point stands for.
	Element Element `json:"element"`
	// Ground is the ground row that sources the feature's existence.
	Ground string `json:"ground"`
	// Dropped is set when the point is kept out of the fit.
	Dropped *Drop `json:"dropped,omitempty"`
	// LooAllM is the point's miss, in meters, by the fit over all other points.
	LooAllM json.Number `json:"loo_all_m"`
	// LooKeptM is the point's miss, in meters, by the fit over the other kept points. A dropped
	// point has none.
	LooKeptM json.Number `json:"loo_kept_m,omitempty"`
}

// affine maps a full-image pixel to the ground.
type affine struct {
	// lat holds latitude's constant, x step, and y step.
	lat [3]float64
	// lon holds longitude's constant, x step, and y step.
	lon [3]float64
}

// apply returns the point the fit gives for a pixel.
func (f affine) apply(px [2]float64) LatLon {
	return LatLon{
		Lat: f.lat[0] + f.lat[1]*px[0] + f.lat[2]*px[1],
		Lon: f.lon[0] + f.lon[1]*px[0] + f.lon[2]*px[1],
	}
}

// solveAffine fits latitude and longitude each by its own least squares on the points' pixels.
// Pixels are centered before the solve and the constant is moved back after.
func solveAffine(points []Point) (affine, error) {
	if len(points) < 3 {
		return affine{}, fmt.Errorf("%w: %d points cannot fix an affine", ErrFit, len(points))
	}
	var mx, my float64
	for _, p := range points {
		mx += p.Px[0]
		my += p.Px[1]
	}
	mx /= float64(len(points))
	my /= float64(len(points))
	var n [3][3]float64
	var rLat, rLon [3]float64
	for _, p := range points {
		row := [3]float64{1, p.Px[0] - mx, p.Px[1] - my}
		for i := range 3 {
			for j := range 3 {
				n[i][j] += row[i] * row[j]
			}
			rLat[i] += row[i] * p.At.Lat
			rLon[i] += row[i] * p.At.Lon
		}
	}
	cLat, err := solve3(n, rLat)
	if err != nil {
		return affine{}, err
	}
	cLon, err := solve3(n, rLon)
	if err != nil {
		return affine{}, err
	}
	return affine{
		lat: [3]float64{cLat[0] - cLat[1]*mx - cLat[2]*my, cLat[1], cLat[2]},
		lon: [3]float64{cLon[0] - cLon[1]*mx - cLon[2]*my, cLon[1], cLon[2]},
	}, nil
}

// solve3 solves a three by three system by elimination with partial pivoting.
func solve3(a [3][3]float64, b [3]float64) ([3]float64, error) {
	for c := range 3 {
		p := c
		for r := c + 1; r < 3; r++ {
			if math.Abs(a[r][c]) > math.Abs(a[p][c]) {
				p = r
			}
		}
		if math.Abs(a[p][c]) < 1e-9 {
			return [3]float64{}, fmt.Errorf("%w: the points lie on one line", ErrFit)
		}
		a[c], a[p] = a[p], a[c]
		b[c], b[p] = b[p], b[c]
		for r := c + 1; r < 3; r++ {
			k := a[r][c] / a[c][c]
			for j := c; j < 3; j++ {
				a[r][j] -= k * a[c][j]
			}
			b[r] -= k * b[c]
		}
	}
	var x [3]float64
	for r := 2; r >= 0; r-- {
		s := b[r]
		for j := r + 1; j < 3; j++ {
			s -= a[r][j] * x[j]
		}
		x[r] = s / a[r][r]
	}
	return x, nil
}

// leaveOneOut returns each point's miss in meters by the fit over the other points.
func leaveOneOut(points []Point) ([]float64, error) {
	misses := make([]float64, len(points))
	others := make([]Point, 0, len(points))
	for i, p := range points {
		others = append(others[:0], points[:i]...)
		others = append(others, points[i+1:]...)
		f, err := solveAffine(others)
		if err != nil {
			return nil, fmt.Errorf("leave out %q: %w", p.Name, err)
		}
		misses[i] = Meters(f.apply(p.Px), p.At)
	}
	return misses, nil
}

// fixed writes v with the given decimal places as a JSON number.
func fixed(v float64, places int) json.Number {
	s := strconv.FormatFloat(v, 'f', places, 64)
	if strings.Trim(s, "-0.") == "" {
		s = strconv.FormatFloat(0, 'f', places, 64)
	}
	return json.Number(s)
}

// figures returns the RMS and worst of a set of named misses, each rounded to 0.1 m first.
func figures(names []string, misses []float64) Figures {
	var sum, worst float64
	worstName := ""
	for i, m := range misses {
		m = roundTo(m, 1)
		sum += m * m
		if m > worst || worstName == "" {
			worst, worstName = m, names[i]
		}
	}
	rms := 0.0
	if len(misses) > 0 {
		rms = math.Sqrt(sum / float64(len(misses)))
	}
	return Figures{Count: len(misses), RMSM: fixed(rms, 1), WorstM: fixed(worst, 1), Worst: worstName}
}

// roundTo rounds v to the given decimal places.
func roundTo(v float64, places int) float64 {
	k := math.Pow(10, float64(places))
	return math.Round(v*k) / k
}

// FitID returns the fit id: the SHA-256 of the image's SHA-1 and of each pick file's SHA-256,
// one a line, the pick files in the order given.
func FitID(image string, pickFiles ...[]byte) string {
	h := sha256.New()
	_, _ = fmt.Fprintf(h, "%s\n", image)
	for _, f := range pickFiles {
		s := sha256.Sum256(f)
		_, _ = fmt.Fprintf(h, "%s\n", hex.EncodeToString(s[:]))
	}
	return hex.EncodeToString(h.Sum(nil))
}

// PickInput is one pick file as the fit reads it.
type PickInput struct {
	// Name is the file's name, as the fit records it.
	Name string
	// Data is the file's bytes.
	Data []byte
}

// BuildFit fits two readers' pick files and returns the published fit. The files are taken in
// reader order. When the fit's figures are computed but it fails its gate, the fit is returned
// with the error so its figures can be shown.
func BuildFit(a, b PickInput, bars *BarPair, bd Bounds) (FitFile, error) {
	if bytes.Equal(a.Data, b.Data) {
		return FitFile{}, fmt.Errorf("%w: the two pick files are identical", ErrPicks)
	}
	pa, err := ParsePicks(a.Data)
	if err != nil {
		return FitFile{}, fmt.Errorf("%s: %w", a.Name, err)
	}
	pb, err := ParsePicks(b.Data)
	if err != nil {
		return FitFile{}, fmt.Errorf("%s: %w", b.Name, err)
	}
	if pb.Reader < pa.Reader {
		a, b, pa, pb = b, a, pb, pa
	}
	points, err := MergePicks(pa, pb, bd)
	if err != nil {
		return FitFile{}, err
	}
	var kept []Point
	for _, p := range points {
		if p.Dropped == nil {
			kept = append(kept, p)
		}
	}
	if len(kept) < bd.MinPoints {
		return FitFile{}, fmt.Errorf("%w: %d kept points, the fit takes %d or more",
			ErrFit, len(kept), bd.MinPoints)
	}
	f, err := solveAffine(kept)
	if err != nil {
		return FitFile{}, err
	}
	allMiss, err := leaveOneOut(points)
	if err != nil {
		return FitFile{}, err
	}
	keptMiss, err := leaveOneOut(kept)
	if err != nil {
		return FitFile{}, err
	}
	out := FitFile{
		ID: FitID(pa.Image, a.Data, b.Data), Map: pa.Map, Image: pa.Image, Picks: []string{a.Name, b.Name},
		Lat: coef(f.lat), Lon: coef(f.lon),
	}
	names := make([]string, len(points))
	var keptNames []string
	ki := 0
	for i, p := range points {
		names[i] = p.Name
		fp := FitPoint{
			Name: p.Name, Px: [2]json.Number{fixed(p.Px[0], 2), fixed(p.Px[1], 2)},
			Lat: fixed(p.At.Lat, 7), Lon: fixed(p.At.Lon, 7), Element: p.Element, Ground: p.Ground,
			Dropped: p.Dropped, LooAllM: fixed(allMiss[i], 1),
		}
		if p.Dropped == nil {
			fp.LooKeptM = fixed(keptMiss[ki], 1)
			keptNames = append(keptNames, p.Name)
			ki++
		}
		out.Points = append(out.Points, fp)
	}
	out.All = figures(names, allMiss)
	out.Kept = figures(keptNames, keptMiss)
	for _, c := range hull(kept) {
		out.Hull = append(out.Hull, [2]json.Number{fixed(c[0], 2), fixed(c[1], 2)})
	}
	if bars != nil {
		pub, err := ParseFit(out)
		if err != nil {
			return FitFile{}, err
		}
		rel, err := RelM(*bars, pub, bd)
		if err != nil {
			return FitFile{}, err
		}
		out.Bars = []string{bars.A.Name, bars.B.Name}
		out.RelM = fixed(rel, 1)
	}
	if rms, _ := out.All.RMSM.Float64(); rms > bd.MaxRMSM {
		return out, fmt.Errorf("%w: all-point leave-one-out RMS %s m is over %g m (worst %s, %s m)",
			ErrFit, out.All.RMSM, bd.MaxRMSM, out.All.Worst, out.All.WorstM)
	}
	return out, nil
}

// NorthOf returns the leave-one-out figures, under the whole-sheet fit, of every point whose
// latitude is above the named point's, dropped points included: the RMS and worst of their
// all-point misses as the fit publishes them. A figure over the fit's gate is returned with an
// error, so it can be shown and the write refused.
func NorthOf(ff FitFile, name string, bd Bounds) (Figures, error) {
	var (
		edge  float64
		found bool
	)
	for _, p := range ff.Points {
		if p.Name == name {
			lat, err := p.Lat.Float64()
			if err != nil {
				return Figures{}, fmt.Errorf("%w: point %q latitude: %w", ErrFit, name, err)
			}
			edge, found = lat, true
		}
	}
	if !found {
		return Figures{}, fmt.Errorf("%w: the fit holds no point named %q", ErrFit, name)
	}
	var (
		names  []string
		misses []float64
	)
	for _, p := range ff.Points {
		lat, err1 := p.Lat.Float64()
		miss, err2 := p.LooAllM.Float64()
		if err1 != nil || err2 != nil {
			return Figures{}, fmt.Errorf("%w: point %q does not parse", ErrFit, p.Name)
		}
		if lat > edge {
			names, misses = append(names, p.Name), append(misses, miss)
		}
	}
	if len(misses) == 0 {
		return Figures{}, fmt.Errorf("%w: no point lies north of %q", ErrFit, name)
	}
	fig := figures(names, misses)
	if rms, _ := fig.RMSM.Float64(); rms > bd.MaxRMSM {
		return fig, fmt.Errorf("%w: north of %q, all-point leave-one-out RMS %s m is over %g m "+
			"(worst %s, %s m)", ErrFit, name, fig.RMSM, bd.MaxRMSM, fig.Worst, fig.WorstM)
	}
	return fig, nil
}

// coef writes three coefficients as fixed decimal strings.
func coef(c [3]float64) Coef {
	return Coef{
		C: strconv.FormatFloat(c[0], 'f', coefPlaces, 64),
		X: strconv.FormatFloat(c[1], 'f', coefPlaces, 64),
		Y: strconv.FormatFloat(c[2], 'f', coefPlaces, 64),
	}
}

// hull returns the convex hull of the points' pixels, counterclockwise with y up, by the
// monotone chain.
func hull(points []Point) [][2]float64 {
	ps := make([][2]float64, 0, len(points))
	for _, p := range points {
		ps = append(ps, p.Px)
	}
	sort.Slice(ps, func(i, j int) bool {
		if ps[i][0] != ps[j][0] {
			return ps[i][0] < ps[j][0]
		}
		return ps[i][1] < ps[j][1]
	})
	if len(ps) < 3 {
		return ps
	}
	var lower, upper [][2]float64
	for _, p := range ps {
		for len(lower) >= 2 && cross(lower[len(lower)-2], lower[len(lower)-1], p) <= 0 {
			lower = lower[:len(lower)-1]
		}
		lower = append(lower, p)
	}
	for i := len(ps) - 1; i >= 0; i-- {
		p := ps[i]
		for len(upper) >= 2 && cross(upper[len(upper)-2], upper[len(upper)-1], p) <= 0 {
			upper = upper[:len(upper)-1]
		}
		upper = append(upper, p)
	}
	return append(lower[:len(lower)-1], upper[:len(upper)-1]...)
}

// cross returns the cross product of a to b and a to c.
func cross(a, b, c [2]float64) float64 {
	return (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0])
}

// MarshalFit writes a fit the one way fit files are written: two-space indent, no HTML
// escaping, and a closing newline.
func MarshalFit(f FitFile) ([]byte, error) {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	if err := enc.Encode(f); err != nil {
		return nil, fmt.Errorf("%w: encode: %w", ErrFit, err)
	}
	return buf.Bytes(), nil
}

// Fit is a published fit read back for use: the coefficients parsed from their strings.
type Fit struct {
	// ID is the fit id.
	ID string
	// Map is the map sheet's id.
	Map string
	// Image is the SHA-1 of the sheet image.
	Image string
	// tf maps a pixel to the ground.
	tf affine
	// AllRMSM is the all-point leave-one-out RMS, in meters. The fit's gate runs on it.
	AllRMSM float64
	// KeptRMSM is the kept-point leave-one-out RMS, in meters. The whole-fit term of a sheet
	// row's err_m takes it, since a dropped point's miss is not placement error.
	KeptRMSM float64
	// Kept holds the kept control points with their kept leave-one-out misses.
	Kept []KeptPoint
	// Hull holds the hull's corners, counterclockwise with y up.
	Hull [][2]float64
}

// KeptPoint is a kept control point of a published fit.
type KeptPoint struct {
	// Name is the control point's name.
	Name string
	// At is the point on the ground.
	At LatLon
	// MissM is its leave-one-out miss by the other kept points, in meters.
	MissM float64
}

// Apply returns the point the published fit gives for a full-image pixel.
func (f *Fit) Apply(px [2]float64) LatLon {
	return f.tf.apply(px)
}

// InHull reports whether a pixel lies inside the hull or on its edge.
func (f *Fit) InHull(px [2]float64) bool {
	if len(f.Hull) < 3 {
		return false
	}
	for i := range f.Hull {
		if cross(f.Hull[i], f.Hull[(i+1)%len(f.Hull)], px) < 0 {
			return false
		}
	}
	return true
}

// ParseFit reads a published fit's numbers back from their written form.
func ParseFit(ff FitFile) (*Fit, error) {
	f := &Fit{ID: ff.ID, Map: ff.Map, Image: ff.Image}
	var err error
	if f.tf.lat, err = parseCoef(ff.Lat); err != nil {
		return nil, err
	}
	if f.tf.lon, err = parseCoef(ff.Lon); err != nil {
		return nil, err
	}
	if f.AllRMSM, err = ff.All.RMSM.Float64(); err != nil {
		return nil, fmt.Errorf("%w: rms_m: %w", ErrFit, err)
	}
	if f.KeptRMSM, err = ff.Kept.RMSM.Float64(); err != nil {
		return nil, fmt.Errorf("%w: kept rms_m: %w", ErrFit, err)
	}
	for _, p := range ff.Points {
		if p.Dropped != nil {
			continue
		}
		lat, err1 := p.Lat.Float64()
		lon, err2 := p.Lon.Float64()
		miss, err3 := p.LooKeptM.Float64()
		if err1 != nil || err2 != nil || err3 != nil {
			return nil, fmt.Errorf("%w: point %q does not parse", ErrFit, p.Name)
		}
		f.Kept = append(f.Kept, KeptPoint{Name: p.Name, At: LatLon{Lat: lat, Lon: lon}, MissM: miss})
	}
	for _, c := range ff.Hull {
		x, err1 := c[0].Float64()
		y, err2 := c[1].Float64()
		if err1 != nil || err2 != nil {
			return nil, fmt.Errorf("%w: hull corner %v does not parse", ErrFit, c)
		}
		f.Hull = append(f.Hull, [2]float64{x, y})
	}
	return f, nil
}

// parseCoef parses three fixed decimal strings.
func parseCoef(c Coef) ([3]float64, error) {
	var out [3]float64
	for i, s := range []string{c.C, c.X, c.Y} {
		v, err := strconv.ParseFloat(s, 64)
		if err != nil {
			return out, fmt.Errorf("%w: coefficient %q: %w", ErrFit, s, err)
		}
		out[i] = v
	}
	return out, nil
}

// ReadFitFile reads a published fit file. Unknown fields are refused.
func ReadFitFile(path string) (FitFile, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return FitFile{}, fmt.Errorf("%w: %w", ErrFit, err)
	}
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	dec.UseNumber()
	var ff FitFile
	if err := dec.Decode(&ff); err != nil {
		return FitFile{}, fmt.Errorf("%w: %s: %w", ErrFit, path, err)
	}
	if want := ff.Map + ".fit.json"; filepath.Base(path) != want {
		return FitFile{}, fmt.Errorf("%w: %s holds map %q, so it must be named %s",
			ErrFit, path, ff.Map, want)
	}
	return ff, nil
}

// LoadFits reads every fit file in dir, keyed by map id.
func LoadFits(dir string) (map[string]*Fit, error) {
	paths, err := filepath.Glob(filepath.Join(dir, "*.fit.json"))
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrFit, err)
	}
	fits := make(map[string]*Fit, len(paths))
	for _, p := range paths {
		ff, err := ReadFitFile(p)
		if err != nil {
			return nil, err
		}
		f, err := ParseFit(ff)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", p, err)
		}
		fits[f.Map] = f
	}
	return fits, nil
}

// RebuildFit rebuilds the fit file at path from the pick and bar files it names, which sit in
// the same folder, and returns the rebuilt bytes.
func RebuildFit(path string, bd Bounds) ([]byte, error) {
	ff, err := ReadFitFile(path)
	if err != nil {
		return nil, err
	}
	dir := filepath.Dir(path)
	if len(ff.Picks) != 2 {
		return nil, fmt.Errorf("%w: %s names %d pick files", ErrFit, path, len(ff.Picks))
	}
	in := make([]PickInput, 2)
	for i, name := range ff.Picks {
		data, err := os.ReadFile(filepath.Join(dir, name))
		if err != nil {
			return nil, fmt.Errorf("%w: %w", ErrPicks, err)
		}
		in[i] = PickInput{Name: name, Data: data}
	}
	var bars *BarPair
	if len(ff.Bars) > 0 {
		bp, err := ReadBarPair(filepath.Join(dir, ff.Bars[0]), filepath.Join(dir, ff.Bars[1]))
		if err != nil {
			return nil, err
		}
		bars = &bp
	}
	rebuilt, err := BuildFit(in[0], in[1], bars, bd)
	if err != nil {
		return nil, err
	}
	return MarshalFit(rebuilt)
}
