package sheetfit

// Sheet is what a sheet row read from one map sheet: the bars of one legend class and the image
// and fit they were read through.
type Sheet struct {
	// Map is the map sheet's id, such as first-day.
	Map string `json:"map"`
	// Image is the SHA-1 of the sheet image the pixels were read on.
	Image string `json:"image"`
	// Fit is the id of the fit the row's coordinate was computed through.
	Fit string `json:"fit"`
	// Class is the bar's legend class in the sheet's own words.
	Class string `json:"class"`
	// Bars holds the front-line bars, each with its label and the two ends of its long axis.
	Bars []Bar `json:"bars"`
	// Reserve holds the bars behind the front, read the same way.
	Reserve []Bar `json:"reserve,omitempty"`
	// Readers holds the ids of the readers whose mean ends the bars carry.
	Readers []string `json:"readers"`
}

// Bar is one bar on a map sheet.
type Bar struct {
	// Label is the bar's label as printed.
	Label string `json:"label"`
	// Ends holds the two ends of the bar's long axis as full-image pixels, x then y, origin top
	// left.
	Ends [2][2]float64 `json:"ends"`
}

// Row is the part of a source row the sheet rules read and write. Its fields carry the rows
// file's names, so a rows file decodes into it with every other field left out.
type Row struct {
	// ID is the row id.
	ID string `json:"id"`
	// Echelon is the size of the body the row stands for.
	Echelon string `json:"echelon,omitempty"`
	// Derive says how the row's coordinate was found. Only sheet rows are computed.
	Derive string `json:"derive,omitempty"`
	// Sheet holds the row's bar reads.
	Sheet *Sheet `json:"sheet,omitempty"`
	// Lat is the row's latitude.
	Lat *float64 `json:"lat"`
	// Lon is the row's longitude.
	Lon *float64 `json:"lon"`
	// ErrM is the row's placement error in meters.
	ErrM *float64 `json:"err_m,omitempty"`
	// FrontageM is the body's frontage in meters.
	FrontageM *float64 `json:"frontage_m,omitempty"`
	// FrontageBasis says where FrontageM comes from.
	FrontageBasis string `json:"frontage_basis,omitempty"`
	// AxisDeg is the compass bearing of the body's line, from 0 up to 180 degrees.
	AxisDeg *float64 `json:"axis_deg,omitempty"`
}
