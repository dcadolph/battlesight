package battles

import (
	"context"
	"slices"
)

// nextInWar returns the next battle by date in b's own war that the catalog has checked by hand
// and can play, or nil when there is none.
func (h *Handler) nextInWar(ctx context.Context, b Battle) (*NextBattle, error) {
	if b.War == "" {
		return nil, nil
	}
	o, err := h.order(ctx, b.War, orderScopeOwn)
	if err != nil {
		return nil, err
	}
	battles := make([]Battle, 0, len(o.byID))
	for _, c := range o.byID {
		battles = append(battles, c)
	}
	var partOf []string
	if sc, ok := h.scenes.Get(b.ID); ok {
		partOf = sc.PartOf
	}
	n, ok := NextByDate(b, battles, partOf...)
	if !ok {
		return nil, nil
	}
	return &NextBattle{
		ID: n.ID, Name: n.Name, Year: n.Year, Date: n.Date, HasReplay: n.HasReplay,
		HasSchematic: n.HasSchematic, Reason: reasonLine(b, n),
	}, nil
}

// NextByDate returns the battle that comes next after b by date among battles: one of b's own war,
// checked by hand, with a replay or a schematic to play, dated to the day, that starts after b
// starts, or on the same day and ends later. Ties go to the earlier end, then the lower id. A
// record dated to the year only is never chosen and never chooses, since its day is not known. A
// battle in partOf, the ids of the larger battles b was part of, is never chosen.
func NextByDate(b Battle, battles []Battle, partOf ...string) (Battle, bool) {
	from := newOrderItem(b)
	if b.War == "" || from.yearOnly {
		return Battle{}, false
	}
	var best orderItem
	found := false
	for _, c := range battles {
		plays := c.HasReplay || c.HasSchematic
		if c.ID == b.ID || c.War != b.War || !c.Verified || !plays || slices.Contains(partOf, c.ID) {
			continue
		}
		it := newOrderItem(c)
		if it.yearOnly || !laterItem(it, from) {
			continue
		}
		if !found || laterItem(best, it) {
			best, found = it, true
		}
	}
	return best.b, found
}

// laterItem reports whether a comes after b by start, then end, then id.
func laterItem(a, b orderItem) bool {
	if a.start != b.start {
		return a.start > b.start
	}
	if a.end != b.end {
		return a.end > b.end
	}
	return a.b.ID > b.b.ID
}
