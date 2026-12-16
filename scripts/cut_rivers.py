"""Cut a region chapter's rivers from Natural Earth into one small GeoJSON file.

A region ground draws its rivers from a modern physical dataset, credited as such. Natural Earth
is public domain, carries named river centerlines at 1:10m, and has no roads and no modern
towns in its physical theme, so nothing modern leaks onto period ground. Its North America
supplement adds the smaller rivers, such as the Shenandoah and the Monocacy.

Download the two source files from the Natural Earth vector repository's geojson folder:
ne_10m_rivers_lake_centerlines.geojson and ne_10m_rivers_north_america.geojson. Then run:

    python3 scripts/cut_rivers.py WEST SOUTH EAST NORTH OUT.geojson SOURCE.geojson...

Only rivers are kept. Lake centerlines, which run through modern reservoirs, are dropped. Each
line is cut to the box, points are rounded to four decimals (about 10 m), and every feature
keeps only its name and how heavy a river it is: main for the rivers Natural Earth draws at
1:10m on its own, branch for the supplement's.
"""
import json
import sys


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


def main(argv):
    """Cuts the rivers in the box from each source file and writes them as one file."""
    if len(argv) < 7:
        sys.exit(__doc__)
    box = [float(v) for v in argv[1:5]]
    out, sources = argv[5], argv[6:]
    features = []
    for path in sources:
        weight = 'branch' if 'north_america' in path else 'main'
        with open(path) as f:
            data = json.load(f)
        for ft in data['features']:
            props = ft['properties'] or {}
            if props.get('featurecla') != 'River':
                continue
            runs = [r for line in lines_of(ft['geometry']) for r in cut(box, line)]
            if not runs:
                continue
            coords = [[[round(x, 4), round(y, 4)] for x, y, *_ in r] for r in runs]
            features.append({
                'type': 'Feature',
                'properties': {'name': props.get('name') or '', 'weight': weight},
                'geometry': {'type': 'MultiLineString', 'coordinates': coords},
            })
    with open(out, 'w') as f:
        json.dump({
            'type': 'FeatureCollection',
            'source': 'Natural Earth 1:10m rivers and its North America supplement, public domain',
            'features': features,
        }, f, separators=(',', ':'))
        f.write('\n')
    print(f'wrote {len(features)} rivers to {out}')


if __name__ == '__main__':
    main(sys.argv)
