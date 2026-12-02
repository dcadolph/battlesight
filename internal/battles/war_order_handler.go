package battles

import (
	"context"
	"fmt"
	"math"
	"net/http"
	"strings"
	"sync"
)

// Order scopes. Own plays the battles filed under the war itself, and tree adds every war
// under it.
const (
	orderScopeOwn  = "own"
	orderScopeTree = "tree"
)

// WarOrderResponse is the playing order of one war.
type WarOrderResponse struct {
	// War is the war asked for.
	War string `json:"war"`
	// Scope is own or tree.
	Scope string `json:"scope"`
	// Steps lists the battles in playing order.
	Steps []OrderStep `json:"steps"`
}

// warOrder holds one war's order and the battles it was built from.
type warOrder struct {
	// version is the data the order was built from.
	version dataVersion
	// steps is the playing order.
	steps []OrderStep
	// byID maps each ordered battle's id to its record.
	byID map[string]Battle
}

// orderCache holds built war orders keyed by scope and war name. The zero value is ready.
type orderCache struct {
	// mu guards entries.
	mu sync.Mutex
	// entries maps a scope and war key to its order.
	entries map[string]warOrder
}

// warOrderRoute answers GET /api/wars/order?name=<war>&scope=own|tree.
func (h *Handler) warOrderRoute(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	name := q.Get("name")
	if name == "" {
		writeError(w, http.StatusBadRequest, "name is required")
		return
	}
	scope := q.Get("scope")
	if scope == "" {
		scope = orderScopeOwn
	}
	if scope != orderScopeOwn && scope != orderScopeTree {
		writeError(w, http.StatusBadRequest, "scope must be own or tree")
		return
	}
	key := "order?" + scope + "&" + name
	h.serveCached(w, r, key, "failed to order war", func() (any, error) {
		o, err := h.order(r.Context(), name, scope)
		if err != nil {
			return nil, err
		}
		return WarOrderResponse{War: name, Scope: scope, Steps: o.steps}, nil
	})
}

// order returns the playing order of a war, building it when the cache holds nothing current.
// It lists the same rows the war list shows: the default quality and only battles with a place.
func (h *Handler) order(ctx context.Context, name, scope string) (warOrder, error) {
	version := h.version()
	key := scope + "\x00" + name
	h.orders.mu.Lock()
	o, ok := h.orders.entries[key]
	h.orders.mu.Unlock()
	if ok && o.version == version {
		return o, nil
	}

	f := Filter{War: name}
	wars := []string{name}
	if scope == orderScopeTree {
		wars = h.wars.Tree(name)
		f = Filter{Wars: wars}
	}
	battles, _, err := h.store.List(ctx, f)
	if err != nil {
		return warOrder{}, fmt.Errorf("list war %q: %w", name, err)
	}
	h.markTier(battles)

	var pins [][]string
	for _, war := range wars {
		if n, ok := h.wars.Get(war); ok {
			pins = append(pins, n.OrderPins...)
		}
	}
	o = warOrder{version: version, steps: OrderWar(battles, pins), byID: make(map[string]Battle, len(battles))}
	for _, b := range battles {
		o.byID[b.ID] = b
	}

	h.orders.mu.Lock()
	if h.orders.entries == nil {
		h.orders.entries = make(map[string]warOrder)
	}
	h.orders.entries[key] = o
	h.orders.mu.Unlock()
	return o, nil
}

// nextBattle returns the first battle after b in its whole war's order that has something to
// play, or nil when b has no war, is not in the order, or is the last to play.
func (h *Handler) nextBattle(ctx context.Context, b Battle) (*NextBattle, error) {
	if b.War == "" {
		return nil, nil
	}
	o, err := h.order(ctx, h.wars.Root(b.War), orderScopeTree)
	if err != nil {
		return nil, err
	}
	at := -1
	for i, s := range o.steps {
		if s.ID == b.ID {
			at = i
			break
		}
	}
	if at < 0 {
		return nil, nil
	}
	for _, s := range o.steps[at+1:] {
		n := o.byID[s.ID]
		if !n.HasReplay && !n.HasSchematic {
			continue
		}
		return &NextBattle{
			ID:           n.ID,
			Name:         n.Name,
			Year:         n.Year,
			Date:         n.Date,
			HasReplay:    n.HasReplay,
			HasSchematic: n.HasSchematic,
			Reason:       reasonLine(b, n),
		}, nil
	}
	return nil, nil
}

// numberWords spells the small counts a reason line uses.
var numberWords = []string{ //nolint:gochecknoglobals // Not modified.
	"zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
	"eleven", "twelve",
}

// reasonLine says when and where to happens relative to from, e.g. "The same day, 11 km away."
// Records dated to the year only are compared by year.
func reasonLine(from, to Battle) string {
	a, b := newOrderItem(from), newOrderItem(to)
	var when string
	if a.yearOnly || b.yearOnly {
		when = countPhrase(to.Year-from.Year, "year", "The same year", "The next year")
	} else {
		gap := b.start - a.start
		switch {
		case gap < 0:
			when = "Meanwhile"
		case gap < 14:
			when = countPhrase(int(gap), "day", "The same day", "The next day")
		case gap < 56:
			when = countPhrase(int(math.Round(float64(gap)/7)), "week", "", "")
		case gap < 730:
			when = countPhrase(int(math.Round(float64(gap)/30.44)), "month", "", "")
		default:
			when = countPhrase(int(math.Round(float64(gap)/365.25)), "year", "", "")
		}
	}
	d := distanceKm(from, to)
	switch {
	case math.IsInf(d, 1):
		return when + "."
	case d < 0.5:
		return when + ", at the same place."
	}
	return when + ", " + roundKm(d) + " km away."
}

// countPhrase reads n units as "Three weeks later", or the given phrase for zero and one.
func countPhrase(n int, unit, zero, one string) string {
	switch {
	case n <= 0 && zero != "":
		return zero
	case n == 1 && one != "":
		return one
	}
	word := fmt.Sprint(n)
	if n >= 0 && n < len(numberWords) {
		word = numberWords[n]
	}
	if n != 1 {
		unit += "s"
	}
	return strings.ToUpper(word[:1]) + word[1:] + " " + unit + " later"
}

// roundKm rounds a distance to a figure fit to read aloud: whole kilometers under 100, tens
// under 1,000, and hundreds above.
func roundKm(d float64) string {
	switch {
	case d < 1:
		return "1"
	case d < 100:
		return fmt.Sprint(int(math.Round(d)))
	case d < 1000:
		return fmt.Sprint(int(math.Round(d/10) * 10))
	}
	n := int(math.Round(d/100) * 100)
	return fmt.Sprintf("%d,%03d", n/1000, n%1000)
}
