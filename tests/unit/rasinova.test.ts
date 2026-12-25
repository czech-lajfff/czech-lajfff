import { expect, it } from 'vitest';
import { addPromenade, quayProfile, vaultWall, type Span } from '../../src/world/promenades';
import type { Collision, Seg } from '../../src/world/Collision';

const vertex = (z: number) => ({ x: -545, z, nx: 1, nz: 0, s: z });
const span = (l: number, r: number): Span => ({ a: vertex(l), b: vertex(r), width: 13 });

it('před sjezdem vrací líc i korunu do běžného profilu', () => {
  expect(quayProfile(vertex(1768), 13)).toEqual({ front: 13, back: 20, rise: 0 });
  expect(quayProfile(vertex(1680), 13).front).toBeLessThan(13);
  expect(quayProfile(vertex(1680), 3)).toEqual({ front: 3, back: 10, rise: 0 });
});

it('stání patří jediné sekci a plavidlo zůstává u břehu', () => {
  const submerged = (s: Span) => {
    const col = { terrain: { waterLevelAt: () => 2.45, heightAt: () => 3 } } as unknown as Collision;
    const points: number[][] = [];
    const walls: Seg[] = [];
    addPromenade(
      s,
      col,
      8,
      8,
      (q) => {
        // Trup protíná hladinu; kamenná hrana promenády nikoli v řece.
        if (q.some(([x, y]) => x < -546.5 && y < 2.45)) points.push(...q);
      },
      () => {}, walls
    );
    expect(walls).toHaveLength(points.length ? 7 : 0);
    for (const [i, edge] of walls.entries()) {
      const next = walls[(i + 1) % walls.length];
      expect([edge.bx, edge.bz]).toEqual([next.ax, next.az]);
      expect(edge.base).toBeLessThan(2.45);
      expect(edge.top).toBeGreaterThan(2.45);
    }
    return points;
  };
  expect(submerged(span(1640, 1649.21))).toHaveLength(0);
  const hull = submerged(span(1649.21, 1660));
  expect(hull.length).toBeGreaterThan(0);
  for (const [x] of hull) {
    expect(x).toBeLessThan(-546);
    expect(x).toBeGreaterThan(-554);
  }
});

it('klenba přechází přes spoj dílů beze švu v ostění i výplni', () => {
  const seam = 1687.66;
  const edge = (l: number, r: number) => {
    const points = new Set<string>();
    vaultWall(
      vertex(l),
      vertex(r),
      (t, d, h) => [d, 8 + h, l + (r - l) * t],
      2,
      2,
      (q) => {
        for (const [d, y, z] of q) if (Math.abs(z - seam) < 1e-6) points.add(d.toFixed(2) + ':' + y.toFixed(2));
      }
    );
    return points;
  };
  const shared = edge(seam - 4, seam);
  expect(shared.size).toBeGreaterThan(3);
  expect(edge(seam, seam + 4)).toEqual(shared);
});
