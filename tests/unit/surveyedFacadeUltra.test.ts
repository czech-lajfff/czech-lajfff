import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { geometryFromArrays } from '../../src/world/Buildings';
import { buildTileGeometry, markArcades } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { PASSAGE_PLASTER, SURVEYED_WALL } from '../../src/world/passageShape';
import { BLACK_EAGLE, LICHTENSTEIN_ARCADE, LICHTENSTEIN_PALACE, THUN_PALACE } from '../../src/world/surveyedFacade';

// Otisky vykreslených atributů v dávce 132 před zavedením značky líce.
// Barva Lichtenštejna má samostatnou kontrolu okapu, aby se obě opravy daly sloučit nezávisle.
const reference = [
  [LICHTENSTEIN_PALACE, '520e51c4d816c55cf07e42d0e115b88efc5d54aebe3e9093411d27bdeaf381d5'],
  [LICHTENSTEIN_ARCADE, 'aa3306d0a63c6912fab9a9f96c3fc3d1a60abbed3f1592d175d38f8838f6085c'],
  [THUN_PALACE, '6820cf64126b373e2120d8ea9f7a37f4fa2e97621da1dbbb151530c98e25accb'],
  [BLACK_EAGLE, 'ed5e41eb08e3f1253f94fcb7c573c7dd1d9b82165a9590e8733f9603bd2195f3'],
] as const;
const digest = (array: ArrayBufferView) =>
  createHash('sha256').update(new Uint8Array(array.buffer, array.byteOffset, array.byteLength)).digest('hex');

it('Zaměřené líce používají přesný aFac a bez varianty Ultra dávají původní hodnoty', () => {
  const { buildings, roads } = decodeTile(readFileSync('public/data/world/t_-3_-1.bin'));
  const terrain = decodeTerrain(readFileSync('public/data/terrain.bin'));
  const streetHeight = (x: number, z: number) => sampleHeight(terrain, x, z);
  const { plinth, below, above, plaster } = SURVEYED_WALL;

  for (const [id, expected] of reference) {
    const rec = buildings.find(b => b.id === id)!;
    const heights = Array.from({ length: rec.p.length / 2 }, (_, i) => streetHeight(rec.p[i * 2], rec.p[i * 2 + 1]));
    const info = [{ rec, base: Math.min(...heights), top: Math.max(...heights) + rec.h, streetHeight }];
    markArcades(info, roads);
    const g = buildTileGeometry(info, () => false)!;
    const geo = geometryFromArrays(g);
    const attr = geo.getAttribute('aFac');
    expect(attr.itemSize).toBe(4);
    expect(attr.array).toBeInstanceOf(Float32Array);

    const extra = g.extra.slice(), finish: number[] = [];
    for (let i = 0; i < extra.length; i += 4) {
      const code = extra[i + 3];
      if (extra[i] !== PASSAGE_PLASTER[0] || extra[i + 1] !== PASSAGE_PLASTER[1] ||
          extra[i + 2] !== 0 || code < plinth - below || code > plaster) continue;
      finish.push(code);
      extra[i + 3] = 0;
    }

    if (id === LICHTENSTEIN_PALACE) {
      expect(Math.min(...finish)).toBeLessThan(plinth);
      expect(Math.max(...finish)).toBeGreaterThan(plinth);
      expect(Math.max(...finish)).toBeLessThanOrEqual(plinth + above);
    } else if (id === THUN_PALACE) {
      expect(new Set(finish)).toEqual(new Set([plaster]));
    } else {
      expect(finish).toHaveLength(0);
    }

    const arrays = id === LICHTENSTEIN_PALACE
      ? [g.position, g.normal, extra, g.index]
      : [g.position, g.normal, g.color, extra, g.index];
    expect(createHash('sha256').update(arrays.map(digest).join('')).digest('hex'), String(id)).toBe(expected);
    geo.dispose();
  }
});
