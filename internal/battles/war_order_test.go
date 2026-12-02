package battles

import (
	"fmt"
	"math"
	"sort"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"
)

// angloZulu holds the Anglo-Zulu War's ten records as the database stores them.
var angloZulu = []Battle{ //nolint:gochecknoglobals // Not modified, simplifies testing.
	{ID: "battle-of-ulundi", Year: 1879, Date: "4 July 1879", DateStart: "1879-07-04",
		DateEnd: "1879-07-04", Lat: -28.311111111, Lng: 31.426388888, War: "Anglo-Zulu War"},
	{ID: "battle-of-intombe", Year: 1879, Date: "12 March 1879", DateStart: "1879-03-12",
		DateEnd: "1879-03-12", Lat: -27.2325, Lng: 30.61138889, War: "Anglo-Zulu War"},
	{ID: "battle-of-gingindlovu", Year: 1879, Date: "2 April 1879", DateStart: "1879-04-02",
		DateEnd: "1879-04-02", Lat: -29.02472222, Lng: 31.58555556, War: "Anglo-Zulu War"},
	{ID: "battle-of-rorkes-drift", Year: 1879, Date: "22 – 23 January 1879",
		DateStart: "1879-01-22", DateEnd: "1879-01-23", Lat: -28.358, Lng: 30.536583333,
		War: "Anglo-Zulu War"},
	{ID: "siege-of-eshowe", Year: 1879, Date: "22 January – 3 April 1879",
		DateStart: "1879-01-22", DateEnd: "1879-04-03", Lat: -28.907972222, Lng: 31.461388888,
		War: "Anglo-Zulu War"},
	{ID: "battle-of-inyezane", Year: 1879, Date: "22 January 1879", DateStart: "1879-01-22",
		DateEnd: "1879-01-22", Lat: -28.950555555, Lng: 31.543333333, War: "Anglo-Zulu War"},
	{ID: "battle-of-isandlwana", Year: 1879, Date: "22 January 1879", DateStart: "1879-01-22",
		DateEnd: "1879-01-22", Lat: -28.356388888, Lng: 30.6525, War: "Anglo-Zulu War"},
	{ID: "battle-of-hlobane", Year: 1879, Date: "28 March 1879", DateStart: "1879-03-28",
		DateEnd: "1879-03-28", Lat: -27.698889, Lng: 30.95, War: "Anglo-Zulu War"},
	{ID: "battle-of-kambula", Year: 1879, Date: "29 March 1879", DateStart: "1879-03-29",
		DateEnd: "1879-03-29", Lat: -27.69289, Lng: 30.6727, War: "Anglo-Zulu War"},
	{ID: "zungeni-mountain-skirmish", Year: 1879, Date: "5 June 1879", DateStart: "1879-06-05",
		DateEnd: "1879-06-05", Lat: -28.283333333, Lng: 30.95, War: "Anglo-Zulu War"},
}

// ukraine2022 holds the 2022 records of the Russian invasion of Ukraine as the database stores
// them.
var ukraine2022 = []Battle{ //nolint:gochecknoglobals // Not modified, simplifies testing.
	{ID: "bakhmut-2022-2023", Year: 2022, Date: "1 August 2022 – 20 May 2023",
		DateStart: "2022-08-01", DateEnd: "2023-05-20", Lat: 48.5957, Lng: 37.9988},
	{ID: "hostomel-airport-2022", Year: 2022, Date: "24 February – 1 April 2022",
		DateStart: "2022-02-24", DateEnd: "2022-04-01", Lat: 50.6033, Lng: 30.1939},
	{ID: "kherson-2022", Year: 2022, Date: "29 August – 11 November 2022",
		DateStart: "2022-08-29", DateEnd: "2022-11-11", Lat: 46.6354, Lng: 32.6169},
	{ID: "kyiv-2022", Year: 2022, Date: "25 February – 2 April 2022", DateStart: "2022-02-25",
		DateEnd: "2022-04-02", Lat: 50.4501, Lng: 30.5234},
	{ID: "mariupol-2022", Year: 2022, Date: "24 February – 20 May 2022",
		DateStart: "2022-02-24", DateEnd: "2022-05-20", Lat: 47.0951, Lng: 37.5413},
	{ID: "severodonetsk-2022", Year: 2022, Date: "6 April – 25 June 2022",
		DateStart: "2022-04-06", DateEnd: "2022-06-25", Lat: 48.948, Lng: 38.4922},
}

// TestOrderWar checks runs, the meanwhile mark, theaters, pins, and the date fallbacks.
func TestOrderWar(t *testing.T) {
	t.Parallel()
	tests := []struct {
		Battles    []Battle
		Pins       [][]string
		WantResult []OrderStep
	}{{ // Test 0: No battles.
		Battles: nil, WantResult: []OrderStep{},
	}, { // Test 1: Anglo-Zulu War, Rorke's Drift straight after Isandlwana.
		Battles: angloZulu,
		WantResult: []OrderStep{
			{ID: "battle-of-inyezane", Run: 0},
			{ID: "battle-of-isandlwana", Run: 0},
			{ID: "battle-of-rorkes-drift", Run: 0},
			{ID: "siege-of-eshowe", Run: 0},
			{ID: "battle-of-intombe", Run: 1},
			{ID: "battle-of-hlobane", Run: 1},
			{ID: "battle-of-kambula", Run: 1},
			{ID: "battle-of-gingindlovu", Run: 1},
			{ID: "zungeni-mountain-skirmish", Run: 2},
			{ID: "battle-of-ulundi", Run: 2},
		},
	}, { // Test 2: Ukraine 2022, Hostomel ahead of Bakhmut and Mariupol marked meanwhile.
		Battles: ukraine2022,
		WantResult: []OrderStep{
			{ID: "hostomel-airport-2022", Run: 0},
			{ID: "kyiv-2022", Run: 0},
			{ID: "mariupol-2022", Run: 1, Meanwhile: true},
			{ID: "severodonetsk-2022", Run: 2},
			{ID: "bakhmut-2022-2023", Run: 3},
			{ID: "kherson-2022", Run: 4},
		},
	}, { // Test 3: A change of war names the theater.
		Battles: []Battle{
			{ID: "a", DateStart: "1900-01-01", Lat: 10, Lng: 10, War: "North"},
			{ID: "b", DateStart: "1900-01-02", Lat: 10, Lng: 10.1, War: "South"},
		},
		WantResult: []OrderStep{{ID: "a", Run: 0}, {ID: "b", Run: 0, Theater: "South"}},
	}, { // Test 4: A battle at 0, 0 never joins a run, and opens its own as meanwhile.
		Battles: []Battle{
			{ID: "a", DateStart: "1900-01-01", Lat: 10, Lng: 10},
			{ID: "b", DateStart: "1900-01-01"},
			{ID: "c", DateStart: "1900-01-02", Lat: 10, Lng: 10},
		},
		WantResult: []OrderStep{
			{ID: "a", Run: 0}, {ID: "c", Run: 0}, {ID: "b", Run: 1, Meanwhile: true},
		},
	}, { // Test 5: Day-dated battles a year apart fall in separate runs.
		Battles: []Battle{
			{ID: "a", DateStart: "1800-06-01", Lat: 10, Lng: 10},
			{ID: "b", DateStart: "1800-06-02", Lat: 40, Lng: 40},
			{ID: "c", DateStart: "1801-05-30", Lat: 10, Lng: 10},
		},
		WantResult: []OrderStep{{ID: "a", Run: 0}, {ID: "b", Run: 1}, {ID: "c", Run: 2}},
	}, { // Test 6: A war dated mostly to the year widens the window to 366 days.
		Battles: []Battle{
			{ID: "a", Year: 1800, DateStart: "1800-12-31", Lat: 10, Lng: 10},
			{ID: "b", Year: 1801, DateStart: "1801-12-31", Lat: 40, Lng: 40},
			{ID: "c", Year: 1801, DateStart: "1801-12-31", Lat: 10, Lng: 10},
		},
		WantResult: []OrderStep{{ID: "a", Run: 0}, {ID: "c", Run: 0}, {ID: "b", Run: 1}},
	}, { // Test 7: A record with no ISO start counts as the last day of its year.
		Battles: []Battle{
			{ID: "a", Year: 1901, Lat: 10, Lng: 10},
			{ID: "b", Year: 1901, DateStart: "1901-03-01", Lat: 40, Lng: 40},
			{ID: "c", Year: 1900, DateStart: "1900-03-01", Lat: 50, Lng: 50},
		},
		WantResult: []OrderStep{{ID: "c", Run: 0}, {ID: "b", Run: 1}, {ID: "a", Run: 2}},
	}, { // Test 8: A pin moves its battles together, in pin order, to the earliest place.
		Battles: []Battle{
			{ID: "a", DateStart: "1900-01-01", Lat: 10, Lng: 10},
			{ID: "b", DateStart: "1900-03-01", Lat: 20, Lng: 20},
			{ID: "c", DateStart: "1900-05-01", Lat: 30, Lng: 30},
		},
		Pins:       [][]string{{"c", "a", "missing"}},
		WantResult: []OrderStep{{ID: "c", Run: 0}, {ID: "a", Run: 0}, {ID: "b", Run: 1}},
	}, { // Test 9: A pin naming one battle the war holds changes nothing.
		Battles: []Battle{
			{ID: "a", DateStart: "1900-01-01", Lat: 10, Lng: 10},
			{ID: "b", DateStart: "1900-03-01", Lat: 20, Lng: 20},
		},
		Pins:       [][]string{{"b", "missing"}},
		WantResult: []OrderStep{{ID: "a", Run: 0}, {ID: "b", Run: 1}},
	}, { // Test 10: A run never takes a battle that starts before its last one.
		Battles: []Battle{
			{ID: "a", DateStart: "1900-01-01", Lat: 10, Lng: 10},
			{ID: "c", DateStart: "1900-01-10", Lat: 10, Lng: 15},
			{ID: "b", DateStart: "1900-01-20", Lat: 10, Lng: 12.5},
		},
		WantResult: []OrderStep{
			{ID: "a", Run: 0}, {ID: "b", Run: 0}, {ID: "c", Run: 1, Meanwhile: true},
		},
	}, { // Test 11: An end before the start is read as the start.
		Battles: []Battle{
			{ID: "b", DateStart: "1900-01-01", DateEnd: "1899-01-01", Lat: 10, Lng: 10},
			{ID: "a", DateStart: "1900-01-01", DateEnd: "1900-01-05", Lat: 10, Lng: 10},
		},
		WantResult: []OrderStep{{ID: "b", Run: 0}, {ID: "a", Run: 0}},
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			got := OrderWar(test.Battles, test.Pins)
			if diff := cmp.Diff(test.WantResult, got, cmpopts.EquateEmpty()); diff != "" {
				t.Errorf("mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

// TestOrderWarRejectsDateText is the negative control: the old client order, year and then
// the date text, puts Bakhmut ahead of Hostomel, and the property TestOrderWar checks catches it.
func TestOrderWarRejectsDateText(t *testing.T) {
	t.Parallel()
	old := make([]Battle, len(ukraine2022))
	copy(old, ukraine2022)
	sort.SliceStable(old, func(i, j int) bool {
		if old[i].Year != old[j].Year {
			return old[i].Year < old[j].Year
		}
		return old[i].Date < old[j].Date
	})
	index := func(ids []string, id string) int {
		for i, v := range ids {
			if v == id {
				return i
			}
		}
		return -1
	}
	oldIDs := make([]string, len(old))
	for i, b := range old {
		oldIDs[i] = b.ID
	}
	if index(oldIDs, "hostomel-airport-2022") < index(oldIDs, "bakhmut-2022-2023") {
		t.Fatalf("old order put Hostomel first, so the control proves nothing: %v", oldIDs)
	}
	steps := OrderWar(ukraine2022, nil)
	newIDs := make([]string, len(steps))
	for i, s := range steps {
		newIDs[i] = s.ID
	}
	if index(newIDs, "hostomel-airport-2022") > index(newIDs, "bakhmut-2022-2023") {
		t.Errorf("Bakhmut plays before Hostomel: %v", newIDs)
	}
}

// TestDayNumber checks the signed ISO date parser.
func TestDayNumber(t *testing.T) {
	t.Parallel()
	tests := []struct {
		In         string
		WantResult int64
		WantOK     bool
	}{
		{In: "1970-01-01", WantResult: 0, WantOK: true},        // Test 0: The epoch.
		{In: "1970-01-31", WantResult: 30, WantOK: true},       // Test 1: Days count up.
		{In: "1969-12-31", WantResult: -1, WantOK: true},       // Test 2: Before the epoch.
		{In: "", WantOK: false},                                // Test 3: Empty.
		{In: "1879", WantOK: false},                            // Test 4: Year alone.
		{In: "1879-13-01", WantOK: false},                      // Test 5: Bad month.
		{In: "1879-01-xx", WantOK: false},                      // Test 6: Bad day.
		{In: "-0331-12-31", WantResult: -840058, WantOK: true}, // Test 7: A year BC.
	}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			got, ok := dayNumber(test.In)
			if ok != test.WantOK {
				t.Fatalf("ok = %v, want %v", ok, test.WantOK)
			}
			if ok && got != test.WantResult {
				t.Errorf("day = %d, want %d", got, test.WantResult)
			}
		})
	}
}

// TestDistanceKm checks the great-circle distance and the unknown place at 0, 0.
func TestDistanceKm(t *testing.T) {
	t.Parallel()
	isandlwana := Battle{Lat: -28.356388888, Lng: 30.6525}
	rorkes := Battle{Lat: -28.358, Lng: 30.536583333}
	if got := distanceKm(isandlwana, rorkes); math.Abs(got-11.3) > 0.5 {
		t.Errorf("Isandlwana to Rorke's Drift = %.1f km, want about 11.3", got)
	}
	if got := distanceKm(isandlwana, Battle{}); !math.IsInf(got, 1) {
		t.Errorf("distance to 0, 0 = %v, want infinity", got)
	}
}
