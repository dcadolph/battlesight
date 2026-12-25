package battles

import (
	"slices"
	"strings"
)

// trailMs is the shortest time a place along a trail may take to fade.
const trailMs = 2000

// checkTrail applies S1 and S12 to the way a piece leaves behind it: only a body on the ground leaves
// one, it runs forward inside the chapter while the piece moves, and it stays long enough to follow.
func checkTrail(ch Chapter, p Piece, add adder) {
	if p.Trail == nil {
		return
	}
	where, tr := ch.ID+"/"+p.ID, *p.Trail
	if !slices.Contains(sceneLitKinds, p.Kind) || p.Sized == figureSize {
		add("S12", where, "a %s sized %s leaves a trail; only a body of %s does", p.Kind, p.Sized,
			strings.Join(sceneLitKinds, " or "))
	}
	if p.Wake {
		add("S12", where, "the piece leaves both a wake and a trail")
	}
	if tr.Ms < trailMs {
		add("S12", where, "a place along the trail fades in %d ms, under %d", tr.Ms, trailMs)
	}
	if tr.From < 0 || tr.To > ch.EndMs || tr.To <= tr.From {
		add("S1", where, "the trail from %d to %d does not run forward inside the chapter", tr.From, tr.To)
		return
	}
	if n := len(p.Keys); n < 2 || p.Keys[0].T >= tr.To || p.Keys[n-1].T <= tr.From {
		add("S12", where, "the trail runs from %d to %d, when the piece stands still", tr.From, tr.To)
	}
}
