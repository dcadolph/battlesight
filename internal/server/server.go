package server

import (
	"compress/gzip"
	"context"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/dcadolph/battlesight/internal/battles"
	"github.com/dcadolph/battlesight/internal/db"
	"github.com/dcadolph/battlesight/internal/importer"
)

// Config holds server configuration.
type Config struct {
	// Port is the TCP port to listen on.
	Port int
	// DBPath is the path to the SQLite database file.
	DBPath string
	// SeedPath is an optional path to a JSON file to seed the database on startup.
	SeedPath string
	// PhasesPath is the path to the battle replay JSON file.
	PhasesPath string
	// WarsPath is an optional path to a JSON file of curated war narratives
	// (Outcome, Aftermath, KeyTerms). Wars without an entry still get
	// computed stats; this file only adds curated prose on top.
	WarsPath string
	// ScenesPath is the folder of curated scenes, one folder per battle. Empty skips scenes.
	ScenesPath string
	// StaticDir is an optional path to the built frontend (web/dist). When it
	// points at an existing directory, the server serves those assets on all
	// non-API routes with an index.html fallback for client-side routing. Left
	// empty or missing in development, where Vite serves the frontend directly.
	StaticDir string
}

// Run starts the HTTP server and blocks until it exits.
func Run(cfg Config) error {
	database, err := db.Open(cfg.DBPath)
	if err != nil {
		return fmt.Errorf("open database: %w", err)
	}
	defer database.Close()

	if cfg.SeedPath != "" {
		count, err := importer.ImportJSON(context.Background(), database, cfg.SeedPath)
		if err != nil {
			return fmt.Errorf("seed database: %w", err)
		}
		if count > 0 {
			log.Printf("seeded %d battles from %s", count, cfg.SeedPath)
		}
	}

	// Re-parse date_start / date_end for every row using the current
	// ParseDateRange. Idempotent; rewrites only rows that disagree. This is
	// where chronological order comes from for both curated and
	// Wikidata-imported battles, so any fix to the parser propagates the
	// next time the server starts without needing a full data re-import.
	if updated, err := importer.MigrateDates(context.Background(), database); err != nil {
		return fmt.Errorf("migrate dates: %w", err)
	} else if updated > 0 {
		log.Printf("repaired date_start/date_end for %d battles", updated)
	}

	// Wars load before Cleanse because Cleanse files rows under the
	// canonical war names and aliases that wars.json defines.
	wars := battles.NewWars()
	if cfg.WarsPath != "" {
		n, err := wars.Load(cfg.WarsPath)
		if err != nil {
			log.Printf("warning: failed to load wars narratives from %s: %v", cfg.WarsPath, err)
		} else if n > 0 {
			log.Printf("loaded %d war narratives from %s", n, cfg.WarsPath)
		}
		go wars.Watch(context.Background(), cfg.WarsPath, time.Second)
	}

	// Cleanse: strip wiki/HTML markup leftovers, back-fill missing date
	// strings, align off-by-one BC years to the prose date, recompute era,
	// fill war-less rows from their sources, canonicalise war-name spelling
	// variants and aliases, drop rows Wikidata says are not battles, and merge
	// duplicate Wikipedia rows. Idempotent. Drives the audit error count
	// toward zero on every start.
	warNames := importer.WarNames{Keys: wars.Names(), Aliases: wars.Aliases(),
		Spans: importer.WarSpans(wars.All())}
	if rep, err := importer.Cleanse(context.Background(), database, warNames); err != nil {
		return fmt.Errorf("cleanse data: %w", err)
	} else if rep.Total() > 0 {
		log.Printf("cleansed data: %d battle text, %d sides, %d missing-date backfilled, %d dates normalized, "+
			"%d reconciled with Wikidata, %d years aligned, %d years derived, %d eras recomputed, "+
			"%d blank sides dropped, %d unsourced wars cleared, %d wars filled, %d war spans reconciled, "+
			"%d unsourced years zeroed, %d war-name variants merged, "+
			"%d war aliases applied, "+
			"%d non-battles dropped, %d twins merged, %d duplicates removed",
			rep.BattleTextFixed, rep.SideTextFixed, rep.MissingDatesBackfilled, rep.DateStringsNormalised,
			rep.SourceDatesReconciled, rep.YearsAligned, rep.YearsDerived, rep.ErasRecomputed,
			rep.BlankSidesDropped, rep.WarsCleared, rep.WarsFilled, rep.WarSpansReconciled,
			rep.UnsourcedYearsZeroed, rep.WarNamesCanonicalised, rep.WarAliasesApplied,
			rep.NonBattlesDropped, rep.TwinsMerged, rep.DuplicatesRemoved)
	}

	replays := battles.NewReplays()
	if cfg.PhasesPath != "" {
		n, err := replays.Load(cfg.PhasesPath)
		if err != nil {
			log.Printf("warning: failed to load phases from %s: %v", cfg.PhasesPath, err)
		} else if n > 0 {
			log.Printf("loaded %d battle replays from %s", n, cfg.PhasesPath)
		}
		// Hot-reload phases.json on edit. Lets curators iterate on battle
		// content without restarting the server, save the file, reload the
		// browser, see the change. The poll interval is 1s.
		go replays.Watch(context.Background(), cfg.PhasesPath, time.Second)
	}

	scenes := battles.NewScenes()
	if cfg.ScenesPath != "" {
		n, err := scenes.Load(cfg.ScenesPath)
		if err != nil {
			log.Printf("warning: failed to load scenes from %s: %v", cfg.ScenesPath, err)
		} else if n > 0 {
			log.Printf("loaded %d scenes from %s", n, cfg.ScenesPath)
		}
		go scenes.Watch(context.Background(), cfg.ScenesPath, time.Second)
	}

	store := battles.NewStore(database)

	stats, err := store.Stats(context.Background(), wars)
	if err != nil {
		return fmt.Errorf("load stats: %w", err)
	}
	log.Printf("database has %d battles (%d verified, %d with replays)",
		stats.TotalBattles, stats.VerifiedBattles, replays.Count())

	mux := http.NewServeMux()

	bh := battles.NewHandler(store, replays, wars).WithScenes(scenes)
	bh.RegisterRoutes(mux)

	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		w.Write([]byte(`{"status":"ok"}`))
	})

	if cfg.StaticDir != "" {
		if info, err := os.Stat(cfg.StaticDir); err == nil && info.IsDir() {
			mux.Handle("/", staticHandler(cfg.StaticDir))
			log.Printf("serving frontend from %s", cfg.StaticDir)
		} else {
			log.Printf("static dir %s not found, skipping frontend serving", cfg.StaticDir)
		}
	}

	addr := fmt.Sprintf(":%d", cfg.Port)
	log.Printf("listening on %s", addr)

	srv := &http.Server{
		Addr:              addr,
		Handler:           withGzip(withCORS(mux)),
		ReadHeaderTimeout: 10 * time.Second,
	}
	return srv.ListenAndServe()
}

// immutableCache is the Cache-Control for build output under /assets/. Vite
// puts a content hash in every file name there, so a file never changes.
const immutableCache = "public, max-age=31536000, immutable"

// oldPages maps the retired standalone Gettysburg pages to the same chapter in the app.
var oldPages = map[string]string{
	"/gettysburg/home.html":    "#b=gettysburg-1863&replay=1",
	"/gettysburg/july1.html":   "#b=gettysburg-1863&replay=1&ch=july1-morning",
	"/gettysburg/pickett.html": "#b=gettysburg-1863&replay=1&ch=picketts-charge",
}

// oldPageTarget returns where a retired page now lives, keeping the request's query, and
// whether the path is one.
func oldPageTarget(u *url.URL) (string, bool) {
	hash, ok := oldPages[u.Path]
	if !ok {
		return "", false
	}
	target := "/"
	if u.RawQuery != "" {
		target += "?" + u.RawQuery
	}
	return target + hash, true
}

// staticHandler serves the built frontend from dir. Requests that resolve to an
// existing file are served as-is; anything else falls back to index.html so the
// single-page app can handle client-side routes and deep links. Hashed assets
// are cached for a year, and index.html is revalidated on every load so a
// deploy reaches the next visit.
func staticHandler(dir string) http.Handler {
	fs := http.FileServer(http.Dir(dir))
	index := filepath.Join(dir, "index.html")
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Unmatched API routes must 404, not fall through to index.html.
		// Returning HTML here would break clients that parse the body as JSON.
		if strings.HasPrefix(r.URL.Path, "/api/") {
			http.NotFound(w, r)
			return
		}
		if target, ok := oldPageTarget(r.URL); ok {
			http.Redirect(w, r, target, http.StatusMovedPermanently)
			return
		}
		path := filepath.Join(dir, filepath.Clean(r.URL.Path))
		if info, err := os.Stat(path); err == nil && !info.IsDir() {
			if strings.HasPrefix(r.URL.Path, "/assets/") {
				w.Header().Set("Cache-Control", immutableCache)
			}
			fs.ServeHTTP(w, r)
			return
		}
		w.Header().Set("Cache-Control", "no-cache")
		http.ServeFile(w, r, index)
	})
}

// withCORS adds permissive CORS headers for local development.
// In production the API is same-origin via the Vite proxy or static asset
// pipeline; CORS here is a safety net for ad hoc clients and integrations.
func withCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		w.Header().Add("Vary", "Origin")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// gzipResponseWriter wraps an http.ResponseWriter and transparently gzips
// every byte written. WriteHeader is overridden to strip any Content-Length
// the inner handler may have set, since the compressed length will differ.
type gzipResponseWriter struct {
	http.ResponseWriter
	// gz compresses the body.
	gz *gzip.Writer
	// noBody is set when the status forbids a body, so no gzip stream is sent.
	noBody bool
}

// Write delegates to the underlying gzip writer.
func (g *gzipResponseWriter) Write(p []byte) (int, error) {
	if g.noBody {
		return g.ResponseWriter.Write(p)
	}
	return g.gz.Write(p)
}

// WriteHeader strips any Content-Length the inner handler set since the
// compressed length will differ from the raw byte count. A status that
// carries no body, such as 304, is sent without Content-Encoding.
func (g *gzipResponseWriter) WriteHeader(status int) {
	if status == http.StatusNotModified || status == http.StatusNoContent || status < http.StatusOK {
		g.noBody = true
		g.Header().Del("Content-Encoding")
	}
	g.Header().Del("Content-Length")
	g.ResponseWriter.WriteHeader(status)
}

// close finishes the gzip stream unless the status forbade a body.
func (g *gzipResponseWriter) close() {
	if g.noBody {
		return
	}
	if err := g.gz.Close(); err != nil {
		log.Printf("gzip writer close: %v", err)
	}
}

// withGzip compresses response bodies when the client advertises gzip in
// Accept-Encoding. JSON payloads from the list endpoints compress 8-10x,
// which is the difference between a 17 MB initial fetch and a 2 MB one.
// OPTIONS preflight requests bypass the wrapper since they have no body.
func withGzip(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodOptions {
			next.ServeHTTP(w, r)
			return
		}
		if !strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
			next.ServeHTTP(w, r)
			return
		}
		w.Header().Set("Content-Encoding", "gzip")
		w.Header().Add("Vary", "Accept-Encoding")

		gw := &gzipResponseWriter{ResponseWriter: w, gz: gzip.NewWriter(w)}
		defer gw.close()
		next.ServeHTTP(gw, r)
	})
}

// Compile-time guarantee that gzip's Writer satisfies io.WriteCloser so
// callers can rely on Close to flush the trailer.
var _ io.WriteCloser = (*gzip.Writer)(nil)
