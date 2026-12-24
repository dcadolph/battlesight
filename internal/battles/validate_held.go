package battles

import (
	"fmt"
	"math"
	"slices"
	"strings"
)

// Held line bounds.
const (
	// heldRole is the role that makes a fixture a held line.
	heldRole = "held"
	// heldMoveM is the least a bend must move one of the line's points, in meters, to be seen.
	heldMoveM = 1.0
)

// heldKinds lists the changes a held line takes. Between them the line holds.
var heldKinds = []string{"forming", "bent", "broken", "fading"}

// checkHeldLines applies S18 to the chapter's held lines. A fixture with no role is works and
// takes no states. A held line has no kind, is a line of two or more points, and names a side of
// the scene. Its states come from the vocabulary, each runs forward in time, and each starts
// after the one before it ends. A line forms first if it forms at all, and fades whole last if it
// does at all. A bend gives a new shape point for point with the line and moves at least one point.
// A break gives a gap of two rising shares from 0 to 1 that does not overlap an earlier gap. A fade
// may give the part of the line it takes the same way, and nothing later opens in that part. No enemy piece crosses the drawn line
// outside an open gap.
func checkHeldLines(frame LatLon, sc Scene, ch Chapter, add adder) {
	for _, f := range ch.Fixtures {
		where := ch.ID + "/" + f.ID
		if f.Role == "" {
			if len(f.States) > 0 {
				add("S18", where, "works take no states; only a held line does")
			}
			continue
		}
		if f.Role != heldRole {
			add("S18", where, "role %q is not %s", f.Role, heldRole)
			continue
		}
		if f.Kind != "" {
			add("S18", where, "a held line has no kind, but kind is %q", f.Kind)
		}
		if len(f.Line) < 2 || f.At != nil {
			add("S18", where, "a held line is a line of two or more points and no single place")
		}
		if _, ok := sc.Sides[f.Side]; !ok {
			add("S18", where, "the held line names side %q, which the scene does not have", f.Side)
		}
		checkHeldStates(frame, f, where, add)
	}
	checkHeldCrossings(frame, ch, add)
}

// checkHeldStates applies S18 to one held line's states.
func checkHeldStates(frame LatLon, f Fixture, where string, add adder) {
	shape := f.Line
	var gaps, faded [][2]float64
	for i, s := range f.States {
		at := fmt.Sprintf("%s %s at %d", where, s.Kind, s.From)
		if !slices.Contains(heldKinds, s.Kind) {
			add("S18", at, "state %q is not one of %s; the line holds between them", s.Kind,
				strings.Join(heldKinds, ", "))
			continue
		}
		if s.To <= s.From {
			add("S18", at, "the change runs from %d to %d, not forward", s.From, s.To)
		}
		if i > 0 && s.From < f.States[i-1].To {
			add("S18", at, "starts before the change before it ends at %d", f.States[i-1].To)
		}
		if s.Kind == "forming" && i > 0 {
			add("S18", at, "a line forms before anything else happens to it")
		}
		if i > 0 && f.States[i-1].Kind == "fading" && f.States[i-1].Gap == nil {
			add("S18", at, "a line fades after everything else happens to it")
		}
		if s.Kind != "bent" && len(s.Line) > 0 {
			add("S18", at, "only a bend gives a new shape")
		}
		if s.Kind != "broken" && s.Kind != "fading" && s.Gap != nil {
			add("S18", at, "only a break or a fade gives a gap")
		}
		switch s.Kind {
		case "bent":
			if len(s.Line) != len(f.Line) {
				add("S18", at, "the bend has %d points, not the line's %d", len(s.Line), len(f.Line))
				continue
			}
			moved := 0.0
			for k, p := range s.Line {
				a, b := toXY(frame, shape[k]), toXY(frame, p)
				moved = math.Max(moved, math.Hypot(b[0]-a[0], b[1]-a[1]))
			}
			if moved < heldMoveM {
				add("S18", at, "the bend moves no point of the line")
			}
			shape = s.Line
		case "broken", "fading":
			if s.Gap == nil {
				if s.Kind == "broken" {
					add("S18", at, "the break gives no gap")
				}
				continue
			}
			g := *s.Gap
			if g[0] < 0 || g[1] > 1 || g[0] >= g[1] {
				add("S18", at, "gap %v is not two rising shares from 0 to 1", g)
				continue
			}
			// A fade may take a part that a gap has already opened in, but not a part that has faded.
			earlier := gaps
			if s.Kind == "fading" {
				earlier = faded
			}
			for _, o := range earlier {
				if g[0] < o[1] && o[0] < g[1] {
					add("S18", at, "gap %v overlaps the earlier gap %v", g, o)
				}
			}
			gaps = append(gaps, g)
			if s.Kind == "fading" {
				faded = append(faded, g)
			}
		}
	}
}

// checkHeldCrossings applies S18's contact rule: the center of an enemy piece that shows never
// crosses a held line where it is drawn, sampled every sceneSampleMs. A gap that has opened is
// not drawn, so a piece may pass through it. The first crossing of each piece and line is
// reported.
func checkHeldCrossings(frame LatLon, ch Chapter, add adder) {
	for _, f := range ch.Fixtures {
		if f.Role != heldRole || len(f.Line) < 2 {
			continue
		}
		for _, p := range ch.Pieces {
			if p.Side == f.Side || len(p.Keys) == 0 {
				continue
			}
			for t := sceneSampleMs; t <= ch.EndMs; t += sceneSampleMs {
				if alphaAt(p, t-sceneSampleMs) <= scenePresentAlpha || alphaAt(p, t) <= scenePresentAlpha {
					continue
				}
				a, b := keyAt(p, t-sceneSampleMs), keyAt(p, t)
				pa, pb := toXY(frame, LatLon{a.Lat, a.Lon}), toXY(frame, LatLon{b.Lat, b.Lon})
				if heldCrossed(heldStretches(frame, f, t), pa, pb) {
					add("S18", ch.ID+"/"+p.ID, "crosses the held line %s at %d outside an open gap", f.ID, t)
					break
				}
			}
		}
	}
}

// heldCrossed reports whether the leg from a to b crosses any of the stretches.
func heldCrossed(stretches [][][2]float64, a, b [2]float64) bool {
	for _, s := range stretches {
		for i := 1; i < len(s); i++ {
			if legsCross(a, b, s[i-1], s[i]) {
				return true
			}
		}
	}
	return false
}

// heldStretches returns the stretches of a held line drawn at t, in meters in the frame: its
// shape after the bends reached by t, cut to the share formed, with every opened gap taken out.
// The web stage draws the same stretches.
func heldStretches(frame LatLon, f Fixture, t int) [][][2]float64 {
	return cutShares(heldShape(frame, f, t), heldKeep(f, t))
}

// heldShape returns a held line's points at t in meters: each bend moves the points from the
// shape before it to its own, eased in and out across its window, and the shape it leaves lasts.
func heldShape(frame LatLon, f Fixture, t int) [][2]float64 {
	shape := make([][2]float64, len(f.Line))
	for i, p := range f.Line {
		shape[i] = toXY(frame, p)
	}
	for _, s := range f.States {
		if s.Kind != "bent" || len(s.Line) != len(f.Line) || t <= s.From {
			continue
		}
		u := easeInOut(heldShare(s, t))
		for i, p := range s.Line {
			q := toXY(frame, p)
			shape[i] = [2]float64{lerp(shape[i][0], q[0], u), lerp(shape[i][1], q[1], u)}
		}
	}
	return shape
}

// heldKeep returns the shares of a held line's length drawn at t, as rising intervals from 0 to
// 1. A line that forms is drawn from its first point to the share formed, eased across the
// window, and not at all before it. A gap opens from its middle outward, eased across its window.
// A line that fades is drawn until its fade ends, and not at all after, and so is a part of it that
// fades by itself.
func heldKeep(f Fixture, t int) [][2]float64 {
	formed := 1.0
	for _, s := range f.States {
		switch {
		case s.Kind == "forming":
			formed = easeInOut(heldShare(s, t))
		case s.Kind == "fading" && s.Gap == nil && t >= s.To:
			return nil
		}
	}
	if formed <= 0 {
		return nil
	}
	keep := [][2]float64{{0, formed}}
	for _, s := range f.States {
		if s.Kind == "fading" && s.Gap != nil && t >= s.To {
			keep = cutInterval(keep, s.Gap[0], s.Gap[1])
		}
		if s.Kind != "broken" || s.Gap == nil || t <= s.From {
			continue
		}
		mid, half := (s.Gap[0]+s.Gap[1])/2, (s.Gap[1]-s.Gap[0])/2*easeInOut(heldShare(s, t))
		keep = cutInterval(keep, mid-half, mid+half)
	}
	return keep
}

// heldShare returns how far through its window a state is at t, from 0 to 1.
func heldShare(s HeldState, t int) float64 {
	if s.To <= s.From {
		if t >= s.From {
			return 1
		}
		return 0
	}
	return math.Max(0, math.Min(1, float64(t-s.From)/float64(s.To-s.From)))
}

// cutInterval removes the open stretch from a to b from rising intervals.
func cutInterval(keep [][2]float64, a, b float64) [][2]float64 {
	if b <= a {
		return keep
	}
	var out [][2]float64
	for _, k := range keep {
		if b <= k[0] || a >= k[1] {
			out = append(out, k)
			continue
		}
		if a > k[0] {
			out = append(out, [2]float64{k[0], a})
		}
		if b < k[1] {
			out = append(out, [2]float64{b, k[1]})
		}
	}
	return out
}

// cutShares returns the stretches of a polyline that lie in each interval of shares of its
// length, each from the point at its start share through the corners inside to its end share.
func cutShares(shape [][2]float64, keep [][2]float64) [][][2]float64 {
	if len(shape) < 2 {
		return nil
	}
	cum := make([]float64, len(shape))
	for i := 1; i < len(shape); i++ {
		cum[i] = cum[i-1] + math.Hypot(shape[i][0]-shape[i-1][0], shape[i][1]-shape[i-1][1])
	}
	total := cum[len(cum)-1]
	if total <= 0 {
		return nil
	}
	at := func(d float64) [2]float64 {
		for i := 1; i < len(shape); i++ {
			if d <= cum[i] || i == len(shape)-1 {
				l := cum[i] - cum[i-1]
				u := 0.0
				if l > 0 {
					u = math.Max(0, math.Min(1, (d-cum[i-1])/l))
				}
				return [2]float64{lerp(shape[i-1][0], shape[i][0], u), lerp(shape[i-1][1], shape[i][1], u)}
			}
		}
		return shape[len(shape)-1]
	}
	var out [][][2]float64
	for _, k := range keep {
		a, b := k[0]*total, k[1]*total
		if b-a <= 0 {
			continue
		}
		s := [][2]float64{at(a)}
		for i := 1; i < len(shape)-1; i++ {
			if cum[i] > a && cum[i] < b {
				s = append(s, shape[i])
			}
		}
		out = append(out, append(s, at(b)))
	}
	return out
}
