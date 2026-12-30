#!/usr/bin/env python3
"""Porovná dva výstupy walk-network.ts: délku sítě, počet oddělených částí a místa, kde chodník zmizel nebo se přitáhl.
Použití: python3 tests/dev/walk-network-diff.py pred.json po.json"""
import json
import math
import sys
from collections import defaultdict

CELL = 4.5


def points(pts, step=2.0):
    for i in range(0, len(pts) - 2, 2):
        ax, az, bx, bz = pts[i:i + 4]
        n = max(1, math.ceil(math.hypot(bx - ax, bz - az) / step))
        for k in range(n):
            yield ax + (bx - ax) * k / n, az + (bz - az) * k / n
    yield pts[-2], pts[-1]


def length(pts):
    return sum(math.hypot(pts[i + 2] - pts[i], pts[i + 3] - pts[i + 1]) for i in range(0, len(pts) - 2, 2))


def cell(x, z):
    return int(x // CELL), int(z // CELL)


def index(lines):
    grid = defaultdict(list)
    for n, line in enumerate(lines):
        for x, z in points(line['pts']):
            grid[cell(x, z)].append((x, z, n))
    return grid


def near(grid, x, z, r):
    cx, cz = cell(x, z)
    for i in (-1, 0, 1):
        for j in (-1, 0, 1):
            for px, pz, n in grid.get((cx + i, cz + j), ()):
                d = math.hypot(px - x, pz - z)
                if d <= r:
                    yield d, n


def parts(lines):
    """Oddělené části: trasy spojí konec jedné do 4,5 m od jiné (dosah `linkAt`)."""
    grid, up = index(lines), list(range(len(lines)))

    def root(a):
        while up[a] != a:
            up[a] = up[up[a]]
            a = up[a]
        return a

    for n, line in enumerate(lines):
        p = line['pts']
        for x, z in ((p[0], p[1]), (p[-2], p[-1])):
            for _, m in near(grid, x, z, 4.5):
                up[root(n)] = root(m)
    size = defaultdict(float)
    for n, line in enumerate(lines):
        size[root(n)] += length(line['pts'])
    return len(size), sum(1 for v in size.values() if v >= 100), max(size.values()), sum(size.values())


def main():
    before, after = (json.load(open(f)) for f in sys.argv[1:3])
    for name, lines in (('před', before), ('po', after)):
        n, big, largest, total = parts(lines)
        print(f'{name}: tras {len(lines)}, délka {total / 1000:.1f} km, částí {n} (≥ 100 m: {big}), největší {largest / 1000:.1f} km')
    same = defaultdict(list)
    for line in after:
        same[(line['road'], line['side'])].append(line)
    grids = {k: index(v) for k, v in same.items()}
    gone, moved = [], []
    for line in before:
        if not line['side']:
            continue
        grid = grids.get((line['road'], line['side']), {})
        run = None
        for x, z in points(line['pts'], 1.0):
            d = min((d for d, _ in near(grid, x, z, 4.4)), default=None)
            kind = 'pryč' if d is None else 'blíž' if d > 1.2 else None
            if kind is None:
                run = None
                continue
            if run is None or run[0] != kind:
                run = [kind, 0, x, z, line['road'], line['name']]
                (gone if kind == 'pryč' else moved).append(run)
            run[1] += 1
    for title, runs in (('zmizelo', gone), ('posunuto k ulici o víc než 1,2 m', moved)):
        print(f'{title}: úseků {len(runs)}, {sum(r[1] for r in runs)} m, z toho úseků ≥ 10 m {sum(r[1] >= 10 for r in runs)}')
        for r in sorted(runs, key=lambda r: -r[1])[:12]:
            print(f'   {r[1]:4d} m  ({r[2]:.0f}; {r[3]:.0f})  way {r[4]} {r[5]}')


main()
