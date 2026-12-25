"""Trace the foot and the crest of a crag from the public height tiles.

A ground's crag is a steep hill a battle turns on. Its form line is the closed contour the heights
draw at the height of its foot, and its crest the high line that runs the length of the hill. Give
the hill's middle and the foot's height in meters, where the ground starts to steepen:

    python3 scripts/trace_crag.py LAT LON FOOT

It prints the ground's "crag" value without its row, and how much other ground in the line's box
rises over the foot, which should be near none: the stage shades all of it. The heights are the zoom
14 tiles the stage draws, smoothed over two cells so the 30 m survey under them leaves no stairs.
"""
import json
import math
import struct
import sys
import urllib.request
import zlib

SHARED = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{}/{}/{}.png'

# ZOOM is the zoom read, REACH_M how far out from the middle a foot is looked for, STEP_M the grid
# the contour is walked on, and OFF_M how far the kept points may leave the walked line. The crest
# runs through the ground within TOP_M of the highest on each cut across the hill, and it stops where
# that falls under the CREST_SHARE of the hill's rise.
ZOOM = 14
REACH_M = 700
STEP_M = 10
OFF_M = 2.5
TOP_M = 1
CREST_SHARE = 0.4


def png(data):
    """Returns a Terrarium picture's heights in meters, row by row."""
    i, body, w, h, bpp = 8, b'', 0, 0, 3
    while i < len(data):
        n, = struct.unpack('>I', data[i:i + 4])
        kind, part = data[i + 4:i + 8], data[i + 8:i + 8 + n]
        i += 12 + n
        if kind == b'IHDR':
            w, h, _, color = struct.unpack('>IIBB', part[:10])
            bpp = {2: 3, 6: 4}[color]
        elif kind == b'IDAT':
            body += part
    raw, wide, up, rows = zlib.decompress(body), w * bpp, bytearray(w * bpp), []
    for y in range(h):
        at = y * (wide + 1)
        rule, line = raw[at], bytearray(raw[at + 1:at + 1 + wide])
        for x in range(wide):
            a, b = line[x - bpp] if x >= bpp else 0, up[x]
            c = up[x - bpp] if x >= bpp else 0
            if rule == 1:
                add = a
            elif rule == 2:
                add = b
            elif rule == 3:
                add = (a + b) // 2
            elif rule == 4:
                pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                add = a if pa <= pb and pa <= pc else b if pb <= pc else c
            else:
                add = 0
            line[x] = (line[x] + add) & 255
        rows.append([line[x] * 256 + line[x + 1] + line[x + 2] / 256 - 32768 for x in range(0, wide, bpp)])
        up = line
    return rows


class Heights:
    """Reads heights between the pixels of the shared tiles."""

    def __init__(self):
        self.tiles = {}

    def pixel(self, x, y):
        """Returns one pixel's height by its place on the whole zoom's picture."""
        at = (x // 256, y // 256)
        if at not in self.tiles:
            with urllib.request.urlopen(SHARED.format(ZOOM, *at), timeout=60) as r:
                self.tiles[at] = png(r.read())
        return self.tiles[at][y % 256][x % 256]

    def at(self, lat, lon):
        """Returns the height at a point."""
        n = 2**ZOOM * 256
        x = (lon + 180) / 360 * n - 0.5
        y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n - 0.5
        i, j = math.floor(x), math.floor(y)
        u, v = x - i, y - j
        top = self.pixel(i, j) * (1 - u) + self.pixel(i + 1, j) * u
        return top * (1 - v) + (self.pixel(i, j + 1) * (1 - u) + self.pixel(i + 1, j + 1) * u) * v


def smooth(g):
    """Returns the grid with each height the mean of the five by five round it."""
    n = len(g)

    def mean(j, i):
        near = [g[q][p] for q in range(max(0, j - 2), min(n, j + 3)) for p in range(max(0, i - 2), min(n, i + 3))]
        return sum(near) / len(near)

    return [[mean(j, i) for i in range(n)] for j in range(n)]


def loops(g, level):
    """Returns the closed contours of a grid at a level, as points in cells."""
    links = {}

    def cross(a, b):
        (j0, i0), (j1, i1) = a, b
        u = (level - g[j0][i0]) / (g[j1][i1] - g[j0][i0])
        return (round(i0 + u * (i1 - i0), 6), round(j0 + u * (j1 - j0), 6))

    for j in range(len(g) - 1):
        for i in range(len(g) - 1):
            ring = [(j, i), (j, i + 1), (j + 1, i + 1), (j + 1, i)]
            cuts = [cross(a, b) for a, b in zip(ring, ring[1:] + ring[:1])
                    if (g[a[0]][a[1]] > level) != (g[b[0]][b[1]] > level)]
            for a, b in zip(cuts[::2], cuts[1::2]):
                links.setdefault(a, []).append(b)
                links.setdefault(b, []).append(a)
    out, seen = [], set()
    for start in links:
        if start in seen:
            continue
        line, at = [start], start
        seen.add(start)
        while True:
            to = next((p for p in links[at] if p not in seen), None)
            if to is None:
                break
            line.append(to)
            seen.add(to)
            at = to
        if start in links[at] and len(line) > 3:
            out.append(line + [start])
    return out


def inside(p, ring):
    """Reports whether a point lies inside a closed line."""
    hit = False
    for a, b in zip(ring, ring[1:]):
        if (a[1] > p[1]) != (b[1] > p[1]) and p[0] < a[0] + (p[1] - a[1]) * (b[0] - a[0]) / (b[1] - a[1]):
            hit = not hit
    return hit


def thin(line, off):
    """Drops the points of an open line that lie within off of the line without them."""
    if len(line) < 3:
        return line
    a, b = line[0], line[-1]
    far = math.hypot(b[0] - a[0], b[1] - a[1])

    def gap(p):
        if far == 0:
            return math.hypot(p[0] - a[0], p[1] - a[1])
        return abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / far

    k = max(range(1, len(line) - 1), key=lambda i: gap(line[i]))
    if gap(line[k]) <= off:
        return [a, b]
    return thin(line[:k + 1], off)[:-1] + thin(line[k:], off)


def between(g, x, y):
    """Returns the height between the cells of a grid."""
    i, j = math.floor(x), math.floor(y)
    u, v = x - i, y - j
    top = g[j][i] * (1 - u) + g[j][i + 1] * u
    return top * (1 - v) + (g[j + 1][i] * (1 - u) + g[j + 1][i + 1] * u) * v


def crest(g, ring, foot):
    """Returns the high line of the hill inside a ring, from end to end, in cells."""
    cells = [(i, j) for j in range(len(g)) for i in range(len(g)) if inside((i, j), ring)]
    mx, my = (sum(c[k] for c in cells) / len(cells) for k in (0, 1))
    xx, yy = (sum((c[k] - m) ** 2 for c in cells) for k, m in ((0, mx), (1, my)))
    xy = sum((c[0] - mx) * (c[1] - my) for c in cells)
    along = math.atan2(2 * xy, xx - yy) / 2
    ux, uy = math.cos(along), math.sin(along)
    least = foot + CREST_SHARE * (max(g[j][i] for i, j in cells) - foot)
    line, reach = [], range(-len(g), len(g) + 1)
    for k in reach:
        cut = [(mx + (k * ux - w * uy) / 2, my + (k * uy + w * ux) / 2) for w in reach]
        cut = [(between(g, *p), p) for p in cut if inside(p, ring)]
        high = max(cut)[0] if cut else foot
        if high < least:
            continue
        near = [p for h, p in cut if h > high - TOP_M]
        line.append((sum(p[0] for p in near) / len(near), sum(p[1] for p in near) / len(near)))
    return line


def main(argv):
    """Traces one crag and prints it."""
    if len(argv) != 4:
        sys.exit(__doc__)
    lat, lon, foot = map(float, argv[1:])
    heights, n = Heights(), 2 * REACH_M // STEP_M + 1
    per_lat, per_lon = 111320, 111320 * math.cos(math.radians(lat))

    def place(i, j):
        return lat + (REACH_M - j * STEP_M) / per_lat, lon + (i * STEP_M - REACH_M) / per_lon

    raw = [[heights.at(*place(i, j)) for i in range(n)] for j in range(n)]
    g = smooth(raw)
    mid = (n - 1) / 2
    rings = [r for r in loops(g, foot) if inside((mid, mid), r)]
    if not rings:
        sys.exit(f'no closed line at {foot:.0f} m runs around the middle within {REACH_M} m')
    ring = max(rings, key=len)
    half = len(ring) // 2
    kept = thin(ring[:half + 1], OFF_M / STEP_M)[:-1] + thin(ring[half:], OFF_M / STEP_M)
    xs, ys = [p[0] for p in ring], [p[1] for p in ring]
    box = [(i, j) for i in range(int(min(xs)), int(max(xs)) + 1) for j in range(int(min(ys)), int(max(ys)) + 1)]
    over = sum(1 for i, j in box if g[j][i] > foot and not inside((i, j), ring))
    line = [[round(v, 5) for v in place(*p)] for p in kept]
    top = [[round(v, 5) for v in place(*p)] for p in thin(crest(raw, ring, foot), 2 * OFF_M / STEP_M)]
    print(json.dumps({'foot': foot, 'line': line, 'crest': top}))
    print(f'{len(line)} points, {(max(xs) - min(xs)) * STEP_M:.0f} m by {(max(ys) - min(ys)) * STEP_M:.0f} m, '
          f'{over} of {len(box)} cells in its box rise over the foot outside it', file=sys.stderr)


if __name__ == '__main__':
    main(sys.argv)
