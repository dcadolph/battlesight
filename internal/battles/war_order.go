package battles

import (
	"math"
	"sort"
	"strconv"
	"strings"
	"time"
)

// Order rule settings. A run keeps battles within runDistanceKm of its last battle that start no
// more than runWindowDays after its first. A war where over half the rows are dated to the year
// only widens the window to yearOnlyWindowDays.
const (
	runDistanceKm      = 300
	runWindowDays      = 30
	yearOnlyWindowDays = 366
)

// OrderStep is one battle's place in a war's playing order.
type OrderStep struct {
	// ID is the battle id.
	ID string `json:"id"`
	// Run numbers the run the battle belongs to, from zero.
	Run int `json:"run"`
	// Meanwhile is true when the battle opens a run and starts before the battle ahead of it.
	Meanwhile bool `json:"meanwhile,omitempty"`
	// Theater names the battle's war when it differs from the war of the battle ahead of it.
	Theater string `json:"theater,omitempty"`
}

// orderItem is a battle prepared for ordering.
type orderItem struct {
	// b is the battle.
	b Battle
	// start is the start as a day number.
	start int64
	// end is the end as a day number, never before start.
	end int64
	// yearOnly is true when the record holds only a year.
	yearOnly bool
}

// OrderWar returns battles in playing order. Battles are sorted by start, end, and id, then
// gathered into runs: a run opens with the earliest battle left and keeps taking the earliest
// battle left that lies near its last battle, starts no earlier than it, and starts soon after
// the run's first. Runs are laid end
// to end, so time steps back only where a run opens. Each pin lists ids that must play in that
// sequence; the pinned battles move together to where the earliest of them stood.
func OrderWar(battles []Battle, pins [][]string) []OrderStep {
	if len(battles) == 0 {
		return []OrderStep{}
	}
	items := make([]orderItem, len(battles))
	yearOnly := 0
	for i, b := range battles {
		items[i] = newOrderItem(b)
		if items[i].yearOnly {
			yearOnly++
		}
	}
	sort.SliceStable(items, func(i, j int) bool {
		a, b := items[i], items[j]
		if a.start != b.start {
			return a.start < b.start
		}
		if a.end != b.end {
			return a.end < b.end
		}
		return a.b.ID < b.b.ID
	})
	window := int64(runWindowDays)
	if yearOnly*2 > len(items) {
		window = yearOnlyWindowDays
	}

	left := items
	var ordered []orderItem
	var runs []int
	for run := 0; len(left) > 0; run++ {
		first := left[0]
		last := first
		ordered = append(ordered, first)
		runs = append(runs, run)
		left = left[1:]
		for {
			pick := -1
			for i, c := range left {
				if c.start-first.start > window {
					break
				}
				if c.start >= last.start && distanceKm(last.b, c.b) <= runDistanceKm {
					pick = i
					break
				}
			}
			if pick < 0 {
				break
			}
			last = left[pick]
			ordered = append(ordered, last)
			runs = append(runs, run)
			left = append(left[:pick:pick], left[pick+1:]...)
		}
	}

	ordered, runs = applyPins(ordered, runs, pins)

	steps := make([]OrderStep, len(ordered))
	for i, it := range ordered {
		steps[i] = OrderStep{ID: it.b.ID, Run: runs[i]}
		if i == 0 {
			continue
		}
		prev := ordered[i-1]
		if runs[i] != runs[i-1] && it.start < prev.start {
			steps[i].Meanwhile = true
		}
		if it.b.War != prev.b.War {
			steps[i].Theater = it.b.War
		}
	}
	return steps
}

// applyPins moves each pin's battles together, in pin order, to where the earliest of them
// stood. Pinned battles take the run of that place. Ids a pin names but the order lacks are
// skipped.
func applyPins(ordered []orderItem, runs []int, pins [][]string) ([]orderItem, []int) {
	for _, pin := range pins {
		pos := make(map[string]int, len(ordered))
		for i, it := range ordered {
			pos[it.b.ID] = i
		}
		at := -1
		var picked []orderItem
		taken := map[string]bool{}
		for _, id := range pin {
			i, ok := pos[id]
			if !ok || taken[id] {
				continue
			}
			taken[id] = true
			picked = append(picked, ordered[i])
			if at < 0 || i < at {
				at = i
			}
		}
		if len(picked) < 2 {
			continue
		}
		run := runs[at]
		var outItems []orderItem
		var outRuns []int
		for i, it := range ordered {
			if i == at {
				for _, p := range picked {
					outItems = append(outItems, p)
					outRuns = append(outRuns, run)
				}
			}
			if taken[it.b.ID] {
				continue
			}
			outItems = append(outItems, it)
			outRuns = append(outRuns, runs[i])
		}
		ordered, runs = outItems, outRuns
	}
	return ordered, runs
}

// newOrderItem reads a battle's dates. A battle with no ISO start counts as the last day of its
// year, as the store writes year-only records.
func newOrderItem(b Battle) orderItem {
	start, ok := dayNumber(b.DateStart)
	yearOnly := !ok || strings.HasSuffix(b.DateStart, "-12-31")
	if !ok {
		start = civilDay(b.Year, time.December, 31)
	}
	end, ok := dayNumber(b.DateEnd)
	if !ok || end < start {
		end = start
	}
	return orderItem{b: b, start: start, end: end, yearOnly: yearOnly}
}

// dayNumber parses a signed ISO date such as 1879-01-22 or -0331-12-31 into a day number.
func dayNumber(s string) (int64, bool) {
	neg := strings.HasPrefix(s, "-")
	parts := strings.Split(strings.TrimPrefix(s, "-"), "-")
	if len(parts) != 3 {
		return 0, false
	}
	y, errY := strconv.Atoi(parts[0])
	m, errM := strconv.Atoi(parts[1])
	d, errD := strconv.Atoi(parts[2])
	if errY != nil || errM != nil || errD != nil || m < 1 || m > 12 || d < 1 || d > 31 {
		return 0, false
	}
	if neg {
		y = -y
	}
	return civilDay(y, time.Month(m), d), true
}

// civilDay returns the day number of a calendar date, counted from the Unix epoch.
func civilDay(y int, m time.Month, d int) int64 {
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC).Unix() / 86400
}

// distanceKm returns the great-circle distance between two battles. A battle at 0, 0 has no
// known place, so its distance to anything is infinite.
func distanceKm(a, b Battle) float64 {
	if (a.Lat == 0 && a.Lng == 0) || (b.Lat == 0 && b.Lng == 0) {
		return math.Inf(1)
	}
	return HaversineKM(a.Lat, a.Lng, b.Lat, b.Lng)
}

// HaversineKM returns the great-circle distance in kilometers between two points.
func HaversineKM(lat1, lng1, lat2, lng2 float64) float64 {
	const r = 6371.0
	p1, p2 := lat1*math.Pi/180, lat2*math.Pi/180
	dp, dl := p2-p1, (lng2-lng1)*math.Pi/180
	h := math.Sin(dp/2)*math.Sin(dp/2) + math.Cos(p1)*math.Cos(p2)*math.Sin(dl/2)*math.Sin(dl/2)
	return 2 * r * math.Asin(math.Min(1, math.Sqrt(h)))
}
