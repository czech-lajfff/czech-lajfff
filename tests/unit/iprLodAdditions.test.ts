import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import type { PlacedBuilding } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { IPR_LOD_EXCLUDED, iprLodAdditions, lodBuildingIds } from '../../src/world/iprLodAdditions';
import { fitIprRoof } from '../../src/world/iprRoof';
import batch from '../../tools/ipr-3d/batches/t_-3_-2.json';

const read = (file: string) => Uint8Array.from(readFileSync('public/data/' + file)).buffer;
const terrain = decodeTerrain(read('terrain.bin'));
const { buildings } = decodeTile(read('world/t_-3_-2.bin'));
const lodData = decodeLod(read('world/lod.bin'));
const blocks = lodData.tiles;
const lodIds = lodBuildingIds(lodData);
const tile = blocks.find(t => t.tx === -3 && t.tz === -2)!;
const faces = decodeIprTile(read('ipr-3d/t_-3_-2.bin'), tile.tx, tile.tz);
const row = batch.buildings.filter(b => b.slot >= 903 && b.slot <= 910);
const roofs = new Map<number, PlacedBuilding>();
for (const { id, slot } of row) {
  const rec = buildings.find(b => b.id === id)!;
  const levels = Array.from({ length: rec.p.length / 2 }, (_, i) =>
    sampleHeight(terrain, rec.p[2 * i], rec.p[2 * i + 1]));
  const base = Math.min(...levels);
  const iprRoof = fitIprRoof(rec, faces.get(slot)!, base);
  roofs.set(id, { rec, base, top: Math.max(...levels) + rec.h, iprRoof: iprRoof ?? undefined });
}

it('Zlatá ulička: jen při aktivním IPR doplní přesné obrysy z místní dlaždice', () => {
  const ids = row.map(b => b.id);
  expect(ids).toEqual([
    1568419076, 1568419077, 1568419081, 1568419082,
    1568419084, 1568419085, 1568419086, 1568419089,
  ]);
  expect(blocks.flatMap(t => t.buildings).filter(b => ids.includes(b.id))).toEqual([]);
  expect(ids.every(id => !lodIds.has(id))).toBe(true);
  expect(iprLodAdditions(tile, buildings, new Map(), lodIds)).toEqual([]);
  // Bez seznamu ID celého lod.bin nelze absenci prokázat.
  expect(iprLodAdditions(tile, buildings, roofs, undefined)).toEqual([]);
  const added = iprLodAdditions(tile, buildings, roofs, lodIds);
  expect(added.map(({ b }) => b.id)).toEqual(ids);
  for (const { b, base, tx, tz } of added) {
    const placed = roofs.get(b.id)!;
    expect(b).toBe(placed.rec);
    expect([base, tx, tz]).toEqual([placed.base, -3, -2]);
  }
  expect(iprLodAdditions(tile, buildings, roofs, lodIds)).toEqual(added);
  // Pořadí podle ID nezávisí na pořadí osazení.
  expect(iprLodAdditions(tile, buildings, new Map([...roofs].reverse()), lodIds)).toEqual(added);
  const complete = { ...tile, buildings: [...tile.buildings, ...added.map(a => a.b)] };
  expect(iprLodAdditions(complete, buildings, roofs, lodIds)).toEqual([]);
  // Budova přítomná kdekoli v lod.bin se nedoplní, ani z jiné dlaždice.
  expect(iprLodAdditions(tile, buildings, roofs, new Set([...lodIds, ids[0]])).map(({ b }) => b.id)).toEqual(ids.slice(1));
  expect(tile.buildings.some(b => ids.includes(b.id))).toBe(false);
});

it('nepřijme cizího vlastníka, duplicitní zdroj, kopii místo osazeného obrysu ani výjimky #685', () => {
  const { id } = row[0], placed = roofs.get(id)!, { rec } = placed;
  const one = new Map([[id, placed]]);
  expect(iprLodAdditions({ ...tile, tz: -1 }, buildings, one, lodIds)).toEqual([]);
  expect(iprLodAdditions(tile, [rec, rec], one, lodIds)).toEqual([]);
  expect(iprLodAdditions(tile, [{ ...rec }], one, lodIds)).toEqual([]);
  expect([...IPR_LOD_EXCLUDED.keys()]).toEqual([26426910, 1568419078, 1568419079, 1568419094]);
  for (const excluded of [26426910, 1568419078, 1568419079, 1568419071]) {
    expect(batch.buildings.some(b => b.id === excluded)).toBe(false);
    const other = buildings.find(b => b.id === excluded)!;
    expect(iprLodAdditions(tile, buildings, new Map([[excluded, { ...placed, rec: other }]]), lodIds)).toEqual([]);
  }
  // Vyřazení platí i pro jinak vyhovující osazení s vlastním obrysem.
  for (const excluded of [26426910, 1568419078, 1568419079]) {
    const other = buildings.find(b => b.id === excluded)!;
    expect(lodIds.has(excluded)).toBe(false);
    expect(iprLodAdditions(tile, [other], new Map([[excluded, { ...placed, rec: other }]]), lodIds)).toEqual([]);
  }
});

it('vyžaduje obě osazení, platnou výšku a nezvednutou budovu uvnitř dlaždice', () => {
  const { id } = row[0], placed = roofs.get(id)!, { rec, iprRoof } = placed;
  const outside = rec.p.slice();
  outside[1] = -499;
  for (const change of [
    { iprRoof: undefined }, { iprRoof: { ...iprRoof!, far: [] } }, { iprRoof: { ...iprRoof!, near: [] } },
    { base: NaN }, { top: Infinity }, { top: placed.base }, { rec: { ...rec, h: 0 } },
    { rec: { ...rec, minH: 1 } }, { rec: { ...rec, p: outside } }, { rec: { ...rec, t: 'church' } },
    { rec: { ...rec, t: 'city_wall' } },
  ]) {
    const invalid = { ...placed, ...change };
    expect(iprLodAdditions(tile, [invalid.rec], new Map([[id, invalid]]), lodIds)).toEqual([]);
  }
});
