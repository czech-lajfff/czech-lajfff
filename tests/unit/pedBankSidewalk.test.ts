import { describe, expect, it } from 'vitest';
import { pedRig } from './support/pedRig';
import { walkers } from './support/pedWorld';

// Nábřeží Edvarda Beneše pod Letnou: odvozený chodník na straně svahu lezl o 6 m výš a chodcům skákala výška.
describe('chodník ulice pod svahem', () => {
  it('nevede svahem vysoko nad ulicí a jinde zůstává', async () => {
    const { peds, sources, ctx } = await walkers(-466, -665);
    const terrain = (ctx as unknown as { terrain: { streetTop(id: number, x: number, z: number): number | undefined } }).terrain;
    let length = 0, above = 0;
    for (const source of sources.filter((s) => s.road?.id === 115721672)) for (const path of peds.build(source)) {
      if (!path.side) continue;
      length += path.len;
      for (let s = 0; s <= path.len; s += 0.25) {
        const p = peds.sample(path, s), street = terrain.streetTop(115721672, p.x, p.z);
        if (street !== undefined) above = Math.max(above, peds.groundY(path, p.x, p.z) - street);
      }
    }
    expect(length).toBeGreaterThan(50);
    expect(above).toBeLessThan(3);
  }, 120_000);

  // Trasa začínala za nábřežní zdí (u x −510, z −652): chodec vytlačený před zeď tam stál napořád.
  it('nezačíná za zdí ani pod srázem', async () => {
    const { peds, sources, ctx } = await walkers(-466, -665);
    const col = (ctx as unknown as { collision: { rayDistance(ax: number, az: number, bx: number, bz: number, y: number, fixed: boolean, y1: number): number } }).collision;
    let ends = 0;
    for (const source of sources.filter((s) => s.road?.id === 115721672)) for (const path of peds.build(source)) {
      if (!path.side) continue;
      for (const [from, dir] of [[0, 1], [path.len, -1]]) {
        let a = peds.sample(path, from), ay = peds.groundY(path, a.x, a.z);
        ends++;
        for (let d = 0.5; d <= 3; d += 0.5) {
          const b = peds.sample(path, from + dir * d), by = peds.groundY(path, b.x, b.z);
          expect(Math.abs(by - ay), `sráz u ${b.x.toFixed(1)}, ${b.z.toFixed(1)}`).toBeLessThanOrEqual(0.5);
          const y = Math.min(ay, by) + 0.6;
          expect(col.rayDistance(a.x, a.z, b.x, b.z, y, true, y), `zeď u ${b.x.toFixed(1)}, ${b.z.toFixed(1)}`).toBeGreaterThan(Math.hypot(b.x - a.x, b.z - a.z) - 0.05);
          a = b; ay = by;
        }
      }
    }
    expect(ends).toBeGreaterThan(4);
  }, 120_000);
});

describe('konec chodníku za zdí', () => {
  /** rovná trasa podél osy x, zdi napříč v daných místech; vrací zbylé úseky jako [začátek, konec] a počet paprsků */
  function trim(len: number, walls: number[]) {
    const { ctx, inner } = pedRig(0, 0);
    let rays = 0;
    ctx.collision.rayDistance = (ax, az, bx, bz) => {
      rays++;
      const wall = walls.find((w) => (ax - w) * (bx - w) <= 0 && ax !== w);
      return wall === undefined ? Math.hypot(bx - ax, bz - az) : Math.abs(wall - ax);
    };
    const path = { src: { road: { id: 1 } }, pts: new Float32Array([0, 0, len, 0]), cum: new Float32Array([0, len]), len, side: 1, bridge: false };
    const runs = (inner as unknown as { trimEnds(p: unknown, minLen: number): { pts: ArrayLike<number> }[] }).trimEnds(path, 8);
    return { runs: runs.map((r) => [r.pts[0], r.pts[r.pts.length - 2]]), rays };
  }

  it('najde i zeď těsně před koncem prvního kroku', () => {
    expect(trim(10, [0.48]).runs).toEqual([[0.5, 10]]);
    expect(trim(10, [9.52]).runs).toEqual([[0, 9.5]]);
  });

  it('řadu překážek odřízne najednou a každý krok měří jen jednou', () => {
    const walls = Array.from({ length: 20 }, (_, i) => 1.2 + i * 2.5);
    const { runs, rays } = trim(100, walls);
    expect(runs).toEqual([[49, 100]]);
    expect(rays).toBeLessThan(120);
  });
});
