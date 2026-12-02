package battles

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/dcadolph/battlesight/internal/db"
)

// TestReasonLine checks the when and where of the next battle line.
func TestReasonLine(t *testing.T) {
	t.Parallel()
	at := func(start string, lat, lng float64) Battle {
		return Battle{Year: 1900, DateStart: start, Lat: lat, Lng: lng}
	}
	tests := []struct {
		From       Battle
		To         Battle
		WantResult string
	}{{ // Test 0: The same day, a short way off, rounded to the kilometer.
		From: angloZulu[6], To: angloZulu[3], WantResult: "The same day, 11 km away.",
	}, { // Test 1: The next day.
		From: at("1900-01-01", 10, 10), To: at("1900-01-02", 10, 10.5),
		WantResult: "The next day, 55 km away.",
	}, { // Test 2: Days, spelled out.
		From: at("1900-01-01", 10, 10), To: at("1900-01-06", 10, 10),
		WantResult: "Five days later, at the same place.",
	}, { // Test 3: Weeks, with the distance rounded to tens.
		From: at("1900-01-01", 10, 10), To: at("1900-01-22", 10, 12),
		WantResult: "Three weeks later, 220 km away.",
	}, { // Test 4: Months, with the distance rounded to hundreds.
		From: at("1900-01-01", 10, 10), To: at("1900-07-01", 10, 25),
		WantResult: "Six months later, 1,600 km away.",
	}, { // Test 5: Years, with an unknown place.
		From: at("1900-01-01", 10, 10), To: at("1903-01-01", 0, 0),
		WantResult: "Three years later.",
	}, { // Test 6: A year-only record is compared by year.
		From: Battle{Year: 1800, DateStart: "1800-12-31"}, To: Battle{Year: 1800, DateStart: "1800-05-01"},
		WantResult: "The same year.",
	}, { // Test 7: A record with no date at all is compared by year.
		From: Battle{Year: 1800, DateStart: "1800-05-01"}, To: Battle{Year: 1801},
		WantResult: "The next year.",
	}, { // Test 8: Past twelve the count is written in figures.
		From: Battle{Year: 1800}, To: Battle{Year: 1830}, WantResult: "30 years later.",
	}, { // Test 9: A start before the battle ahead reads meanwhile.
		From: at("1900-02-01", 10, 10), To: at("1900-01-20", 10, 10),
		WantResult: "Meanwhile, at the same place.",
	}, { // Test 10: Under a kilometer but not the same spot reads as one kilometer.
		From: at("1900-01-01", 10, 10), To: at("1900-01-01", 10, 10.006),
		WantResult: "The same day, 1 km away.",
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			if diff := cmp.Diff(test.WantResult, reasonLine(test.From, test.To)); diff != "" {
				t.Errorf("mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

// openOrderStore seeds a database with the Anglo-Zulu War, each battle with two sides, and
// one battle with no war.
func openOrderStore(t *testing.T) *Store {
	t.Helper()
	conn, err := db.Open(filepath.Join(t.TempDir(), "order.db"))
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	t.Cleanup(func() { conn.Close() })
	ctx := context.Background()
	rows := append([]Battle{}, angloZulu...)
	rows = append(rows, Battle{ID: "lone", Year: 1879, DateStart: "1879-02-01",
		DateEnd: "1879-02-01", Lat: 1, Lng: 1})
	for _, b := range rows {
		_, err := conn.ExecContext(ctx, `INSERT INTO battles (id, name, year, date, lat, lng, era,
			war, battle_type, victor, summary, significance, verified, date_start, date_end)
			VALUES (?, ?, ?, ?, ?, ?, 'modern', ?, 'land', '', '', '', 1, ?, ?)`,
			b.ID, b.ID, b.Year, b.Date, b.Lat, b.Lng, b.War, b.DateStart, b.DateEnd)
		if err != nil {
			t.Fatalf("insert %s: %v", b.ID, err)
		}
		for i, side := range []string{"British Empire", "Zulu Kingdom"} {
			_, err := conn.ExecContext(ctx, `INSERT INTO battle_sides (battle_id, side_index, name,
				commander, strength, casualties) VALUES (?, ?, ?, '', '', '')`, b.ID, i, side)
			if err != nil {
				t.Fatalf("insert side %s: %v", b.ID, err)
			}
		}
	}
	return NewStore(conn)
}

// TestWarOrderRoute checks the order route, its refusals, and each battle's next pointer.
func TestWarOrderRoute(t *testing.T) {
	t.Parallel()
	mux := http.NewServeMux()
	NewHandler(openOrderStore(t), NewReplays(), NewWars()).RegisterRoutes(mux)
	get := func(target string) *httptest.ResponseRecorder {
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, target, nil))
		return rec
	}

	// Test 0: The war comes back in run order.
	rec := get("/api/wars/order?name=Anglo-Zulu+War&scope=tree")
	if rec.Code != http.StatusOK {
		t.Fatalf("order status: want 200, got %d", rec.Code)
	}
	var order WarOrderResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &order); err != nil {
		t.Fatalf("decode order: %v", err)
	}
	want := []string{"battle-of-inyezane", "battle-of-isandlwana", "battle-of-rorkes-drift",
		"siege-of-eshowe", "battle-of-intombe", "battle-of-hlobane", "battle-of-kambula",
		"battle-of-gingindlovu", "zungeni-mountain-skirmish", "battle-of-ulundi"}
	got := make([]string, len(order.Steps))
	for i, s := range order.Steps {
		got[i] = s.ID
	}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("order mismatch (-want +got):\n%s", diff)
	}

	// Test 1: A missing name and an unknown scope are refused.
	for _, target := range []string{"/api/wars/order", "/api/wars/order?name=X&scope=all"} {
		if rec := get(target); rec.Code != http.StatusBadRequest {
			t.Errorf("%s: want 400, got %d", target, rec.Code)
		}
	}

	// Test 2: Isandlwana points to Rorke's Drift, Ulundi and a battle with no war to nothing.
	tests := []struct {
		ID         string
		WantResult *NextBattle
	}{
		{ID: "battle-of-isandlwana", WantResult: &NextBattle{ID: "battle-of-rorkes-drift",
			Name: "battle-of-rorkes-drift", Year: 1879, Date: "22 – 23 January 1879",
			HasSchematic: true, Reason: "The same day, 11 km away."}},
		{ID: "battle-of-ulundi"},
		{ID: "lone"},
	}
	for _, test := range tests {
		rec := get("/api/battles/" + test.ID)
		if rec.Code != http.StatusOK {
			t.Fatalf("%s status: want 200, got %d", test.ID, rec.Code)
		}
		var b Battle
		if err := json.Unmarshal(rec.Body.Bytes(), &b); err != nil {
			t.Fatalf("decode %s: %v", test.ID, err)
		}
		if diff := cmp.Diff(test.WantResult, b.Next); diff != "" {
			t.Errorf("%s next mismatch (-want +got):\n%s", test.ID, diff)
		}
	}
}

// TestWarsTree checks the war tree walk with aliases, alias parents, and a parent loop.
func TestWarsTree(t *testing.T) {
	t.Parallel()
	w := NewWars()
	w.byName = map[string]WarNarrative{
		"Root":  {},
		"Child": {Parent: "Root alias"},
		"Grand": {Parent: "Child"},
		"Other": {},
		"A":     {Parent: "B"},
		"B":     {Parent: "A"},
	}
	w.aliasOf = map[string]string{"Root alias": "Root", "Kid": "Child"}
	if diff := cmp.Diff([]string{"Child", "Grand", "Kid", "Root", "Root alias"}, w.Tree("Root")); diff != "" {
		t.Errorf("tree mismatch (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff([]string{"Unknown"}, w.Tree("Unknown")); diff != "" {
		t.Errorf("unknown tree mismatch (-want +got):\n%s", diff)
	}
	for _, c := range []struct{ In, Want string }{
		{In: "Grand", Want: "Root"}, {In: "Kid", Want: "Root"}, {In: "Other", Want: "Other"},
		{In: "A", Want: "B"}, {In: "Unknown", Want: "Unknown"},
	} {
		if got := w.Root(c.In); got != c.Want {
			t.Errorf("Root(%q) = %q, want %q", c.In, got, c.Want)
		}
	}
}
