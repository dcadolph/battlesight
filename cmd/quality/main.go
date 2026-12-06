// Command quality scores every battle in the catalog and writes a
// per-era / per-region / per-war completeness report. The score is a
// deterministic function of which fields are populated, not of factual
// accuracy: a perfectly true entry that lacks coordinates still ranks low,
// and a fully populated stub of a battle that did not happen ranks high.
// Use the report to direct curation effort; do not treat it as truth.
//
// With -mismatch it instead opens the database read-only and prints one line
// per correctness class (dates, wars, coordinates, duplicates, sides) with its
// row count. -mismatch-ids prints the row ids of one class.
//
// With -scenes it checks every curated scene and its source rows and prints one line per
// problem. -shift <chapter>:<sentence>=+ms moves every time at or after that sentence in the
// chapter's scene file by the same amount and writes the file back.
//
// With -rows-in <file> -to <folder> it checks a draft rows file against the row rules and writes
// it as the folder's rows.json, or refuses it and prints one line per problem.
package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"time"

	"github.com/dcadolph/battlesight/internal/battles"
	"github.com/dcadolph/battlesight/internal/db"
	"github.com/dcadolph/battlesight/internal/importer"
	"github.com/dcadolph/battlesight/internal/quality"
)

func main() {
	dbPath := flag.String("db", "data/battlesight.db", "path to SQLite database")
	out := flag.String("out", "", "output markdown path. Defaults to ~/Downloads/battlesight-quality-YYYYMMDD.md")
	mismatch := flag.Bool("mismatch", false, "print the correctness mismatch report and exit")
	mismatchIDs := flag.String("mismatch-ids", "", "print the row ids of one mismatch class and exit")
	land := flag.String("land", "data/land-50m.json", "world-atlas land TopoJSON for the land-in-ocean class")
	enrichDir := flag.String("year-enrich", "data/.wikicache/year-enrich", "retired year-enrich cache directory")
	phasesPath := flag.String("phases", "data/phases.json", "replay file checked for orphan keys by -mismatch")
	refsPath := flag.String("references", "data/references.json", "references file checked for orphan keys by -mismatch")
	warsPath := flag.String("wars", "data/wars.json",
		"war registry whose spans the war-outside-span class checks")
	scenes := flag.Bool("scenes", false, "check every curated scene and its rows and exit")
	scenesDir := flag.String("scenes-dir", "data/scenes", "folder of curated scenes, one folder per battle")
	publicDir := flag.String("scenes-public", "web/public/scenes", "folder of scene clips and audio manifests")
	shift := flag.String("shift", "", "with -scenes, move a chapter's times from a sentence: <chapter>:<sentence>=+ms")
	rowsIn := flag.String("rows-in", "", "draft rows file to check and write with -to, then exit")
	rowsTo := flag.String("to", "", "with -rows-in, the battle's scene folder to write rows.json into")
	flag.Parse()

	if *rowsIn != "" {
		if err := runRowsIn(*rowsIn, *rowsTo); err != nil {
			log.Fatalf("rows-in: %v", err)
		}
		return
	}

	if *scenes {
		if err := runScenes(*dbPath, *scenesDir, *publicDir, *shift); err != nil {
			log.Fatalf("scenes: %v", err)
		}
		return
	}

	if *mismatch || *mismatchIDs != "" {
		err := runMismatch(*dbPath, *land, *enrichDir, *phasesPath, *refsPath, *warsPath, *mismatchIDs)
		if err != nil {
			log.Fatalf("mismatch report: %v", err)
		}
		return
	}

	if *out == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			log.Fatalf("locate home dir: %v", err)
		}
		stamp := time.Now().Format("20060102")
		*out = filepath.Join(home, "Downloads", "battlesight-quality-"+stamp+".md")
	}

	database, err := db.OpenReadOnly(*dbPath)
	if err != nil {
		log.Fatalf("open database: %v", err)
	}
	defer database.Close()

	ctx := context.Background()
	rep, err := quality.Compute(ctx, database)
	if err != nil {
		log.Fatalf("compute quality: %v", err)
	}

	f, err := os.Create(*out)
	if err != nil {
		log.Fatalf("create %s: %v", *out, err)
	}
	defer f.Close()
	if err := quality.WriteMarkdown(f, rep); err != nil {
		log.Fatalf("write markdown: %v", err)
	}

	fmt.Printf("scored %d battles; avg %.1f / 100\n", rep.Total, rep.Average)
	fmt.Printf("excellent: %d | good: %d | thin: %d | stub: %d\n",
		rep.Distribution["excellent"], rep.Distribution["good"],
		rep.Distribution["thin"], rep.Distribution["stub"])
	fmt.Printf("report written to %s\n", *out)
}

// runMismatch prints the mismatch report, or the ids of one class when class is set.
func runMismatch(dbPath, landPath, enrichDir, phasesPath, refsPath, warsPath, class string) error {
	database, err := db.OpenReadOnly(dbPath)
	if err != nil {
		return err
	}
	defer database.Close()

	in, err := importer.LoadAuditInput(context.Background(), database, battles.DocumentedCondition(), enrichDir)
	if err != nil {
		return err
	}
	if landPath != "" {
		mask, err := importer.LoadLandMask(landPath)
		if err != nil {
			return err
		}
		in.Land = mask
	}
	if warsPath != "" {
		wars := battles.NewWars()
		if _, err := wars.Load(warsPath); err != nil {
			return err
		}
		in.WarSpans = importer.WarSpans(wars.All())
	}
	if in.ReplayIDs, err = importer.LoadJSONKeys(phasesPath); err != nil {
		return err
	}
	if in.ReferenceIDs, err = importer.LoadJSONKeys(refsPath); err != nil {
		return err
	}

	classes := importer.Mismatches(in)
	if class != "" {
		for _, c := range classes {
			if c.Key != class {
				continue
			}
			if c.NA != "" {
				return fmt.Errorf("class %s not computed: %s", class, c.NA)
			}
			for _, id := range c.IDs {
				fmt.Println(id)
			}
			return nil
		}
		return fmt.Errorf("unknown class %q", class)
	}
	fmt.Printf("mismatch report: %d battles, %d side rows\n", len(in.Rows), len(in.Sides))
	for _, c := range classes {
		if c.NA != "" {
			fmt.Printf("%-26s %6s  %s (%s)\n", c.Key, "n/a", c.Desc, c.NA)
			continue
		}
		fmt.Printf("%-26s %6d  %s\n", c.Key, len(c.IDs), c.Desc)
	}
	return nil
}

// runScenes applies a shift when one is given, then checks every scene. It fails when any scene
// breaks a rule.
func runScenes(dbPath, dir, publicDir, shift string) error {
	if shift != "" {
		sh, err := battles.ParseShift(shift)
		if err != nil {
			return err
		}
		id, err := sceneWithChapter(dir, sh.Chapter)
		if err != nil {
			return err
		}
		if err := battles.ShiftSceneFile(dir, id, sh); err != nil {
			return err
		}
		fmt.Printf("shifted %s from sentence %d by %+d ms\n", sh.Chapter, sh.Sentence, sh.Ms)
	}
	reports, err := battles.CheckScenes(dir, publicDir, catalogPoints(dbPath))
	if err != nil {
		return err
	}
	bad := 0
	for _, r := range reports {
		fmt.Printf("%s: %d problems\n", r.BattleID, len(r.Problems))
		for _, p := range r.Problems {
			fmt.Printf("  %s\n", p)
		}
		bad += len(r.Problems)
	}
	if bad > 0 {
		return fmt.Errorf("%d problems in %d scenes", bad, len(reports))
	}
	return nil
}

// runRowsIn checks a draft rows file and writes it into the folder, or refuses it by rule.
func runRowsIn(draft, dir string) error {
	if dir == "" {
		return fmt.Errorf("-rows-in needs -to <folder>")
	}
	problems, err := battles.ImportRows(draft, dir)
	if err != nil {
		return err
	}
	for _, p := range problems {
		fmt.Printf("  %s\n", p)
	}
	if len(problems) > 0 {
		return fmt.Errorf("refused %s: %d problems", draft, len(problems))
	}
	fmt.Printf("wrote %s\n", filepath.Join(dir, "rows.json"))
	return nil
}

// sceneWithChapter returns the battle id of the one scene holding the chapter.
func sceneWithChapter(dir, chapter string) (string, error) {
	paths, err := filepath.Glob(filepath.Join(dir, "*", "scene.json"))
	if err != nil {
		return "", err
	}
	var found []string
	for _, p := range paths {
		sc, ok, err := battles.ReadScene(p)
		if err != nil {
			return "", err
		}
		if !ok {
			continue
		}
		for _, ch := range sc.Chapters {
			if ch.ID == chapter {
				found = append(found, sc.BattleID)
			}
		}
	}
	if len(found) != 1 {
		return "", fmt.Errorf("chapter %q is in %d scenes, want 1", chapter, len(found))
	}
	return found[0], nil
}

// catalogPoints returns a lookup of each battle's catalog point from the database. A database
// that does not open is logged and the catalog distance check is skipped.
func catalogPoints(dbPath string) battles.CatalogFunc {
	database, err := db.OpenReadOnly(dbPath)
	if err != nil {
		log.Printf("catalog check skipped: %v", err)
		return nil
	}
	store := battles.NewStore(database)
	return func(id string) *battles.LatLon {
		b, ok, err := store.ByID(context.Background(), id)
		if err != nil || !ok || (b.Lat == 0 && b.Lng == 0) {
			return nil
		}
		return &battles.LatLon{b.Lat, b.Lng}
	}
}
