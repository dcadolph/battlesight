package sheetfit

import (
	"bytes"
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"sort"
)

// BarFile is one reader's bar reads on one map sheet.
type BarFile struct {
	// Map is the map sheet's id.
	Map string `json:"map"`
	// Image is the SHA-1 of the sheet image the bars were read on.
	Image string `json:"image"`
	// Reader is the reader's id.
	Reader string `json:"reader"`
	// Bars holds one read a bar.
	Bars []BarRead `json:"bars"`
}

// BarRead is one bar as one reader read it.
type BarRead struct {
	// Body is the id of the body the bar belongs to.
	Body string `json:"body"`
	// Class is the bar's legend class in the sheet's own words.
	Class string `json:"class"`
	// Label is the bar's label as printed.
	Label string `json:"label"`
	// Place is front or reserve.
	Place string `json:"place"`
	// Ends holds the two ends of the bar's long axis as full-image pixels.
	Ends [2][2]float64 `json:"ends"`
}

// BarInput is one bar file as the fit reads it.
type BarInput struct {
	// Name is the file's name, as the fit records it.
	Name string
	// File is the file's reads.
	File BarFile
}

// BarPair is two readers' bar files on one sheet.
type BarPair struct {
	// A is the first reader's file.
	A BarInput
	// B is the second reader's file.
	B BarInput
}

// readBarFile reads one bar file. Unknown fields are refused.
func readBarFile(path string) (BarFile, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return BarFile{}, fmt.Errorf("%w: %w", ErrBars, err)
	}
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	var f BarFile
	if err := dec.Decode(&f); err != nil {
		return BarFile{}, fmt.Errorf("%w: %s: %w", ErrBars, path, err)
	}
	return f, nil
}

// ReadBarPair reads two readers' bar files.
func ReadBarPair(a, b string) (BarPair, error) {
	fa, err := readBarFile(a)
	if err != nil {
		return BarPair{}, err
	}
	fb, err := readBarFile(b)
	if err != nil {
		return BarPair{}, err
	}
	if fb.Reader < fa.Reader {
		a, b, fa, fb = b, a, fb, fa
	}
	return BarPair{
		A: BarInput{Name: filepath.Base(a), File: fa},
		B: BarInput{Name: filepath.Base(b), File: fb},
	}, nil
}

// barKey groups the bars two readers must both have read.
type barKey struct {
	// body is the body's id.
	body string
	// class is the legend class.
	class string
	// label is the label as printed.
	label string
	// place is front or reserve.
	place string
}

// barMatch is one bar of reader A matched to one of reader B.
type barMatch struct {
	// a is reader A's read.
	a BarRead
	// b is reader B's read, its ends in the order that best meets A's.
	b BarRead
}

// pairBars matches the two readers' bars: the same body, class, label, and place, and within a
// group of such bars the nearest centers first. Groups of different sizes are refused.
func pairBars(p BarPair) ([]barMatch, error) {
	fa, fb := p.A.File, p.B.File
	switch {
	case fa.Reader == "" || fb.Reader == "":
		return nil, fmt.Errorf("%w: a bar file has no reader id", ErrBars)
	case fa.Reader == fb.Reader:
		return nil, fmt.Errorf("%w: both bar files are reader %s", ErrBars, fa.Reader)
	case fa.Map != fb.Map || fa.Image != fb.Image:
		return nil, fmt.Errorf("%w: the bar files name different maps or images", ErrBars)
	}
	group := func(bars []BarRead) (map[barKey][]BarRead, error) {
		g := map[barKey][]BarRead{}
		for _, b := range bars {
			if b.Body == "" || b.Class == "" || (b.Place != "front" && b.Place != "reserve") {
				return nil, fmt.Errorf("%w: bar %+v needs a body, a class, and front or reserve", ErrBars, b)
			}
			k := barKey{body: b.Body, class: b.Class, label: b.Label, place: b.Place}
			g[k] = append(g[k], b)
		}
		return g, nil
	}
	ga, err := group(fa.Bars)
	if err != nil {
		return nil, err
	}
	gb, err := group(fb.Bars)
	if err != nil {
		return nil, err
	}
	keys := make([]barKey, 0, len(ga))
	for k := range ga {
		keys = append(keys, k)
	}
	for k := range gb {
		if _, ok := ga[k]; !ok {
			keys = append(keys, k)
		}
	}
	sort.Slice(keys, func(i, j int) bool { return fmt.Sprint(keys[i]) < fmt.Sprint(keys[j]) })
	var out []barMatch
	for _, k := range keys {
		as, bs := ga[k], gb[k]
		if len(as) != len(bs) {
			return nil, fmt.Errorf("%w: read again, body %s %s bar %q (%s): reader %s has %d, reader %s has %d",
				ErrBars, k.body, k.class, k.label, k.place, fa.Reader, len(as), fb.Reader, len(bs))
		}
		out = append(out, matchGroup(as, bs)...)
	}
	return out, nil
}

// matchGroup pairs two equal lists of bars, nearest centers first, and orders each B bar's ends
// to meet its A bar's.
func matchGroup(as, bs []BarRead) []barMatch {
	type cand struct {
		i, j int
		d    float64
	}
	var cands []cand
	for i, a := range as {
		for j, b := range bs {
			cands = append(cands, cand{i: i, j: j, d: pxDist(barCenter(a), barCenter(b))})
		}
	}
	sort.SliceStable(cands, func(x, y int) bool { return cands[x].d < cands[y].d })
	usedA, usedB := map[int]bool{}, map[int]bool{}
	var out []barMatch
	for _, c := range cands {
		if usedA[c.i] || usedB[c.j] {
			continue
		}
		usedA[c.i], usedB[c.j] = true, true
		a, b := as[c.i], bs[c.j]
		same := pxDist(a.Ends[0], b.Ends[0]) + pxDist(a.Ends[1], b.Ends[1])
		swapped := pxDist(a.Ends[0], b.Ends[1]) + pxDist(a.Ends[1], b.Ends[0])
		if swapped < same {
			b.Ends[0], b.Ends[1] = b.Ends[1], b.Ends[0]
		}
		out = append(out, barMatch{a: a, b: b})
	}
	return out
}

// barCenter returns the midpoint of a bar's ends.
func barCenter(b BarRead) [2]float64 {
	return [2]float64{(b.Ends[0][0] + b.Ends[1][0]) / 2, (b.Ends[0][1] + b.Ends[1][1]) / 2}
}

// pxDist returns the distance between two pixels.
func pxDist(a, b [2]float64) float64 {
	return math.Hypot(a[0]-b[0], a[1]-b[1])
}

// RelM returns twice the RMS of the two readers' differences at bar ends, in meters through the
// fit, and at least the bound. Ends the readers place more than the bound apart are refused.
func RelM(p BarPair, f *Fit, bd Bounds) (float64, error) {
	if p.A.File.Map != f.Map || p.A.File.Image != f.Image {
		return 0, fmt.Errorf("%w: the bar files are not of the fit's map and image", ErrBars)
	}
	matches, err := pairBars(p)
	if err != nil {
		return 0, err
	}
	if len(matches) == 0 {
		return 0, fmt.Errorf("%w: no bars", ErrBars)
	}
	var sum float64
	var far []string
	for _, m := range matches {
		for e := range 2 {
			if d := pxDist(m.a.Ends[e], m.b.Ends[e]); d > bd.ReaderPx {
				far = append(far, fmt.Sprintf("%s %q end %d %.1f px", m.a.Body, m.a.Label, e+1, d))
			}
			d := Meters(f.Apply(m.a.Ends[e]), f.Apply(m.b.Ends[e]))
			sum += d * d
		}
	}
	if len(far) > 0 {
		return 0, fmt.Errorf("%w: read again, the readers differ by more than %g px at: %v",
			ErrBars, bd.ReaderPx, far)
	}
	return math.Max(bd.MinRelM, 2*math.Sqrt(sum/float64(2*len(matches)))), nil
}
