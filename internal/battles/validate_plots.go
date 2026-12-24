package battles

import (
	"math"
	"strings"
)

// plotKind is the fixture kind of a burial plot.
const plotKind = "plot"

// trackKind is the fixture kind of a dirt track cut into the ground.
const trackKind = "track"

// checkPlots applies S20 to the chapter's burial plots. A plot is a single place with a label, a
// wedge of ground on its cemetery's plan, and a count of graves. Its laid window runs forward. Each fill runs forward, starts once the plot is
// laid and the fill before it is done, and reaches a share above the last, no more than 1. Only a
// plot takes a wedge, graves, or fills, and only a plot or a track a laid window.
func checkPlots(ch Chapter, add adder) {
	for _, f := range ch.Fixtures {
		where := ch.ID + "/" + f.ID
		if f.Kind != plotKind {
			if f.Wedge != nil || f.Graves != 0 || f.Laid != nil && f.Kind != trackKind || len(f.Fills) > 0 {
				add("S20", where, "only a plot takes a wedge, graves, or fills, and only a plot or a track laid")
			}
			continue
		}
		if f.At == nil || len(f.Line) > 0 {
			add("S20", where, "a plot is a single place and no line")
		}
		if strings.TrimSpace(f.Label) == "" {
			add("S20", where, "a plot has no label")
		}
		checkWedge(where, f.Wedge, add)
		if f.Graves <= 0 {
			add("S20", where, "a plot holds %d graves", f.Graves)
		}
		after := 0
		if f.Laid != nil {
			if f.Laid[1] <= f.Laid[0] {
				add("S20", where, "laid from %d to %d does not run forward", f.Laid[0], f.Laid[1])
			}
			after = f.Laid[1]
		}
		share := 0.0
		for _, fl := range f.Fills {
			if fl.To <= fl.From {
				add("S20", where, "fill from %d to %d does not run forward", fl.From, fl.To)
			}
			if fl.From < after {
				add("S20", where, "fill at %d starts before %d, when the plot is laid or the last fill is done",
					fl.From, after)
			}
			if fl.Share <= share || fl.Share > 1 {
				add("S20", where, "fill at %d reaches %.3f, not above %.3f and at most 1", fl.From, fl.Share, share)
			}
			after, share = fl.To, fl.Share
		}
	}
}

// checkTracks applies S12 to a track cut into the ground: it is a line of two or more points with no
// place, label, or side, a ruling says where its line comes from, and its laid window runs forward.
func checkTracks(ch Chapter, add adder) {
	for _, f := range ch.Fixtures {
		if f.Kind != trackKind {
			continue
		}
		where := ch.ID + "/" + f.ID
		if len(f.Line) < 2 {
			add("S12", where, "a track has %d points, not a line", len(f.Line))
		}
		if f.At != nil || f.Label != "" || f.Side != "" {
			add("S12", where, "a track takes no place, label, or side")
		}
		if strings.TrimSpace(f.Ruling) == "" {
			add("S12", where, "no ruling says where the track's line comes from")
		}
		if f.Laid != nil && f.Laid[1] <= f.Laid[0] {
			add("S12", where, "laid from %d to %d does not run forward", f.Laid[0], f.Laid[1])
		}
	}
}

// checkWedge applies S20 to a plot's ground: its rings run outward, its two sides stand apart the
// same way round at both edges and under half a turn, and it holds at least one row.
func checkWedge(where string, w *PlotWedge, add adder) {
	if w == nil {
		add("S20", where, "a plot has no wedge")
		return
	}
	if w.R[0] <= 0 || w.R[1] <= w.R[0] {
		add("S20", where, "the wedge runs from %.1f to %.1f m, not outward", w.R[0], w.R[1])
	}
	inner, outer := w.To[0]-w.From[0], w.To[1]-w.From[1]
	if inner*outer <= 0 || math.Abs(inner) >= 180 || math.Abs(outer) >= 180 {
		add("S20", where, "the wedge's sides turn %.1f and %.1f degrees", inner, outer)
	}
	if w.Rows < 1 {
		add("S20", where, "the wedge holds %d rows", w.Rows)
	}
}

// checkDocument applies S21 to the text a chapter quotes from. It has words for its link and its
// button, a clean https address, its text, and a window that runs forward. Its reading's clip is
// in the audio manifest and speaks the text the manifest recorded.
func checkDocument(audio map[string]ClipInfo, ch Chapter, add adder) {
	d := ch.Document
	if d == nil {
		return
	}
	where := ch.ID + "/document"
	if strings.TrimSpace(d.Read) == "" || strings.TrimSpace(d.Hear) == "" {
		add("S21", where, "the link or the button has no words")
	}
	if !cleanLink(d.URL) {
		add("S21", where, "%q is not a clean https link", d.URL)
	}
	if strings.TrimSpace(d.Text) == "" {
		add("S21", where, "no text")
	}
	if d.Until <= d.From {
		add("S21", where, "shows from %d until %d", d.From, d.Until)
	}
	if d.Clip == "" {
		add("S21", where, "no clip")
		return
	}
	if audio == nil {
		return
	}
	info, ok := audio[d.Clip]
	switch {
	case !ok:
		add("S21", where, "clip %s is not in the audio manifest", d.Clip)
	case info.TextHash != TextHash(d.Text):
		add("S21", where, "the text does not match the clip's recorded text")
	}
}
