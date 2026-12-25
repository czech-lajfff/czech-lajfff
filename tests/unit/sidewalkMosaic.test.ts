import { expect, it } from 'vitest';
import { mosaicWalk } from '../../src/roads/sidewalkMosaic';

it('mozaiku přidělí jen doloženým ulicím, ne celému centru', () => {
  expect(mosaicWalk('Na Příkopě')).toBe(true);
  expect(mosaicWalk('Haštalské náměstí')).toBe(true);
  expect(mosaicWalk('Na Kampě')).toBe(false);
  expect(mosaicWalk('Václavské náměstí')).toBe(false);
  expect(mosaicWalk()).toBe(false);
});

it('nepřepíše asfalt, žulovou pěší zónu ani obrubník téže ulice', async () => {
  const { buildRoadTile, KIND } = await import('../../src/roads/roadGeometry');
  const kinds = (cls: string) => {
    const meshes = buildRoadTile({
      rect: { minX: 0, minZ: 0, maxX: 500, maxZ: 500 }, height: () => 0,
      roads: [{ id: 1, t: cls, name: 'Na Příkopě', w: 6, p: Float32Array.of(30, 30, 30, 50) }],
      rails: [], crossings: [], stops: [], junctions: new Map(),
      way: () => ({ cls, flags: 6, surf: cls === 'residential' ? 0 : 1, lanes: 2, w: 6 }),
    });
    return new Set(meshes.flatMap((m) => m ? Array.from(m.road.filter((_, i) => i % 4 === 3), (v) => v >> 8) : []));
  };
  expect(kinds('residential')).toEqual(new Set([KIND.carriage, KIND.curb, KIND.mosaic]));
  expect(kinds('footway')).toEqual(new Set([KIND.mosaic]));
  expect(kinds('pedestrian')).toEqual(new Set([KIND.pedestrian]));
});
