// Command planput prints the bodies of a battle's plan as they lie on the ground, in a scene key's
// own terms, so every body of the scene takes the plan's one slide and one turn.
//
// A plan is drawn in meters about a point on a river's bank, and its placing comes from
// scripts/fit_plan.py. planput prints each body's keys as JSON, one key to a line, with the camps
// and crossings first.
//
// Usage:
//
//	go run ./cmd/planput -plan data/scenes/<battle id>/plan.json
package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"log"
	"maps"
	"os"
	"slices"
	"strconv"

	"github.com/dcadolph/battlesight/internal/battles"
)

func main() {
	path := flag.String("plan", "", "plan file to lay on the ground")
	flag.Parse()
	if *path == "" {
		flag.Usage()
		os.Exit(2)
	}
	plan, ok, err := battles.ReadPlan(*path)
	if err != nil {
		log.Fatalf("read: %v", err)
	}
	if !ok {
		log.Fatalf("read: no plan at %s", *path)
	}
	if err := put(os.Stdout, plan); err != nil {
		log.Fatalf("print: %v", err)
	}
}

// put writes the plan's camps, crossings, and bodies as they lie on the ground.
func put(w io.Writer, p battles.Plan) error {
	point := func(kind, name string, at battles.PlanPoint) error {
		ll := p.Placing.LatLon(at)
		_, err := fmt.Fprintf(w, "%s %s: [%.6f, %.6f]\n", kind, name, ll[0], ll[1])
		return err
	}
	for _, name := range slices.Sorted(maps.Keys(p.Camps)) {
		if err := point("camp", name, p.Camps[name]); err != nil {
			return err
		}
	}
	for _, name := range slices.Sorted(maps.Keys(p.Crossings)) {
		for i, at := range p.Crossings[name] {
			if err := point("crossing", fmt.Sprintf("%s %d", name, i+1), at); err != nil {
				return err
			}
		}
	}
	for _, id := range slices.Sorted(maps.Keys(p.Units)) {
		for _, ch := range slices.Sorted(maps.Keys(p.Units[id].Keys)) {
			n, err := strconv.Atoi(ch)
			if err != nil {
				return fmt.Errorf("%s: chapter %q: %w", id, ch, err)
			}
			for _, k := range p.ChapterKeys(id, n-1) {
				line, err := json.Marshal(k)
				if err != nil {
					return fmt.Errorf("%s: chapter %s: %w", id, ch, err)
				}
				if _, err := fmt.Fprintf(w, "%s %s: %s\n", id, ch, line); err != nil {
					return err
				}
			}
		}
	}
	return nil
}
