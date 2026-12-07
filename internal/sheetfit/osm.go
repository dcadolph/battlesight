package sheetfit

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"slices"
	"strconv"
)

// Extract is an offline OpenStreetMap extract: tagged nodes with their points and ways with
// the ids and points of their nodes. A node that carries no tag, such as most road crossings
// and wall corners, is known only as a way's node.
type Extract struct {
	// nodes maps a tagged node's id to its point.
	nodes map[int64]LatLon
	// ways maps a way id to the points of its nodes.
	ways map[int64][]LatLon
	// wayNodes maps the id of a node some way holds to its point.
	wayNodes map[int64]LatLon
	// split holds the ids of way nodes that two ways place at different points.
	split map[int64]bool
	// nodeWays maps the id of a node some way holds to the ids of the ways that hold it.
	nodeWays map[int64][]int64
}

// extractElement is one element as the extract file writes it.
type extractElement struct {
	// T is n for a node and w for a way.
	T string `json:"t"`
	// ID is the element id.
	ID int64 `json:"id"`
	// Lat is a node's latitude.
	Lat float64 `json:"lat"`
	// Lon is a node's longitude.
	Lon float64 `json:"lon"`
	// Pts holds a way's node points, latitude then longitude.
	Pts [][2]float64 `json:"pts"`
	// Nodes holds a way's node ids, one for each of Pts.
	Nodes []int64 `json:"nodes"`
}

// ReadExtract reads an extract file.
func ReadExtract(path string) (*Extract, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrExtract, err)
	}
	return ParseExtract(data)
}

// ParseExtract reads an extract from its bytes.
func ParseExtract(data []byte) (*Extract, error) {
	var els []extractElement
	if err := json.Unmarshal(data, &els); err != nil {
		return nil, fmt.Errorf("%w: does not parse: %w", ErrExtract, err)
	}
	x := &Extract{
		nodes: map[int64]LatLon{}, ways: map[int64][]LatLon{},
		wayNodes: map[int64]LatLon{}, split: map[int64]bool{}, nodeWays: map[int64][]int64{},
	}
	for _, e := range els {
		switch e.T {
		case "n":
			x.nodes[e.ID] = LatLon{Lat: e.Lat, Lon: e.Lon}
		case "w":
			if len(e.Nodes) != len(e.Pts) {
				return nil, fmt.Errorf("%w: way %d has %d nodes and %d points",
					ErrExtract, e.ID, len(e.Nodes), len(e.Pts))
			}
			pts := make([]LatLon, 0, len(e.Pts))
			for i, p := range e.Pts {
				at := LatLon{Lat: p[0], Lon: p[1]}
				pts = append(pts, at)
				x.addWayNode(e.ID, e.Nodes[i], at)
			}
			x.ways[e.ID] = pts
		default:
			return nil, fmt.Errorf("%w: element %d has type %q", ErrExtract, e.ID, e.T)
		}
	}
	return x, nil
}

// addWayNode records that a way holds a node at a point.
func (x *Extract) addWayNode(way, node int64, at LatLon) {
	if was, ok := x.wayNodes[node]; ok && was != at {
		x.split[node] = true
	}
	x.wayNodes[node] = at
	if ws := x.nodeWays[node]; len(ws) == 0 || ws[len(ws)-1] != way {
		x.nodeWays[node] = append(ws, way)
	}
}

// Coord returns an element's point: a node's own point, or the center of the box around a
// way's nodes. Kind is node or way. A node with no tag is read from the ways that hold it.
func (x *Extract) Coord(kind, id string) (LatLon, error) {
	n, err := strconv.ParseInt(id, 10, 64)
	if err != nil {
		return LatLon{}, fmt.Errorf("%w: element id %q: %w", ErrExtract, id, err)
	}
	switch kind {
	case "node":
		if p, ok := x.nodes[n]; ok {
			return p, nil
		}
		if x.split[n] {
			return LatLon{}, fmt.Errorf("%w: node %s lies at different points in its ways", ErrExtract, id)
		}
		p, ok := x.wayNodes[n]
		if !ok {
			return LatLon{}, fmt.Errorf("%w: node %s is not in the extract", ErrExtract, id)
		}
		return p, nil
	case "way":
		pts, ok := x.ways[n]
		if !ok || len(pts) == 0 {
			return LatLon{}, fmt.Errorf("%w: way %s is not in the extract", ErrExtract, id)
		}
		lo := LatLon{Lat: math.Inf(1), Lon: math.Inf(1)}
		hi := LatLon{Lat: math.Inf(-1), Lon: math.Inf(-1)}
		for _, p := range pts {
			lo = LatLon{Lat: math.Min(lo.Lat, p.Lat), Lon: math.Min(lo.Lon, p.Lon)}
			hi = LatLon{Lat: math.Max(hi.Lat, p.Lat), Lon: math.Max(hi.Lon, p.Lon)}
		}
		return LatLon{Lat: (lo.Lat + hi.Lat) / 2, Lon: (lo.Lon + hi.Lon) / 2}, nil
	}
	return LatLon{}, fmt.Errorf("%w: element kind %q is not node or way", ErrExtract, kind)
}

// Has reports whether the extract holds the element.
func (x *Extract) Has(kind, id string) bool {
	_, err := x.Coord(kind, id)
	return err == nil
}

// WaysAt returns the ids of the ways that hold a node, in extract order. A crossing is a node
// two or more ways hold.
func (x *Extract) WaysAt(node int64) []int64 {
	return slices.Clone(x.nodeWays[node])
}
