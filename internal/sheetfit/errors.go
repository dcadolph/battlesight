// Package sheetfit fits a scanned map sheet to the ground and computes the rows read from it.
//
// A fit is affine and runs straight from full-image pixels to latitude and to longitude, each
// by its own least squares on the mean of two readers' picks. The fit is published with its six
// coefficients as fixed decimal strings, and every sheet row is computed from those strings, so
// a checker that never sees the image can redo the arithmetic.
package sheetfit

import "errors"

// Errors returned by the package.
var (
	// ErrManifest marks a manifest that does not parse or a file that does not match it.
	ErrManifest = errors.New("manifest")
	// ErrExtract marks a map extract that does not parse or lacks an element.
	ErrExtract = errors.New("map extract")
	// ErrPicks marks pick files that cannot be fitted.
	ErrPicks = errors.New("picks")
	// ErrFit marks a fit that fails its gate or does not parse.
	ErrFit = errors.New("fit")
	// ErrBars marks bar reads that cannot be paired.
	ErrBars = errors.New("bars")
	// ErrRow marks a sheet row that cannot be computed or does not match its computation.
	ErrRow = errors.New("sheet row")
	// ErrCrop marks a crop that cannot be cut.
	ErrCrop = errors.New("crop")
	// ErrCopy marks a second copy that cannot be checked against the primary sheet, or whose
	// check calls for a stop.
	ErrCopy = errors.New("second copy")
	// ErrPlaces marks a second copy's places file that does not parse, is not well formed, or
	// does not match the extract.
	ErrPlaces = errors.New("places")
)
