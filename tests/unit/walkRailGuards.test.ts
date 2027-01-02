import { beforeAll, describe, expect, it } from 'vitest';
import { builtSolidParapets } from '../lib/solid-parapets';
import { Collision } from '../../src/world/Collision';
import { walkRailGuards } from '../../src/world/walkRailGuards';

const span = { ax: 0, az: 0, bx: 4, bz: 0, ha: 5, hb: 5, hw: 2 };

describe('kolize zábradlí lávek', () => {
  it('stojí na čáře zábradlí po půlmetrových dílech, kde je za ním pád přes metr', () => {
    const guards = walkRailGuards([{ span, offset: 1.75, side: 1 as const }], () => 0, [], [], 0);
    expect(guards).toHaveLength(8);
    for (const g of guards) expect([g.az, g.bz, g.base, g.top]).toEqual([-1.75, -1.75, 5, 6]);
  });
  it('vede po vykreslené čáře i bez odsazení a ven ji směruje strana', () => {
    const guards = walkRailGuards([{ span, offset: 0, side: -1 }], (_x, z) => z > 0 ? 0 : 5, [], [], 0);
    expect(guards.map((g) => g.az)).toEqual(Array(8).fill(0));
  });
  it('nestojí, kde se dá sejít nebo navazuje deska či podesta', () => {
    expect(walkRailGuards([{ span, offset: 1.75, side: 1 as const }], () => 4.1, [], [])).toEqual([]);
    const half = walkRailGuards([{ span, offset: 1.75, side: 1 as const }], (x) => x < 2 ? 5 : 0, [], [], 0);
    expect(half.map((g) => g.ax)).toEqual([2, 2.5, 3, 3.5]);
  });

  it('sousední stojící díly sloučí do jednoho úseku a v mezeře ho ukončí', () => {
    const run = (open: number[][], longest = 8) => walkRailGuards([{ span, offset: 1.75, side: 1 as const }], () => 0, open, [], longest)
      .map((g) => [g.ax, g.bx]);
    expect(run([])).toEqual([[0, 4]]);
    expect(run([[1.25, -1.75, 5]])).toEqual([[0, 1], [1.5, 4]]);
    expect(run([], 1.5)).toEqual([[0, 1.5], [1.5, 3], [3, 4]]);
  });

  describe('na skutečných lávkách nejde projít do strany', () => {
    let collision: Collision, deck: (x: number, z: number) => number | null;
    beforeAll(async () => {
      const { bridges, terrain } = await builtSolidParapets();
      collision = new Collision(terrain, bridges, [], [], []);
      deck = (x, z) => bridges.deckAt(x, z);
    }, 120_000);
    // místo na ose desky: obě strany, chůze po 20 cm jako postava o poloměru 0,3 m
    it.each([
      ['Štvanická lávka 1020334254', 1757, -1040],
      ['lávka 12221515 v Troji', -333, -3029],
    ])('%s', (_name, x0, z0) => {
      const y0 = deck(x0, z0)!;
      expect(y0).not.toBeNull();
      for (const nx of [-1, 1]) {
        let x = x0, y = collision.groundAt(x0, z0, y0 + 0.3).y;
        for (let i = 0; i < 40; i++) {
          const hit = collision.resolve(x + nx * 0.2, z0, 0.3, y + 0.35, 1.4);
          const ground = collision.groundAt(hit.x, z0, y + 0.5).y;
          expect(y - ground, `pád u x = ${hit.x.toFixed(2)}`).toBeLessThan(1);
          x = hit.x; y = ground;
        }
      }
    });
    it('madlo lávky u Malovanky a pěšiny vedle ní zastaví', () => {
      // [x, z, výška, směr k madlu, vzdálenost madla]
      for (const [x, z, h, nx, rail] of [[-2866.1, -2.5, 91.85, 1, 0.55], [-2907.6, 16, 94.62, -1, 0.66]]) {
        let px = x;
        for (let i = 0; i < 12; i++) px = collision.resolve(px + nx * 0.1, z, 0.3, h + 0.35, 1.4).x;
        expect((px - x) * nx).toBeLessThan(rail);
      }
    });
  });
});
