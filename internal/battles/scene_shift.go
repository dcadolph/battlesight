package battles

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
)

// audioFileName is the audio manifest's file name in a battle's public folder.
const audioFileName = "audio.json"

// Shift names a sentence and how far to move every time at or after it.
type Shift struct {
	// Chapter is the chapter id.
	Chapter string
	// Sentence is the index of the sentence whose start is the anchor.
	Sentence int
	// Ms is how far to move, later when positive.
	Ms int
}

// ParseShift reads a shift written as <chapter>:<sentence>=+ms or <chapter>:<sentence>=-ms.
func ParseShift(s string) (Shift, error) {
	head, ms, ok := strings.Cut(s, "=")
	if !ok {
		return Shift{}, fmt.Errorf("%w: shift %q has no =", ErrScene, s)
	}
	ch, idx, ok := strings.Cut(head, ":")
	if !ok || ch == "" {
		return Shift{}, fmt.Errorf("%w: shift %q has no chapter:sentence", ErrScene, s)
	}
	n, err := strconv.Atoi(idx)
	if err != nil || n < 0 {
		return Shift{}, fmt.Errorf("%w: shift %q has a bad sentence index", ErrScene, s)
	}
	d, err := strconv.Atoi(ms)
	if err != nil || (!strings.HasPrefix(ms, "+") && !strings.HasPrefix(ms, "-")) {
		return Shift{}, fmt.Errorf("%w: shift %q needs a signed millisecond count", ErrScene, s)
	}
	return Shift{Chapter: ch, Sentence: n, Ms: d}, nil
}

// ShiftScene moves every time in one chapter at or after a sentence's start by the shift's
// amount, and the chapter's end with them. Times before the anchor are unchanged. Unused
// fields, such as the start of a set beat, are left alone.
func ShiftScene(sc Scene, sh Shift) (Scene, error) {
	ci := -1
	for i, ch := range sc.Chapters {
		if ch.ID == sh.Chapter {
			ci = i
		}
	}
	if ci < 0 {
		return Scene{}, fmt.Errorf("%w: no chapter %q", ErrScene, sh.Chapter)
	}
	src := sc.Chapters[ci]
	if sh.Sentence >= len(src.Sentences) {
		return Scene{}, fmt.Errorf("%w: chapter %q has no sentence %d", ErrScene, sh.Chapter, sh.Sentence)
	}
	var ch Chapter
	raw, err := json.Marshal(src)
	if err != nil {
		return Scene{}, fmt.Errorf("copy chapter: %w", err)
	}
	if err := json.Unmarshal(raw, &ch); err != nil {
		return Scene{}, fmt.Errorf("copy chapter: %w", err)
	}
	anchor := ch.Sentences[sh.Sentence].At
	mv := func(v *int) {
		if *v >= anchor {
			*v += sh.Ms
		}
	}
	ch.EndMs += sh.Ms
	for i := range ch.Sentences {
		mv(&ch.Sentences[i].At)
	}
	for i := range ch.Pieces {
		p := &ch.Pieces[i]
		for k := range p.Keys {
			mv(&p.Keys[k].T)
		}
		for k := range p.Alpha {
			if int(p.Alpha[k][0]) >= anchor {
				p.Alpha[k][0] += float64(sh.Ms)
			}
		}
		for k := range p.States {
			mv(&p.States[k].From)
			mv(&p.States[k].To)
		}
		for k := range p.Named {
			if len(p.Named[k]) < 2 {
				continue
			}
			mv(&p.Named[k][0])
			mv(&p.Named[k][1])
		}
		for k := range p.Lit {
			mv(&p.Lit[k][0])
			mv(&p.Lit[k][1])
		}
		if tr := p.Trail; tr != nil {
			mv(&tr.From)
			mv(&tr.To)
		}
	}
	shiftRing(&ch, mv)
	for i := range ch.Marks {
		mv(&ch.Marks[i].T)
		for k := range ch.Marks[i].Labels {
			mv(&ch.Marks[i].Labels[k][0])
			mv(&ch.Marks[i].Labels[k][1])
		}
	}
	for i := range ch.Groups {
		for k := range ch.Groups[i].Named {
			if len(ch.Groups[i].Named[k]) < 2 {
				continue
			}
			mv(&ch.Groups[i].Named[k][0])
			mv(&ch.Groups[i].Named[k][1])
		}
	}
	for i := range ch.Names {
		for k := range ch.Names[i].Labels {
			mv(&ch.Names[i].Labels[k][0])
			mv(&ch.Names[i].Labels[k][1])
		}
	}
	for i := range ch.Places {
		for k := range ch.Places[i].Labels {
			mv(&ch.Places[i].Labels[k][0])
			mv(&ch.Places[i].Labels[k][1])
		}
	}
	for i := range ch.Fixtures {
		for k := range ch.Fixtures[i].Labels {
			mv(&ch.Fixtures[i].Labels[k][0])
			mv(&ch.Fixtures[i].Labels[k][1])
		}
		for k := range ch.Fixtures[i].States {
			mv(&ch.Fixtures[i].States[k].From)
			mv(&ch.Fixtures[i].States[k].To)
		}
		for k := range ch.Fixtures[i].Lit {
			mv(&ch.Fixtures[i].Lit[k][0])
			mv(&ch.Fixtures[i].Lit[k][1])
		}
		if l := ch.Fixtures[i].Laid; l != nil {
			mv(&l[0])
			mv(&l[1])
		}
		if l := ch.Fixtures[i].Gone; l != nil {
			mv(&l[0])
			mv(&l[1])
		}
		for k := range ch.Fixtures[i].Fills {
			mv(&ch.Fixtures[i].Fills[k].From)
			mv(&ch.Fixtures[i].Fills[k].To)
		}
	}
	for i := range ch.Effects {
		if ch.Effects[i].Kind == "salvo" {
			mv(&ch.Effects[i].T)
		} else {
			mv(&ch.Effects[i].From)
		}
	}
	for i := range ch.Intents {
		mv(&ch.Intents[i].From)
		mv(&ch.Intents[i].Until)
	}
	for i := range ch.Holds {
		mv(&ch.Holds[i].T)
	}
	if s := ch.Shade; s != nil {
		mv(&s.From)
		mv(&s.To)
	}
	if c := ch.Chart; c != nil {
		mv(&c.From)
		mv(&c.To)
		for i := range c.Bodies {
			mv(&c.Bodies[i].At)
		}
	}
	for i := range ch.Clock {
		mv(&ch.Clock[i].At)
	}
	for i := range ch.Routes {
		r := &ch.Routes[i]
		if r.Renamed != nil {
			mv(&r.Renamed.T)
		}
		for k := range r.Alpha {
			if r.Alpha[k][0] >= float64(anchor) {
				r.Alpha[k][0] += float64(sh.Ms)
			}
		}
		for k := range r.Named {
			mv(&r.Named[k][0])
			mv(&r.Named[k][1])
		}
		for k := range r.Towns {
			mv(&r.Towns[k].T)
			for j := range r.Towns[k].Priority {
				mv(&r.Towns[k].Priority[j][0])
				mv(&r.Towns[k].Priority[j][1])
			}
		}
	}
	for i := range ch.Guns {
		if ch.Guns[i].Taken != nil {
			mv(&ch.Guns[i].Taken.T)
		}
		for _, w := range []*[2]int{ch.Guns[i].Come, ch.Guns[i].Gone} {
			if w != nil {
				mv(&w[0])
				mv(&w[1])
			}
		}
	}
	if ch.Far != nil {
		mv(&ch.Far.From)
		mv(&ch.Far.Until)
	}
	if ch.Document != nil {
		mv(&ch.Document.From)
		mv(&ch.Document.Until)
	}
	cam := &ch.Camera
	for i := range cam.Beats {
		if cam.Beats[i].T != nil {
			mv(cam.Beats[i].T)
			continue
		}
		mv(&cam.Beats[i].From)
		mv(&cam.Beats[i].To)
	}
	for i := range cam.Tilt {
		for k := range 2 {
			mv(&cam.Tilt[i].In[k])
			mv(&cam.Tilt[i].Out[k])
		}
	}
	for i := range cam.Drift {
		mv(&cam.Drift[i].From)
		mv(&cam.Drift[i].To)
	}
	out := sc
	out.Chapters = append([]Chapter(nil), sc.Chapters...)
	out.Chapters[ci] = ch
	return out, nil
}

// CatalogFunc returns a battle's catalog point, or nil when it is not known.
type CatalogFunc func(id string) *LatLon

// SceneReport is the result of checking one battle's scene folder.
type SceneReport struct {
	// BattleID is the folder's battle id.
	BattleID string
	// Problems holds every rule the scene and its rows break.
	Problems []SceneProblem
}

// CheckScenes checks every scene under dir against S1 to S11 and its rows against R1 to R4, and one
// drawn from a plan.json beside it against P1 to P3.
// publicDir holds each battle's audio manifest. A battle without a manifest skips S6. A nil
// catalog skips the catalog distance check.
func CheckScenes(dir, publicDir string, catalog CatalogFunc) ([]SceneReport, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, nil
		}
		return nil, fmt.Errorf("read scenes folder: %w", err)
	}
	var out []SceneReport
	for _, e := range entries {
		if !e.IsDir() {
			continue
		}
		id := e.Name()
		rows, err := ReadSourceRows(filepath.Join(dir, id, rowsFileName))
		if err != nil {
			return nil, err
		}
		rep := SceneReport{BattleID: id, Problems: ValidateRows(rows)}
		sc, ok, err := ReadScene(filepath.Join(dir, id, sceneFileName))
		if err != nil {
			return nil, err
		}
		if ok {
			in := SceneCheck{Scene: sc, Rows: rows}
			if catalog != nil {
				in.Catalog = catalog(id)
			}
			if in.Audio, err = readAudio(filepath.Join(publicDir, id, audioFileName)); err != nil {
				return nil, err
			}
			rep.Problems = append(rep.Problems, ValidateScene(in)...)
			plan, ok, err := ReadPlan(filepath.Join(dir, id, planFileName))
			if err != nil {
				return nil, err
			}
			if ok {
				rep.Problems = append(rep.Problems, ValidatePlan(plan, sc)...)
			}
		}
		out = append(out, rep)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].BattleID < out[j].BattleID })
	return out, nil
}

// readAudio reads an audio manifest, or returns nil when there is none.
func readAudio(path string) (map[string]ClipInfo, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, nil
		}
		return nil, fmt.Errorf("read audio manifest: %w", err)
	}
	var m map[string]ClipInfo
	if err := json.Unmarshal(data, &m); err != nil {
		return nil, fmt.Errorf("%w: %s: %w", ErrScene, path, err)
	}
	return m, nil
}

// ShiftSceneFile applies a shift to a battle's scene.json and writes it back.
func ShiftSceneFile(dir, battleID string, sh Shift) error {
	path := filepath.Join(dir, battleID, sceneFileName)
	sc, ok, err := ReadScene(path)
	if err != nil {
		return err
	}
	if !ok {
		return fmt.Errorf("%w: no scene at %s", ErrScene, path)
	}
	out, err := ShiftScene(sc, sh)
	if err != nil {
		return err
	}
	data, err := MarshalScene(out)
	if err != nil {
		return err
	}
	if err := os.WriteFile(path, data, 0o644); err != nil {
		return fmt.Errorf("write scene: %w", err)
	}
	return nil
}
