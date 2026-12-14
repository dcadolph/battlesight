package battles

import (
	"fmt"
	"slices"
	"strings"
)

// checkActs applies S15 to the markers that tell the viewer which day it is: every clock label
// has words and a row that resolves and is not a grade 3 gap, a chapter's labels rise in time
// inside the chapter, a scene that names acts names one for every chapter, each act's chapters
// sit together, a scene of more than one act gives its span, and each day card names an act the
// chapters reach, once, in the order they reach it.
func checkActs(rows map[string]SourceRow, sc Scene, add adder) {
	for _, ch := range sc.Chapters {
		last := -1
		for i, c := range ch.Clock {
			where := fmt.Sprintf("%s/clock %d", ch.ID, i)
			switch r, ok := rows[c.Row]; {
			case c.Row == "":
				add("S15", where, "clock label %q has no row", c.Text)
			case !ok:
				add("S15", where, "row %q does not resolve", c.Row)
			case r.Grade == "3":
				add("S15", where, "row %q is grade 3", c.Row)
			}
			if strings.TrimSpace(c.Text) == "" {
				add("S15", where, "clock label has no words")
			}
			if c.At < 0 || c.At > ch.EndMs {
				add("S15", where, "time %d is outside 0 to %d", c.At, ch.EndMs)
			}
			if c.At <= last {
				add("S15", where, "time %d does not follow %d", c.At, last)
			}
			last = c.At
		}
	}
	order := actOrder(sc, add)
	if len(order) > 1 && strings.TrimSpace(sc.Span) == "" {
		add("S15", "scene", "%d acts and no span", len(order))
	}
	k := 0
	for i, a := range sc.Acts {
		where := fmt.Sprintf("scene/act %d", i)
		if strings.TrimSpace(a.Card) == "" {
			add("S15", where, "act %q has no card", a.Name)
		}
		at := k
		for at < len(order) && order[at] != a.Name {
			at++
		}
		if at == len(order) {
			add("S15", where, "act %q is not one the chapters reach after the acts listed before it", a.Name)
			continue
		}
		k = at + 1
	}
}

// actOrder returns the scene's acts in the order the chapters reach them. It reports a chapter
// with no act in a scene that names acts, and an act whose chapters do not sit together.
func actOrder(sc Scene, add adder) []string {
	named := false
	for _, ch := range sc.Chapters {
		named = named || ch.Act != ""
	}
	if !named {
		return nil
	}
	var order []string
	for i, ch := range sc.Chapters {
		switch {
		case ch.Act == "":
			add("S15", ch.ID, "the scene names acts, and this chapter has none")
		case i > 0 && ch.Act == sc.Chapters[i-1].Act:
		case slices.Contains(order, ch.Act):
			add("S15", ch.ID, "act %q comes back after another act", ch.Act)
		default:
			order = append(order, ch.Act)
		}
	}
	return order
}
