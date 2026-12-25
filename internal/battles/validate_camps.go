package battles

import "strings"

// campKind is the fixture kind of a camp drawn as an outline.
const campKind = "camp"

// ruinKind is the fixture kind of a town in ruins.
const ruinKind = "ruin"

// cityKind is the fixture kind of a city's dot in its side's color.
const cityKind = "city"

// cityPulseMS is the least time a ring takes to run out from a city, in ms.
const cityPulseMS = 1000

// campLeastM and campMostM are the least and the most a side of a camp measures, in meters.
const (
	campLeastM = 20
	campMostM  = 2000
)

// checkCamps applies S12 to a camp's outline: it stands at a place, names a side of the scene, has a
// name and a size, and the window in which it draws itself runs forward. Only a camp takes a size or
// a facing.
func checkCamps(sc Scene, ch Chapter, add adder) {
	for _, f := range ch.Fixtures {
		where := ch.ID + "/" + f.ID
		if f.Kind != campKind {
			if f.Size != nil || f.Facing != 0 {
				add("S12", where, "a %s has a size or a facing, which only a camp does", f.Kind)
			}
			continue
		}
		if f.At == nil || len(f.Line) > 0 {
			add("S12", where, "a camp is a single place and no line")
		}
		if strings.TrimSpace(f.Label) == "" {
			add("S12", where, "a camp has no name")
		}
		if _, ok := sc.Sides[f.Side]; !ok {
			add("S12", where, "a camp names side %q, which the scene does not have", f.Side)
		}
		if f.Size == nil {
			add("S12", where, "a camp has no size")
		} else if min(f.Size[0], f.Size[1]) < campLeastM || max(f.Size[0], f.Size[1]) > campMostM {
			add("S12", where, "a camp of %.0f by %.0f m is not from %d to %d m a side",
				f.Size[0], f.Size[1], campLeastM, campMostM)
		}
		if f.Laid != nil && f.Laid[1] <= f.Laid[0] {
			add("S12", where, "laid from %d to %d does not run forward", f.Laid[0], f.Laid[1])
		}
	}
}

// checkRuins applies S12 to the mark of a town in ruins: it stands at a place a row gives, with no
// line, name, or side. Its name is a place.
func checkRuins(ch Chapter, add adder) {
	for _, f := range ch.Fixtures {
		if f.Kind != ruinKind {
			continue
		}
		where := ch.ID + "/" + f.ID
		if f.At == nil || f.Row == "" {
			add("S12", where, "a ruin stands at a place a row gives")
		}
		if len(f.Line) > 0 || f.Label != "" || f.Side != "" {
			add("S12", where, "a ruin takes no line, label, or side")
		}
	}
}

// checkCities applies S12 to a city's dot: it stands at a place a row gives, for a side of the scene,
// with no line or name, and each window in which a ring runs out from it is long enough to see. Its
// name is a place.
func checkCities(sc Scene, ch Chapter, add adder) {
	for _, f := range ch.Fixtures {
		if f.Kind != cityKind {
			continue
		}
		where := ch.ID + "/" + f.ID
		if f.At == nil || f.Row == "" {
			add("S12", where, "a city stands at a place a row gives")
		}
		if len(f.Line) > 0 || f.Label != "" {
			add("S12", where, "a city takes no line or label")
		}
		if _, ok := sc.Sides[f.Side]; !ok {
			add("S12", where, "a city names side %q, which the scene does not have", f.Side)
		}
		for _, w := range f.Lit {
			if w[1]-w[0] < cityPulseMS {
				add("S12", where, "its ring runs out in %d ms, under %d", w[1]-w[0], cityPulseMS)
			}
		}
	}
}
