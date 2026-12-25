package battles

import (
	"fmt"
	"math"
	"slices"
	"strings"
	"time"
)

// checkGround applies S12 to a ground: its scale comes from the vocabulary, and a chapter's own
// ground carries its own credit line, since the stage shows the credit of the ground on screen.
func checkGround(rows map[string]SourceRow, where string, g SceneGround, chapter bool, add adder) {
	if g.Scale != "" && !slices.Contains(sceneScales, g.Scale) {
		add("S12", where, "scale %q is not one of %s", g.Scale, strings.Join(sceneScales, ", "))
	}
	if chapter && strings.TrimSpace(g.Credit) == "" {
		add("S12", where, "the chapter's ground has no credit line")
	}
	if w := g.Wide; w != nil && w.High <= w.Low {
		add("S12", where, "the wide ramp runs from %.0f to %.0f m; it must rise", w.Low, w.High)
	}
	if g.Wide != nil && g.Scale != "region" && g.Scale != "county" {
		add("S12", where, "a wide ramp is for a far view, and this ground is a field")
	}
	if g.QuietFar && g.Wide == nil {
		add("S12", where, "a quiet far view needs a wide ramp, and this ground has none")
	}
	if g.Valley != nil {
		checkValley(where, g, add)
	}
	if g.Crag != nil {
		checkCrag(rows, where+"/crag", g, add)
	}
}

// checkValley applies S12 to a valley band: it has a picture and a river, and its corners are those of
// an upright box, in the order the map lays a picture.
func checkValley(where string, g SceneGround, add adder) {
	if strings.TrimSpace(g.Valley.URL) == "" {
		add("S12", where, "the valley band has no picture")
	}
	if g.Rivers == "" {
		add("S12", where, "a valley band lies along a river, and this ground draws none")
	}
	topLeft, topRight, low, lowLeft := g.Valley.Corners[0], g.Valley.Corners[1], g.Valley.Corners[2], g.Valley.Corners[3]
	upright := topLeft[1] == topRight[1] && low[1] == lowLeft[1] && topLeft[0] == lowLeft[0] && topRight[0] == low[0]
	if !upright || topLeft[0] >= topRight[0] || low[1] >= topLeft[1] {
		add("S12", where, "the valley band's corners are not a box from its top left round by its top right")
	}
}

// checkCrag applies S12 to a ground's crag: its line closes, its foot lies on the ground's ramp, its
// crest runs inside the line, and its row resolves to a point inside the line.
func checkCrag(rows map[string]SourceRow, where string, g SceneGround, add adder) {
	c := g.Crag
	if n := len(c.Line); n < 4 || c.Line[0] != c.Line[n-1] {
		add("S12", where, "a crag's line of %d points does not close", n)
		return
	}
	if c.Foot <= g.Low || c.Foot >= g.High {
		add("S12", where, "the foot at %.0f m is outside the ground's %.0f to %.0f", c.Foot, g.Low, g.High)
	}
	if len(c.Crest) < 2 {
		add("S12", where, "a crag's crest of %d points is no line", len(c.Crest))
	}
	for i, p := range c.Crest {
		if !insideRing(p, c.Line) {
			add("S12", where, "crest point %d lies outside the crag's line", i)
		}
	}
	r, ok := rows[c.Row]
	if !ok || r.Lat == nil || r.Lon == nil {
		add("S12", where, "the crag's row %q does not resolve to a point", c.Row)
		return
	}
	if !insideRing(LatLon{*r.Lat, *r.Lon}, c.Line) {
		add("S12", where, "row %q's point lies outside the crag's line", c.Row)
	}
}

// insideRing reports whether a point lies inside a closed line.
func insideRing(p LatLon, ring []LatLon) bool {
	in := false
	for i := 1; i < len(ring); i++ {
		a, b := ring[i-1], ring[i]
		if a[0] > p[0] != (b[0] > p[0]) && p[1] < a[1]+(p[0]-a[0])*(b[1]-a[1])/(b[0]-a[0]) {
			in = !in
		}
	}
	return in
}

// checkRoutes applies S16 to march routes. A route has an id unique in the chapter, a name for
// its head, a side of the scene, a new name with a row when it is renamed, and two or more towns reached in rising time. Each town has a
// name and a row, never a ruling: the row resolves, is not a grade 3 gap, is dated with a day,
// gives a point within 1 km of the town's, and, when it names a side, names the route's. A leg
// is bounded by the rows of its two towns: the later town's day does not come before the
// earlier's, and where the chapter's clock reads a dated row at a town's time, that day is the
// town's. No speed check applies to a route, and the path between two towns is drawn by us.
func checkRoutes(rows map[string]SourceRow, sc Scene, ch Chapter, add adder) {
	ids := map[string]bool{}
	for _, r := range ch.Routes {
		where := ch.ID + "/route " + r.ID
		if strings.TrimSpace(r.ID) == "" || ids[r.ID] {
			add("S16", where, "a route needs an id of its own in the chapter")
		}
		ids[r.ID] = true
		if strings.TrimSpace(r.Name) == "" {
			add("S16", where, "the route has no name for its head")
		}
		if n := r.Renamed; n != nil {
			if strings.TrimSpace(n.Name) == "" || n.Name == r.Name {
				add("S16", where, "the route is renamed %q, which is not a new name", n.Name)
			}
			if row, ok := rows[n.Row]; !ok || row.Grade == "3" {
				add("S16", where, "the new name's row %q does not resolve or is grade 3", n.Row)
			}
		}
		for _, a := range r.Alpha {
			if a[1] < 0 || a[1] > 1 {
				add("S16", where, "opacity %.2f at %.0f is outside 0 to 1", a[1], a[0])
			}
		}
		if _, ok := sc.Sides[r.Side]; !ok {
			add("S16", where, "the route marches for side %q, which the scene does not have", r.Side)
		}
		if len(r.Towns) < 2 {
			add("S16", where, "the route has %d towns, under 2", len(r.Towns))
		}
		prev := ""
		for i, tw := range r.Towns {
			at := fmt.Sprintf("%s town %d", where, i)
			if strings.TrimSpace(tw.Name) == "" {
				add("S16", at, "the town has no name")
			}
			if i > 0 && tw.T <= r.Towns[i-1].T {
				add("S16", at, "reached at %d, not after %d", tw.T, r.Towns[i-1].T)
			}
			day := townDay(rows, r, tw, at, add)
			if day == "" {
				prev = ""
				continue
			}
			if prev != "" && day < prev {
				add("S16", at, "the leg runs back in time: row %q is dated %s, before %s", tw.Row, day, prev)
			}
			if clock := clockDay(rows, ch, tw.T); clock != "" && clock != day {
				add("S16", at, "the chip reads %s at %d, but row %q dates the town %s",
					clock, tw.T, tw.Row, day)
			}
			prev = day
		}
	}
}

// townDay checks a route town's row and returns the day it dates the town, or "" when the row
// gives none it can be held to.
func townDay(rows map[string]SourceRow, r MarchRoute, tw RouteTown, at string, add adder) string {
	if tw.Row == "" {
		add("S16", at, "%s has no row; a town is placed and dated by a source row", tw.Name)
		return ""
	}
	row, ok := rows[tw.Row]
	switch {
	case !ok:
		add("S16", at, "row %q does not resolve", tw.Row)
		return ""
	case row.Grade == "3":
		add("S16", at, "row %q is grade 3", tw.Row)
		return ""
	}
	if row.Side != "" && row.Side != r.Side {
		add("S16", at, "row %q is about side %q, not the route's %q", tw.Row, row.Side, r.Side)
	}
	if row.Lat == nil || row.Lon == nil {
		add("S16", at, "row %q gives no point for %s", tw.Row, tw.Name)
	} else if d := distanceM(tw.At, LatLon{*row.Lat, *row.Lon}); d > routeTownReachM {
		add("S16", at, "%s lies %.0f m from row %q's point, over %.0f m",
			tw.Name, d, tw.Row, routeTownReachM)
	}
	if row.When == nil || row.When.Day == "" {
		add("S16", at, "row %q gives no day", tw.Row)
		return ""
	}
	if _, err := time.Parse(time.DateOnly, row.When.Day); err != nil {
		add("S16", at, "row %q's day %q is not written as YYYY-MM-DD", tw.Row, row.When.Day)
		return ""
	}
	return row.When.Day
}

// clockDay returns the day of the row behind the chip's label at t, or "" when no label holds
// then or its row gives no day.
func clockDay(rows map[string]SourceRow, ch Chapter, t int) string {
	day := ""
	for _, c := range ch.Clock {
		if c.At > t {
			break
		}
		day = ""
		if r, ok := rows[c.Row]; ok && r.When != nil {
			day = r.When.Day
		}
	}
	return day
}

// checkFar applies S17 to a chapter's far place: it has its text and its date, shows for a
// window that runs forward, has a point on the globe, and lies outside the chapter's box. A
// place inside the box is on the map, and is drawn there as a mark.
func checkFar(frame LatLon, boxKm float64, ch Chapter, add adder) {
	f := ch.Far
	if f == nil {
		return
	}
	where := ch.ID + "/far place"
	if strings.TrimSpace(f.Text) == "" {
		add("S17", where, "the card has no text")
	}
	if strings.TrimSpace(f.Date) == "" {
		add("S17", where, "the card has no date")
	}
	if f.Until <= f.From {
		add("S17", where, "the card shows from %d until %d", f.From, f.Until)
	}
	if math.Abs(f.At[0]) > 90 || math.Abs(f.At[1]) > 180 {
		add("S17", where, "%.5f, %.5f is not a point on the globe", f.At[0], f.At[1])
		return
	}
	if km := distanceM(frame, f.At) / 1000; km <= boxKm {
		add("S17", where, "%.5f, %.5f is %.0f km from the frame, inside the chapter's %.0f km box, "+
			"so it belongs on the map", f.At[0], f.At[1], km, boxKm)
	}
}
