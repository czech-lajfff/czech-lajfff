import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { tileFile } from '../../src/data/worldCodec.mjs';
import { batchCatalog, parseBatch, registryText } from '../../tools/ipr-3d/batches.mjs';
import { resolveBuildingBatches } from '../../tools/ipr-3d/legacy-batches.mjs';
import { BRIDGES, BUILDING_BOUNDS, BUILDING_TILE, BUILDINGS, PRAHA1_BUILDING_BATCHES } from '../../tools/ipr-3d/pilot.mjs';

const original = readFileSync(new URL('../../tools/ipr-3d/pilot-buildings.json', import.meta.url), 'utf8');
const registry = JSON.parse(original);
const windows = [{ tile: BUILDING_TILE, bounds: BUILDING_BOUNDS }, ...PRAHA1_BUILDING_BATCHES];
const control = BUILDINGS.find(b => b.slot === 7);
const pilot = tileFile(...BUILDING_TILE);
const extra = { slot: 60000, id: 10000001, iprId: 9000001 };

function batch(tile, buildings) {
  const [x, z] = tile.map(v => v * 500);
  return parseBatch(tileFile(...tile).replace('.bin', '.json'), {
    tile, bounds: [x - 100, z - 100, x + 600, z + 600], sheets: ['57-1'], buildings,
  });
}

function extension(i) {
  const { tile } = windows[i];
  const rows = registry[tileFile(...tile)].map(row => ({ ...row }));
  if (!i) rows.forEach((row, j) => { row.iprId = [74279, 74632, 74424, 74483, 74379, 74562][j]; });
  return batch(tile, [...rows, { slot: extra.slot + i, id: extra.id + i, iprId: extra.iprId + i }]);
}

it('bez náhrad zachová původní registr, pořadí, okna a jednou vyloučí souseda', () => {
  const result = resolveBuildingBatches([]);
  expect(registryText(result.registry)).toBe(original);
  expect(Object.values(result.registry).map(rows => rows.map(b => b.slot))).toEqual([
    [1, 2, 3, 4, 5, 6], [8, 9, 10], [12, 13, 14], [15, 16, 17], [18, 19], [23, 24], [25],
  ]);
  expect(result.buildingBatches).toHaveLength(7);
  for (const [i, { tile, bounds }] of windows.entries()) {
    const file = tileFile(...tile);
    const selection = i ? registry[file] : [...extension(0).buildings.slice(0, -1), control];
    expect(result.buildingBatches[i]).toEqual({ tile, bounds, file, selection });
  }
  expect(control).toMatchObject({ id: 182671143, exclude: expect.any(String) });
});

it('nahradí celé výřezy na místě, i při obráceném pořadí a vedle nové dlaždice', () => {
  const added = batch([1, 1], [{ slot: 65000, id: 8000001, iprId: 8000002 }]);
  const all = windows.map((_, i) => extension(i));
  const input = [added, ...all.slice().reverse()];
  const before = structuredClone(input);
  const { buildingBatches, registry } = resolveBuildingBatches(input);
  expect(input).toEqual(before);
  expect(buildingBatches).toHaveLength(8);
  for (const [i, b] of [...all, added].entries()) {
    const file = tileFile(...b.tile);
    expect(registry[file]).toEqual(b.buildings);
    const { selection } = buildingBatches[i];
    expect(buildingBatches[i]).toMatchObject({ ...b, file });
    expect(selection.filter(row => !row.exclude)).toEqual(b.buildings);
    expect(selection.filter(row => row.exclude)).toEqual(file === pilot ? [control] : []);
  }
  expect(registryText(resolveBuildingBatches([]).registry)).toBe(original);
});

it('nechá nepřekryté výřezy beze změny a odpovídá registru vydaných dávek', () => {
  const old = resolveBuildingBatches([]).buildingBatches;
  const mixed = resolveBuildingBatches([extension(5), extension(0), extension(1)]);
  for (const i of [2, 3, 4, 6]) expect(mixed.buildingBatches[i]).toEqual(old[i]);
  const published = readFileSync(new URL('../../src/data/iprBuildingTiles.json', import.meta.url), 'utf8');
  expect(registryText(resolveBuildingBatches(batchCatalog().batches).registry)).toBe(published);
});

it.each(windows.map(({ tile }, i) => [i, tileFile(...tile)]))('odmítne ztrátu a záměny v dávce %i (%s)', i => {
  const b = extension(i);
  for (const field of ['slot', 'id', 'iprId']) {
    const rows = structuredClone(b.buildings);
    const first = rows[0], last = rows.at(-1);
    [first[field], last[field]] = [last[field], first[field]];
    rows.sort((a, b) => a.slot - b.slot);
    expect(() => resolveBuildingBatches([batch(b.tile, rows)])).toThrow(/nezachovala slot/);
  }
  expect(() => resolveBuildingBatches([batch(b.tile, b.buildings.slice(1))])).toThrow(/nezachovala slot/);
});

it('nepřipustí druhý nárok na výřez, slot, OSM ani IPR, ani proti původnímu pilotu', () => {
  const replacement = extension(1);
  const another = batch([1, 1], [extra]);
  for (const b of [replacement, another]) {
    expect(() => resolveBuildingBatches([b, b])).toThrow(/dlaždice/);
  }
  for (const row of [extension(0).buildings[0], replacement.buildings.at(-1), registry['t_-3_0.bin'][0]]) {
    for (const key of ['slot', 'id', 'iprId']) {
      const collision = batch([1, 1], [{ ...extra, [key]: row[key] }]);
      expect(() => resolveBuildingBatches([replacement, collision])).toThrow(/Duplicita/);
    }
  }
});

it('rezervuje souseda i mosty ve všech dávkách včetně náhrady pilotu', () => {
  const b = extension(0);
  for (const row of [{ slot: 7 }, { id: control.id }, ...BRIDGES.flatMap(({ slot, ids, iprId }) =>
    [{ slot }, { id: ids[0] }, { iprId }])]) {
    const buildings = [...b.buildings.slice(0, -1), { ...extra, ...row }];
    expect(() => resolveBuildingBatches([batch(b.tile, buildings)])).toThrow(/Duplicita/);
    expect(() => resolveBuildingBatches([batch([1, 1], [{ ...extra, ...row }])])).toThrow(/Duplicita/);
  }
});
