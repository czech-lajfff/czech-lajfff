import { describe, expect, it } from 'vitest';
import { GROUND_MATERIAL as material, GroundMaterialMask, MATERIAL_EDGE_BIT, MATERIAL_GAP_SHIFT, MATERIAL_GAP_STEPS, MATERIAL_ID } from '../../src/world/groundMaterialMask';

const bounds = { minX: 0, minZ: 0, maxX: 8, maxZ: 8 };
const square = (x0: number, z0: number, x1: number, z1: number) => [x0, z0, x1, z0, x1, z1, x0, z1];
const at = (mask: GroundMaterialMask, x: number, z: number) => mask.data[z * mask.px + x] & (MATERIAL_ID | MATERIAL_EDGE_BIT);
const share = (mask: GroundMaterialMask, x: number, z: number) => 1 - (mask.data[z * mask.px + x] >> MATERIAL_GAP_SHIFT & 7) / MATERIAL_GAP_STEPS;
/** totéž, co počítá groundMaterialAt v Terrain.ts */
function vote(mask: GroundMaterialMask, x: number, z: number): number {
  const ax = Math.floor(x - 0.5), az = Math.floor(z - 0.5), fx = x - 0.5 - ax, fz = z - 0.5 - az;
  const near = [[0, 0, (1 - fx) * (1 - fz)], [1, 0, fx * (1 - fz)], [0, 1, (1 - fx) * fz], [1, 1, fx * fz]]
    .map(([i, j, w]) => ({ id: at(mask, ax + i, az + j) & MATERIAL_ID, s: share(mask, ax + i, az + j), w }));
  const votes = near.map(({ id }) => near.reduce((sum, n) => sum + n.w * (n.id === id ? n.s : 1 - n.s), 0));
  return near[votes.indexOf(Math.max(...votes))].id;
}

describe('maska povrchu terénu', () => {
  it('sousední plochy nepřidají třetí materiál ani mezeru na společné šikmé hraně', () => {
    const mask = new GroundMaterialMask(bounds, 8);
    mask.polygon([0, 0, 8, 0, 0, 8], [], material.paving);
    mask.polygon([8, 0, 8, 8, 0, 8], [], material.sett);
    expect(new Set(mask.data.map(value => value & MATERIAL_ID))).toEqual(new Set([material.paving, material.sett]));
    expect(at(mask, 1, 1)).toBe(material.paving);
    expect(at(mask, 7, 7)).toBe(material.sett);
    mask.markEdges();
    expect(at(mask, 1, 1)).toBe(material.paving);
    expect(at(mask, 3, 3)).toBe(material.paving | MATERIAL_EDGE_BIT);
    expect(at(mask, 4, 3)).toBe(material.sett | MATERIAL_EDGE_BIT);
    expect(new Set(mask.data.map(value => value & MATERIAL_ID)))
      .toEqual(new Set([material.paving, material.sett]));
  });

  it('díra v polygonu odkryje podklad a neoznačená stezka zachová dlažbu', () => {
    const mask = new GroundMaterialMask(bounds, 8);
    mask.polygon(square(-3, 0, 8, 8), [square(3, 3, 5, 5)], material.mosaic);
    mask.stroke([-2, 3.5, 10, 3.5], 1, material.path);
    expect(at(mask, 1, 3)).toBe(material.mosaic);
    expect(at(mask, 4, 3)).toBe(material.path);
    expect(at(mask, 4, 4)).toBe(material.ground);
    mask.stroke([1.5, 0, 1.5, 8], 1, material.none);
    expect(at(mask, 1, 3)).toBe(material.none);
    expect(at(mask, 2, 3)).toBe(material.mosaic);
  });

  it('mírně šikmá hranice vede rovně, ne po celých bodech', () => {
    const px = 64, mask = new GroundMaterialMask({ minX: 0, minZ: 0, maxX: px, maxZ: px }, px), line = (x: number) => 20.3 + x / 9;
    mask.polygon([-5, line(-5), 70, line(70), 70, 80, -5, 80], [], material.sett);
    mask.markEdges();
    let worst = 0;
    for (let x = 3; x < 60; x += 0.25) {
      let z = 15;
      while (vote(mask, x, z) !== material.sett) z += 0.02;
      worst = Math.max(worst, Math.abs(z - line(x)));
    }
    expect(worst).toBeLessThan(0.25); // bez krytí v bodě přes půl bodu
  });

  it('překryté díly jedné cesty nezvětší krytí na jejím kraji a záplata uvnitř plochy nezanechá stopu', () => {
    const mask = new GroundMaterialMask(bounds, 8);
    mask.stroke([-2, 3.65, 4, 3.65, 10, 3.65], 2, material.none);
    for (let x = 0; x < 8; x++) {
      expect(at(mask, x, 2)).toBe(material.ground); // cesta zabírá 0,35 bodu
      expect(Math.abs(share(mask, x, 2) - 0.65)).toBeLessThan(0.16); // svisle po čtvrtinách, uložené po čtrnáctinách
      expect(share(mask, x, 3)).toBe(1);
    }
    mask.polygon(square(0, 0, 8, 8), [], material.paving);
    expect(new Set(mask.data)).toEqual(new Set([material.paving]));
  });

  it('asfaltová krajnice zachová dlažbu z mapy a zakryje neoznačenou zem', () => {
    const mask = new GroundMaterialMask(bounds, 8);
    mask.polygon(square(0, 0, 4, 8), [], material.paving);
    mask.stroke([-2, 3.5, 10, 3.5], 1, material.asphalt, true, true);
    expect(at(mask, 1, 3)).toBe(material.paving);
    expect(at(mask, 6, 3)).toBe(material.asphalt);
  });
});
