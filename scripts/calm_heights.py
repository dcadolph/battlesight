"""Cut a field's own height tiles with the survey's noise taken off its flat ground.

The shared height tiles are a radar survey in many places, good to a few meters. On a hill that does not
show. On a plain the hillshade draws every step of the noise, and flat ground reads as a patchwork of
fields. This script writes the tiles over a field again with that noise evened out, and leaves every
rise that stands clear of it at its own height.

At each point it fits a slope to the ground about REACH_M round. Where the heights keep to that slope
within NOISE_M, the slope is the ground. Where they leave it by more, on a hill or a bank, the heights
stay. The map keeps a slope in coarse steps, and ground that is nearly level flips between two of them in
hard-edged patches, so the evened ground takes a fine grain, which blends the steps. A scene names the
folder in its heights field, and its credit says the flat ground was evened. The folder holds every zoom
the stage reads: the field at zoom 14, and a wider and wider ground above it. Its tiles.json lists them, so
the stage never asks for one that is not there.

A field by the sea takes the place of open water too. The sea stays level, and every low place behind
the shore, a marsh or a modern salt pan, stands just over it, so the shore draws as one clean line. The
zooms wide enough to show a whole country keep the shared heights on land, and take the same level sea.

It needs numpy and Pillow, and prints how far the ground moved:

    python3 scripts/calm_heights.py WEST SOUTH EAST NORTH web/public/scenes/<battle id>/heights \\
        [SEA_LAT SEA_LON]
"""
import json
import math
import sys
from pathlib import Path

import numpy as np

from PIL import Image, ImageDraw

from field_heights import Heights, level
from mend_heights import encode, place

# DEEPEST is the deepest zoom the stage reads a scene's own heights at.
DEEPEST = 14

# REACH_M is the spread of the ground a slope is fitted to, and NOISE_M how far the survey's heights
# leave a slope by noise alone.
REACH_M, NOISE_M = 130, 1.1

# STEP is one step of slope in the map's shading, on a tile of zoom 15. A tile shows more relief for each
# zoom under that, by LIFT powers of two, so its step is finer. GRAIN is the spread of the grain's own
# slopes, in steps.
STEP, LIFT, GRAIN = 8 / 255, 0.3, 0.45

# SHORE_M is the lowest a place behind the shore stands, over the height the stage's water fades out at.
# EDGE_M is how far the step at the shore is evened. PIER_M is the width under which a strip in the sea is
# a modern pier and goes. WIDEST is the widest zoom whose flat ground is evened.
SHORE_M, EDGE_M, PIER_M, WIDEST = 1.7, 25, 120, 10

# DEEP_M is the depth that tells the sea from a salt basin inland, which never reaches it but for a stray
# height or two. Land that stands straight out of water LOST_M deep is a fault in the survey.
DEEP_M, LOST_M = 50, 2500

# GAP_M is the width of the narrowest opening that lets the sea in behind the shore. The mouth of a modern
# harbor or a salt pan is narrower.
GAP_M = 500

# FINE is the part of a meter the field's heights are kept to, and COARSE the wide zooms' part. The grain
# hides a step that small, and the pictures come out far smaller.
FINE, COARSE = 16, 2

# GROW is how many tiles past the field each zoom reaches, west, north, east, and south, so a wide or a
# tilted view stays on the folder's own ground. A view that shows a whole country runs far past the field,
# and where the finer tiles end inside it, a hard line crosses the hills. These hold a window 1,920 pixels
# wide.
GROW = {14: (1, 1, 1, 1), 13: (2, 2, 2, 2), 12: (2, 2, 2, 2), 8: (7, 4, 5, 5), 7: (6, 3, 4, 5),
        6: (3, 2, 3, 4), 5: (2, 1, 1, 3)}


def spread(grid, pixels):
    """Returns a grid blurred to a spread of that many pixels, by three runs of the mean."""
    reach = round((math.sqrt(4 * pixels**2 + 1) - 1) / 2)
    for _ in range(3 if reach else 0):
        grid = level(grid, reach)
    return grid


def grain(zoom, pixel, shape):
    """Returns the fine grain that blends the steps of slope at a zoom, in meters. The map reads a slope
    from the eight heights round a pixel, which leaves it 0.433 of the spread of theirs."""
    slope = GRAIN * STEP / 2 ** (LIFT * (15 - zoom))
    return np.random.default_rng(zoom).normal(0, slope * pixel / 0.433, shape)


def calm(grid, pixel, zoom, land):
    """Returns heights with the noise off their flat ground. pixel is the meters in one, and land the share
    of land at each."""
    wide = REACH_M / pixel
    mean = spread(grid, wide)
    down, over = np.gradient(mean)
    left = np.maximum(spread(grid**2, wide) - mean**2 - wide**2 * (down**2 + over**2), 0)
    keep = spread(left / (left + NOISE_M**2), wide / 2)
    evened = keep * grid + (1 - keep) * (mean + grain(zoom, pixel, grid.shape))
    return evened if land is None else land * np.maximum(evened, SHORE_M)


def dry_land(grid, pixel, start=None):
    """Returns where the ground is land. pixel is the meters in one. The sea is the water at start, a row
    and a column, and any other water that reaches DEEP_M, as far as openings of GAP_M carry it."""
    lost = level((grid < -LOST_M).astype(float), 3) > 0.5
    water, reach = (grid <= 0) | lost, round(GAP_M / 2 / pixel)
    broad = Image.fromarray((level(water.astype(float), reach) > 0.999).astype(np.uint8)).copy()
    deep = level((grid < -DEEP_M).astype(float), 1) > 0.5
    deep = zip(*(v.tolist() for v in np.nonzero(deep)))
    for row, col in [*([start] if start else []), *deep]:
        if broad.getpixel((col, row)) == 1:
            ImageDraw.floodfill(broad, (col, row), 2)
    sea = level((np.asarray(broad) == 2).astype(float), reach) > 0.001
    return ~(water & sea)


def shore(ground, sea):
    """Returns the share of land at each pixel of the ground, given a place on the open sea."""
    row, col = (int(v) for v in ground.pixels(*sea))
    rows, cols = ground.grid.shape
    if not (0 <= row < rows and 0 <= col < cols):
        return np.ones(ground.grid.shape)
    if ground.grid[row, col] > 0:
        sys.exit(f'the place on the sea stands {ground.grid[row, col]:.1f} m over it at zoom {ground.zoom}')
    land, reach = dry_land(ground.grid, ground.pixel, (row, col)), round(PIER_M / 2 / ground.pixel)
    if reach:
        core = level(land.astype(float), reach) > 0.999
        land = land & (level(core.astype(float), reach + 1) > 0.001)
    return spread(land.astype(float), EDGE_M / ground.pixel)


def tiles(box, zoom):
    """Returns the tiles a zoom needs over a field: west, north, east, south."""
    west, south, east, north = box
    left, top = (math.floor(v) for v in place(north, west, zoom))
    right, foot = (math.floor(v) for v in place(south, east, zoom))
    (out, up, over, down), last = GROW.get(zoom, (1, 1, 1, 1)), 2**zoom - 1
    return max(left - out, 0), max(top - up, 0), min(right + over, last), min(foot + down, last)


def list_tiles(out):
    """Writes the list of the tiles a folder holds: for each zoom the first and last column and row, as west,
    north, east, and south."""
    boxes = {}
    for zoom in sorted(int(p.name) for p in out.iterdir() if p.is_dir()):
        held = [(int(p.parent.name), int(p.stem)) for p in (out / str(zoom)).glob('*/*.png')]
        across, down = zip(*held)
        boxes[zoom] = [min(across), min(down), max(across), max(down)]
    (out / 'tiles.json').write_text(json.dumps(boxes) + '\n')


def main(argv):
    """Writes the folder's tiles and their list, and prints how far the ground moved."""
    if len(argv) not in (6, 8):
        sys.exit(__doc__)
    box, out, sea = tuple(map(float, argv[1:5])), Path(argv[5]), tuple(map(float, argv[6:]))
    wrote = 0
    for zoom in range(1, DEEPEST + 1):
        left, top, right, foot = tiles(box, zoom)
        ground = Heights.of_tiles(zoom, left, top, right, foot)
        evened = ground.grid
        if zoom >= WIDEST:
            evened = calm(ground.grid, ground.pixel, zoom, shore(ground, sea) if sea else None)
        elif sea:
            evened = dry_land(ground.grid, ground.pixel) * np.maximum(ground.grid, SHORE_M)
        part = FINE if zoom >= WIDEST else COARSE
        kept = np.round(evened * part) / part
        for x in range(left, right + 1):
            for y in range(top, foot + 1):
                r, c = (y - top) * 256, (x - left) * 256
                path = out / str(zoom) / str(x) / f'{y}.png'
                path.parent.mkdir(parents=True, exist_ok=True)
                encode(kept[r:r + 256, c:c + 256]).save(path, optimize=True)
                wrote += 1
    list_tiles(out)
    moved = np.abs(evened - ground.grid)[ground.grid > SHORE_M]
    print(f'{wrote} tiles; at zoom {DEEPEST} the ground moved {np.median(moved):.2f} m or less over half of it, '
          f'{np.percentile(moved, 99):.2f} m or less over 99 parts in 100, and {moved.max():.2f} m at most')
    top = np.unravel_index(np.argmax(ground.grid), ground.grid.shape)
    print(f'highest ground {ground.grid[top]:.1f} m, now {evened[top]:.1f} m')


if __name__ == '__main__':
    main(sys.argv)
