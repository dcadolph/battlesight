package battles

import (
	"fmt"
	"testing"

	"github.com/google/go-cmp/cmp"
)

// TestDigitsInSpeech checks that years and dates in digits are found and that counts are not.
func TestDigitsInSpeech(t *testing.T) {
	t.Parallel()
	tests := []struct {
		In         string
		WantResult string
	}{{ // Test 0: A year at the end of a sentence.
		In: "June third, 1863.", WantResult: "1863",
	}, { // Test 1: A year before a comma.
		In: "Years later, in 1877, Heth wrote that he went for shoes.", WantResult: "1877",
	}, { // Test 2: A day in digits after its month.
		In: "On June 30, Heth sent Pettigrew's brigade.", WantResult: "June 30",
	}, { // Test 3: A day in digits before its month.
		In: "By the 6th of June they were ashore.", WantResult: "6th of June",
	}, { // Test 4: A decade.
		In: "Maps of the 1860s show it.", WantResult: "1860s",
	}, { // Test 5: A year that opens the text.
		In: "1944 came.", WantResult: "1944",
	}, { // Test 6: Words only.
		In: "June twenty-eighth, eighteen sixty-three.", WantResult: "",
	}, { // Test 7: Counts, a regiment, and a craft's number.
		In: "About 23,000 were Union, 1,188 were moved, 161 were lost from the 116th and LCI 91.", WantResult: "",
	}, { // Test 8: A count over a million.
		In: "In all 1,234,567 rounds.", WantResult: "",
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			if diff := cmp.Diff(test.WantResult, digitsInSpeech(test.In)); diff != "" {
				t.Errorf("mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

// TestCheckSpoken checks S22 on sentences and on a quoted document.
func TestCheckSpoken(t *testing.T) {
	t.Parallel()
	const caption = "June third, 1863. Lee set out."
	tests := []struct {
		Sentence Sentence
		Document *Document
		WantHits int
	}{{ // Test 0: A caption with a year and no spoken words.
		Sentence: Sentence{Text: caption}, WantHits: 1,
	}, { // Test 1: The year spelled out.
		Sentence: Sentence{Text: caption, Say: "June third, eighteen sixty-three. Lee set out."}, WantHits: 0,
	}, { // Test 2: Spoken words that still hold the year.
		Sentence: Sentence{Text: caption, Say: caption}, WantHits: 1,
	}, { // Test 3: Spoken words that lost part of the caption.
		Sentence: Sentence{Text: caption, Say: "June third, eighteen sixty-three. Lee set."}, WantHits: 1,
	}, { // Test 4: A document with a year.
		Sentence: Sentence{Text: "Lee set out."}, Document: &Document{Text: "Done in 1863."}, WantHits: 1,
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			hits := 0
			ch := Chapter{ID: "c1", Sentences: []Sentence{test.Sentence}, Document: test.Document}
			checkSpoken(ch, func(rule, _, _ string, _ ...any) {
				if rule != "S22" {
					t.Errorf("rule %s, want S22", rule)
				}
				hits++
			})
			if hits != test.WantHits {
				t.Errorf("hits: got %d, want %d", hits, test.WantHits)
			}
		})
	}
}
