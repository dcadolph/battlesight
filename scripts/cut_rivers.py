"""Cut a region chapter's rivers from Natural Earth into one small GeoJSON file.

A region ground draws its rivers from a modern physical dataset, credited as such. Natural Earth
is public domain, carries named river centerlines at 1:10m, and has no roads and no modern
towns in its physical theme, so nothing modern leaks onto period ground. Its North America
supplement adds the smaller rivers, such as the Shenandoah and the Monocacy.

Download the two source files from the Natural Earth vector repository's geojson folder:
ne_10m_rivers_lake_centerlines.geojson and ne_10m_rivers_north_america.geojson. Then run:

    python3 scripts/cut_rivers.py WEST SOUTH EAST NORTH OUT.geojson SOURCE.geojson...

A saved OpenStreetMap answer from the Overpass API, asked for with "out geom", works as a source file
too, for a country whose rivers Natural Earth leaves out. Credit OpenStreetMap contributors where it
is used. A river mapped as a relation is a main stem and one mapped as a single way a branch, and its
points are thinned to those that lie more than 15 m off the line without them.

A river that a field is fought beside is seen from close by, where 15 m shows as a corner. Put --near
before the box to thin to 3 m and to round to five decimals (about 1 m).

Only rivers are kept. Lake centerlines, which run through modern reservoirs, are dropped. Each
line is cut to the box, points are rounded to four decimals (about 10 m), and every feature
keeps only its name and how heavy a river it is: main for the rivers Natural Earth draws at
1:10m on its own, branch for the supplement's.
"""
import json
import math
import sys

NATURAL_EARTH = 'Natural Earth 1:10m rivers and its North America supplement, public domain'
OPEN_STREET_MAP = 'OpenStreetMap contributors, Open Database License'

# THIN_M is how far off the line a dropped point of an OpenStreetMap river may lie, in meters, and
# NEAR_THIN_M the same for a river seen from close by.
THIN_M = 15
NEAR_THIN_M = 3

# PLACES is how many decimals a point is rounded to, and NEAR_PLACES the same for a river seen from
# close by.
PLACES = 4
NEAR_PLACES = 5


def inside(box, p):
    """Reports whether a point lies inside the box."""
    return box[0] <= p[0] <= box[2] and box[1] <= p[1] <= box[3]


def cut(box, line):
    """Splits a line into its runs inside the box, keeping one point past each edge."""
    runs, run = [], []
    for i, p in enumerate(line):
        if inside(box, p):
            if not run and i > 0:
                run.append(line[i - 1])
            run.append(p)
        elif run:
            run.append(p)
            runs.append(run)
            run = []
    if run:
        runs.append(run)
    return [r for r in runs if len(r) > 1]


def lines_of(geometry):
    """Returns a geometry's lines, or none for a geometry that is not a line."""
    if not geometry:
        return []
    if geometry['type'] == 'LineString':
        return [geometry['coordinates']]
    if geometry['type'] == 'MultiLineString':
        return geometry['coordinates']
    return []


def thin(line, slack):
    """Drops the points of a line that lie within slack meters of the line without them."""
    keep, stack = {0, len(line) - 1}, [(0, len(line) - 1)]
    wide = 111320 * math.cos(math.radians(line[0][1]))
    while stack:
        a, b = stack.pop()
        if b - a < 2:
            continue
        dx, dy = (line[b][0] - line[a][0]) * wide, (line[b][1] - line[a][1]) * 111320
        far, best, at = math.hypot(dx, dy), -1, a
        for i in range(a + 1, b):
            px, py = (line[i][0] - line[a][0]) * wide, (line[i][1] - line[a][1]) * 111320
            off = abs(dx * py - dy * px) / far if far else math.hypot(px, py)
            if off > best:
                best, at = off, i
        if best > slack:
            keep.add(at)
            stack += [(a, at), (at, b)]
    return [line[i] for i in sorted(keep)]


def joined(lines):
    """Joins lines that share an end into the fewest lines."""
    left, out = [list(p) for p in lines if len(p) > 1], []
    while left:
        run, grew = left.pop(), True
        while grew:
            grew = False
            for i, p in enumerate(left):
                if p[0] == run[-1]:
                    run += p[1:]
                elif p[-1] == run[-1]:
                    run += p[-2::-1]
                elif p[-1] == run[0]:
                    run = p[:-1] + run
                elif p[0] == run[0]:
                    run = p[:0:-1] + run
                else:
                    continue
                del left[i]
                grew = True
                break
        out.append(run)
    return out


def rivers_of(data, weight, slack):
    """Yields each river in a source file as its name, its weight, and its lines."""
    for ft in data.get('features', []):
        props = ft['properties'] or {}
        if props.get('featurecla') == 'River':
            yield props.get('name') or '', weight, lines_of(ft['geometry'])
    for el in data.get('elements', []):
        tags = el.get('tags', {})
        if tags.get('waterway') != 'river':
            continue
        parts = el.get('members', []) if el['type'] == 'relation' else [el]
        lines = [[(p['lon'], p['lat']) for p in m['geometry']] for m in parts
                 if m.get('geometry') and m.get('role', '') in ('', 'main_stream')]
        name = tags.get('name:en') or tags.get('name') or ''
        yield name, 'main' if el['type'] == 'relation' else 'branch', [thin(p, slack) for p in joined(lines)]


def main(argv):
    """Cuts the rivers in the box from each source file and writes them as one file."""
    near = '--near' in argv
    argv = [a for a in argv if a != '--near']
    if len(argv) < 7:
        sys.exit(__doc__)
    slack, places = (NEAR_THIN_M, NEAR_PLACES) if near else (THIN_M, PLACES)
    box = [float(v) for v in argv[1:5]]
    out, sources = argv[5], argv[6:]
    features, credits = [], []
    for path in sources:
        weight = 'branch' if 'north_america' in path else 'main'
        with open(path) as f:
            data = json.load(f)
        credit = OPEN_STREET_MAP if 'elements' in data else NATURAL_EARTH
        if credit not in credits:
            credits.append(credit)
        for name, weight, lines in rivers_of(data, weight, slack):
            runs = [r for line in lines for r in cut(box, line)]
            if not runs:
                continue
            coords = [[[round(x, places), round(y, places)] for x, y, *_ in r] for r in runs]
            features.append({
                'type': 'Feature',
                'properties': {'name': name, 'weight': weight},
                'geometry': {'type': 'MultiLineString', 'coordinates': coords},
            })
    with open(out, 'w') as f:
        json.dump({
            'type': 'FeatureCollection',
            'source': '; '.join(credits),
            'features': features,
        }, f, separators=(',', ':'))
        f.write('\n')
    print(f'wrote {len(features)} rivers to {out}')


if __name__ == '__main__':
    main(sys.argv)
