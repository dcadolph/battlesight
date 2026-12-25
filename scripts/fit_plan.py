"""Fit a battle plan drawn in meters to the real ground, as one slide and one turn.

A plan whose field nobody has found is drawn in meters about a point on a river bank: x runs along
the battle line away from the river, and y up behind the side at the top. Its placing says where that
point starts and which way the plan's up points on the compass. This script slides the whole plan
along the bank, by up to 1 km either way, and turns it by up to 15 degrees, until the main lines and
the open wing lie on ground no steeper than 3 percent at every time the plan gives. It takes the
smallest move that does it, and writes it to the plan's placing, which every body's place comes from.
It also moves each river crossing to the nearest point of the real river, since the plan draws the
river straight. When no move fits, it writes nothing and prints the best it found.

Slopes are read from the shared height tiles over about 100 m, which is as fine as their 30 m posts
and few meters of error allow. The river is the one scripts/cut_rivers.py cut. It needs numpy and
Pillow:

    python3 scripts/fit_plan.py data/scenes/BATTLE/plan.json web/public/scenes/BATTLE/rivers.geojson

Add --look to print the numbers and write nothing.
"""
import json
import math
import sys

import numpy as np

from field_heights import Frame, Heights, River, level, main_river

# SLIDE_M and TURN_DEG are the limits of the move, and the steps it is tried in.
SLIDE_M, SLIDE_STEP = 1000, 10
TURN_DEG, TURN_STEP = 15.0, 0.5

# STEEP is the slope in percent the lines must stay under, read over about OVER_M meters.
STEEP, OVER_M = 3.0, 100

# BANKS_M are the distances from the middle of the river the plan's point is tried at, since a bank
# bends and a line does not, and CLEAR_M the least any body keeps from it.
BANKS_M, CLEAR_M = range(15, 106, 15), 15

# STEP_M is how far apart a body's ground is read.
STEP_M = 40


def ground_of(key, up):
    """Returns the plan points a body's key covers: its front and depth, or its turned rectangle."""
    if 'front' in key:
        front = np.array(key['front'], float)
        x = np.append(np.arange(front[0, 0], front[-1, 0], STEP_M), front[-1, 0])
        y, d = np.interp(x, front[:, 0], front[:, 1]), np.interp(x, front[:, 0], key['depths'])
        return [(a, b + up * u * c) for u in np.linspace(0, 1, 6) for a, b, c in zip(x, y, d)]
    if 'wide' not in key:
        return []
    turn = math.radians(key.get('turn', 0))
    c, s = math.cos(turn), math.sin(turn)
    out = []
    for u in np.linspace(-0.5, 0.5, max(2, int(key['wide'] / STEP_M) + 1)) * key['wide']:
        for v in np.linspace(-0.5, 0.5, max(2, int(key['deep'] / STEP_M) + 1)) * key['deep']:
            out.append((key['at'][0] + u * c - v * s, key['at'][1] + u * s + v * c))
    return out


def wing_of(unit, middle):
    """Returns which part of the line a body belongs to: the foot, or the horse of the river wing or
    of the open one, by the side of the plan's middle its first key stands on."""
    if 'horse' not in unit['kind']:
        return 'foot'
    first = next(k for keys in unit['keys'].values() for k in keys)
    return 'river horse' if first['at'][0] < middle else 'open horse'


def bodies(plan):
    """Returns every plan point each part of the line covers at any time it is drawn."""
    fronts = [p[0] for u in plan['units'].values() for ks in u['keys'].values() for k in ks
              for p in k.get('front', [])]
    middle = (min(fronts) + max(fronts)) / 2
    out = {'foot': [], 'river horse': [], 'open horse': []}
    for unit in plan['units'].values():
        part = out[wing_of(unit, middle)]
        for keys in unit['keys'].values():
            for key in keys:
                if key.get('alpha', 1) >= 1:
                    part += ground_of(key, 1 if unit.get('behind') == 'up' else -1)
    return {k: np.unique(np.round(np.array(v), -1), axis=0) for k, v in out.items()}


def turned(points, origin, up):
    """Returns plan points as meters east and north, for a plan at origin whose up points at the
    bearing up."""
    s, c = math.sin(math.radians(up)), math.cos(math.radians(up))
    return origin + points @ np.array([[c, -s], [s, c]])


def ford(river, spot, origin, up, near):
    """Returns the point of the real river nearest a plan's crossing, in the plan's meters. The plan
    draws its river straight, and the real one bends."""
    s, c = math.sin(math.radians(up)), math.cos(math.radians(up))
    _, (along,) = river.nearest(turned(np.array([spot], float), origin, up), near)
    e, n = river.at(along) - origin
    return [round(float(e * c - n * s)), round(float(e * s + n * c))]


def main(argv):
    """Tries every slide and turn, prints what they give, and writes the smallest that fits."""
    look = '--look' in argv
    argv = [a for a in argv if a != '--look']
    if len(argv) != 3:
        sys.exit(__doc__)
    with open(argv[1]) as f:
        plan = json.load(f)
    placing = plan['placing']
    lat, lon = placing['start']
    frame, parts = Frame(lat, lon), bodies(plan)
    river = River(frame, *main_river(argv[2]))
    (_,), (begin,) = river.nearest(np.zeros((1, 2)))
    near = (begin - 6000, begin + 6000)
    tiles = Heights((lon - 0.07, lat - 0.05, lon + 0.07, lat + 0.05))
    low = level(tiles.grid, round(OVER_M / tiles.pixel / 2))
    steep = np.hypot(*np.gradient(low, tiles.pixel)) * 100

    def point(slide, bank):
        """Returns the plan's point on the right bank after a slide."""
        run = river.at(begin + slide + 50) - river.at(begin + slide - 50)
        run /= np.hypot(*run)
        return river.at(begin + slide) + bank * np.array([run[1], -run[0]])

    def slopes(slide, turn, bank):
        """Returns each part's slopes after a move."""
        up, at = placing['startUp'] + turn, point(slide, bank)
        return {k: steep[tiles.pixels(*frame.place(*turned(v, at, up).T))] for k, v in parts.items()}

    def clear(slide, turn, bank):
        """Returns how near the river any body comes, below zero across it."""
        every = np.concatenate(list(parts.values()))
        return river.nearest(turned(every, point(slide, bank), placing['startUp'] + turn), near)[0].min()

    def told(move):
        """Prints one move's slopes."""
        print('  slide {} m, turn {} degrees, {} m from the middle of the river:'.format(*move))
        for k, v in slopes(*move).items():
            print(f'    {k}: at most {v.max():.2f}%, {(v >= STEEP).mean() * 100:.1f}% of it at '
                  f'{STEEP:.0f} or more, middle value {np.median(v):.2f}%')
        print(f'    nearest body {clear(*move):.0f} m from the middle of the river')

    tried = []
    for slide in range(-SLIDE_M, SLIDE_M + 1, SLIDE_STEP):
        for turn in np.arange(-TURN_DEG, TURN_DEG + 0.01, TURN_STEP):
            for bank in BANKS_M:
                top = {k: v.max() for k, v in slopes(slide, turn, bank).items()}
                tried.append(((slide, float(turn), bank), max(top['foot'], top['open horse']),
                              max(top.values())))

    def first(moves):
        """Returns the first move that keeps every body clear of the river."""
        return next((m for m in moves if clear(*m[0]) >= CLEAR_M), None)

    print('Start:')
    told((0, 0.0, BANKS_M[0]))
    print('Gentlest for the whole line, both wings:')
    told(first(sorted(tried, key=lambda m: m[2]))[0])
    fits = [m for m in tried if m[1] < STEEP and clear(*m[0]) >= CLEAR_M]
    print(f'{len(fits)} of {len(tried)} moves keep the foot and the open wing under {STEEP:.0f}%.')
    if not fits:
        print('Gentlest for the foot and the open wing:')
        told(first(sorted(tried, key=lambda m: m[1]))[0])
        return
    slide, turn, bank = min(fits, key=lambda m: (max(abs(m[0][0]) / SLIDE_M, abs(m[0][1]) / TURN_DEG),
                                                 m[0][2]))[0]
    print('Smallest move that fits:')
    told((slide, turn, bank))
    at = frame.place(*point(slide, bank))
    placing.update(slideM=slide, turnDeg=turn, bankM=bank, origin=[round(float(v), 6) for v in at],
                   up=placing['startUp'] + turn,
                   steepest={k: round(float(v.max()), 2) for k, v in slopes(slide, turn, bank).items()})
    for name, at in plan['crossings'].items():
        plan['crossings'][name] = [ford(river, p, point(slide, bank), placing['up'], near) for p in at]
    print('Placing:', json.dumps(placing))
    if not look:
        with open(argv[1], 'w') as f:
            f.write(as_text(plan))


def as_text(plan):
    """Returns the plan as JSON with each thing, and each key of a body, on a line of its own."""
    def flat(v):
        return json.dumps(v, ensure_ascii=False)

    def block(items, deep, ends='{}'):
        pad = ' ' * deep
        return ends[0] + '\n' + ',\n'.join(pad + v for v in items) + '\n' + pad[1:] + ends[1]

    def unit(u):
        keys = [f'{flat(ch)}: ' + block([flat(k) for k in ks], 5, '[]') for ch, ks in u['keys'].items()]
        rest = [f'{flat(k)}: {flat(v)}' for k, v in u.items() if k != 'keys']
        return block(rest + ['"keys": ' + block(keys, 4)], 3)

    units = [f'{flat(n)}: {unit(u)}' for n, u in plan['units'].items()]
    rest = [f'{flat(k)}: {flat(v)}' for k, v in plan.items() if k != 'units']
    return block(rest + ['"units": ' + block(units, 2)], 1) + '\n'


if __name__ == '__main__':
    main(sys.argv)
