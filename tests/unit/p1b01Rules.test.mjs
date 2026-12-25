import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { appendedLayers } from '../../src/data/iprAppend.mjs';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import { P1B01_PREFIX, P1B01_ROOFS, P1B01_SHEETS, P1B01_TILE_DELTAS,
  P1B01_TILES, p1b01TileKey } from '../../tools/ipr-3d/p1b-01-rules.mjs';
import { tileWindow } from '../../tools/ipr-3d/p2-n10-rules.mjs';

const readBatch = tile => JSON.parse(readFileSync(new URL(
  `../../tools/ipr-3d/batches/t_${tile[0]}_${tile[1]}.json`, import.meta.url), 'utf8'));
const prefixSha = rows => createHash('sha256').update(JSON.stringify(rows)).digest('hex');

describe('P1B-01 · Praha 1', () => {
  it('připojuje právě 11 střech za nezměněný prefix a ve schválených slotech', () => {
    expect(P1B01_TILES).toEqual([[-5, 0], [1, 2]]);
    expect(P1B01_ROOFS.map(({ slot, tile }) => [p1b01TileKey(tile), slot])).toEqual([
      ...Array.from({ length: 10 }, (_, i) => ['-5/0', 23000 + i]), ['1/2', 23010],
    ]);
    expect(P1B01_ROOFS).toHaveLength(11);
    for (const tile of P1B01_TILES) {
      const key = p1b01TileKey(tile), batch = readBatch(tile), prefix = P1B01_PREFIX[key];
      expect(batch.buildings).toHaveLength(prefix + P1B01_ROOFS.filter(row => p1b01TileKey(row.tile) === key).length);
      expect(prefixSha(batch.buildings.slice(0, prefix))).toBe(key === '-5/0'
        ? 'eaa7f339e87d6d363b68094322722a33e666c52375d91d72e3c65ddefd42aeff'
        : '9e9bf410440a2bdbb5554434c8aa56cc73f0998d741f678ae9da70f71fd54cd5');
      const additions = batch.buildings.slice(prefix);
      expect(additions.map(row => [row.slot, row.id, row.iprId])).toEqual(P1B01_ROOFS
        .filter(row => p1b01TileKey(row.tile) === key).map(({ slot, id, iprId }) => [slot, id, iprId]));
      expect(new Set(batch.buildings.map(row => row.slot)).size).toBe(batch.buildings.length);
      expect(new Set(batch.buildings.map(row => row.id)).size).toBe(batch.buildings.length);
      expect(Math.max(...batch.buildings.slice(0, prefix).map(row => row.slot))).toBeLessThan(additions[0].slot);
      expect(batch.buildings.length).toBeLessThanOrEqual(128);
    }
  });

  it('přidává sloty do IPRA za vydaný prefix ve vzestupném dekódovacím pořadí', () => {
    const prefixes = new Map([
      ['-5/0', [4630, 4631, 4655, 4656, 4717, 4718, 4719, 4720, 4721, 4722, 4723]],
      ['1/2', [4672, 4673, 4674]],
    ]);
    for (const tile of P1B01_TILES) {
      const key = p1b01TileKey(tile), layer = appendedLayers.find(row => row.tx === tile[0] && row.tz === tile[1]);
      const added = P1B01_ROOFS.filter(row => p1b01TileKey(row.tile) === key).map(row => row.slot);
      expect(layer.slots).toEqual([...prefixes.get(key), ...added]);
      expect(layer.slots).toEqual([...layer.slots].sort((a, b) => a - b));
    }
  });

  it('uvádí úplné zdrojové listy celých oken bez rozšíření vydané výjimky', () => {
    for (const tile of P1B01_TILES) {
      const key = p1b01TileKey(tile), batch = readBatch(tile), expected = P1B01_SHEETS[key];
      expect(batch.bounds).toEqual(tileWindow(tile));
      expect(batch.sheets).toEqual(expected);
      expect(buildingSheetSources({ tile, bounds: batch.bounds, sheets: batch.sheets })
        .map(row => row.sheet)).toEqual(expected);
    }
  });

  it('držÍ variantu B na celé dlaždici a sloty řadí podle přínosu/ceny', () => {
    for (const tile of P1B01_TILES) {
      const key = p1b01TileKey(tile), rows = P1B01_ROOFS.filter(row => p1b01TileKey(row.tile) === key);
      const delta = P1B01_TILE_DELTAS[key];
      expect(rows.reduce((sum, row) => sum + row.lod0, 0)).toBe(delta.addedLod0);
      expect(rows.reduce((sum, row) => sum + row.lod1, 0)).toBe(delta.addedLod1);
      expect(delta.totalLod0).toBe(delta.prefixLod0 + delta.addedLod0);
      expect(delta.totalLod1).toBe(delta.prefixLod1 + delta.addedLod1);
      expect(delta.totalLod0).toBeLessThanOrEqual(2_000);
      expect(delta.totalLod1).toBeLessThanOrEqual(2_000);
      expect(delta.totalLod1).toBeLessThanOrEqual(2_000 - 64);
      expect(rows.every(row => row.lod0 <= 2_000 && row.lod1 <= 2_000)).toBe(true);
      for (let i = 1; i < rows.length; i++) expect(rows[i - 1].benefitPerCost).toBeGreaterThanOrEqual(rows[i].benefitPerCost);
    }
  });
});
