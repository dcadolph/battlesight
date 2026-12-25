"""Cut the soft band a ground lays over a river's flat valley floor, from the height tiles.

A river moves over its valley floor, and where it ran in an old battle may be unknown. The stage draws
today's river and lays this band, pale and faint, over the floor the river could have run on. The band
is whole where the ground stands no more than FLOOR_M over the river beside it, fades out by EDGE_M,
and fades with the distance from the river, so it has no edge line. It is written as a picture whose
strength is the band's, in one pale color. The scene's ground names it in its valley field, with the
corners this script prints.

The river is the one scripts/cut_rivers.py cut. It needs numpy and Pillow:

    python3 scripts/cut_valley.py WEST SOUTH EAST NORTH RIVERS.geojson OUT.png
"""
import json
import sys

import numpy as np
from PIL import Image, ImageFilter

from field_heights import Frame, Heights, River, level, main_river
from mend_heights import place

# ZOOM is the tile zoom the floor is read at, about 29 m a pixel at 40 degrees north.
ZOOM = 12

# FLOOR_M and EDGE_M are how far over the river the ground stands where the band is whole and where
# it is gone.
FLOOR_M, EDGE_M = 3.5, 8.0

# NEAR_M and FAR_M are how far from the river the band is whole and where it is gone.
NEAR_M, FAR_M = 900, 2800

# REACH_M is how far down the river its own height is evened, since the tiles put bridges and banks
# in it.
REACH_M = 400

# SOFT_PX is how far the band is blurred, and RIM_PX how far it fades in from the picture's edge.
SOFT_PX, RIM_PX = 5, 60

# COLOR is the band's own color, a pale dry silt.
COLOR = (239, 228, 192)


def eased(v, whole, gone):
    """Returns 1 up to whole, 0 from gone, and an eased share between."""
    u = np.clip((gone - v) / (gone - whole), 0, 1)
    return u * u * (3 - 2 * u)


def river_level(tiles, frame, river):
    """Returns the river's own height every 50 m down its line: the lowest ground close by, evened,
    and never rising downstream by more than the tiles' noise."""
    along = np.arange(0, river.along[-1], 50)
    lat, lon = frame.place(*np.stack([river.at(a) for a in along]).T)
    rows, cols = tiles.pixels(lat, lon)
    grid = tiles.grid
    ring = [(i, j) for i in (-1, 0, 1) for j in (-1, 0, 1)]
    low = np.min([grid[np.clip(rows + i, 0, grid.shape[0] - 1), np.clip(cols + j, 0, grid.shape[1] - 1)]
                  for i, j in ring], axis=0)
    wide = 2 * (REACH_M // 50) + 1
    pad = np.pad(low, wide // 2, mode='edge')
    return along, np.median(np.lib.stride_tricks.sliding_window_view(pad, wide), axis=1)


def main(argv):
    """Cuts the band in the box and prints its corners."""
    if len(argv) != 7:
        sys.exit(__doc__)
    box, rivers, out = [float(v) for v in argv[1:5]], argv[5], argv[6]
    west, south, east, north = box
    tiles, frame = Heights(box, ZOOM), Frame((south + north) / 2, (west + east) / 2)
    lat, lon = main_river(rivers)
    held = (lat > south - 0.02) & (lat < north + 0.02) & (lon > west - 0.02) & (lon < east + 0.02)
    first, last = np.flatnonzero(held)[[0, -1]]
    river = River(frame, lat[first:last + 1], lon[first:last + 1])
    along, height = river_level(tiles, frame, river)

    (x0, y0), (x1, y1) = (np.array(place(la, lo, ZOOM)) * 256 for la, lo in ((north, west), (south, east)))
    rows = np.arange(int(y0) - tiles.top, int(y1) - tiles.top)
    cols = np.arange(int(x0) - tiles.left, int(x1) - tiles.left)
    r, c = np.meshgrid(rows, cols, indexing='ij')
    gap, down = river.nearest(np.stack(frame.meters(*tiles.places(r.ravel(), c.ravel())), 1))
    gap, down = np.abs(gap).reshape(r.shape), down.reshape(r.shape)
    over = level(tiles.grid, 1)[rows[0]:rows[-1] + 1, cols[0]:cols[-1] + 1] - np.interp(down, along, height)
    band = eased(over, FLOOR_M, EDGE_M) * eased(gap, NEAR_M, FAR_M)
    band[tiles.grid[rows[0]:rows[-1] + 1, cols[0]:cols[-1] + 1] <= 0] = 0

    rim = np.minimum.outer(np.minimum(np.arange(len(rows)), np.arange(len(rows))[::-1]),
                           np.minimum(np.arange(len(cols)), np.arange(len(cols))[::-1]))
    alpha = Image.fromarray(np.round(band * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(SOFT_PX))
    alpha = np.asarray(alpha) * (1 - eased(rim, 0, RIM_PX))
    color = np.broadcast_to(np.array(COLOR, np.uint8), alpha.shape + (3,))
    picture = np.concatenate([color, np.round(alpha).astype(np.uint8)[..., None]], -1)
    Image.fromarray(picture, 'RGBA').save(out, optimize=True)

    lats, lons = tiles.places(np.array([rows[0] - 0.5, rows[-1] + 0.5]), np.array([cols[0] - 0.5, cols[-1] + 0.5]))
    (top, foot), (left, right) = lats.round(6).tolist(), lons.round(6).tolist()
    print(f'{out}: {len(cols)} by {len(rows)} px, {(band > 0.5).sum() * tiles.pixel**2 / 1e6:.0f} km2 at half or more')
    print('corners:', json.dumps([[left, top], [right, top], [right, foot], [left, foot]]))


if __name__ == '__main__':
    main(sys.argv)
