package battles

import (
	"fmt"
	"testing"

	"github.com/google/go-cmp/cmp"
)

// TestFeaturedOn checks the daily turn through the hand list and the skip past battles
// with no replay loaded.
func TestFeaturedOn(t *testing.T) {
	t.Parallel()
	all := func(string) bool { return true }
	none := func(string) bool { return false }
	noFirst := func(id string) bool { return id != featuredIDs[0] }
	tests := []struct {
		Has    func(string) bool
		WantID string
		Day    int
	}{{ // Test 0: Day zero features the first listed battle.
		Day: 0, Has: all, WantID: featuredIDs[0],
	}, { // Test 1: The next day features the next battle.
		Day: 1, Has: all, WantID: featuredIDs[1],
	}, { // Test 2: The list wraps after its last battle.
		Day: len(featuredIDs), Has: all, WantID: featuredIDs[0],
	}, { // Test 3: A battle with no replay passes its day to the next one.
		Day: 0, Has: noFirst, WantID: featuredIDs[1],
	}, { // Test 4: The skip wraps from the last battle to the first.
		Day: len(featuredIDs) - 1, Has: func(id string) bool { return id == featuredIDs[0] }, WantID: featuredIDs[0],
	}, { // Test 5: Nothing loaded gives no featured battle.
		Day: 3, Has: none, WantID: "",
	}, { // Test 6: A negative day still lands in the list.
		Day: -1, Has: all, WantID: featuredIDs[len(featuredIDs)-1],
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			got := featuredOn(test.Day, test.Has)
			if diff := cmp.Diff(test.WantID, got); diff != "" {
				t.Errorf("mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

// TestFeaturedOnSevenDays checks seven days in a row feature seven listed battles.
func TestFeaturedOnSevenDays(t *testing.T) {
	t.Parallel()
	listed := map[string]bool{}
	for _, id := range featuredIDs {
		listed[id] = true
	}
	seen := map[string]bool{}
	for day := 20000; day < 20007; day++ {
		id := featuredOn(day, func(string) bool { return true })
		if !listed[id] {
			t.Errorf("day %d featured %q, not in the hand list", day, id)
		}
		seen[id] = true
	}
	if len(seen) != len(featuredIDs) {
		t.Errorf("seven days featured %d battles, want %d", len(seen), len(featuredIDs))
	}
}
