package battles

// checkDot applies S13 to a mark's side: a dot is in the color of a side of the scene, and no other
// mark names one.
func checkDot(where string, sc Scene, m Mark, add adder) {
	if m.Kind != "dot" {
		if m.Side != "" {
			add("S13", where, "mark of kind %q names a side, which only a dot has", m.Kind)
		}
		return
	}
	if _, ok := sc.Sides[m.Side]; !ok {
		add("S13", where, "dot is in the color of side %q, which is not in the scene", m.Side)
	}
}
