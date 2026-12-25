package battles

// sceneDustM is the least dust may drift, in meters, so its way has a direction a viewer can see.
const sceneDustM = 100

// checkDust applies S13 to dust: it rises along a line of two or more points, drifts from that
// line's middle to a point far enough off to give it a direction, and lasts a while.
func checkDust(where string, e Effect, add adder) {
	if len(e.Route) < 2 {
		add("S13", where, "dust rises along %d points, under 2", len(e.Route))
	}
	if e.Ms <= 0 {
		add("S13", where, "dust lasts %d ms", e.Ms)
	}
	if e.At == nil {
		add("S13", where, "dust drifts toward no point")
		return
	}
	if len(e.Route) < 2 {
		return
	}
	k := len(e.Route) / 2
	mid := e.Route[k]
	if len(e.Route)%2 == 0 {
		a := e.Route[k-1]
		mid = LatLon{(a[0] + mid[0]) / 2, (a[1] + mid[1]) / 2}
	}
	if m := distanceM(mid, *e.At); m < sceneDustM {
		add("S13", where, "dust drifts %.0f m, under %d", m, sceneDustM)
	}
}
