package battles

// chartSides is how many armies a size chart sets side by side.
const chartSides = 2

// checkChart applies S1 and S25 to a chapter's size chart. S1: it runs forward inside the chapter, and
// each body comes in while it is up. S25: it holds two sides of the scene, at most one body of a kind
// for each, every one named, with people and a size, and both bodies of a kind stand equally deep, so
// one is wider than the other only by its people.
func checkChart(sc Scene, ch Chapter, add adder) {
	c := ch.Chart
	if c == nil {
		return
	}
	where := ch.ID + "/chart"
	if c.From < 0 || c.To <= c.From || c.To > ch.EndMs {
		add("S1", where, "from %d to %d does not run forward inside the chapter", c.From, c.To)
	}
	if c.PersonM2 <= 0 {
		add("S25", where, "gives a person %g square meters", c.PersonM2)
	}
	sides, seen, deep := map[string]bool{}, map[string]bool{}, map[string]float64{}
	for _, b := range c.Bodies {
		if b.At < c.From || b.At >= c.To {
			add("S1", where, "%q comes in at %d, outside the chart's %d to %d", b.Name, b.At, c.From, c.To)
		}
		if _, ok := sc.Sides[b.Side]; !ok {
			add("S25", where, "%q is of side %q, which is not in the scene", b.Name, b.Side)
		}
		if b.Kind != "foot" && b.Kind != "horse" {
			add("S25", where, "%q is of kind %q, not foot or horse", b.Name, b.Kind)
		}
		if b.Name == "" || b.People <= 0 || b.Deep <= 0 {
			add("S25", where, "body %q holds %d people %g m deep, and needs a name and both", b.Name, b.People, b.Deep)
		}
		if seen[b.Side+" "+b.Kind] {
			add("S25", where, "side %q has two bodies of %s", b.Side, b.Kind)
		}
		if was, ok := deep[b.Kind]; ok && was != b.Deep {
			add("S25", where, "%q stands %g m deep and the other body of %s %g", b.Name, b.Deep, b.Kind, was)
		}
		sides[b.Side], seen[b.Side+" "+b.Kind], deep[b.Kind] = true, true, b.Deep
	}
	if len(sides) != chartSides {
		add("S25", where, "holds %d sides, not %d", len(sides), chartSides)
	}
}

// chartStarts returns when a chapter's size chart and each of its bodies come up, for S7.
func chartStarts(ch Chapter) []int {
	if ch.Chart == nil {
		return nil
	}
	out := []int{ch.Chart.From}
	for _, b := range ch.Chart.Bodies {
		out = append(out, b.At)
	}
	return out
}
