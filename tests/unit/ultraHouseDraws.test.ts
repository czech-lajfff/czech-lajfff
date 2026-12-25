import { describe, expect, it } from 'vitest';
import { buildTileQuadrants, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { geometryFromArrays } from '../../src/world/Buildings';
import { addGableFrames, addHouseDraws } from '../../src/world/ultra/gableFrames';
import { facadeGlsl } from '../../src/world/ultra/facadeShader';

const house = (id: number, x: number): PlacedBuilding =>
  ({ rec: { id, h: 16, p: [x, 10, x + 12, 10, x + 12, 22, x, 22], roof: 'flat' }, base: 0, top: 16 }) as unknown as PlacedBuilding;

describe('výzdoba domu v Ultra', () => {
  it('losuje se jednou pro celý dům, ne podle okapu průčelí', () => {
    const ids = [101, 102, 103, 104, 105], geo = geometryFromArrays(buildTileQuadrants(ids.map((id, i) => house(id, 20 + i * 20)), () => false, 0, 0)[3]!);
    addGableFrames(geo);
    const { position, aFac, aGabEnds } = geo.attributes, draws = ids.map(() => new Set<number>());
    for (let v = 0; v < position.count; v++) if (aFac.getZ(v) > 0.6 && aFac.getY(v) > 0) draws[Math.floor((position.getX(v) - 19) / 20)].add(aGabEnds.getX(v));
    for (const d of draws) expect(d.size).toBe(1);
    expect(new Set(draws.flatMap((d) => [...d])).size).toBeGreaterThan(2);
    expect(facadeGlsl.branch).toContain('(gFrame ? floor(gH * 0.5) : floor(vGabEnds.x + 0.5))');
  });

  it('nepřepíše souřadnice štítů a hřebenů', () => {
    const main = new Float32Array(16), ends = new Float32Array(12);
    main[4 + 3] = 5; ends[3] = 1.5; // štít
    main[8 + 2] = -1; ends[6] = 2.5; // střecha s hřebenem
    addHouseDraws({ main, ends }, [0, 7, 3, 9]);
    expect([ends[0], ends[3], ends[6], ends[9]]).toEqual([7, 1.5, 2.5, 9]);
  });
});
