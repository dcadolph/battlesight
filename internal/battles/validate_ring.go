package battles

import (
	"fmt"
	"slices"
)

// Ring bounds.
const (
	// ringComeMs is the least time the bodies take to bend into a ring, so none of them jumps.
	ringComeMs = 1000
	// ringArcs is the fewest arcs that close round a middle.
	ringArcs = 2
	// ringArcDeg is the shortest arc, in degrees, that still reads as a body.
	ringArcDeg = 15.0
	// ringSizeM is how far a ring's key may be from its plan's size, in meters.
	ringSizeM = 1.0
	// leakMs is the least time a leak lasts, so its men run and do not flash.
	leakMs = 1500
	// leakRunShare is the least share of a leak that one of its men may take to get out.
	leakRunShare = 0.5
)

// checkRing applies S24 to a chapter's ring, with the parts of S1 to S4 that its keys and windows
// fall under: a middle that is a close body, and two or more enemy bodies round it, each once, in
// order, none too short to read. Its bodies bend into it over a second or more, and from then on
// only its own keys move them.
func checkRing(ch Chapter, limit float64, add adder) {
	r := ch.Ring
	if r == nil {
		return
	}
	where := ch.ID + "/" + r.ID
	if r.ID == "" || slices.ContainsFunc(ch.Pieces, func(p Piece) bool { return p.ID == r.ID }) {
		add("S24", where, "the ring has no id, or shares it with a piece")
	}
	checkRingTimes(ch, *r, add)
	checkRingKeys(where, *r, limit, add)
	checkLeaks(ch, *r, limit, add)
	middle := checkRingPiece(ch, where, *r, r.Middle.Piece, add)
	if middle != nil && (middle.Kind != ribbonKind || middle.Grain != "files") {
		add("S24", where, "the middle %q is not a ribbon of files", r.Middle.Piece)
	}
	if len(r.Arcs) < ringArcs {
		add("S24", where, "the ring has %d of the %d arcs it takes to close", len(r.Arcs), ringArcs)
	}
	seen := map[string]bool{r.Middle.Piece: true}
	for i, a := range r.Arcs {
		if seen[a.Piece] {
			add("S24", where, "piece %q stands in the ring twice", a.Piece)
		}
		seen[a.Piece] = true
		p := checkRingPiece(ch, where, *r, a.Piece, add)
		if p != nil && p.Kind != ribbonKind && p.Look != "troops" {
			add("S24", where, "arc %q is neither a ribbon nor a bar of troops", a.Piece)
		}
		if p != nil && middle != nil && p.Side == middle.Side {
			add("S24", where, "arc %q is of the middle's own side", a.Piece)
		}
		end := r.Arcs[0].From + 360
		if i+1 < len(r.Arcs) {
			end = r.Arcs[i+1].From
		}
		if a.From < 0 || a.From >= 360 || end-a.From < ringArcDeg {
			add("S24", where, "arc %q runs from %.0f to %.0f degrees, under %.0f or out of order", a.Piece,
				a.From, end, ringArcDeg)
		}
	}
}

// checkRingTimes applies S1 and S24 to a ring's windows.
func checkRingTimes(ch Chapter, r Ring, add adder) {
	where := ch.ID + "/" + r.ID
	window := func(what string, w [2]int, least int) {
		if w[0] < 0 || w[1] > ch.EndMs || w[1]-w[0] < least {
			add("S1", where, "%s from %d to %d leaves the chapter or lasts under %d ms", what, w[0], w[1],
				least)
		}
	}
	window("come", r.Come, ringComeMs)
	if th := r.Middle.Thins; th != nil {
		window("thins", *th, ringComeMs)
		if th[0] < r.Come[1] {
			add("S24", where, "the middle thins from %d, before the ring has formed at %d", th[0], r.Come[1])
		}
	}
	for i, k := range r.Keys {
		if k.T < 0 || k.T > ch.EndMs || i > 0 && k.T <= r.Keys[i-1].T {
			add("S1", where, "key %d at %d is outside the chapter or does not follow the one before", i, k.T)
		}
	}
	if len(r.Keys) == 0 || r.Keys[0].T > r.Come[1] {
		add("S24", where, "the ring has no key by %d, when it has formed", r.Come[1])
	}
}

// checkRingKeys applies S24 and S4 to a ring's keys: each is an oval with a size and nothing else, and
// neither its middle nor its edge outruns the limit, in meters a second.
func checkRingKeys(where string, r Ring, limit float64, add adder) {
	for i, k := range r.Keys {
		if k.Len <= 0 || k.Depth <= 0 {
			add("S24", where, "key %d is %.0f by %.0f m; an oval has a size", i, k.Len, k.Depth)
		}
		if k.Front != nil || k.Depths != nil || k.Faces != "" || k.Via != nil || k.Pivot != nil || k.Loose != 0 {
			add("S24", where, "key %d gives more than an oval's place, size, and ease", i)
		}
		if i == 0 || k.T <= r.Keys[i-1].T {
			continue
		}
		a := r.Keys[i-1]
		edge := max(a.Len-k.Len, k.Len-a.Len, a.Depth-k.Depth, k.Depth-a.Depth) / 2
		far := distanceM(LatLon{a.Lat, a.Lon}, LatLon{k.Lat, k.Lon}) + edge
		if dt := float64(k.T-a.T) / 1000; far/dt > limit {
			add("S4", where, "its edge moves %.0f m in %.1f s between keys %d and %d", far, dt, i-1, i)
		}
	}
}

// checkLeaks applies S24, S1, and S4 to a ring's leaks: each goes through its own seam once the ring has
// formed, lasts long enough to be seen, and reaches past the bodies round it at no more than the limit,
// in meters a second.
func checkLeaks(ch Chapter, r Ring, limit float64, add adder) {
	where, seen := ch.ID+"/"+r.ID, map[int]bool{}
	for i, l := range r.Leaks {
		if l.Seam < 0 || l.Seam >= len(r.Arcs) || seen[l.Seam] {
			add("S24", where, "leak %d goes through seam %d, which is not one of %d or already leaks", i, l.Seam,
				len(r.Arcs))
		}
		seen[l.Seam] = true
		if l.From < r.Come[1] {
			add("S24", where, "leak %d starts at %d, before the ring has formed at %d", i, l.From, r.Come[1])
		}
		if l.Ms < leakMs || l.From+l.Ms > ch.EndMs {
			add("S1", where, "leak %d from %d for %d ms leaves the chapter or lasts under %d ms", i, l.From, l.Ms,
				leakMs)
		}
		if l.Reach <= 0 {
			add("S24", where, "leak %d reaches %.0f m past the ring; it goes out", i, l.Reach)
		}
		if run := float64(l.Ms) / 1000 * leakRunShare; l.Ms >= leakMs && l.Reach/run > limit {
			add("S4", where, "leak %d runs %.0f m in %.1f s", i, l.Reach, run)
		}
	}
}

// checkRingPiece returns the piece a ring names, or nil with a problem when the chapter has none. A
// piece in a ring has no key after the ring has formed, since only the ring moves it then.
func checkRingPiece(ch Chapter, where string, r Ring, id string, add adder) *Piece {
	i := slices.IndexFunc(ch.Pieces, func(p Piece) bool { return p.ID == id })
	if i < 0 {
		add("S24", where, "the ring names piece %q, which does not exist", id)
		return nil
	}
	p := ch.Pieces[i]
	if n := len(p.Keys); n > 0 && p.Keys[n-1].T > r.Come[1] {
		add("S24", where, "piece %q has a key at %d, after the ring forms at %d", id, p.Keys[n-1].T, r.Come[1])
	}
	return &p
}

// checkBreaks applies S23 and S1 to the windows in which a ribbon's lines break: only a ribbon of
// files has any, each runs forward inside the chapter, and each breaks a stretch of its front.
func checkBreaks(ch Chapter, p Piece, add adder) {
	where := ch.ID + "/" + p.ID
	if len(p.Breaks) > 0 && (p.Kind != ribbonKind || p.Grain != "files") {
		add("S23", where, "a %s breaks; only a ribbon of files has lines to break", p.Kind)
	}
	for i, b := range p.Breaks {
		if b.From < 0 || b.To > ch.EndMs || b.To <= b.From {
			add("S1", where, "break %d from %d to %d does not run forward inside the chapter", i, b.From, b.To)
		}
		if b.Part[0] < 0 || b.Part[1] > 1 || b.Part[1] <= b.Part[0] {
			add("S23", where, "break %d takes %v of the front, not two shares that rise from 0 to 1", i, b.Part)
		}
	}
}

// ringRows returns what a chapter's ring and its ribbons' breaks cite, for S3: a place in the chapter,
// a row, and a ruling.
func ringRows(ch Chapter) [][3]string {
	var out [][3]string
	if ch.Ring != nil {
		for i, k := range ch.Ring.Keys {
			out = append(out, [3]string{fmt.Sprintf("%s key %d", ch.Ring.ID, i), k.Row, k.Ruling})
		}
		for i, l := range ch.Ring.Leaks {
			out = append(out, [3]string{fmt.Sprintf("%s leak %d", ch.Ring.ID, i), l.Row, l.Ruling})
		}
	}
	for _, p := range ch.Pieces {
		for i, b := range p.Breaks {
			out = append(out, [3]string{fmt.Sprintf("%s break %d", p.ID, i), b.Row, b.Ruling})
		}
	}
	return out
}

// ringStarts returns when something starts in a chapter's ring and its ribbons' breaks, for S7.
func ringStarts(ch Chapter) []int {
	var out []int
	for _, p := range ch.Pieces {
		for _, b := range p.Breaks {
			out = append(out, b.From)
		}
	}
	r := ch.Ring
	if r == nil {
		return out
	}
	out = append(out, r.Come[0])
	for i, k := range r.Keys {
		if i > 0 {
			out = append(out, r.Keys[i-1].T, k.T)
		}
	}
	if r.Middle.Thins != nil {
		out = append(out, r.Middle.Thins[0])
	}
	for _, l := range r.Leaks {
		out = append(out, l.From)
	}
	return out
}

// shiftRing moves the times of a chapter's ring and its ribbons' breaks by mv.
func shiftRing(ch *Chapter, mv func(*int)) {
	for i := range ch.Pieces {
		for k := range ch.Pieces[i].Breaks {
			mv(&ch.Pieces[i].Breaks[k].From)
			mv(&ch.Pieces[i].Breaks[k].To)
		}
	}
	r := ch.Ring
	if r == nil {
		return
	}
	mv(&r.Come[0])
	mv(&r.Come[1])
	for i := range r.Keys {
		mv(&r.Keys[i].T)
	}
	if th := r.Middle.Thins; th != nil {
		mv(&th[0])
		mv(&th[1])
	}
	for i := range r.Leaks {
		mv(&r.Leaks[i].From)
	}
}
