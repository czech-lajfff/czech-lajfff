import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { batchCatalog, parseBatch } from '../../tools/ipr-3d/batches.mjs';

const name = 't_2_2.json';
const batch = JSON.parse(readFileSync(new URL('../../tools/ipr-3d/batches/t_2_2.json', import.meta.url)));
const catalogParts = JSON.parse(readFileSync(new URL('../../src/data/iprCatalogParts.json', import.meta.url)));
const expected = [
  [31570686, 102631], [29251507, 100998], [581914909, 106885], [31570630, 104671],
  [31569211, 107257], [31571956, 106192], [29251394, 99762], [31571690, 105798],
  [29376562, 100503], [28833177, 104835], [29251399, 100251], [29251505, 101953],
  [29376559, 100019], [31571697, 106319], [29251504, 101422], [32504882, 102218],
  [31570687, 102727], [389910332, 104633], [28833086, 103776], [29250438, 101008],
  [29251499, 100757], [389910325, 106428], [679602775, 101140],
];

describe('Praha 2 · N03 · dlaždice 2/2', () => {
  it('připíná jen P2, jednu dlaždici, dva zdrojové listy a 23 jedinečných vazeb v pořadí přínosu', () => {
    expect(parseBatch(name, batch)).toEqual(batch);
    expect(batch.tile).toEqual([2, 2]);
    expect(batch.bounds).toEqual([900, 900, 1600, 1600]);
    expect(batch.sheets).toEqual(['56-1', '56-2']);
    expect(catalogParts['t_2_2.bin']).toBe('p2-03');
    expect(batch.buildings).toHaveLength(23);
    expect(batch.buildings.map(({ id, iprId }) => [id, iprId])).toEqual(expected);
    expect(batch.buildings.map(({ slot }) => slot)).toEqual(Array.from({ length: 23 }, (_, i) => 5256 + i));
    expect(new Set(batch.buildings.map(({ id }) => id)).size).toBe(batch.buildings.length);
    expect(new Set(batch.buildings.map(({ iprId }) => iprId)).size).toBe(batch.buildings.length);
  });

  it('zahrne nový vstup do sběrače listů a zachová výběry ostatních proudů', () => {
    const catalog = batchCatalog();
    expect(catalog.paths).toContain('tools/ipr-3d/batches/t_2_2.json');
    expect(catalog.inputs['56-1'].file).toBe('BD3_Prah_6-1_shp.zip');
    expect(catalog.inputs['56-2'].file).toBe('BD3_Prah_6-2_shp.zip');
    expect(catalog.registry['t_2_2.bin']).toEqual(batch.buildings.map(({ slot, id, iprId }) => ({ slot, id, iprId })));
    expect(catalog.batches.filter(b => b.tile.join('/') === '2/2')).toHaveLength(1);
  });
});
