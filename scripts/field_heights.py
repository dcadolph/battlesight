"""Read the shared height tiles over one field and work in meters on it.

The other ground scripts use this one. It needs numpy and Pillow. A field is small enough to be flat,
so a place on it is meters east and north of a chosen point, with the same meters in a degree as the
stage and the checker use.
"""
import json
import math
from concurrent.futures import ThreadPoolExecutor

import numpy as np

from mend_heights import fetch, place

# LAT_M is how many meters one degree of latitude holds, and LON_M one of longitude at the equator.
LAT_M, LON_M = 111132.0, 111320.0

# ZOOM is the tile zoom the heights are read at, about 7 m a pixel at 40 degrees north.
ZOOM = 14


class Frame:
    """A flat meter frame about a point: east and north."""

    def __init__(self, lat, lon):
        self.lat, self.lon, self.wide = lat, lon, LON_M * math.cos(math.radians(lat))

    def meters(self, lat, lon):
        """Returns a place as meters east and north."""
        return (np.asarray(lon) - self.lon) * self.wide, (np.asarray(lat) - self.lat) * LAT_M

    def place(self, east, north):
        """Returns meters east and north as latitude and longitude."""
        return self.lat + np.asarray(north) / LAT_M, self.lon + np.asarray(east) / self.wide


class Heights:
    """The heights over a box, west, south, east, north, as one grid of meters above the sea."""

    def __init__(self, box, zoom=ZOOM):
        west, south, east, north = box
        left, top = (int(v) for v in place(north, west, zoom))
        right, foot = (int(v) for v in place(south, east, zoom))
        self.read(zoom, left, top, right, foot)

    @classmethod
    def of_tiles(cls, zoom, left, top, right, foot):
        """Returns the heights over whole tiles, from the left column to the right, top to foot."""
        self = cls.__new__(cls)
        self.read(zoom, left, top, right, foot)
        return self

    def read(self, zoom, left, top, right, foot):
        """Reads the tiles and sets the grid, its corner, and the meters in a pixel at its middle."""
        self.zoom, self.left, self.top = zoom, left * 256, top * 256
        at = [(zoom, x, y) for y in range(top, foot + 1) for x in range(left, right + 1)]
        with ThreadPoolExecutor(8) as pool:
            got = dict(zip(at, pool.map(fetch, at)))
        self.grid = np.block([[got[zoom, x, y] for x in range(left, right + 1)]
                              for y in range(top, foot + 1)])
        middle, _ = self.places(self.grid.shape[0] / 2, 0)
        self.pixel = 40075016.686 * math.cos(math.radians(middle)) / 2**zoom / 256

    def pixels(self, lat, lon):
        """Returns the grid's row and column at each place."""
        n = 2**self.zoom * 256
        lat, lon = np.radians(lat), np.asarray(lon)
        x = (lon + 180) / 360 * n - self.left
        y = (1 - np.arcsinh(np.tan(lat)) / math.pi) / 2 * n - self.top
        return y.astype(int), x.astype(int)

    def places(self, rows, cols):
        """Returns the latitude and longitude of grid rows and columns, at the middle of each."""
        n = 2**self.zoom * 256
        lat = np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * (np.asarray(rows) + 0.5 + self.top) / n))))
        return lat, (np.asarray(cols) + 0.5 + self.left) / n * 360 - 180


def level(grid, reach):
    """Returns a grid whose every height is the mean of the square reach pixels to each side."""
    wide = 2 * reach + 1
    sums = np.pad(grid, ((reach + 1, reach), (reach + 1, reach)), mode='edge').cumsum(0).cumsum(1)
    return (sums[wide:, wide:] - sums[:-wide, wide:] - sums[wide:, :-wide] + sums[:-wide, :-wide]) / wide**2


def main_river(path):
    """Returns the longest line of the main river in a file scripts/cut_rivers.py wrote, as
    latitudes and longitudes in the order they are mapped, which is downstream."""
    with open(path) as f:
        lines = [ln for ft in json.load(f)['features'] if ft['properties']['weight'] == 'main'
                 for ln in ft['geometry']['coordinates']]
    line = np.array(max(lines, key=len))
    return line[:, 1], line[:, 0]


class River:
    """A river line in a meter frame."""

    def __init__(self, frame, lat, lon):
        self.line = np.stack(frame.meters(lat, lon), 1)
        self.runs = np.diff(self.line, axis=0)
        self.along = np.concatenate([[0], np.cumsum(np.hypot(*self.runs.T))])

    def at(self, along):
        """Returns the point this many meters down the line."""
        return np.array([np.interp(along, self.along, self.line[:, k]) for k in (0, 1)])

    def nearest(self, points, near=None):
        """Returns how far each point lies from the river, above zero on the right bank, and how
        far down the line its nearest point is. near keeps the search to a stretch of the line."""
        pick = np.arange(len(self.runs))
        if near:
            pick = pick[(self.along[1:] >= near[0]) & (self.along[:-1] <= near[1])]
        runs, starts = self.runs[pick], self.line[:-1][pick]
        size = (runs**2).sum(1)
        gap, along = np.empty(len(points)), np.empty(len(points))
        for i in range(0, len(points), 4096):
            part = points[i:i + 4096, None] - starts[None]
            share = np.clip((part * runs).sum(2) / size, 0, 1)
            off = part - share[..., None] * runs
            far = np.hypot(off[..., 0], off[..., 1])
            best = far.argmin(1)
            k = np.arange(len(best))
            turn = runs[best, 0] * part[k, best, 1] - runs[best, 1] * part[k, best, 0]
            gap[i:i + 4096] = np.where(turn < 0, 1, -1) * far[k, best]
            along[i:i + 4096] = self.along[pick[best]] + share[k, best] * np.sqrt(size[best])
        return gap, along
