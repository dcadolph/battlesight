package battles

import (
	"cmp"
	"fmt"
	"maps"
	"math"
	"slices"
	"strconv"
)

// Limits of a plan's placing and of how near a body must stand to its place in the plan.
const (
	planSlideM  = 1000.0
	planTurnDeg = 15.0
	planPoints  = 7
	planNearM   = 1.0
	planNearDeg = 0.1
)

// ValidatePlan checks a plan and a scene drawn from it. P1: the placing is one slide of up to 1 km
// and one turn of up to 15 degrees, its up is the start's with the turn, and its point lies no
// farther from the start than the slide and the bank allow. P2: a front has seven points that run
// along the line and as many depths, times rise, and a body's side is one of the scene's. P3: every
// body of the scene is a body of the plan, and each of its keys stands where the placing puts one of
// its plan keys of that chapter, facing the same way, so no body is moved on its own. A ring's keys
// are its plan body's in the same way, and as wide and as high.
func ValidatePlan(p Plan, sc Scene) []SceneProblem {
	var out []SceneProblem
	add := func(rule, where, format string, args ...any) {
		out = append(out, SceneProblem{Rule: rule, Where: where, Detail: fmt.Sprintf(format, args...)})
	}
	checkPlacing(p.Placing, add)
	checkPlanUnits(p, sc, add)
	for i, ch := range sc.Chapters {
		for _, piece := range ch.Pieces {
			checkPlanPiece(p, i, ch.ID+"/"+piece.ID, piece, add)
		}
		if ch.Ring != nil {
			checkPlanRing(p, i, ch.ID+"/"+ch.Ring.ID, *ch.Ring, add)
		}
	}
	return out
}

// checkPlacing applies P1.
func checkPlacing(p PlanPlacing, add adder) {
	if math.Abs(p.SlideM) > planSlideM || math.Abs(p.TurnDeg) > planTurnDeg {
		add("P1", "placing", "slid %.0f m and turned %.1f degrees, past %.0f m or %.0f degrees",
			p.SlideM, p.TurnDeg, planSlideM, planTurnDeg)
	}
	if math.Abs(p.StartUp+p.TurnDeg-p.Up) > planNearDeg {
		add("P1", "placing", "up is %.1f, not the start's %.1f turned by %.1f", p.Up, p.StartUp, p.TurnDeg)
	}
	if far := distanceM(p.Start, p.Origin); far > math.Abs(p.SlideM)+p.BankM+planNearM {
		add("P1", "placing", "the point lies %.0f m from the start, past a slide of %.0f and a bank of %.0f",
			far, p.SlideM, p.BankM)
	}
}

// checkPlanUnits applies P2.
func checkPlanUnits(p Plan, sc Scene, add adder) {
	for _, id := range slices.Sorted(maps.Keys(p.Units)) {
		u := p.Units[id]
		if _, ok := sc.Sides[u.Side]; !ok && u.Side != "" {
			add("P2", id, "fights for side %q, which the scene does not have", u.Side)
		}
		for _, ch := range slices.Sorted(maps.Keys(u.Keys)) {
			for i, k := range u.Keys[ch] {
				if i > 0 && k.T <= u.Keys[ch][i-1].T {
					add("P2", id, "chapter %s key %d at %d does not follow %d", ch, i, k.T, u.Keys[ch][i-1].T)
				}
				if n := len(k.Front); n != 0 && (n != planPoints || len(k.Depths) != n) {
					add("P2", id, "chapter %s key %d has %d points and %d depths, not %d of each", ch, i, n,
						len(k.Depths), planPoints)
				}
				for j := 1; j < len(k.Front); j++ {
					if k.Front[j][0] <= k.Front[j-1][0] {
						add("P2", id, "chapter %s key %d: point %d does not lie past the one before", ch, i, j)
					}
				}
			}
		}
	}
}

// checkPlanPiece applies P3 to one body of a chapter, counted from 0.
func checkPlanPiece(p Plan, chapter int, where string, piece Piece, add adder) {
	u, ok := p.Units[piece.ID]
	if !ok {
		add("P3", where, "is not a body of the plan")
		return
	}
	if piece.Side != u.Side {
		add("P3", where, "fights for side %q, and the plan's body for %q", piece.Side, u.Side)
	}
	placed := p.ChapterKeys(piece.ID, chapter)
	if len(placed) == 0 {
		add("P3", where, "has no place in the plan's chapter %s", strconv.Itoa(chapter+1))
		return
	}
	for i, k := range piece.Keys {
		off := func(q PlacedKey) float64 { return distanceM(LatLon{k.Lat, k.Lon}, LatLon{q.Lat, q.Lon}) }
		stands := func(q PlacedKey) bool {
			return off(q) <= planNearM && math.Abs(math.Remainder(k.Face-q.Face, 360)) <= planNearDeg
		}
		if slices.ContainsFunc(placed, stands) {
			continue
		}
		near := slices.MinFunc(placed, func(a, b PlacedKey) int { return cmp.Compare(off(a), off(b)) })
		add("P3", where, "key %d stands %.0f m from its nearest place in the plan and faces %.1f there, not %.1f",
			i, off(near), k.Face, near.Face)
	}
}

// checkPlanRing applies P3 to a chapter's ring, the chapter counted from 0.
func checkPlanRing(p Plan, chapter int, where string, r Ring, add adder) {
	checkPlanPiece(p, chapter, where, Piece{ID: r.ID, Keys: r.Keys}, add)
	placed := p.ChapterKeys(r.ID, chapter)
	for i, k := range r.Keys {
		sized := func(q PlacedKey) bool {
			return math.Abs(k.Len-q.Len) <= ringSizeM && math.Abs(k.Depth-q.Depth) <= ringSizeM
		}
		if len(placed) > 0 && !slices.ContainsFunc(placed, sized) {
			add("P3", where, "key %d is %.0f by %.0f m, which is the size of none of its keys in the plan", i,
				k.Len, k.Depth)
		}
	}
}
