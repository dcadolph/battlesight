package battles

import "strings"

// campKind is the fixture kind of a camp drawn as an outline.
const campKind = "camp"

// ruinKind is the fixture kind of a town in ruins.
const ruinKind = "ruin"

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
