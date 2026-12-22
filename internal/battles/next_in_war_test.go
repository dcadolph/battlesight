package battles

import (
	"fmt"
	"testing"

	"github.com/google/go-cmp/cmp"
)

// civilWar returns a small Civil War catalog: Gettysburg, a skirmish of its own second day, the
// siege of Vicksburg that ended the day after it, Chickamauga, and later battles.
func civilWar() []Battle {
	acw := "American Civil War"
	return []Battle{
		{ID: "gettysburg-1863", War: acw, DateStart: "1863-07-01", DateEnd: "1863-07-03", Verified: true, HasReplay: true},
		{ID: "east-cemetery-hill", War: acw, DateStart: "1863-07-02", DateEnd: "1863-07-02", HasSchematic: true},
		{ID: "vicksburg-1863", War: acw, DateStart: "1863-05-18", DateEnd: "1863-07-04", Verified: true, HasReplay: true},
		{ID: "battle-of-chickamauga", War: acw, DateStart: "1863-09-18", DateEnd: "1863-09-20", Verified: true, HasSchematic: true},
		{ID: "cold-harbor", War: acw, DateStart: "1863-12-31", DateEnd: "1863-12-31", Verified: true, HasSchematic: true},
		{ID: "wilderness-1864", War: acw, DateStart: "1864-05-05", DateEnd: "1864-05-07", Verified: true, HasSchematic: true},
		{ID: "pea-ridge", War: acw, DateStart: "1863-08-01", DateEnd: "1863-08-01", Verified: true},
		{ID: "kozim-rynku", War: "January Uprising", DateStart: "1863-07-05", DateEnd: "1863-07-05", Verified: true, HasSchematic: true},
	}
}

// TestNextByDate checks the next battle by date in the same war.
func TestNextByDate(t *testing.T) {
	t.Parallel()
	all := civilWar()
	byID := map[string]Battle{}
	for _, b := range all {
		byID[b.ID] = b
	}
	tests := []struct {
		In       Battle
		Battles  []Battle
		PartOf   []string
		WantID   string
		WantNext bool
	}{{ // Test 0: Gettysburg goes to Chickamauga, past its own skirmish, the earlier siege, an unplayable battle, and another war.
		In: byID["gettysburg-1863"], Battles: all, WantID: "battle-of-chickamauga", WantNext: true,
	}, { // Test 1: Chickamauga goes past a year-only record to the Wilderness.
		In: byID["battle-of-chickamauga"], Battles: all, WantID: "wilderness-1864", WantNext: true,
	}, { // Test 2: The last battle of the war has none.
		In: byID["wilderness-1864"], Battles: all,
	}, { // Test 3: A year-only record chooses none.
		In: byID["cold-harbor"], Battles: all,
	}, { // Test 4: A battle with no war has none.
		In: Battle{ID: "x", DateStart: "1863-07-01", DateEnd: "1863-07-01"}, Battles: all,
	}, { // Test 5: An empty catalog has none.
		In: byID["gettysburg-1863"],
	}, { // Test 6: A battle that starts the same day and ends later comes next.
		In: byID["gettysburg-1863"], WantID: "longer", WantNext: true,
		Battles: append(civilWar(), Battle{ID: "longer", War: "American Civil War", DateStart: "1863-07-01",
			DateEnd: "1863-07-05", Verified: true, HasSchematic: true}),
	}, { // Test 7: A larger battle this one was part of is passed over.
		In: byID["gettysburg-1863"], WantID: "battle-of-chickamauga", WantNext: true, PartOf: []string{"longer"},
		Battles: append(civilWar(), Battle{ID: "longer", War: "American Civil War", DateStart: "1863-07-01",
			DateEnd: "1863-07-05", Verified: true, HasSchematic: true}),
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			got, ok := NextByDate(test.In, test.Battles, test.PartOf...)
			if diff := cmp.Diff(test.WantNext, ok); diff != "" {
				t.Errorf("found mismatch (-want +got):\n%s", diff)
			}
			if diff := cmp.Diff(test.WantID, got.ID); diff != "" {
				t.Errorf("id mismatch (-want +got):\n%s", diff)
			}
		})
	}
}
