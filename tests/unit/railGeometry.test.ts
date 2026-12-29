import { describe, expect, it } from 'vitest';
import { Polyline } from '../../src/core/util';
import { Transit } from '../../src/transit/Transit';

function strips(points: number[], bridge = false, train = true) {
  const railBuckets = new Map<string, { pos: number[] }>();
  const collision = {
    bridges: { stefanikDeckAt: () => null },
    groundAt: (x: number) => ({ y: 10 + x / 100, bridge }),
  };
  const transit = Object.assign(Object.create(Transit.prototype), { ctx: { collision }, railBuckets, railSeen: [new Map(), new Map(), new Map()] });
  transit.railGeometry(new Polyline(points), train ? 0.75 : 0.72, train ? 6 : 5, undefined, train);
  return [...railBuckets.values()].flatMap(b => b.pos);
}

describe('jednostranné pásy železnice', () => {
  it('obě kolejnice i štěrk mají líc nahoru v obou směrech, ve stoupání i oblouku', () => {
    const path = [[-915, 2415], [-880, 2390], [-845, 2370], [-820, 2360]];
    for (const points of [path, [...path].reverse()]) {
      const p = strips(points.flat());
      expect(p.length).toBe(Math.floor(new Polyline(points.flat()).length / 6) * 54);
      for (let i = 0; i < p.length; i += 9) {
        const [ax, , az, bx, , bz, cx, , cz] = p.slice(i, i + 9);
        expect((bz - az) * (cx - ax) - (bx - ax) * (cz - az)).toBeGreaterThan(0);
      }
    }
  });

  it('v kolejišti nechá povrch dlaždicím a na mostě dodá vlastní pásy', () => {
    const line = [1100, 480, 1100, 486];
    expect(strips(line)).toHaveLength(0);
    const p = strips(line, true);
    expect(p).toHaveLength(54);
    for (let i = 0; i < p.length; i += 18) {
      expect((p[i] + p[i + 3]) / 2).toBe([1099.25, 1100.75, 1100][i / 18]);
      expect(p[i + 1]).toBeCloseTo(i === 36 ? 21.03 : 21.12);
      expect(p[i]).toBeGreaterThan(p[i + 3]);
    }
  });

  it('u náspu v Bubnech vzorkuje vlakovou kolej po půl metru v obou směrech', () => {
    for (const sign of [-1, 1]) {
      const p = strips([712, -1812, 712 + sign * 6, -1812], true);
      expect(p).toHaveLength(12 * 54);
      for (let i = 0; i < p.length; i += 18) {
        expect(Math.abs(p[i + 6] - p[i])).toBeCloseTo(0.5);
      }
    }
    expect(strips([712, -1812, 717, -1812], true, false)).toHaveLength(36);
  });

  it('zachová původní pořadí a rozchod pásů tramvaje', () => {
    const p = strips([0, 0, 0, 5], false, false);
    expect(p).toHaveLength(36);
    expect(p[0]).toBeCloseTo(-0.81);
    expect(p[3]).toBeCloseTo(-0.63);
    expect(p[18]).toBeCloseTo(0.63);
    expect(p[21]).toBeCloseTo(0.81);
  });
});
