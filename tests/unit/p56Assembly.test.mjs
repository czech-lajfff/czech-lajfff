import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import buildingTiles from '../../src/data/iprBuildingTiles.json';
import catalogParts from '../../src/data/iprCatalogParts.json';
import { batchCatalog } from '../../tools/ipr-3d/batches.mjs';

const read = file => JSON.parse(readFileSync(new URL(`../../tools/ipr-3d/${file}`, import.meta.url), 'utf8'));
const p2 = read('p2-streams.json'), p3 = read('p3-streams.json'), p7 = read('p7-streams.json');
const p8 = read('p8-streams.json'), p1b = read('p1b-streams.json'), p56 = read('p56-streams.json');
const key = tile => tile.join('/');
const rangeOverlap = (a, b) => a[0] <= b[1] && b[0] <= a[1];

it('přidělí 171 dosud volných dlaždic proudům R01–R23 a Q01–Q20 v pořadí od centra', () => {
  expect(p56.districts.map(row => [row.districtCode, row.tiles, row.osmBuildings, row.iprBuildingsEstimate]))
    .toEqual([[500143, 91, 9904, 12133], [500178, 80, 12044, 14158]]);
  const rows = p56.streams;
  expect(rows.filter(row => row.districtCode === 500143).map(row => row.stream))
    .toEqual(Array.from({ length: 23 }, (_, i) => `R${String(i + 1).padStart(2, '0')}`));
  expect(rows.filter(row => row.districtCode === 500178).map(row => row.stream))
    .toEqual(Array.from({ length: 20 }, (_, i) => `Q${String(i + 1).padStart(2, '0')}`));

  const assigned = rows.flatMap(row => row.tiles.map(tile => ({ tile, row })));
  expect(assigned).toHaveLength(171);
  expect(new Set(assigned.map(entry => key(entry.tile))).size).toBe(171);
  expect(p56.tiles).toHaveLength(171);
  expect(p56.tiles.map(row => row.distanceM)).toEqual([...p56.tiles.map(row => row.distanceM)].sort((a, b) => a - b));

  const priorTiles = new Set([...p2.streams, ...p3.streams, ...p7.streams, ...p8.streams, ...p1b.streams]
    .flatMap(row => row.tiles.map(key)));
  const assignedByTile = new Map(assigned.map(({ tile, row }) => [key(tile), row]));
  const releasedP56Tiles = new Set();
  for (const [file, section] of Object.entries(catalogParts)) {
    const tile = file.replace(/\.bin$/, '').slice(2).replaceAll('_', '/');
    if (/^p[56]-/.test(section)) {
      expect(assignedByTile.get(tile)?.section, `${file} patří do přiděleného proudu`).toBe(section);
      releasedP56Tiles.add(tile);
    } else priorTiles.add(tile);
  }
  for (const file of Object.keys(buildingTiles)) {
    const tile = file.replace(/\.bin$/, '').slice(2).replaceAll('_', '/');
    if (!releasedP56Tiles.has(tile)) priorTiles.add(tile);
  }
  for (const { tile, row } of assigned) {
    const tileKey = key(tile), file = `t_${tile[0]}_${tile[1]}.bin`;
    expect(priorTiles.has(tileKey), tileKey).toBe(false);
    if (releasedP56Tiles.has(tileKey)) {
      expect(catalogParts[file], tileKey).toBe(row.section);
      expect(buildingTiles[file], tileKey).toBeDefined();
    }
  }

  for (const row of rows) {
    const n = Number(row.stream.slice(1));
    const p5 = row.districtCode === 500143;
    const prefix = p5 ? 'R' : 'Q', sectionPrefix = p5 ? 'p5' : 'p6', firstSlot = p5 ? 24000 : 30000;
    expect(row.stream).toBe(`${prefix}${String(n).padStart(2, '0')}`);
    expect(row.section).toBe(`${sectionPrefix}-${String(n).padStart(2, '0')}`);
    expect(row.slots).toEqual([firstSlot + (n - 1) * 256, firstSlot + n * 256 - 1]);
    expect(row.tiles.length).toBeGreaterThanOrEqual(2);
    expect(row.tiles.length).toBeLessThanOrEqual(4);
    for (const tile of row.tiles) {
      const detail = p56.tiles.find(entry => key(entry.tile) === key(tile));
      expect(detail).toMatchObject({ stream: row.stream, section: row.section, districtCode: row.districtCode });
    }
  }

  for (let i = 0; i < rows.length; i++) {
    for (const other of rows.slice(i + 1)) expect(rangeOverlap(rows[i].slots, other.slots)).toBe(false);
  }
  const p5Ranges = rows.filter(row => row.districtCode === 500143).map(row => row.slots);
  const p6Ranges = rows.filter(row => row.districtCode === 500178).map(row => row.slots);
  expect(p5Ranges.at(-1)).toEqual([29632, 29887]);
  expect(p6Ranges[0]).toEqual([30000, 30255]);

  const p78Ranges = [...p7.streams, ...p8.streams].map(row => row.slots);
  expect(p1b.freeSlotRange).toEqual([22120, 59999]);
  const p1bRanges = p1b.streams.map(row => row.slots);
  expect(p1bRanges).toContainEqual([23000, 23255]);
  const released = Object.entries(batchCatalog().registry).flatMap(([file, entries]) => entries.map(({ slot }) => ({
    tile: file.replace(/\.bin$/, '').slice(2).replaceAll('_', '/'), slot,
  })));
  const ownerByTile = new Map(rows.flatMap(row => row.tiles.map(tile => [key(tile), row])));
  for (const { tile, slot } of released) {
    const owner = ownerByTile.get(tile);
    if (owner) expect(slot >= owner.slots[0] && slot <= owner.slots[1], `${owner.stream} × ${tile} slot ${slot}`).toBe(true);
  }
  for (const row of rows) {
    expect(rangeOverlap(row.slots, [16000, 16383]), `${row.stream} × rezerva P1`).toBe(false);
    expect(row.slots[0]).toBeGreaterThanOrEqual(p1b.freeSlotRange[0]);
    expect(row.slots[1]).toBeLessThanOrEqual(p1b.freeSlotRange[1]);
    for (const range of p1bRanges) expect(rangeOverlap(row.slots, range), `${row.stream} × blok P1B`).toBe(false);
    for (const range of p78Ranges) expect(rangeOverlap(row.slots, range), `${row.stream} × proud P7/P8`).toBe(false);
    // Každý cizí slot musí ležet mimo blok. V případě chyby vypiš první kolizi.
    const collision = released.find(({ tile, slot }) =>
      ownerByTile.get(tile) !== row && !(slot < row.slots[0] || slot > row.slots[1]));
    expect(collision, row.stream).toBeUndefined();
  }
});
