"""Cut mended copies of the public height tiles that carry a corrupt patch.

The public Terrarium tiles repeat one fault in several places: a small checkered square of heights
at the format's ends, with two solid squares at sea level beside it. The stage's own mender catches
the checkered square, since no real ground lies there. It cannot catch the solid squares, since
sea level is a real height, and they draw as thin box outlines.

This script reads the tiles round each known patch, takes every height far under or over the ground
beside it as missing, and fills it smoothly from the good heights around it. It writes only the
tiles it changed, and prints their addresses for MENDED_TILES in
web/src/components/replay/scene/heights.ts. It needs numpy and Pillow:

    python3 scripts/mend_heights.py web/public/heights

To mend a new patch, add its middle to PATCHES.
"""
import io
import math
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

SHARED = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{}/{}/{}.png"

# PATCHES holds the middle of each checkered square, as latitude and longitude.
PATCHES = [(39.6514, -77.9399), (39.5715, -77.1167), (39.8402, -78.6209)]

# ZOOMS are the zooms the fault shows at.
ZOOMS = range(11, 16)

# REACH_PX is how far from the middle a patch reaches at zoom 15. It is wider than the checkered
# square, whose size in pixels hardly changes with zoom, so REACH_MIN_PX holds at the wide zooms.
REACH_PX, REACH_MIN_PX = 150, 45

# OFF_M is how far under or over the ground beside it a height is taken as missing. EDGE_PX widens
# the rectangle past the blended pixels at its edge.
OFF_M, EDGE_PX = 60, 4


def fetch(at):
    """Returns one tile's heights in meters."""
    with urllib.request.urlopen(SHARED.format(*at), timeout=30) as r:
        px = np.asarray(Image.open(io.BytesIO(r.read())).convert("RGB")).astype(float)
    return px[..., 0] * 256 + px[..., 1] + px[..., 2] / 256 - 32768


def missing(h, cy, cx, reach):
    """Marks the rectangle that holds every corrupt height within reach of the middle. A corrupt
    height lies OFF_M past the lowest or highest ground on the ring round the patch, which the
    fault never reaches. The whole rectangle goes, since a thin line of half-wrong heights joins
    the squares and passes for ground."""
    box = h[cy - reach:cy + reach, cx - reach:cx + reach]
    ring = np.concatenate([box[0], box[-1], box[:, 0], box[:, -1]])
    ys, xs = np.nonzero((box < ring.min() - OFF_M) | (box > ring.max() + OFF_M))
    bad = np.zeros(h.shape, bool)
    if len(ys):
        top, left = cy - reach - EDGE_PX, cx - reach - EDGE_PX
        bad[top + ys.min():top + ys.max() + 2 * EDGE_PX + 1, left + xs.min():left + xs.max() + 2 * EDGE_PX + 1] = True
    return bad


def fill(h, bad):
    """Fills the missing heights so each is the mean of its four neighbors."""
    ys, xs = np.nonzero(bad)
    y0, y1, x0, x1 = ys.min() - 1, ys.max() + 2, xs.min() - 1, xs.max() + 2
    part, hole = h[y0:y1, x0:x1].copy(), bad[y0:y1, x0:x1]
    part[hole] = part[~hole].mean()
    for _ in range(20000):
        mean = (np.roll(part, 1, 0) + np.roll(part, -1, 0) + np.roll(part, 1, 1) + np.roll(part, -1, 1)) / 4
        moved = np.abs(mean - part)[hole].max()
        part[hole] = mean[hole]
        if moved < 0.0005:
            break
    out = h.copy()
    out[y0:y1, x0:x1] = part
    return out


def encode(h):
    """Returns heights as a Terrarium picture."""
    v = np.clip(np.round((h + 32768) * 256), 0, 2**24 - 1).astype(np.uint32)
    return Image.fromarray(np.stack([v >> 16, v >> 8 & 255, v & 255], -1).astype(np.uint8))


def mend(job):
    """Mends one patch at one zoom and returns the changed tiles as addresses and pictures."""
    (lat, lon), z = job
    n = 2**z
    fx = (lon + 180) / 360 * n
    fy = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    x, y = int(fx), int(fy)
    h = np.block([[fetch((z, x + i, y + j)) for i in (-1, 0, 1)] for j in (-1, 0, 1)])
    reach = max(REACH_MIN_PX, REACH_PX >> (15 - z))
    bad = missing(h, int((fy - y + 1) * 256), int((fx - x + 1) * 256), reach)
    if not bad.any():
        return []
    good, out = fill(h, bad), []
    for j in range(3):
        for i in range(3):
            cut = np.s_[j * 256:(j + 1) * 256, i * 256:(i + 1) * 256]
            if bad[cut].any():
                out.append(((z, x + i - 1, y + j - 1), encode(good[cut]), int(bad[cut].sum())))
    return out


def main():
    """Writes every mended tile under the folder given."""
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    out = Path(sys.argv[1])
    with ThreadPoolExecutor(8) as pool:
        tiles = [t for ts in pool.map(mend, [(p, z) for p in PATCHES for z in ZOOMS]) for t in ts]
    for (z, x, y), picture, count in sorted(tiles, key=lambda t: t[0]):
        path = out / str(z) / str(x) / f"{y}.png"
        path.parent.mkdir(parents=True, exist_ok=True)
        picture.save(path, optimize=True)
        print(f"  '{z}/{x}/{y}',  // {count} heights")


if __name__ == "__main__":
    main()
