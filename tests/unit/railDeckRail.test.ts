// Zábradlí železničních desek: jen vnější hrany nad volným prostorem, mimo průjezdný profil, bez osamocených kusů.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { decodeBase } from '../../src/data/worldCodec.mjs';
import type { DeckSeg } from '../../src/world/bridgeEdges';
import { Collision } from '../../src/world/Collision';
import { RAIL_DECK_IDS } from '../../src/world/highDecks';
import { RAIL_GAUGE_CLEAR, railDeckRuns } from '../../src/world/railDeckRail';
import { builtSolidParapets } from '../lib/solid-parapets';

const base = decodeBase(new Uint8Array(readFileSync(new URL('../../public/data/world/base.bin', import.meta.url))).buffer);
const axes = base.bridgeRails.filter((r) => RAIL_DECK_IDS.includes(r.id));
let world: Awaited<ReturnType<typeof builtSolidParapets>>;
beforeAll(async () => { world = await builtSolidParapets(); }, 120_000);

/** vzdálenost dvou úseků v půdorysu */
function apart(a: number[], b: number[]): number {
  const point = (x: number, z: number, [ax, az, bx, bz]: number[]) => {
    const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(x - ax - dx * t, z - az - dz * t);
  };
  const turn = ([ax, az, bx, bz]: number[], x: number, z: number) => Math.sign((bx - ax) * (z - az) - (bz - az) * (x - ax));
  if (turn(a, b[0], b[1]) * turn(a, b[2], b[3]) < 0 && turn(b, a[0], a[1]) * turn(b, a[2], a[3]) < 0) return 0;
  return Math.min(point(a[0], a[1], b), point(a[2], a[3], b), point(b[0], b[1], a), point(b[2], b[3], a));
}

describe('vydané části úseku', () => {
  const seg = (ax: number, az: number, bx: number, bz: number, hw: number, way: number) => ({ ax, az, bx, bz, ha: 5, hb: 5, hw, way }) as DeckSeg;

  it('drží odstup od cizí koleje po celé délce, ne jen uprostřed kroku', () => {
    for (const end of [2, 6]) {
      const own = seg(0, 0, end, 0, 2, 1), other = seg(end + .1, -5, end + .1, 1, 1.75, 2);
      const runs = railDeckRuns(own, 1, [own, other], () => 0);
      for (const [, t1] of runs) expect(end + .1 - t1 * end, `délka ${end}`).toBeGreaterThanOrEqual(RAIL_GAUGE_CLEAR);
      expect(runs.length).toBe(end === 2 ? 0 : 1);
    }
  });

  it('u strmé cizí koleje nerozhoduje jen výška v nejbližším bodě', () => {
    const own = seg(0, 0, .5, 0, 2, 1), other = { ...seg(.25, -8, .25, 4, 1.75, 2), ha: 6.92, hb: 9.32 };
    expect(railDeckRuns(own, 1, [own, other], () => 0)).toEqual([]);
  });
});

describe('zábradlí železničních desek', () => {
  const guards = () => (world.bridges.deckGuards ?? []).filter((g) => g.top !== undefined && Math.abs(g.top - g.base - 1.05) < 1e-6
    && (Math.hypot((g.ax + g.bx) / 2 - 1103, (g.az + g.bz) / 2 - 2160) < 60 || Math.hypot((g.ax + g.bx) / 2 - 1480, (g.az + g.bz) / 2 - 2362) < 130));

  it('stojí u Nuselských schodů i na Otakarově, mimo průjezdný profil a jen nad volným prostorem', () => {
    const all = guards();
    expect(all.filter((g) => g.ax < 1250).length).toBeGreaterThan(8);
    expect(all.filter((g) => g.ax > 1300).length).toBeGreaterThan(8);
    for (const g of all) {
      const x = (g.ax + g.bx) / 2, z = (g.az + g.bz) / 2, y = (g.base + g.endBase!) / 2;
      for (const way of axes) for (let i = 2; i < way.p.length; i += 2)
        expect(apart([g.ax, g.az, g.bx, g.bz], [way.p[i - 2], way.p[i - 1], way.p[i], way.p[i + 1]]), `${way.id} u ${x.toFixed(1)}, ${z.toFixed(1)}`)
          .toBeGreaterThan(RAIL_GAUGE_CLEAR - .05);
      const len = Math.hypot(g.bx - g.ax, g.bz - g.az), nx = -(g.bz - g.az) / len, nz = (g.bx - g.ax) / len;
      // aspoň na jedné straně zábradlí je pod ním volno
      expect(Math.min(world.terrain.heightAt(x + nx * .6, z + nz * .6), world.terrain.heightAt(x - nx * .6, z - nz * .6)), `${x.toFixed(1)}, ${z.toFixed(1)}`).toBeLessThan(y - .9);
    }
  });

  it('žádný kus nestojí osamocený', () => {
    const all = guards();
    const length = all.map((g) => Math.hypot(g.bx - g.ax, g.bz - g.az)), group = all.map((_, i) => i);
    const root = (i: number): number => group[i] === i ? i : (group[i] = root(group[i]));
    const ends = (g: typeof all[number]) => [[g.ax, g.az], [g.bx, g.bz]];
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++)
      if (ends(all[i]).some(([x, z]) => ends(all[j]).some(([a, b]) => Math.hypot(x - a, z - b) < 1.2))) group[root(i)] = root(j);
    const total = new Map<number, number>();
    all.forEach((_, i) => total.set(root(i), (total.get(root(i)) ?? 0) + length[i]));
    for (const [i, sum] of total) expect(sum, `${all[i].ax.toFixed(1)}, ${all[i].az.toFixed(1)}`).toBeGreaterThan(1.9);
  });

  it('kolize zastaví na hraně desky, zdola se o ni nezavadí', () => {
    const collision = new Collision(world.terrain, world.bridges, [], [], []);
    for (const g of guards().filter((_, i) => i % 10 === 0)) {
      const x = (g.ax + g.bx) / 2, z = (g.az + g.bz) / 2;
      expect(collision.resolve(x, z, .3, g.base + .2, 1.5).hit, `${x.toFixed(1)}, ${z.toFixed(1)}`).toBe(true);
    }
  });
});
