package battles

import "github.com/dcadolph/battlesight/internal/sheetfit"

// SheetRow returns the part of the row the sheet rules read and write.
func (r SourceRow) SheetRow() sheetfit.Row {
	return sheetfit.Row{
		ID: r.ID, Echelon: r.Echelon, Derive: r.Derive, Sheet: r.Sheet, Lat: r.Lat, Lon: r.Lon,
		ErrM: r.ErrM, FrontageM: r.FrontageM, FrontageBasis: r.FrontageBasis, AxisDeg: r.AxisDeg,
	}
}

// SetSheetRow writes the fields the sheet rules compute back into the row: its sheet block,
// point, err_m, frontage, and axis.
func (r *SourceRow) SetSheetRow(s sheetfit.Row) {
	r.Sheet, r.Lat, r.Lon, r.ErrM = s.Sheet, s.Lat, s.Lon, s.ErrM
	r.FrontageM, r.FrontageBasis, r.AxisDeg = s.FrontageM, s.FrontageBasis, s.AxisDeg
}

// RewriteSheetRows computes every sheet row through its map's current fit and returns a copy of
// the rows with the results written in, and how many were rewritten. When any row fails,
// nothing is returned but the joined problems.
func RewriteSheetRows(rows []SourceRow, fits map[string]*sheetfit.Fit, bd sheetfit.Bounds) ([]SourceRow, int, error) {
	in := make([]sheetfit.Row, len(rows))
	for i, r := range rows {
		in[i] = r.SheetRow()
	}
	done, n, err := sheetfit.RewriteRows(in, fits, bd)
	if err != nil {
		return nil, 0, err
	}
	out := make([]SourceRow, len(rows))
	for i, r := range rows {
		r.SetSheetRow(done[i])
		out[i] = r
	}
	return out, n, nil
}
