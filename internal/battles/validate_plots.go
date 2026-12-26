package battles

import (
	"math"
	"strings"
)

// plotKind is the fixture kind of a burial plot.
const plotKind = "plot"

// trackKind is the fixture kind of a dirt track cut into the ground.
const trackKind = "track"

// trenchKind is the fixture kind of a line of earthworks.
const trenchKind = "trench"

// fenceKind is the fixture kind of a fence the men had to cross.
const fenceKind = "fence"

// sceneLitMs is the least a trench, a fence, or a body stays lit: a second to brighten and a second to settle back.
const sceneLitMs = 2000

// roadKind is the fixture kind of a road of the day lit over the ground's own roads.
const roadKind = "road"

// tentsKind is the fixture kind of a camp's rows of tents.
const tentsKind = "tents"

// trailKind is the fixture kind of a way people took over open ground, drawn as a dashed line.
const trailKind = "trail"

// drawnLine reports whether a fixture kind is a line that draws on across a laid window.
func drawnLine(kind string) bool { return kind == trackKind || kind == roadKind || kind == trailKind }

// laysOn reports whether a fixture kind other than a plot comes onto the ground across a laid window.
func laysOn(kind string) bool { return drawnLine(kind) || kind == tentsKind || kind == campKind }

// checkPlots applies S20 to the chapter's burial plots. A plot is a single place with a label, a
// wedge of ground on its cemetery's plan, and a count of graves. Its laid window runs forward. Each fill runs forward, starts once the plot is
// laid and the fill before it is done, and reaches a share above the last, no more than 1. Only a
// plot takes a wedge, graves, or fills, and only a plot, a track, a road, a trail, tents, or a camp a
// laid window.
func checkPlots(ch Chapter, add adder) {
	for _, f := range ch.Fixtures {
		where := ch.ID + "/" + f.ID
		if f.Kind != plotKind {
			if f.Wedge != nil || f.Graves != 0 || f.Laid != nil && !laysOn(f.Kind) || len(f.Fills) > 0 {
				add("S20", where, "only a plot takes a wedge, graves, or fills, and only a plot, a track, a road, a trail, tents, or a camp laid")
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

// checkTracks applies S12 to a track cut into the ground, a lit road, and a trail: it is a line of two
// or more points with no place, label, or side, a ruling says where its line comes from, and its laid
// window runs forward. checkGone holds a trail's end.
func checkTracks(ch Chapter, add adder) {
	for _, f := range ch.Fixtures {
		if !drawnLine(f.Kind) {
			continue
		}
		where := ch.ID + "/" + f.ID
		if len(f.Line) < 2 {
			add("S12", where, "a %s has %d points, not a line", f.Kind, len(f.Line))
		}
		if f.At != nil || f.Label != "" || f.Side != "" {
			add("S12", where, "a %s takes no place, label, or side", f.Kind)
		}
		if strings.TrimSpace(f.Ruling) == "" {
			add("S12", where, "no ruling says where the %s's line comes from", f.Kind)
		}
		if f.Laid != nil && f.Laid[1] <= f.Laid[0] {
			add("S12", where, "laid from %d to %d does not run forward", f.Laid[0], f.Laid[1])
		}
	}
}

// checkTents applies S12 to a camp's tents: they stand at a place a source gives, with no name, line,
// or side of their own, and the window in which they go up runs forward.
func checkTents(ch Chapter, add adder) {
	for _, f := range ch.Fixtures {
		where := ch.ID + "/" + f.ID
		if f.Kind != tentsKind {
			continue
		}
		if f.At == nil || f.Row == "" {
			add("S12", where, "tents stand at a place a row gives")
		}
		if len(f.Line) > 0 || f.Label != "" || f.Side != "" {
			add("S12", where, "tents take no line, label, or side")
		}
		if f.Laid != nil && f.Laid[1] <= f.Laid[0] {
			add("S12", where, "laid from %d to %d does not run forward", f.Laid[0], f.Laid[1])
		}
	}
}

// checkGone applies S12 to a fixture that goes: only tents come down and only a trail or a camp fades,
// and the window runs forward and starts once the fixture is all there.
func checkGone(ch Chapter, add adder) {
	for _, f := range ch.Fixtures {
		if f.Gone == nil {
			continue
		}
		where := ch.ID + "/" + f.ID
		if f.Kind != tentsKind && f.Kind != trailKind && f.Kind != campKind {
			add("S12", where, "a %s is gone, which only tents, a trail, and a camp are", f.Kind)
		}
		if f.Gone[1] <= f.Gone[0] {
			add("S12", where, "gone from %d to %d does not run forward", f.Gone[0], f.Gone[1])
		}
		if f.Laid != nil && f.Gone[0] < f.Laid[1] {
			add("S12", where, "gone from %d, before it is all there at %d", f.Gone[0], f.Laid[1])
		}
	}
}

// checkTrenches applies S12 to the light on a trench or a fence and to a trench's name: only those two
// and a city are lit, a trench or a fence each time long enough to brighten and settle back, and a
// trench with a place for its name has a name.
func checkTrenches(ch Chapter, add adder) {
	for _, f := range ch.Fixtures {
		where := ch.ID + "/" + f.ID
		if f.Kind != trenchKind && f.Kind != fenceKind {
			if len(f.Lit) > 0 && f.Kind != cityKind {
				add("S12", where, "a %s is lit, which only a trench, a fence, or a city is", f.Kind)
			}
			continue
		}
		for _, w := range f.Lit {
			if w[1]-w[0] < sceneLitMs {
				add("S12", where, "lit from %d to %d, under %d ms", w[0], w[1], sceneLitMs)
			}
		}
		if f.Kind == fenceKind {
			continue
		}
		if (f.At != nil || f.WideAt != nil) && strings.TrimSpace(f.Label) == "" {
			add("S12", where, "a place for a name it does not have")
		}
		if f.WideAt != nil && f.At == nil {
			add("S12", where, "a place for its name on a wide screen and none on a phone")
		}
	}
}

// checkFences applies S12 to a fence: it is a line of two or more points with no place, label, or
// side, and a row gives its line.
func checkFences(ch Chapter, add adder) {
	for _, f := range ch.Fixtures {
		where := ch.ID + "/" + f.ID
		if f.Kind != fenceKind {
			continue
		}
		if len(f.Line) < 2 {
			add("S12", where, "a fence has %d points, not a line", len(f.Line))
		}
		if f.At != nil || f.WideAt != nil || f.Label != "" || f.Side != "" {
			add("S12", where, "a fence takes no place, label, or side")
		}
		if f.Row == "" {
			add("S12", where, "no row gives the fence's line")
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
