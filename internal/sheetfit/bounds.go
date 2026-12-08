package sheetfit

// Bounds holds the numbers a fit and a sheet row are held to. A battle's standard file sets
// them; DefaultBounds gives the values of the placement ruling of 2026-12-07.
type Bounds struct {
	// MinPoints is the least number of kept control points a fit takes.
	MinPoints int
	// MaxRMSM is the most the all-point leave-one-out RMS may be, in meters.
	MaxRMSM float64
	// ReaderPx is the most two readers' picks of one point or one bar end may differ, in pixels.
	ReaderPx float64
	// NearPoints is how many kept control points must lie near a row's center.
	NearPoints int
	// NearM is how near, in meters, those control points must lie.
	NearM float64
	// BendShare is the most a front bar's center may lie off the chord, as a share of the chord.
	BendShare float64
	// BendDeg is the most a front bar's bearing may differ from the chord's, in degrees.
	BendDeg float64
	// ReserveM is the least distance, in meters, a reserve bar's center lies off the front line.
	ReserveM float64
	// ErrStepM is the step err_m is rounded up to, in meters.
	ErrStepM float64
	// MinErrM is the least err_m a sheet row carries, in meters, the same floor as rel_m's, so
	// a body's place is never surer than its distance to a neighbor read from the same sheet.
	MinErrM float64
	// MinRelM is the least rel_m a fit publishes, in meters.
	MinRelM float64
	// RowM is the most a row's point or frontage may differ from its computation, in meters.
	RowM float64
	// RowDeg is the most a row's axis may differ from its computation, in degrees.
	RowDeg float64
	// CopyBars is how many front bars, each of its own body, a second copy's check reads.
	CopyBars int
	// MaxSpreadM is the most the spread between a sheet's two copies may be, in meters, before
	// the top tier rules which copy the rows stand on.
	MaxSpreadM float64
	// CopyPlaceM is the radius, in meters, within which a bar's primary center takes the nearest
	// listed place, and the least distance two listed places may lie apart.
	CopyPlaceM float64
	// CopyPlaces is the least number of places a second copy's places file lists.
	CopyPlaces int
	// CopyPerPlace is the least number of bars each listed place holds.
	CopyPerPlace int
}

// DefaultBounds returns the bounds of the placement ruling.
func DefaultBounds() Bounds {
	return Bounds{
		MinPoints: 12, MaxRMSM: 30, ReaderPx: 10, NearPoints: 3, NearM: 1500,
		BendShare: 0.2, BendDeg: 25, ReserveM: 40, ErrStepM: 5, MinErrM: 10, MinRelM: 10, RowM: 1,
		RowDeg: 1, CopyBars: 10, MaxSpreadM: 30, CopyPlaceM: 750, CopyPlaces: 4, CopyPerPlace: 2,
	}
}
