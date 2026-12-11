// Command sheetfit fits a scanned map sheet to the ground and computes the rows read from it.
//
// It has five parts:
//
//	crop   cuts a gridded crop from the full image and writes its offset beside it, so every pick
//	       read on the crop is a full-image pixel.
//	fit    reads two readers' pick files, fits latitude and longitude each by its own least
//	       squares on the mean pixels, and writes <map>.fit.json beside the pick files. With
//	       -north-of it also prints the RMS of the all-point misses of every point north of the
//	       named one, dropped points included, and refuses the write when that is over 30 m.
//	rows   computes each sheet row's point, frontage, axis, and err_m from its end pixels and the
//	       published fit, applies the chord and bend rules, and rewrites those fields.
//	check  rehashes every input file against the manifest.
//	copy   checks a second copy of a sheet against the primary's published fit: one reader's
//	       pick file and ten front bars on the second copy, against the primary's fit and its
//	       two bar files. Each bar takes the nearest place of the hand-written places file
//	       within 750 m of its primary center. It writes <copy map>.copy.json beside them and
//	       never a fit, so no row can be computed through the second copy.
//
// Usage:
//
//	go run ./cmd/sheetfit crop -manifest <maps>/manifest.json -image <maps>/first-day.jpg \
//	    -x 5200 -y 2000 -w 500 -h 450 -grid 50 -scale 2 -out <dir>/knoll.png
//	go run ./cmd/sheetfit fit -manifest <maps>/manifest.json -osm <maps>/gett-osm.json \
//	    -picks <dir>/first-day.picks.a.json,<dir>/first-day.picks.b.json \
//	    [-bars <dir>/first-day.bars.a.json,<dir>/first-day.bars.b.json] [-north-of <point name>]
//	go run ./cmd/sheetfit rows -rows <rows.json> -fits <dir>
//	go run ./cmd/sheetfit check -manifest <maps>/manifest.json
//	go run ./cmd/sheetfit copy -manifest <maps>/manifest.json -osm <maps>/gett-osm.json \
//	    -fit <maps>/first-day.fit.json \
//	    -fit-bars <maps>/first-day.bars.a.json,<maps>/first-day.bars.b.json \
//	    -picks <maps>/first-day-nara.picks.a.json -bars <maps>/first-day-nara.bars.a.json \
//	    -places <maps>/first-day-nara.places.json
package main

import (
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"image/png"
	"io"
	"log"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/dcadolph/battlesight/internal/battles"
	"github.com/dcadolph/battlesight/internal/sheetfit"
)

// errUsage marks a command line that cannot run.
var errUsage = errors.New("usage")

// main runs the part the first argument names.
func main() {
	log.SetFlags(0)
	log.SetPrefix("sheetfit: ")
	if len(os.Args) < 2 {
		log.Fatal("name a part: crop, fit, rows, check, or copy")
	}
	parts := map[string]func([]string) error{
		"crop": runCrop, "fit": runFit, "rows": runRows, "check": runCheck, "copy": runCopy,
	}
	run, ok := parts[os.Args[1]]
	if !ok {
		log.Fatalf("unknown part %q: crop, fit, rows, check, or copy", os.Args[1])
	}
	if err := run(os.Args[2:]); err != nil {
		log.Fatal(err)
	}
}

// runCrop cuts one gridded crop after checking the image against the manifest.
func runCrop(args []string) error {
	fs := flag.NewFlagSet("crop", flag.ContinueOnError)
	manifest := fs.String("manifest", "", "manifest that pins the image")
	imagePath := fs.String("image", "", "full sheet image")
	x := fs.Int("x", 0, "left edge in full-image pixels")
	y := fs.Int("y", 0, "top edge in full-image pixels")
	w := fs.Int("w", 0, "width in full-image pixels")
	h := fs.Int("h", 0, "height in full-image pixels")
	grid := fs.Int("grid", 50, "grid spacing in full-image pixels")
	scale := fs.Int("scale", 1, "crop pixels for one full-image pixel, 1 to 8")
	out := fs.String("out", "", "PNG to write; its offset file is written beside it as .json")
	if err := fs.Parse(args); err != nil {
		return err
	}
	if *manifest == "" || *imagePath == "" || *out == "" || filepath.Ext(*out) != ".png" {
		return fmt.Errorf("%w: crop needs -manifest, -image, and -out ending in .png", errUsage)
	}
	m, err := sheetfit.ReadManifest(*manifest)
	if err != nil {
		return err
	}
	if err := m.PinFile(*imagePath); err != nil {
		return err
	}
	entry, _ := m.File(filepath.Base(*imagePath))
	img, err := sheetfit.DecodeImage(*imagePath)
	if err != nil {
		return err
	}
	crop, err := sheetfit.CutCrop(img, *x, *y, *w, *h, *grid, *scale)
	if err != nil {
		return err
	}
	f, err := os.Create(*out)
	if err != nil {
		return fmt.Errorf("crop: %w", err)
	}
	if err := png.Encode(f, crop); err != nil {
		_ = f.Close()
		return fmt.Errorf("crop: encode: %w", err)
	}
	if err := f.Close(); err != nil {
		return fmt.Errorf("crop: %w", err)
	}
	info := sheetfit.CropInfo{
		Image: entry.Name, SHA1: entry.SHA1, Offset: [2]int{*x, *y}, Size: [2]int{*w, *h},
		Grid: *grid, Scale: *scale,
	}
	data, err := json.MarshalIndent(info, "", "  ")
	if err != nil {
		return fmt.Errorf("crop: %w", err)
	}
	data = append(data, '\n')
	if err := os.WriteFile(strings.TrimSuffix(*out, ".png")+".json", data, 0o644); err != nil {
		return fmt.Errorf("crop: %w", err)
	}
	_, err = os.Stdout.Write(data)
	return err
}

// pair splits a flag value of two comma-separated paths.
func pair(v, name string) ([2]string, error) {
	parts := strings.Split(v, ",")
	if len(parts) != 2 || parts[0] == "" || parts[1] == "" {
		return [2]string{}, fmt.Errorf("%w: -%s takes two paths split by a comma", errUsage, name)
	}
	return [2]string{parts[0], parts[1]}, nil
}

// runFit fits two pick files and writes the fit beside them. The picks' image must be the
// manifest's image for the map, and every point must match the pinned extract.
func runFit(args []string) error {
	fs := flag.NewFlagSet("fit", flag.ContinueOnError)
	manifest := fs.String("manifest", "", "manifest that pins the image and the extract")
	osm := fs.String("osm", "", "pinned OpenStreetMap extract")
	picksFlag := fs.String("picks", "", "two pick files, split by a comma")
	barsFlag := fs.String("bars", "", "two bar files for rel_m, split by a comma; optional")
	northOf := fs.String("north-of", "", "control point whose north the fit is held to again; "+
		"optional")
	if err := fs.Parse(args); err != nil {
		return err
	}
	if *manifest == "" || *osm == "" || *picksFlag == "" {
		return fmt.Errorf("%w: fit needs -manifest, -osm, and -picks", errUsage)
	}
	paths, err := pair(*picksFlag, "picks")
	if err != nil {
		return err
	}
	if filepath.Dir(paths[0]) != filepath.Dir(paths[1]) {
		return fmt.Errorf("%w: the pick files must sit in one folder", errUsage)
	}
	m, err := sheetfit.ReadManifest(*manifest)
	if err != nil {
		return err
	}
	if err := m.PinFile(*osm); err != nil {
		return err
	}
	x, err := sheetfit.ReadExtract(*osm)
	if err != nil {
		return err
	}
	var in [2]sheetfit.PickInput
	var files [2]sheetfit.PickFile
	for i, p := range paths {
		pf, data, err := sheetfit.ReadPicks(p)
		if err != nil {
			return err
		}
		files[i], in[i] = pf, sheetfit.PickInput{Name: filepath.Base(p), Data: data}
	}
	entry, ok := m.MapImage(files[0].Map)
	if !ok {
		return fmt.Errorf("%w: no image for map %q in the manifest", sheetfit.ErrManifest, files[0].Map)
	}
	if entry.SHA1 != files[0].Image {
		return fmt.Errorf("%w: the picks name image %s, the manifest's %s is %s",
			sheetfit.ErrManifest, files[0].Image, entry.Name, entry.SHA1)
	}
	bd := sheetfit.DefaultBounds()
	points, err := sheetfit.MergePicks(files[0], files[1], bd)
	if err != nil {
		return err
	}
	if err := sheetfit.CheckAgainstExtract(points, x); err != nil {
		return err
	}
	var bars *sheetfit.BarPair
	if *barsFlag != "" {
		bp, err := pair(*barsFlag, "bars")
		if err != nil {
			return err
		}
		if filepath.Dir(bp[0]) != filepath.Dir(paths[0]) || filepath.Dir(bp[1]) != filepath.Dir(paths[0]) {
			return fmt.Errorf("%w: the bar files must sit beside the pick files", errUsage)
		}
		p, err := sheetfit.ReadBarPair(bp[0], bp[1])
		if err != nil {
			return err
		}
		bars = &p
	}
	ff, fitErr := sheetfit.BuildFit(in[0], in[1], bars, bd)
	var northErr error
	if ff.ID != "" {
		printFigures(os.Stderr, ff)
		if *northOf != "" {
			var fig sheetfit.Figures
			fig, northErr = sheetfit.NorthOf(ff, *northOf, bd)
			if fig.Count > 0 {
				_, _ = fmt.Fprintf(os.Stderr,
					"north of %s: %d points, leave-one-out RMS %s m, worst %s m at %s\n",
					*northOf, fig.Count, fig.RMSM, fig.WorstM, fig.Worst)
			}
		}
	}
	if err := errors.Join(fitErr, northErr); err != nil {
		return err
	}
	data, err := sheetfit.MarshalFit(ff)
	if err != nil {
		return err
	}
	out := filepath.Join(filepath.Dir(paths[0]), ff.Map+".fit.json")
	if err := os.WriteFile(out, data, 0o644); err != nil {
		return fmt.Errorf("fit: %w", err)
	}
	fmt.Printf("wrote %s, fit id %s\n", out, ff.ID)
	return nil
}

// printFigures writes a fit's figures and each point's misses.
func printFigures(w io.Writer, ff sheetfit.FitFile) {
	_, _ = fmt.Fprintf(w, "all points: %d, leave-one-out RMS %s m, worst %s m at %s\n",
		ff.All.Count, ff.All.RMSM, ff.All.WorstM, ff.All.Worst)
	_, _ = fmt.Fprintf(w, "kept points: %d, leave-one-out RMS %s m, worst %s m at %s\n",
		ff.Kept.Count, ff.Kept.RMSM, ff.Kept.WorstM, ff.Kept.Worst)
	if ff.RelM != "" {
		_, _ = fmt.Fprintf(w, "rel_m: %s m\n", ff.RelM)
	}
	for _, p := range ff.Points {
		drop := ""
		if p.Dropped != nil {
			drop = " dropped by " + p.Dropped.Row
		}
		_, _ = fmt.Fprintf(w, "  %s: all %s m, kept %s m%s\n", p.Name, p.LooAllM, p.LooKeptM, drop)
	}
}

// runRows rewrites every sheet row of a rows file through its map's current fit, and grades a
// row whose bars reach outside the fit's hull one lower under the hull reach rule. When any row
// fails, the file is left as it was.
func runRows(args []string) error {
	fs := flag.NewFlagSet("rows", flag.ContinueOnError)
	rowsPath := fs.String("rows", "", "rows file to rewrite in place")
	fitsDir := fs.String("fits", "", "folder of <map>.fit.json files")
	if err := fs.Parse(args); err != nil {
		return err
	}
	if *rowsPath == "" || *fitsDir == "" {
		return fmt.Errorf("%w: rows needs -rows and -fits", errUsage)
	}
	rows, err := battles.ReadRowsDraft(*rowsPath)
	if err != nil {
		return err
	}
	fits, err := sheetfit.LoadFits(*fitsDir)
	if err != nil {
		return err
	}
	bd := sheetfit.DefaultBounds()
	out, n, err := battles.RewriteSheetRows(rows, fits, bd)
	if err != nil {
		return err
	}
	for i, r := range out {
		if r.Derive != "sheet" {
			continue
		}
		body, err := sheetfit.ComputeRow(r.SheetRow(), fits[r.Sheet.Map], bd)
		if err != nil {
			return err
		}
		grade, note, err := sheetfit.HullGrade(string(r.Grade), r.Note, body.OutsideM)
		if err != nil {
			return fmt.Errorf("%s: %w", r.ID, err)
		}
		out[i].Grade, out[i].Note = battles.Grade(grade), note
	}
	data, err := battles.MarshalRows(out)
	if err != nil {
		return err
	}
	if err := os.WriteFile(*rowsPath, data, 0o644); err != nil {
		return fmt.Errorf("rows: %w", err)
	}
	fmt.Printf("sheet rows rewritten: %d of %d rows\n", n, len(rows))
	return nil
}

// runCheck rehashes every file the manifest lists and fails when any differs.
func runCheck(args []string) error {
	fs := flag.NewFlagSet("check", flag.ContinueOnError)
	manifest := fs.String("manifest", "", "manifest to check against")
	dir := fs.String("dir", "", "folder holding the files; the manifest's own folder when empty")
	if err := fs.Parse(args); err != nil {
		return err
	}
	if *manifest == "" {
		return fmt.Errorf("%w: check needs -manifest", errUsage)
	}
	if *dir == "" {
		*dir = filepath.Dir(*manifest)
	}
	m, err := sheetfit.ReadManifest(*manifest)
	if err != nil {
		return err
	}
	failed := 0
	for _, r := range m.Check(*dir) {
		if len(r.Problems) == 0 {
			fmt.Printf("ok %s\n", r.Name)
			continue
		}
		failed++
		fmt.Printf("FAIL %s: %s\n", r.Name, strings.Join(r.Problems, "; "))
	}
	if failed > 0 {
		return fmt.Errorf("%w: %d of %d files differ from the manifest",
			sheetfit.ErrManifest, failed, len(m.Files))
	}
	return nil
}

// runCopy checks one reader's second copy of a sheet against the primary's published fit and
// writes <copy map>.copy.json beside the files. Every file sits in one folder, so go test can
// rebuild the check from them. The images must be the manifest's, and every point and every
// place must match the pinned extract.
func runCopy(args []string) error {
	fs := flag.NewFlagSet("copy", flag.ContinueOnError)
	manifest := fs.String("manifest", "", "manifest that pins both images and the extract")
	osm := fs.String("osm", "", "pinned OpenStreetMap extract")
	fitPath := fs.String("fit", "", "the primary's published fit")
	fitBars := fs.String("fit-bars", "", "the primary's two bar files, split by a comma")
	picksPath := fs.String("picks", "", "the reader's pick file on the second copy")
	barsPath := fs.String("bars", "", "the reader's bar file on the second copy")
	placesPath := fs.String("places", "", "the hand-written places file of the second copy")
	if err := fs.Parse(args); err != nil {
		return err
	}
	need := []string{*manifest, *osm, *fitPath, *fitBars, *picksPath, *barsPath, *placesPath}
	if slices.Contains(need, "") {
		return fmt.Errorf("%w: copy needs -manifest, -osm, -fit, -fit-bars, -picks, -bars, and -places",
			errUsage)
	}
	pb, err := pair(*fitBars, "fit-bars")
	if err != nil {
		return err
	}
	dir := filepath.Dir(*fitPath)
	for _, p := range []string{pb[0], pb[1], *picksPath, *barsPath, *placesPath} {
		if filepath.Dir(p) != dir {
			return fmt.Errorf("%w: the bar, pick, and places files must sit beside the primary's fit",
				errUsage)
		}
	}
	m, err := sheetfit.ReadManifest(*manifest)
	if err != nil {
		return err
	}
	if err := m.PinFile(*osm); err != nil {
		return err
	}
	x, err := sheetfit.ReadExtract(*osm)
	if err != nil {
		return err
	}
	primary, err := sheetfit.ReadFitFile(*fitPath)
	if err != nil {
		return err
	}
	pf, data, err := sheetfit.ReadPicks(*picksPath)
	if err != nil {
		return err
	}
	images := []struct{ mapID, sha1 string }{{primary.Map, primary.Image}, {pf.Map, pf.Image}}
	for _, im := range images {
		entry, ok := m.MapImage(im.mapID)
		if !ok {
			return fmt.Errorf("%w: no image for map %q in the manifest", sheetfit.ErrManifest, im.mapID)
		}
		if entry.SHA1 != im.sha1 {
			return fmt.Errorf("%w: map %s names image %s, the manifest's %s is %s",
				sheetfit.ErrManifest, im.mapID, im.sha1, entry.Name, entry.SHA1)
		}
	}
	points, err := pf.Points()
	if err != nil {
		return err
	}
	if err := sheetfit.CheckAgainstExtract(points, x); err != nil {
		return err
	}
	places, err := sheetfit.ReadPlacesFile(*placesPath)
	if err != nil {
		return err
	}
	if err := sheetfit.CheckPlaces(places.File, x); err != nil {
		return err
	}
	primaryBars, err := sheetfit.ReadBarPair(pb[0], pb[1])
	if err != nil {
		return err
	}
	bars, err := sheetfit.ReadBarInput(*barsPath)
	if err != nil {
		return err
	}
	in := sheetfit.PickInput{Name: filepath.Base(*picksPath), Data: data}
	c, err := sheetfit.BuildCopy(primary, primaryBars, in, bars, places, sheetfit.DefaultBounds())
	printCopy(os.Stderr, c)
	if err != nil {
		return err
	}
	out := sheetfit.CopyPath(dir, c.Map)
	if err := sheetfit.WriteCopy(out, c); err != nil {
		return err
	}
	fmt.Printf("wrote %s\n", out)
	return nil
}

// printCopy writes a copy check's figures, as far as they were computed.
func printCopy(w io.Writer, c sheetfit.CopyFile) {
	if c.SecondFit.Count == 0 {
		return
	}
	_, _ = fmt.Fprintf(w, "second fit, all points: %d, leave-one-out RMS %s m, worst %s m at %s\n",
		c.SecondFit.Count, c.SecondFit.RMSM, c.SecondFit.WorstM, c.SecondFit.Worst)
	for _, d := range c.Distances {
		place := "no place"
		if d.Place != "" {
			place = fmt.Sprintf("%s, %s m", d.Place, d.PlaceM)
		}
		_, _ = fmt.Fprintf(w, "  %s %q (%s): %s m; %s\n", d.Body, d.Label, d.Class, d.M, place)
	}
	if c.Spread.Count > 0 {
		_, _ = fmt.Fprintf(w, "spread: %d bars, RMS %s m, worst %s m at %s; primary rel_m %s m\n",
			c.Spread.Count, c.Spread.RMSM, c.Spread.WorstM, c.Spread.Worst, c.Primary.RelM)
	}
	switch c.Sources.Says {
	case sheetfit.SaysAgree:
		_, _ = fmt.Fprintf(w, "sources sheet: the two copies agree within reading error, bound %s m\n",
			c.Sources.BoundM)
	case sheetfit.SaysSpread:
		_, _ = fmt.Fprintf(w, "sources sheet: spread %s m, read by %d reader\n",
			c.Sources.SpreadM, c.Sources.Readers)
	}
}
