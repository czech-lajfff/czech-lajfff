import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import catalogParts from '../../src/data/iprCatalogParts.json';
import buildingTiles from '../../src/data/iprBuildingTiles.json';
import { P1B_FIRST_SLOT, P1B_SLOT_BLOCK_SIZE, P1B_SLOT_FREE_RANGE, P1_TILE_SCOPE } from '../../tools/ipr-3d/p1b-scope.mjs';

const streams = JSON.parse(readFileSync(new URL('../../tools/ipr-3d/p1b-streams.json', import.meta.url), 'utf8'));

it('přiděluje nové střechy P1B jen do volných bloků slotů a dlaždic Prahy 1', () => {
  expect(streams.version).toBe(1);
  expect(streams.districtCode).toBe(500054);
  expect(streams.freeSlotRange).toEqual(P1B_SLOT_FREE_RANGE);
  expect(streams.slotBlockSize).toBe(P1B_SLOT_BLOCK_SIZE);
  const allowedTiles = new Set(P1_TILE_SCOPE.map(tile => tile.join('/')));
  const usedSlotsByFile = new Map(Object.entries(buildingTiles));
  const seenTiles = new Set();

  streams.streams.forEach((stream, index) => {
    const n = index + 1;
    expect(stream.stream).toBe(`P1B-${String(n).padStart(2, '0')}`);
    expect(stream.section).toMatch(/^p1-\d\d$/);
    expect(stream.sectionGzipEstimate).toBeLessThanOrEqual(48 * 1024);
    expect(stream.slots).toEqual([P1B_FIRST_SLOT + index * P1B_SLOT_BLOCK_SIZE,
      P1B_FIRST_SLOT + (index + 1) * P1B_SLOT_BLOCK_SIZE - 1]);
    expect(stream.slots[0]).toBeGreaterThanOrEqual(streams.freeSlotRange[0]);
    expect(stream.slots[1]).toBeLessThanOrEqual(streams.freeSlotRange[1]);
    expect(stream.roofs).toBeGreaterThan(0);
    expect(stream.roofs).toBeLessThanOrEqual(P1B_SLOT_BLOCK_SIZE);
    const streamFiles = new Set(stream.tiles.map(([tx, tz]) => `t_${tx}_${tz}.bin`));
    for (const [file, rows] of usedSlotsByFile) for (const row of rows) {
      if (row.slot >= stream.slots[0] && row.slot <= stream.slots[1]) {
        expect(streamFiles.has(file), `slot ${row.slot} patří dlaždici mimo ${stream.stream}`).toBe(true);
      }
    }
    for (const other of streams.streams.slice(index + 1)) {
      expect(stream.slots[1] < other.slots[0] || other.slots[1] < stream.slots[0]).toBe(true);
    }

    expect(stream.tiles.length).toBeGreaterThanOrEqual(2);
    expect(stream.tiles.length).toBeLessThanOrEqual(4);
    for (const tile of stream.tiles) {
      const key = tile.join('/'), file = `t_${tile[0]}_${tile[1]}.bin`;
      expect(allowedTiles.has(key), key).toBe(true);
      expect(seenTiles.has(key), `Dvojí přidělení ${key}`).toBe(false);
      seenTiles.add(key);
      expect(stream.tileGzipEstimate[key]).toBeLessThanOrEqual(16 * 1024);
      const section = catalogParts[file];
      if (section !== undefined) expect(section.startsWith('p1-'), `${key} patří ${section}`).toBe(true);
      else expect(buildingTiles[file], `${key} už má dávku mimo oddíl p1-*`).toBeUndefined();
    }
    const mappedSections = [...new Set(stream.tiles.map(tile => catalogParts[`t_${tile[0]}_${tile[1]}.bin`]).filter(Boolean))];
    if (mappedSections.length === 1 && stream.tiles.every(tile => catalogParts[`t_${tile[0]}_${tile[1]}.bin`] === mappedSections[0])) {
      expect(stream.section).toBe(mappedSections[0]);
    }
  });
});
