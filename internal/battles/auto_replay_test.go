package battles

import (
	"fmt"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"
)

// TestGenerateReplay confirms the schematic generator only fires when two
// sides carry names, and that it threads through key metadata.
func TestGenerateReplay(t *testing.T) {
	t.Parallel()
	tests := []struct {
		Name      string
		In        Battle
		WantOK    bool
		WantTitle string
		Want3     bool // expect three phases when ok
	}{
		{
			Name:   "no sides means no replay",
			In:     Battle{ID: "x", Name: "Battle of X"},
			WantOK: false,
		},
		{
			Name: "two sides with a victor",
			In: Battle{
				ID:         "x",
				Name:       "Battle of X",
				Year:       1066,
				BattleType: "land",
				Victor:     "Normandy",
				Sides: []Side{
					{Name: "Normandy", Commander: "William"},
					{Name: "England", Commander: "Harold"},
				},
			},
			WantOK:    true,
			WantTitle: "Battle of X · 1066",
			Want3:     true,
		},
		{
			Name: "single side produces no replay",
			In: Battle{
				ID:   "x",
				Name: "Skirmish",
				Year: 1900,
				Sides: []Side{
					{Name: "Force A"},
				},
			},
			WantOK: false,
		},
		{
			Name: "naval battle gets ship unit type and coast terrain",
			In: Battle{
				ID:         "x",
				Name:       "Sea fight",
				Year:       1805,
				BattleType: "naval",
				Sides:      []Side{{Name: "A"}, {Name: "B"}},
			},
			WantOK: true,
			Want3:  true,
		},
	}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d %s", testNum, test.Name), func(t *testing.T) {
			t.Parallel()
			got, ok := GenerateReplay(test.In, FlagNames{})
			if ok != test.WantOK {
				t.Fatalf("ok = %v, want %v", ok, test.WantOK)
			}
			if !ok {
				return
			}
			if !got.Schematic {
				t.Errorf("expected Schematic = true")
			}
			if test.WantTitle != "" && got.Title != test.WantTitle {
				t.Errorf("title = %q, want %q", got.Title, test.WantTitle)
			}
			if test.Want3 && len(got.Phases) != 3 {
				t.Errorf("phase count = %d, want 3", len(got.Phases))
			}
			// Naval-specific assertions.
			if test.In.BattleType == "naval" {
				if len(got.Phases[0].Terrain) == 0 || got.Phases[0].Terrain[0].Kind != "coast" {
					t.Errorf("expected coast terrain in naval deployment, got %+v", got.Phases[0].Terrain)
				}
				if got.Phases[0].Units[0].UnitType != "ships" {
					t.Errorf("naval units should be ships, got %q", got.Phases[0].Units[0].UnitType)
				}
			}
			// Outcome narration should name the victor when one is set.
			if test.In.Victor != "" {
				last := got.Phases[len(got.Phases)-1]
				if !strings.Contains(last.Narration, test.In.Victor) {
					t.Errorf("outcome narration missing victor %q: %s", test.In.Victor, last.Narration)
				}
			}
		})
	}
}

func TestGeneratedNarration(t *testing.T) {
	t.Parallel()
	long := "Polish–Lithuanian Commonwealth"
	tests := []struct {
		In            Battle
		WantNarration []string
		WantLabel     string
	}{{ // Test 0: Spoken lines name a long side in full and the unit label keeps its cut.
		In: Battle{ID: "a", Name: "A", Victor: long, Sides: []Side{
			{Name: long, Strength: "20,000", Casualties: "1,000,000"},
			{Name: "Swedish Empire", Strength: "11,000"},
		}},
		WantNarration: []string{
			"Polish–Lithuanian Commonwealth faces Swedish Empire. Polish–Lithuanian Commonwealth fields about " +
				"20,000 men. Swedish Empire fields about 11,000 men.",
			"Both sides close to engagement range. Lines meet near the center of the field.",
			"Polish–Lithuanian Commonwealth holds the field. Polish–Lithuanian Commonwealth lost about 1 " +
				"million men.",
		},
		WantLabel: "Polish–Lithuanian Commonw…",
	}, { // Test 1: Unknown sides and commanders are not named, and a list takes the plural verb.
		In: Battle{ID: "b", Name: "B", Victor: "Unknown", Sides: []Side{
			{Name: "Unknown", Commander: "Unknown"},
			{Name: "Kingdom of France", Commander: "Kingdom of France Ney, Kingdom of France Murat"},
		}},
		WantNarration: []string{
			"Kingdom of France holds the field against an approaching enemy. Ney and Murat command the defense.",
			"Ney and Murat hold the line. The opposing force closes to engagement range.",
			"The action concludes.",
		},
		WantLabel: "Unknown",
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			got, ok := GenerateReplay(test.In, NewFlagNames([]string{"Kingdom of France"}))
			if !ok {
				t.Fatalf("no replay")
			}
			narration := make([]string, len(got.Phases))
			for i, p := range got.Phases {
				narration[i] = p.Narration
			}
			if diff := cmp.Diff(test.WantNarration, narration); diff != "" {
				t.Errorf("narration mismatch (-want +got):\n%s", diff)
			}
			if diff := cmp.Diff(test.WantLabel, got.Phases[0].Units[0].Label); diff != "" {
				t.Errorf("label mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

// TestMarkTierScene checks that a battle is flagged with a scene exactly when the registry
// holds one, so the app opens the stage for it and the old replay for the rest.
func TestMarkTierScene(t *testing.T) {
	t.Parallel()
	tests := []struct {
		In         Battle
		WantResult bool
	}{{ // Test 0: A battle with a scene.
		In: Battle{ID: "gettysburg-1863", Name: "Gettysburg"}, WantResult: true,
	}, { // Test 1: A battle with a hand-built replay and no scene.
		In: Battle{ID: "e", Name: "E"}, WantResult: false,
	}, { // Test 2: A battle with neither.
		In: Battle{ID: "z", Name: "Z"}, WantResult: false,
	}}
	replays := NewReplays()
	replays.byID["e"] = Replay{BattleID: "e"}
	scenes := NewScenes()
	scenes.byID["gettysburg-1863"] = Scene{BattleID: "gettysburg-1863"}
	h := &Handler{replays: replays, wars: NewWars(), scenes: scenes}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			one := []Battle{test.In}
			h.markTier(one)
			if diff := cmp.Diff(test.WantResult, one[0].HasScene); diff != "" {
				t.Errorf("HasScene mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

// TestMarkTierSceneOnly checks that a battle with a scene and no phased replay still has a
// replay, so the app offers the stage instead of the schematic.
func TestMarkTierSceneOnly(t *testing.T) {
	t.Parallel()
	tests := []struct {
		In            Battle
		WantReplay    bool
		WantSchematic bool
		WantTier      string
	}{{ // Test 0: A scene and no phased replay.
		In:         Battle{ID: "omaha-1944", Name: "Omaha Beach", Sides: []Side{{Name: "United States"}, {Name: "Germany"}}},
		WantReplay: true, WantSchematic: false, WantTier: "reconstructed",
	}, { // Test 1: Neither, with two named sides.
		In:         Battle{ID: "z", Name: "Z", Sides: []Side{{Name: "Rome"}, {Name: "Carthage"}}},
		WantReplay: false, WantSchematic: true, WantTier: "documented",
	}}
	scenes := NewScenes()
	scenes.byID["omaha-1944"] = Scene{BattleID: "omaha-1944"}
	h := &Handler{replays: NewReplays(), wars: NewWars(), scenes: scenes}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			one := []Battle{test.In}
			h.markTier(one)
			got := []any{one[0].HasReplay, one[0].HasSchematic, one[0].Tier}
			want := []any{test.WantReplay, test.WantSchematic, test.WantTier}
			if diff := cmp.Diff(want, got); diff != "" {
				t.Errorf("mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

// TestMarkTierSchematic checks that a battle is flagged schematic only when
// GenerateReplay builds one, so no playable flag opens to a refusal.
func TestMarkTierSchematic(t *testing.T) {
	t.Parallel()
	tests := []struct {
		In         Battle
		WantResult bool
	}{{ // Test 0: No sides.
		In: Battle{ID: "a", Name: "A"}, WantResult: false,
	}, { // Test 1: One side, as Rorke's Drift holds in the database.
		In: Battle{ID: "b", Name: "B", Sides: []Side{{Name: "Zulu Kingdom"}}}, WantResult: false,
	}, { // Test 2: Two sides, the second unnamed.
		In: Battle{ID: "c", Name: "C", Sides: []Side{{Name: "Rome"}, {Name: "  "}}}, WantResult: false,
	}, { // Test 3: Two named sides.
		In: Battle{ID: "d", Name: "D", Sides: []Side{{Name: "Rome"}, {Name: "Carthage"}}}, WantResult: true,
	}, { // Test 4: A hand-built replay is never schematic.
		In: Battle{ID: "e", Name: "E", Sides: []Side{{Name: "Rome"}, {Name: "Carthage"}}}, WantResult: false,
	}}
	replays := NewReplays()
	replays.byID["e"] = Replay{BattleID: "e"}
	h := &Handler{replays: replays, wars: NewWars(), scenes: NewScenes()}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			one := []Battle{test.In}
			h.markTier(one)
			if one[0].HasSchematic != test.WantResult {
				t.Errorf("HasSchematic = %v, want %v", one[0].HasSchematic, test.WantResult)
			}
			if one[0].HasReplay {
				return
			}
			_, ok := GenerateReplay(test.In, FlagNames{})
			if ok != one[0].HasSchematic {
				t.Errorf("GenerateReplay ok = %v, but HasSchematic = %v", ok, one[0].HasSchematic)
			}
		})
	}
}
