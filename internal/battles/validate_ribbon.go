package battles

import (
	"math"
	"slices"
	"strings"
)

// Ribbon bounds.
const (
	// ribbonKind is the piece kind of a body whose front bends.
	ribbonKind = "ribbon"
	// ribbonPoints is how many points a ribbon's front is given by, and as many depths.
	ribbonPoints = 7
	// ribbonSteps is how many steps the curve takes from one point to the next, as the stage draws it.
	ribbonSteps = 8
	// ribbonSizeM is how far a key's len and depth may be from its points' own span and greatest
	// depth, in meters, so both may be written in round meters.
	ribbonSizeM = 1.0
	// ribbonTurnMs is how long the light line takes to come up on a new side.
	ribbonTurnMs = 1500
	// ribbonStepMs is how often S23 looks at two enemy bodies.
	ribbonStepMs = 250
	// ribbonLeastGap and ribbonMostGap bound a key's gap: the ground open between a ribbon's
	// companies, as a share of a company and its room.
	ribbonLeastGap = 0.1
	ribbonMostGap  = 0.8
	// ribbonTouchM2 is the ground two enemy bodies may share before one stands in the other.
	ribbonTouchM2 = 1.0
)

// Ribbon vocabularies.
var (
	// ribbonGrains lists what a ribbon may show inside its edge.
	ribbonGrains = []string{"files", "companies", "parts"}
	// ribbonFaces lists the sides a ribbon may meet the enemy with.
	ribbonFaces = []string{"", "front", "left", "right"}
	// ribbonStates lists the states a ribbon takes. It has no line to rock and no fire to give.
	ribbonStates = []string{"fight", "broken", "surrendered"}
)

// checkRibbon applies S23 to one ribbon: it has a grain, and each key gives seven points that run
// along its front and seven depths, which its len and depth agree with. A key that changes the side
// it faces changes nothing else and leaves the light line time to come up, so the body turns before
// it steps off. A gap stands between companies, so a solid body has none. It only fights, breaks, or
// surrenders. No other piece has any of these fields.
func checkRibbon(where string, p Piece, add adder) {
	if p.Kind != ribbonKind {
		if p.Grain != "" || slices.ContainsFunc(p.Keys, func(k Key) bool {
			return k.Front != nil || k.Depths != nil || k.Faces != "" || k.Gap != 0
		}) {
			add("S23", where,
				"a %s has a grain, a front, depths, a gap, or a side it faces; only a ribbon does", p.Kind)
		}
		return
	}
	if !slices.Contains(ribbonGrains, p.Grain) {
		add("S23", where, "grain %q is not one of %s", p.Grain, strings.Join(ribbonGrains, ", "))
	}
	for i, k := range p.Keys {
		if !slices.Contains(ribbonFaces, k.Faces) {
			add("S23", where, "key %d faces %q, which is not front, left, or right", i, k.Faces)
		}
		if k.Gap != 0 && (p.Grain == "parts" || k.Gap < ribbonLeastGap || k.Gap > ribbonMostGap) {
			add("S23", where, "key %d has a gap of %g; a body of files or companies takes %g to %g", i,
				k.Gap, ribbonLeastGap, ribbonMostGap)
		}
		if len(k.Front) != ribbonPoints || len(k.Depths) != ribbonPoints {
			add("S23", where, "key %d has %d points and %d depths; a ribbon has %d of each", i,
				len(k.Front), len(k.Depths), ribbonPoints)
			continue
		}
		if !ribbonRuns(k) {
			add("S23", where, "key %d has points that do not run from right to left, or a depth of 0", i)
			continue
		}
		span, deep := k.Front[ribbonPoints-1][0]-k.Front[0][0], slices.Max(k.Depths)
		if math.Abs(k.Len-span) > ribbonSizeM || math.Abs(k.Depth-deep) > ribbonSizeM {
			add("S23", where, "key %d is %.0f by %.0f m, but its points are %.0f by %.0f m", i,
				k.Len, k.Depth, span, deep)
		}
		if i > 0 && ribbonFace(k) != ribbonFace(p.Keys[i-1]) {
			checkRibbonTurn(where, i, p.Keys[i-1], k, add)
		}
	}
	for _, st := range p.States {
		if !slices.Contains(ribbonStates, st.Kind) || st.Shards != 0 || st.Firing != nil || st.Both {
			add("S23", where, "state %s of a ribbon is not a plain fight, break, or surrender", st.Kind)
		}
	}
}

// checkRibbonTurn applies S23 to a key that gives a ribbon a new side to face.
func checkRibbonTurn(where string, i int, a, b Key, add adder) {
	if b.T-a.T < ribbonTurnMs {
		add("S23", where, "key %d turns in %d ms, under the %d ms its light line takes", i, b.T-a.T,
			ribbonTurnMs)
	}
	if a.Lat != b.Lat || a.Lon != b.Lon || a.Face != b.Face || !slices.Equal(a.Front, b.Front) ||
		!slices.Equal(a.Depths, b.Depths) {
		add("S23", where, "key %d faces %s and moves at once; it turns first, then steps off", i,
			ribbonFace(b))
	}
}

// ribbonFace returns the side a key's body faces.
func ribbonFace(k Key) string {
	if k.Faces == "" {
		return "front"
	}
	return k.Faces
}

// ribbonRuns reports whether a key's points and depths make a body: seven of each, the points
// running from its right end to its left, and every depth over 0.
func ribbonRuns(k Key) bool {
	if len(k.Front) != ribbonPoints || len(k.Depths) != ribbonPoints {
		return false
	}
	for i := range k.Front {
		if k.Depths[i] <= 0 || i > 0 && k.Front[i][0] <= k.Front[i-1][0] {
			return false
		}
	}
	return true
}

// isRibbon reports whether a piece is a ribbon whose every key makes a body. S23 reports one that
// is not, and the other rules read it by its key's rectangle.
func isRibbon(p Piece) bool {
	return p.Kind == ribbonKind && len(p.Keys) > 0 &&
		!slices.ContainsFunc(p.Keys, func(k Key) bool { return !ribbonRuns(k) })
}

// ribbonCurve returns the smooth curve through the points at each of its steps. Its slope at a
// point is that of the parabola through it and its neighbors, and each end runs out straight. The
// stage draws the same curve.
func ribbonCurve(xs, ys []float64) []float64 {
	n := len(xs) - 1
	rise := func(i int) float64 { return (ys[i+1] - ys[i]) / (xs[i+1] - xs[i]) }
	slope := make([]float64, n+1)
	for i := 1; i < n; i++ {
		a, b := xs[i]-xs[i-1], xs[i+1]-xs[i]
		slope[i] = (b*rise(i-1) + a*rise(i)) / (a + b)
	}
	slope[0] = (3*rise(0) - slope[1]) / 2
	slope[n] = (3*rise(n-1) - slope[n-1]) / 2
	out := make([]float64, 0, n*ribbonSteps+1)
	for k := range n*ribbonSteps + 1 {
		i := min(n-1, k/ribbonSteps)
		u, h := float64(k)/ribbonSteps-float64(i), xs[i+1]-xs[i]
		u2, u3 := u*u, u*u*u
		out = append(out, ys[i]*(2*u3-3*u2+1)+slope[i]*h*(u3-2*u2+u)+
			ys[i+1]*(3*u2-2*u3)+slope[i+1]*h*(u3-u2))
	}
	return out
}

// ribbonAt returns a ribbon's front and its far edge at t, in frame meters, from its right end to
// its left.
func ribbonAt(frame LatLon, p Piece, t int) (front, rear [][2]float64) {
	a, b, u := legAt(p.Keys, t)
	k := keyAt(p, t)
	xs, ys := make([]float64, ribbonPoints), make([]float64, ribbonPoints)
	zs := make([]float64, ribbonPoints)
	for i := range ribbonPoints {
		xs[i], ys[i] = lerp(a.Front[i][0], b.Front[i][0], u), lerp(a.Front[i][1], b.Front[i][1], u)
		zs[i] = lerp(a.Depths[i], b.Depths[i], u)
	}
	ahead, deep := ribbonCurve(xs, ys), ribbonCurve(xs, zs)
	front, rear = make([][2]float64, len(ahead)), make([][2]float64, len(ahead))
	for s := range ahead {
		i := min(ribbonPoints-2, s/ribbonSteps)
		x := lerp(xs[i], xs[i+1], float64(s)/ribbonSteps-float64(i))
		front[s] = ribbonPoint(frame, k, x, ahead[s])
		rear[s] = ribbonPoint(frame, k, x, ahead[s]-deep[s])
	}
	return front, rear
}

// ribbonPoint returns the point along meters toward a body's left and ahead meters the way it
// faces, in frame meters.
func ribbonPoint(frame LatLon, k Key, along, ahead float64) [2]float64 {
	c, r := toXY(frame, LatLon{k.Lat, k.Lon}), k.Face*math.Pi/180
	ca, sa := math.Cos(r), math.Sin(r)
	return [2]float64{c[0] + ahead*ca - along*sa, c[1] + ahead*sa + along*ca}
}

// bodyParts returns a piece's body at t as convex parts in frame meters: a ribbon's in slices from
// its front to its far edge, and any other's as its one rectangle.
func bodyParts(frame LatLon, p Piece, t int) [][][2]float64 {
	if !isRibbon(p) {
		return [][][2]float64{pieceRect(frame, keyAt(p, t))}
	}
	front, rear := ribbonAt(frame, p, t)
	parts := make([][][2]float64, 0, len(front)-1)
	for i := 1; i < len(front); i++ {
		parts = append(parts, [][2]float64{front[i-1], front[i], rear[i], rear[i-1]})
	}
	return parts
}

// partsArea returns the area of a body's parts.
func partsArea(parts [][][2]float64) float64 {
	var sum float64
	for _, p := range parts {
		sum += polygonArea(p)
	}
	return sum
}

// partsShared returns the area two bodies share.
func partsShared(a, b [][][2]float64) float64 {
	var sum float64
	for _, p := range a {
		for _, q := range b {
			if boundsMeet(p, q) {
				sum += polygonArea(clipPolygon(p, q))
			}
		}
	}
	return sum
}

// partsGap returns the shortest distance between two bodies, 0 when they overlap.
func partsGap(a, b [][][2]float64) float64 {
	best := math.Inf(1)
	for _, p := range a {
		for _, q := range b {
			best = math.Min(best, polygonGap(p, q))
		}
	}
	return best
}

// boundsMeet reports whether the boxes around two polygons touch.
func boundsMeet(a, b [][2]float64) bool {
	for axis := range 2 {
		lowA, highA, lowB, highB := math.Inf(1), math.Inf(-1), math.Inf(1), math.Inf(-1)
		for _, p := range a {
			lowA, highA = math.Min(lowA, p[axis]), math.Max(highA, p[axis])
		}
		for _, p := range b {
			lowB, highB = math.Min(lowB, p[axis]), math.Max(highB, p[axis])
		}
		if highA < lowB || highB < lowA {
			return false
		}
	}
	return true
}

// checkRibbonSpeed applies S4 to a ribbon's front, whose points move while its place holds: none
// covers more than the limit, in meters a second, between two keys.
func checkRibbonSpeed(where string, p Piece, limit float64, add adder) {
	if !isRibbon(p) {
		return
	}
	for i := 1; i < len(p.Keys); i++ {
		a, b := p.Keys[i-1], p.Keys[i]
		dt := float64(b.T-a.T) / 1000
		if dt <= 0 {
			continue
		}
		frame, far := LatLon{a.Lat, a.Lon}, 0.0
		for n := range ribbonPoints {
			from := ribbonPoint(frame, a, a.Front[n][0], a.Front[n][1])
			to := ribbonPoint(frame, b, b.Front[n][0], b.Front[n][1])
			far = math.Max(far, math.Hypot(to[0]-from[0], to[1]-from[1]))
		}
		if far/dt > limit {
			add("S4", where, "its front moves %.0f m in %.1f s between keys %d and %d", far, dt, i-1, i)
		}
	}
}

// checkRibbons applies S23 to two bodies: while two enemy ribbons both show, their fronts never
// cross and neither stands in the other, at any quarter second. A fight is no excuse, since bodies
// that fight shoulder to shoulder meet at one line.
func checkRibbons(frame LatLon, ch Chapter, add adder) {
	for i, a := range ch.Pieces {
		for _, b := range ch.Pieces[i+1:] {
			if a.Side == b.Side || !isRibbon(a) || !isRibbon(b) {
				continue
			}
			crossed, first, last := false, -1, -1
			for t := 0; t <= ch.EndMs; t += ribbonStepMs {
				if alphaAt(a, t) < scenePresentAlpha || alphaAt(b, t) < scenePresentAlpha {
					continue
				}
				frontA, _ := ribbonAt(frame, a, t)
				frontB, _ := ribbonAt(frame, b, t)
				cross := tracksCross(frontA, frontB)
				if !cross && partsShared(bodyParts(frame, a, t), bodyParts(frame, b, t)) <= ribbonTouchM2 {
					continue
				}
				if first < 0 {
					first = t
				}
				crossed, last = crossed || cross, t
			}
			where := ch.ID + "/" + a.ID + "+" + b.ID
			if crossed {
				add("S23", where, "enemy fronts cross between %d and %d ms", first, last)
			} else if first >= 0 {
				add("S23", where, "one enemy body stands in the other between %d and %d ms", first, last)
			}
		}
	}
}
