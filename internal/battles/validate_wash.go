package battles

// checkWash applies S13 to a wash: it is in the color of a side of the scene, its outline is a ring
// of three or more points whose legs do not cross, and it lasts a while. A wash with no ms stays to
// the chapter's end.
func checkWash(where string, sc Scene, e Effect, add adder) {
	if _, ok := sc.Sides[e.Side]; !ok {
		add("S13", where, "wash is in the color of side %q, which is not in the scene", e.Side)
	}
	if e.Ms < 0 {
		add("S13", where, "wash lasts %d ms", e.Ms)
	}
	n := len(e.Route)
	if n < 3 {
		add("S13", where, "wash has an outline of %d points, under 3", n)
		return
	}
	at := func(i int) [2]float64 { p := e.Route[i%n]; return [2]float64{p[1], p[0]} }
	for i := range n {
		for k := i + 1; k < n; k++ {
			if legsCross(at(i), at(i+1), at(k), at(k+1)) {
				add("S13", where, "wash outline crosses itself at points %d and %d", i+1, k+1)
				return
			}
		}
	}
}
