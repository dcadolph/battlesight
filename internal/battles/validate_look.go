package battles

import (
	"maps"
	"slices"
	"strings"
)

// lookKinds holds each look a body may ask for and the piece kind that may ask for it.
var lookKinds = map[string]string{"riders": "horse", "skirmishers": "foot", "troops": "horse"}

// checkLook applies S12 to a body that asks for a look of its own: the look is one of the engine's
// and goes with the piece's kind, the body is not one person, and it only fights, breaks, or
// surrenders, since its front neither rocks nor gives fire.
func checkLook(where string, p Piece, add adder) {
	if p.Look == "" {
		return
	}
	kind, ok := lookKinds[p.Look]
	if !ok {
		add("S12", where, "look %q is not one of %s", p.Look,
			strings.Join(slices.Sorted(maps.Keys(lookKinds)), ", "))
		return
	}
	if p.Kind != kind {
		add("S12", where, "a %s has the look %s; only a %s does", p.Kind, p.Look, kind)
	}
	if p.Sized == figureSize {
		add("S12", where, "one person has the look %s; only a body does", p.Look)
	}
	for _, st := range p.States {
		if !slices.Contains(ribbonStates, st.Kind) || st.Shards != 0 || st.Firing != nil || st.Both {
			add("S12", where, "state %s of a body with a look is not a plain fight, break, or surrender",
				st.Kind)
		}
	}
}
