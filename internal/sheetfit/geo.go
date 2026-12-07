package sheetfit

import "math"

// Meters in one degree, the same figures the scene checker uses.
const (
	metersPerDegLat = 111132.0
	metersPerDegLon = 111320.0
)

// LatLon is a latitude and a longitude in degrees.
type LatLon struct {
	// Lat is the latitude.
	Lat float64
	// Lon is the longitude.
	Lon float64
}

// vec is a point or a step on the ground in meters, east then north.
type vec struct {
	// e is meters east.
	e float64
	// n is meters north.
	n float64
}

// plane turns degrees into meters on a flat plane around one latitude.
type plane struct {
	// lat0 is the latitude the plane is laid at.
	lat0 float64
	// kLon is meters in one degree of longitude at lat0.
	kLon float64
}

// newPlane returns a plane laid at lat0.
func newPlane(lat0 float64) plane {
	return plane{lat0: lat0, kLon: metersPerDegLon * math.Cos(lat0*math.Pi/180)}
}

// to returns p in meters on the plane.
func (pl plane) to(p LatLon) vec {
	return vec{e: p.Lon * pl.kLon, n: p.Lat * metersPerDegLat}
}

// from returns the point at v on the plane.
func (pl plane) from(v vec) LatLon {
	return LatLon{Lat: v.n / metersPerDegLat, Lon: v.e / pl.kLon}
}

// Meters returns the ground distance between a and b.
func Meters(a, b LatLon) float64 {
	pl := newPlane((a.Lat + b.Lat) / 2)
	return dist(pl.to(a), pl.to(b))
}

// dist returns the distance between a and b.
func dist(a, b vec) float64 {
	return math.Hypot(a.e-b.e, a.n-b.n)
}

// mid returns the midpoint of a and b.
func mid(a, b vec) vec {
	return vec{e: (a.e + b.e) / 2, n: (a.n + b.n) / 2}
}

// axisDeg returns the compass bearing of the line from a to b, folded to 0 up to 180.
func axisDeg(a, b vec) float64 {
	d := math.Atan2(b.e-a.e, b.n-a.n) * 180 / math.Pi
	d = math.Mod(d+360, 180)
	if d >= 180 {
		d -= 180
	}
	return d
}

// axisDiff returns the angle between two axes, from 0 to 90 degrees.
func axisDiff(a, b float64) float64 {
	d := math.Mod(math.Abs(a-b), 180)
	return math.Min(d, 180-d)
}

// offLine returns how far p lies from the line through a and b.
func offLine(p, a, b vec) float64 {
	l := dist(a, b)
	if l == 0 {
		return dist(p, a)
	}
	return math.Abs((b.e-a.e)*(p.n-a.n)-(b.n-a.n)*(p.e-a.e)) / l
}

// along returns how far p lies along the line from a toward b.
func along(p, a, b vec) float64 {
	l := dist(a, b)
	if l == 0 {
		return 0
	}
	return ((p.e-a.e)*(b.e-a.e) + (p.n-a.n)*(b.n-a.n)) / l
}
