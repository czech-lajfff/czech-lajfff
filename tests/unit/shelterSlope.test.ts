import { describe, expect, it } from 'vitest';
import { farPlinth, furnitureBase, legsMesh } from '../../src/city/furnitureBase';
import { FURN_FOOT, plinthGround } from '../../src/city/furnitureFoot';
import { furnitureMeshes, FURN } from '../../src/city/furnitureModels';
import { walkers } from './support/pedWorld';

type Height = (x: number, z: number) => number;

const seat = (x: number, z: number, h: number, street: Height, ground: Height = street) => furnitureBase('shelter', x, z, h, street, undefined, ground);

describe('přístřešek na svahu', () => {
  it('na rovině a při malých nerovnostech zůstává, jak stál, a nic se k němu nepřidává', () => {
    expect(seat(0, 0, 0, () => 5)).toEqual({ y: 5, low: 5, plinth: 0 });
    // 10 cm nahoru vzadu, 4 cm dolů vpředu
    expect(seat(0, 0, 0, (_x, z) => (z < 0 ? 5 - z * 0.133 : 5 - z * 0.05))).toMatchObject({ y: 5, plinth: 0 });
  });

  it('ve svahu se zvedne jen tolik, aby zem nevystupovala víc než 15 cm, a sloupky sahají až k zemi', () => {
    const ground: Height = (_x, z) => 5 - z * 0.4;
    const foot = seat(0, 0, 0, ground), half = FURN_FOOT.shelter[1];
    expect(foot.y).toBeCloseTo(5 + half * 0.4 - 0.15, 5);
    expect(foot.low).toBeCloseTo(5 - half * 0.4, 5);
    expect(foot.y - foot.plinth).toBeLessThan(foot.low - 0.05);
    const mesh = legsMesh(foot.plinth), ys = [...mesh.pos].filter((_, i) => i % 3 === 1);
    expect(Math.min(...ys)).toBeCloseTo(-foot.plinth, 5);
    expect(Math.max(...ys)).toBeCloseTo(0, 5);
    expect(mesh.verts).toBe(mesh.pos.length / 3);
  });

  it('prodloužení navazuje na díl modelu, který se zrovna kreslí, i z dálky', () => {
    const near = legsMesh(0.7), far = farPlinth(near);
    // nad každým prodloužením musí model v daném rozlišení něco mít
    for (const [legs, lod] of [[near, 0], [far, 1]] as const) {
      const model = furnitureMeshes(lod)[FURN.indexOf('shelter')].pos, top = Math.max(...[...legs.pos].filter((_, i) => i % 3 === 1));
      for (let v = 0; v < legs.verts; v += 36) {
        const xs: number[] = [], zs: number[] = [];
        for (let i = v; i < v + 36; i++) { xs.push(legs.pos[3 * i]); zs.push(legs.pos[3 * i + 2]); }
        const held = [...Array(model.length / 9).keys()].some((t) => {
          const p = [0, 1, 2].map((k) => [model[9 * t + 3 * k], model[9 * t + 3 * k + 1], model[9 * t + 3 * k + 2]]);
          const span = (axis: number) => [Math.min(...p.map((q) => q[axis])), Math.max(...p.map((q) => q[axis]))];
          const [x0, x1] = span(0), [y0] = span(1), [z0, z1] = span(2);
          return y0 <= top + 0.001 && x0 <= Math.max(...xs) && x1 >= Math.min(...xs) && z0 <= Math.max(...zs) && z1 >= Math.min(...zs);
        });
        expect(held, `lod ${lod}, prodloužení u x ${xs[0]}, z ${zs[0]}`).toBe(true);
      }
    }
    expect(Math.min(...[...far.pos].filter((_, i) => i % 3 === 1))).toBeCloseTo(-0.7, 5);
  });

  // nejhorší místo ve městě (nahoru 0,80 m, dolů 0,67 m) a severní předmostí Čechova mostu
  it.each([[-2020.3, -3147.5, 5.375], [-328.1, -731.4, 0.295]])('na skutečných datech u %f, %f terén neprorazí a podlaha nevisí', async (x, z, h) => {
    const { ctx } = await walkers(x, z);
    const col = ctx.collision as unknown as { standAt: Height; drawnStreetAt(x: number, z: number, hint: number): number };
    const street: Height = (a, b) => col.standAt(a, b), reach = col.standAt(x, z) + 3;
    const ground: Height = (a, b) => col.drawnStreetAt(a, b, reach);
    const before = plinthGround(x, z, h, ground, 0, 'shelter');
    expect(before.top - street(x, z)).toBeGreaterThan(0.25);
    const foot = seat(x, z, h, street, ground), [hx, hz] = FURN_FOOT.shelter, c = Math.cos(h), s = Math.sin(h);
    for (let lx = -hx; lx <= hx; lx += 0.25) for (let lz = -hz; lz <= hz; lz += 0.15) {
      const g = ground(x + c * lx + s * lz, z - s * lx + c * lz);
      // mez kódu je 15 cm na sondách plinthGround (rozteč asi 1 × 0,75 m); hustší mřížka testu najde mezi nimi až o 2 cm víc
      expect(g - foot.y).toBeLessThanOrEqual(0.15 + 0.02);
      expect(foot.y - Math.max(foot.plinth, 0.05) - g).toBeLessThanOrEqual(0);
    }
  }, 120_000);
});
