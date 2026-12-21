package battles

// Side represents one belligerent in a battle.
type Side struct {
	// Name is the nation, faction, or alliance.
	Name string `json:"name"`
	// Commander is the primary military leader.
	Commander string `json:"commander"`
	// Strength is the approximate force size.
	Strength string `json:"strength"`
	// Casualties is the approximate losses.
	Casualties string `json:"casualties"`
}

// Alias is an alternative name for a battle or war, optionally attributed
// to the belligerent who used the name. Sharpsburg is Antietam by another
// name; the Confederate side called it Sharpsburg after the nearest town
// and the Union called it Antietam after the creek. Both names are
// historical and both should resolve to the same record. Search and the
// dossier surface every alias so a curator who looks up the name they
// know lands on the canonical entry.
type Alias struct {
	// Name is the alternative name itself.
	Name string `json:"name"`
	// By is the belligerent (or culture, era, language) that used this
	// name. Optional. Useful for "American Civil War" / "War Between the
	// States" / "War of Northern Aggression" where the perspective matters.
	By string `json:"by,omitempty"`
}

// Reference is a book, film, documentary, or article about a battle.
type Reference struct {
	// Type is the kind of reference: book, film, documentary, article.
	Type string `json:"type"`
	// Title is the name of the work.
	Title string `json:"title"`
	// Author is the creator (author, director, etc.).
	Author string `json:"author,omitempty"`
	// Year is the publication or release year.
	Year int `json:"year,omitempty"`
	// URL is an optional link.
	URL string `json:"url,omitempty"`
	// Note is a brief description of relevance.
	Note string `json:"note,omitempty"`
}

// Battle represents a single historical battle with its location and metadata.
type Battle struct {
	// ID is a unique slug for the battle.
	ID string `json:"id"`
	// Name is the common name of the battle.
	Name string `json:"name"`
	// Aliases holds alternative names for this battle (Sharpsburg for
	// Antietam, the Field of Blackbirds for Kosovo Polje, etc.). Indexed
	// in the search corpus and rendered in the dossier so the curator
	// who looks up the name they grew up with finds the right record.
	Aliases []Alias `json:"aliases,omitempty"`
	// Year is the primary year (negative for BC).
	Year int `json:"year"`
	// Date is a human-readable date string.
	Date string `json:"date"`
	// DateStart is the ISO start date, signed for BC. A record dated to the year only holds the
	// last day of that year, and an undated record holds an empty string.
	DateStart string `json:"dateStart,omitempty"`
	// DateEnd is the ISO end date in the same form as DateStart.
	DateEnd string `json:"dateEnd,omitempty"`
	// Lat is the latitude of the battle location.
	Lat float64 `json:"lat"`
	// Lng is the longitude of the battle location.
	Lng float64 `json:"lng"`
	// Era groups the battle into a historical period.
	Era string `json:"era"`
	// War is the larger conflict this battle belongs to.
	War string `json:"war"`
	// BattleType is the kind of engagement: land, naval, siege, aerial.
	BattleType string `json:"battleType"`
	// Sides lists the belligerents.
	Sides []Side `json:"sides"`
	// Victor is the winning side's name.
	Victor string `json:"victor"`
	// Summary is a brief description of the battle.
	Summary string `json:"summary"`
	// Significance explains why this battle mattered.
	Significance string `json:"significance"`
	// References lists books, films, and other sources about this battle.
	References []Reference `json:"references,omitempty"`
	// Verified is true for hand-curated battles, false for auto-imported.
	Verified bool `json:"verified"`
	// Source identifies where this record came from: curated, wikidata, cdb90.
	Source string `json:"source,omitempty"`
	// HasReplay is true when a hand-crafted phased replay or a curated scene exists for this battle.
	HasReplay bool `json:"hasReplay"`
	// HasSchematic is true when an auto-generated replay can be produced from
	// the battle's metadata (two named sides). Always false when HasReplay is true.
	HasSchematic bool `json:"hasSchematic"`
	// HasScene is true when a curated scene exists for this battle, so its replay opens on the stage.
	HasScene bool `json:"hasScene"`
	// WikipediaTitle is the article title on en.wikipedia.org for this battle.
	WikipediaTitle string `json:"wikipediaTitle,omitempty"`
	// Tier is the data-quality tier the battle currently occupies. One of:
	//   "reconstructed" - hand-crafted phase replay exists.
	//   "documented"    - curated entry, or non-curated with clean war and sides.
	//   "indexed"       - sparse Wikidata-harvested entry; trust Wikipedia link.
	Tier string `json:"tier"`
	// Next is the battle that plays after this one in its war's order. Set only on the single
	// battle endpoint, and nil for the last battle of a war or a battle with no war.
	Next *NextBattle `json:"next,omitempty"`
	// NextInWar is the next battle by date in the same war that the catalog has checked by hand
	// and can play. Set only on the single battle endpoint, and nil when there is none.
	NextInWar *NextBattle `json:"nextInWar,omitempty"`
	// WarShort is the war's short name from its record, such as "Civil War". Set only on the
	// single battle endpoint, and empty when the record has none.
	WarShort string `json:"warShort,omitempty"`
}

// NextBattle points from a battle to the one that follows it in its war's order.
type NextBattle struct {
	// ID is the next battle's id.
	ID string `json:"id"`
	// Name is the next battle's name.
	Name string `json:"name"`
	// Year is the next battle's year.
	Year int `json:"year"`
	// Date is the next battle's human-readable date.
	Date string `json:"date"`
	// HasReplay is true when the next battle has a hand-built replay.
	HasReplay bool `json:"hasReplay"`
	// HasSchematic is true when the next battle plays as a generated replay.
	HasSchematic bool `json:"hasSchematic"`
	// Reason says when and where the next battle happens relative to this one.
	Reason string `json:"reason"`
}
