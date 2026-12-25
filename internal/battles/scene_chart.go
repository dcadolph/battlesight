package battles

// SizeChart sets bodies of two armies side by side, apart from the ground. The map dims under them, and
// they stand in two rows, foot above and horse below, all facing up the screen. The first side named
// stands on the left.
type SizeChart struct {
	// From is when the map starts to dim.
	From int `json:"from"`
	// To is when the chart starts to go and the map to come back.
	To int `json:"to"`
	// PersonM2 is the ground each person takes in every body, in square meters, so the sizes compare
	// by eye.
	PersonM2 float64 `json:"personM2"`
	// Bodies holds the bodies, at most one of each kind for a side.
	Bodies []SizeBody `json:"bodies"`
}

// SizeBody is one body of a size chart. It is as wide as its people and its depth make it.
type SizeBody struct {
	// Name is the name over the body.
	Name string `json:"name"`
	// Side is the side key, which sets its color.
	Side string `json:"side"`
	// Kind is foot or horse.
	Kind string `json:"kind"`
	// People is how many people it holds.
	People int `json:"people"`
	// Deep is its depth in meters, the same for both bodies of a kind.
	Deep float64 `json:"deep"`
	// At is when it comes in.
	At int `json:"at"`
	// Row is the research row its number is read from.
	Row string `json:"row,omitempty"`
	// Ruling says what is ours, such as the ground a person takes.
	Ruling string `json:"ruling,omitempty"`
}
