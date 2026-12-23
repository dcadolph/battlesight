package battles

import (
	"fmt"
	"regexp"
	"strings"
)

// sceneMonth matches a month's name.
const sceneMonth = `(?:January|February|March|April|May|June|July|August|September|October|November|December)`

// spokenDigits finds a year or a date still written in digits: a bare four-digit year, or a day
// number beside a month. A voice reads both as quantities. A count with a comma is not a year.
var spokenDigits = regexp.MustCompile(`\b` + sceneMonth + ` \d{1,2}(?:st|nd|rd|th)?\b|\b\d{1,2}(?:st|nd|rd|th)? (?:of )?` +
	sceneMonth + `\b|(?:^|[^\d,.])[12]\d{3}(?:s\b|$|[^\d,]|,(?:\D|$))`)

// Spoken returns the words the sentence's clip speaks: Say when it is set, the caption's text
// otherwise.
func (s Sentence) Spoken() string {
	if s.Say != "" {
		return s.Say
	}
	return s.Text
}

// digitsInSpeech returns the first year or date in text that is still in digits, or "".
func digitsInSpeech(text string) string {
	return strings.Trim(spokenDigits.FindString(text), " ,.;:()\"'“”")
}

// saysCaption reports whether say holds every word of the caption that has no digit, in order,
// so the voice and the caption cannot drift apart when one is edited.
func saysCaption(say, caption string) bool {
	said := strings.Fields(say)
	for _, w := range strings.Fields(caption) {
		if strings.ContainsAny(w, "0123456789") {
			continue
		}
		for len(said) > 0 && said[0] != w {
			said = said[1:]
		}
		if len(said) == 0 {
			return false
		}
		said = said[1:]
	}
	return true
}

// checkSpoken applies S22: no text bound for the voice holds a year or a date in digits, and the
// words a sentence speaks follow its caption.
func checkSpoken(ch Chapter, add adder) {
	for i, s := range ch.Sentences {
		where := fmt.Sprintf("%s/sentence %d", ch.ID, i)
		if d := digitsInSpeech(s.Spoken()); d != "" {
			add("S22", where, "the voice is sent %q in digits", d)
		}
		if s.Say != "" && !saysCaption(s.Say, s.Text) {
			add("S22", where, "the spoken words do not follow the caption")
		}
	}
	if ch.Document == nil {
		return
	}
	if d := digitsInSpeech(ch.Document.Text); d != "" {
		add("S22", ch.ID+"/document", "the voice is sent %q in digits", d)
	}
}
