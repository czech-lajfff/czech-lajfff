import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { layoutLamps } from '../../src/city/lampLayout';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { joinedParapet } from '../../src/world/Bridges';

it('obě hrany parapetu sdílejí roh i na stoupajícím oblouku', () => {
  const a = { ax: 0, az: 0, bx: 0, bz: 10, ha: 1, hb: 2, joinNextUx: .6, joinNextUz: .8 };
  const b = { ax: 0, az: 10, bx: 6, bz: 18, ha: 2, hb: 3, joinPrevUx: 0, joinPrevUz: 1 };
  for (const off of [-6.79, -6.71, 6.71, 6.79]) {
    const left = joinedParapet(a, 0, 1, off), right = joinedParapet(b, 0, 1, off);
    expect([left.bx, left.bz, left.hb]).toEqual([right.ax, right.az, right.ha]);
    expect(joinedParapet(a, 0, .5, off).bz).toBe(5);
  }
});

it('sloup z 5. května stojí vedle lávky u Roztyl', () => {
  const tile = decodeTile(readFileSync('public/data/world/t_7_10.bin'));
  const lamps = layoutLamps(tile.roads, tile.areas, { deck: () => true });
  const nearby = lamps.filter(l => !l.bridge && Math.hypot(l.x - 3744.3, l.z - 5295.2) < 4.2);
  expect(nearby).toHaveLength(1);
  const [x, z, X, Z] = tile.roads.find(r => r.id === 23022970).p;
  const [l] = nearby;
  expect(Math.abs((l.x - x) * (Z - z) - (l.z - z) * (X - x)) / Math.hypot(X - x, Z - z)).toBeGreaterThan(1.75);
});

it('nouzové hledání nevrátí stožár pod lávku, ani když je volný jen původní bod', () => {
  const road = { id: 1, t: 'trunk', w: 10, p: [0, 0, 20, 0] };
  const walk = { id: 2, t: 'cycleway', bridge: 1, w: 2.5, p: [10, -12, 10, 12] };
  const fit = (x, z) => x === 10 && z === 5.7 ? { x, z } : null;
  expect(layoutLamps([road], [], { fit })).toHaveLength(1);
  expect(layoutLamps([road], [], { fit, around: [[walk]] })).toHaveLength(0);
});
