package sheetfit

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"slices"
	"sort"
	"strconv"
	"strings"
)

// Extract is an offline OpenStreetMap extract: tagged nodes with their points and tags, and ways
// with their tags and the ids and points of their nodes. A node that carries no tag, such as
// most road crossings and wall corners, is known only as a way's node.
type Extract struct {
	// nodes maps a tagged node's id to its point.
	nodes map[int64]LatLon
	// ways maps a way id to the points of its nodes.
	ways map[int64][]LatLon
	// nodeTags maps a tagged node's id to its tags.
	nodeTags map[int64]map[string]string
	// wayTags maps a way id to its tags.
	wayTags map[int64]map[string]string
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
	// Tags holds the element's tags.
	Tags map[string]string `json:"tags"`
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
		nodeTags: map[int64]map[string]string{}, wayTags: map[int64]map[string]string{},
		wayNodes: map[int64]LatLon{}, split: map[int64]bool{}, nodeWays: map[int64][]int64{},
	}
	for _, e := range els {
		switch e.T {
		case "n":
			x.nodes[e.ID] = LatLon{Lat: e.Lat, Lon: e.Lon}
			x.nodeTags[e.ID] = e.Tags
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
			x.wayTags[e.ID] = e.Tags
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

// Record returns an element's record, the text a row whose address is the element is read
// against, written one fixed way, one line each. For a way: way and its id, then each tag as
// key=value, sorted by key. For a node: node and its id, its tags the same way, then each way
// that holds it, in id order, each as way and its id with its tags. An element the extract
// lacks has no record.
func (x *Extract) Record(kind, id string) (string, error) {
	if _, err := x.Coord(kind, id); err != nil {
		return "", err
	}
	n, err := strconv.ParseInt(id, 10, 64)
	if err != nil {
		return "", fmt.Errorf("%w: element id %q: %w", ErrExtract, id, err)
	}
	var b strings.Builder
	writeTagged := func(kind string, id int64, tags map[string]string) {
		_, _ = fmt.Fprintf(&b, "%s %d\n", kind, id)
		keys := make([]string, 0, len(tags))
		for k := range tags {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		for _, k := range keys {
			_, _ = fmt.Fprintf(&b, "%s=%s\n", k, tags[k])
		}
	}
	if kind == "way" {
		writeTagged("way", n, x.wayTags[n])
		return b.String(), nil
	}
	writeTagged("node", n, x.nodeTags[n])
	ways := x.WaysAt(n)
	slices.Sort(ways)
	for _, w := range slices.Compact(ways) {
		writeTagged("way", w, x.wayTags[w])
	}
	return b.String(), nil
}
