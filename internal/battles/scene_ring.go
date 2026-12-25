package battles

// Ring is the shape the bodies of two sides take once one side has closed round the other: one body
// in the middle, and the rest as arcs round it. Each arc is a piece of the chapter and keeps its
// piece's name, colors, and pattern, so the ring reads as bodies that met.
type Ring struct {
	// ID is the ring's id in the battle's plan. No piece of the chapter shares it.
	ID string `json:"id"`
	// Come is the window in which the bodies bend from their own places into the ring. From its end
	// the ring's keys place them, and their own keys no longer do.
	Come [2]int `json:"come"`
	// Keys holds the middle's places in rising time. Len is how wide its oval is, Depth how high, and
	// Face the way its height runs.
	Keys []Key `json:"keys"`
	// Middle is the body the others stand round.
	Middle RingMiddle `json:"middle"`
	// Arcs holds the bodies round the middle, counterclockwise. Each reaches to where the next starts.
	Arcs []RingArc `json:"arcs"`
}

// RingMiddle is the body a ring has closed round.
type RingMiddle struct {
	// Piece is the id of the body, a ribbon of files.
	Piece string `json:"piece"`
	// Thins is the window in which what is left of it thins away, from its edge inward. Absent, it
	// stays.
	Thins *[2]int `json:"thins,omitempty"`
}

// RingArc is one body on a ring.
type RingArc struct {
	// Piece is the id of the body, a ribbon or a bar of troops.
	Piece string `json:"piece"`
	// From is where the arc starts, in degrees counterclockwise round the oval from its right end when
	// its height points up.
	From float64 `json:"from"`
}

// RibbonBreak is a window in which part of a close body's straight lines break into small blocks that
// turn to face outward. They stay broken after it.
type RibbonBreak struct {
	// From is when the lines start to break.
	From int `json:"from"`
	// To is when every block of the part has turned.
	To int `json:"to"`
	// Part is the stretch of the front that breaks, as two shares from 0 at the body's right end, as
	// it faces, to 1 at its left.
	Part [2]float64 `json:"part"`
	// Row is the source row the break is read from.
	Row string `json:"row,omitempty"`
	// Ruling is the owner ruling that set the break when no row does.
	Ruling string `json:"ruling,omitempty"`
}
