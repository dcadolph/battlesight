package battles

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Handler serves the battle API endpoints.
type Handler struct {
	// store is the battle data store.
	store *Store
	// replays is the in-memory phase registry.
	replays *Replays
	// wars is the in-memory curated war narrative registry. Optional.
	wars *Wars
	// scenes is the in-memory curated scene registry. Never nil.
	scenes *Scenes
	// cache holds the encoded stats and lean list responses.
	cache responseCache
	// orders holds built war orders for the order route and each battle's next pointer.
	orders orderCache
	// flagsOnce guards the one read of the catalog's flag names.
	flagsOnce sync.Once
	// flags holds the catalog's flag names, which generated narration drops.
	flags FlagNames
}

// NewHandler creates a handler backed by the given store and replay registry.
// A nil replay registry is treated as empty. A nil wars registry yields
// summaries with computed stats only (no curated narrative).
func NewHandler(store *Store, replays *Replays, wars *Wars) *Handler {
	if store == nil {
		panic("battles.NewHandler: store required")
	}
	if replays == nil {
		replays = NewReplays()
	}
	if wars == nil {
		wars = NewWars()
	}
	return &Handler{store: store, replays: replays, wars: wars, scenes: NewScenes()}
}

// WithScenes serves the given scene registry and returns the handler. A nil registry is
// treated as empty.
func (h *Handler) WithScenes(scenes *Scenes) *Handler {
	if scenes == nil {
		scenes = NewScenes()
	}
	h.scenes = scenes
	return h
}

// RegisterRoutes mounts battle endpoints on the given mux.
func (h *Handler) RegisterRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/battles/search", h.searchBattles)
	mux.HandleFunc("GET /api/battles/stats", h.stats)
	mux.HandleFunc("GET /api/battles/featured", h.featured)
	mux.HandleFunc("GET /api/battles/replays", h.replayList)
	mux.HandleFunc("GET /api/battles/{id}/replay", h.getReplay)
	mux.HandleFunc("GET /api/battles/{id}/scene", h.getScene)
	mux.HandleFunc("GET /api/battles/{id}", h.getBattle)
	mux.HandleFunc("GET /api/battles", h.listBattles)
	mux.HandleFunc("GET /api/wars/summary", h.warSummary)
	mux.HandleFunc("GET /api/wars/current", h.currentWars)
	mux.HandleFunc("GET /api/wars/order", h.warOrderRoute)
	mux.HandleFunc("GET /api/people/battles", h.battlesByCommander)
}

// battlesByCommander returns every battle attributed to a named commander
// in chronological order, tagged with whether they led a side or merely
// participated. Powers the "all battles by Napoleon" / "all battles by
// Patton" discovery flow.
func (h *Handler) battlesByCommander(w http.ResponseWriter, r *http.Request) {
	name := r.URL.Query().Get("name")
	if name == "" {
		writeError(w, http.StatusBadRequest, "name parameter required")
		return
	}
	limit := queryInt(r.URL.Query(), "limit")
	offset := queryInt(r.URL.Query(), "offset")
	battles, roles, total, err := h.store.BattlesByCommander(r.Context(), name, limit, offset)
	if err != nil {
		log.Printf("commander search failed for %q: %v", name, err)
		writeError(w, http.StatusInternalServerError, "commander search failed")
		return
	}
	h.markTier(battles)
	roleFilter := r.URL.Query().Get("role")
	out := make([]CommanderBattle, 0, len(battles))
	for i, b := range battles {
		role := "participated"
		if i < len(roles) {
			role = roles[i]
		}
		if roleFilter != "" && roleFilter != role {
			continue
		}
		out = append(out, CommanderBattle{Battle: b, Role: role})
	}
	writeJSON(w, http.StatusOK, CommanderResponse{
		Name:    name,
		Battles: out,
		Total:   total,
		Limit:   limit,
		Offset:  offset,
	})
}

// warSummary returns aggregate stats and optional curated narrative for the
// war named in the ?name=... query string.
func (h *Handler) warSummary(w http.ResponseWriter, r *http.Request) {
	name := r.URL.Query().Get("name")
	if name == "" {
		writeError(w, http.StatusBadRequest, "war name required")
		return
	}
	sum, err := SummarizeWar(r.Context(), h.store, h.wars, name)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to summarize war")
		return
	}
	if sum.BattleCount == 0 {
		writeError(w, http.StatusNotFound, "no battles found for that war")
		return
	}
	writeJSON(w, http.StatusOK, sum)
}

// listBattles returns battles matching optional filter parameters. The lean
// projection is what every page load fetches, so it is served from the cache.
func (h *Handler) listBattles(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	if q.Get("lean") == "1" || q.Get("lean") == "true" {
		h.serveCached(w, r, "list?"+q.Encode(), "failed to list battles", func() (any, error) {
			return h.listResponse(r.Context(), q, true)
		})
		return
	}
	resp, err := h.listResponse(r.Context(), q, false)
	if err != nil {
		log.Printf("failed to list battles: %v", err)
		writeError(w, http.StatusInternalServerError, "failed to list battles")
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

// listResponse builds the list response for the filter in q, projected to
// LeanBattle when lean is set.
func (h *Handler) listResponse(ctx context.Context, q url.Values, lean bool) (any, error) {
	f := Filter{
		Era:            q.Get("era"),
		War:            q.Get("war"),
		BattleType:     q.Get("battleType"),
		YearMin:        queryInt(q, "yearMin"),
		YearMax:        queryInt(q, "yearMax"),
		Limit:          queryInt(q, "limit"),
		Offset:         queryInt(q, "offset"),
		IncludeNoCoord: q.Get("includeNoCoord") == "1",
		Quality:        q.Get("quality"),
	}

	// The reconstructed tier is a strict subset defined by the replays
	// registry; constrain to that ID set before hitting the store.
	if f.Quality == "reconstructed" {
		f.IDs = h.replays.IDs()
		if len(f.IDs) == 0 {
			return ListResponse{Battles: []Battle{}, Total: 0, Limit: f.Limit, Offset: f.Offset}, nil
		}
	}

	results, total, err := h.store.List(ctx, f)
	if err != nil {
		return nil, err
	}
	if results == nil {
		results = []Battle{}
	}
	h.markTier(results)

	limit := f.Limit
	if limit < 0 {
		limit = 0
	}

	// The lean projection carries only the fields the globe view reads. It
	// cuts the full-dataset payload from about 17 MB to about 3 MB and the
	// client's parse time with it. The dossier still calls /api/battles/{id}
	// for the full record on demand.
	if lean {
		out := make([]LeanBattle, len(results))
		for i, b := range results {
			out[i] = LeanFromBattle(b)
		}
		return LeanListResponse{Battles: out, Total: total, Limit: limit, Offset: f.Offset}, nil
	}
	return ListResponse{Battles: results, Total: total, Limit: limit, Offset: f.Offset}, nil
}

// searchBattles performs full-text search.
func (h *Handler) searchBattles(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query().Get("q")
	if q == "" {
		writeError(w, http.StatusBadRequest, "query parameter 'q' required")
		return
	}

	limit := queryInt(r.URL.Query(), "limit")
	if limit <= 0 {
		limit = 50
	}
	offset := queryInt(r.URL.Query(), "offset")

	results, total, err := h.store.Search(r.Context(), q, limit, offset)
	if err != nil {
		log.Printf("search failed for query %q: %v", q, err)
		writeError(w, http.StatusInternalServerError, "search failed")
		return
	}
	if results == nil {
		results = []Battle{}
	}
	h.markTier(results)

	writeJSON(w, http.StatusOK, ListResponse{
		Battles: results,
		Total:   total,
		Limit:   limit,
		Offset:  offset,
	})
}

// stats returns aggregate counts for the filter UI, served from the cache.
func (h *Handler) stats(w http.ResponseWriter, r *http.Request) {
	h.serveCached(w, r, "stats", "failed to load stats", func() (any, error) {
		s, err := h.store.Stats(r.Context(), h.wars)
		if err != nil {
			return nil, err
		}
		s.ReplayCount = h.replays.Count()
		return s, nil
	})
}

// getBattle returns a single battle by ID.
func (h *Handler) getBattle(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")

	battle, ok, err := h.store.ByID(r.Context(), id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load battle")
		return
	}
	if !ok {
		writeError(w, http.StatusNotFound, "battle not found")
		return
	}
	one := []Battle{battle}
	h.markTier(one)
	next, err := h.nextBattle(r.Context(), one[0])
	if err != nil {
		log.Printf("failed to find the battle after %s: %v", id, err)
	}
	one[0].Next = next
	inWar, err := h.nextInWar(r.Context(), one[0])
	if err != nil {
		log.Printf("failed to find the next battle by date after %s: %v", id, err)
	}
	one[0].NextInWar = inWar
	if n, ok := h.wars.Get(one[0].War); ok {
		one[0].WarShort = n.Short
	}
	writeJSON(w, http.StatusOK, one[0])
}

// getReplay returns the phase data for a battle. If no hand-crafted replay
// exists, falls back to a schematic auto-generated one built from the
// battle's sides/commander/casualty metadata.
func (h *Handler) getReplay(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if rep, ok := h.replays.Get(id); ok {
		writeJSON(w, http.StatusOK, rep)
		return
	}

	battle, ok, err := h.store.ByID(r.Context(), id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load battle")
		return
	}
	if !ok {
		writeError(w, http.StatusNotFound, "battle not found")
		return
	}

	rep, ok := GenerateReplay(battle, h.flagNames())
	if !ok {
		// GenerateReplay returns false either because the battle has no
		// sides data to schematize or because schematization itself failed.
		// Log so silent schematic gaps in the data surface in the operator
		// log instead of looking like 404s to the client.
		log.Printf("replay: no schematic for %q (sides=%d)", battle.ID, len(battle.Sides))
		writeError(w, http.StatusNotFound, "no replay available for this battle")
		return
	}
	writeJSON(w, http.StatusOK, rep)
}

// getScene returns a battle's curated scene, or 404 when it has none.
func (h *Handler) getScene(w http.ResponseWriter, r *http.Request) {
	sc, ok := h.scenes.Get(r.PathValue("id"))
	if !ok {
		writeError(w, http.StatusNotFound, "no scene for this battle")
		return
	}
	writeJSON(w, http.StatusOK, sc)
}

// flagNames returns the catalog's flag names, read from the store on first
// use. A failed read is logged and leaves the list empty, so generated
// narration still drops the flag names of a battle's own sides.
func (h *Handler) flagNames() FlagNames {
	h.flagsOnce.Do(func() {
		names, err := h.store.SideNames(context.Background())
		if err != nil {
			log.Printf("replay: read side names for flag list: %v", err)
			return
		}
		h.flags = NewFlagNames(names)
	})
	return h.flags
}

// replayList returns the list of battle IDs that have a phased replay.
func (h *Handler) replayList(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"ids":   h.replays.IDs(),
		"count": h.replays.Count(),
	})
}

// featured returns a single curated battle to show on first load. Prefers
// battles with a hand-crafted replay so cold visitors immediately see the
// product's killer feature. Falls back to any verified battle.
func (h *Handler) featured(w http.ResponseWriter, r *http.Request) {
	day := int(time.Now().UTC().Unix() / secondsPerDay)
	if id := featuredOn(day, h.replays.Has); id != "" {
		battle, ok, err := h.store.ByID(r.Context(), id)
		if err == nil && ok {
			one := []Battle{battle}
			h.markTier(one)
			writeJSON(w, http.StatusOK, one[0])
			return
		}
	}

	// Fallback: any verified battle.
	battle, ok, err := h.store.RandomVerified(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load featured")
		return
	}
	if !ok {
		writeError(w, http.StatusNotFound, "no featured battle available")
		return
	}
	one := []Battle{battle}
	h.markTier(one)
	writeJSON(w, http.StatusOK, one[0])
}

// markTier sets HasReplay, HasScene, HasSchematic, and Tier on each battle in the slice.
// HasSchematic is true when the battle has no hand-crafted replay and
// GenerateReplay can build one; it lets the UI surface an auto-generated
// tactical view. Tier captures
// the trust contract: reconstructed (phase replay), documented (curated or
// non-curated with full data), indexed (sparse Wikidata).
func (h *Handler) markTier(battles []Battle) {
	for i := range battles {
		battles[i].HasScene = h.scenes.Has(battles[i].ID)
		// A curated scene is a hand-built replay too, so a battle with only a scene still opens one.
		battles[i].HasReplay = h.replays.Has(battles[i].ID) || battles[i].HasScene
		if !battles[i].HasReplay && CanGenerateReplay(battles[i]) {
			battles[i].HasSchematic = true
		}
		battles[i].Tier = classifyTier(battles[i])
	}
}

// classifyTier returns the data-quality tier for a battle. The order is
// strict: reconstructed beats documented beats indexed.
func classifyTier(b Battle) string {
	if b.HasReplay {
		return "reconstructed"
	}
	if b.Verified {
		return "documented"
	}
	if len(b.Sides) > 0 && isTrustedWar(b.War) {
		return "documented"
	}
	return "indexed"
}

// isTrustedWar mirrors the SQL trustedWarSQL predicate so Go-side
// classification matches the store-side filter.
func isTrustedWar(war string) bool {
	if war == "" {
		return true
	}
	if len(war) > 120 {
		return false
	}
	for _, bad := range []string{"|", "{", "}", "=", "image", "<", ">"} {
		if strings.Contains(war, bad) {
			return false
		}
	}
	return true
}

// featuredIDs is the hand list the landing features, one battle a day in turn. Every
// visitor sees the same battle all day.
var featuredIDs = []string{ //nolint:gochecknoglobals // Not modified.
	"gettysburg-1863",
	"waterloo-1815",
	"cannae-216bc",
	"kyiv-2022",
	"normandy-1944",
	"stalingrad-1942",
	"midway-1942",
}

// secondsPerDay is the length of the featured battle's turn.
const secondsPerDay = 24 * 60 * 60

// featuredOn returns the featured battle for a day counted from the Unix epoch, moving on
// to the next listed battle when one has no replay loaded. Empty when none has.
func featuredOn(day int, has func(string) bool) string {
	n := len(featuredIDs)
	for i := range n {
		id := featuredIDs[((day+i)%n+n)%n]
		if has(id) {
			return id
		}
	}
	return ""
}

// writeJSON encodes v as JSON and writes it to the response. Encode errors
// are logged because the headers have already been written by the time the
// encoder fails, so there is no clean way to send a 500 to the client.
func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(v); err != nil {
		log.Printf("json encode failed: %v", err)
	}
}

// writeError writes a JSON error response.
func writeError(w http.ResponseWriter, status int, msg string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(map[string]string{"error": msg}); err != nil {
		log.Printf("json encode failed for error %q: %v", msg, err)
	}
}

// queryInt reads an integer query parameter, returning 0 if absent. Parse
// errors are logged so malformed inputs like ?limit=foo do not silently
// degrade to the default behavior; the caller still gets 0 to keep the
// request flowing, but the operator sees the bad input in the log.
func queryInt(q interface{ Get(string) string }, key string) int {
	v := q.Get(key)
	if v == "" {
		return 0
	}
	n, err := strconv.Atoi(v)
	if err != nil {
		log.Printf("queryInt: bad value for %q: %q", key, v)
		return 0
	}
	return n
}
