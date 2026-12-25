package battles

import (
	"encoding/json"
	"fmt"
	"maps"
	"regexp"
	"slices"
	"strings"
)

// clockHour matches an hour of the clock as a viewer would read or hear it, such as "7 a.m.",
// "10:30", "0630", "the 2nd hour", "seven o'clock", or "noon".
var clockHour = regexp.MustCompile(`(?i)\b\d{1,2}\s*[ap]\.?m\b|\b([01]?\d|2[0-4]):[0-5]\d\b` +
	`|\b0\d[0-5]\d\b|\b\d{1,4}(st|nd|rd|th)?[ -]hours?\b|\bo['’]clock\b|\b(noon|midday|midnight)\b`)

// quietFields names the scene's string fields that no viewer reads or hears.
var quietFields = []string{"clip", "id", "link", "row", "url"}

// checkWordClock applies S15 to a scene whose clock tells the time of day in words. Once one of
// its labels gives a time from sunrise they all do, those times rise inside a chapter and never
// fall from one chapter to the next, a label holds no digit but those of its chapter's day, and
// no words of the scene name an hour of the clock.
func checkWordClock(sc Scene, add adder) {
	if !slices.ContainsFunc(sc.Chapters, func(ch Chapter) bool {
		return slices.ContainsFunc(ch.Clock, func(c ClockLabel) bool { return c.FromSunrise != nil })
	}) {
		return
	}
	var last *int
	for _, ch := range sc.Chapters {
		for i, c := range ch.Clock {
			where := fmt.Sprintf("%s/clock %d", ch.ID, i)
			if strings.ContainsAny(strings.Replace(c.Text, ch.Day, "", 1), "0123456789") {
				add("S15", where, "clock label %q has a digit that is not its day's", c.Text)
			}
			if c.FromSunrise == nil {
				add("S15", where, "clock label %q gives no time from sunrise, and others do", c.Text)
				continue
			}
			if last != nil && (*c.FromSunrise < *last || i > 0 && *c.FromSunrise == *last) {
				add("S15", where, "%d minutes from sunrise does not follow %d", *c.FromSunrise, *last)
			}
			last = c.FromSunrise
		}
	}
	for at, words := range wordsOf(sc) {
		if hour := clockHour.FindString(words); hour != "" {
			add("S15", at, "%q names an hour, and the scene's clock is in words", hour)
		}
	}
}

// wordsOf yields where each string of a scene sits, as the path to it, and the string, in a
// steady order. It leaves out the fields no viewer reads or hears.
func wordsOf(sc Scene) func(yield func(string, string) bool) {
	return func(yield func(string, string) bool) {
		raw, err := json.Marshal(sc)
		if err != nil {
			return
		}
		var all any
		if err := json.Unmarshal(raw, &all); err != nil {
			return
		}
		walkWords("scene", all, yield)
	}
}

// walkWords yields every string at or under v, which sits at path at. It returns false once
// yield does.
func walkWords(at string, v any, yield func(string, string) bool) bool {
	switch v := v.(type) {
	case string:
		return yield(at, v)
	case []any:
		for i, x := range v {
			if !walkWords(fmt.Sprintf("%s %d", at, i), x, yield) {
				return false
			}
		}
	case map[string]any:
		for _, k := range slices.Sorted(maps.Keys(v)) {
			if !slices.Contains(quietFields, k) && !walkWords(at+"/"+k, v[k], yield) {
				return false
			}
		}
	}
	return true
}
