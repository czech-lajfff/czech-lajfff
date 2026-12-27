import { existsSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import buildingTiles from '../../src/data/iprBuildingTiles.json';
import catalogParts from '../../src/data/iprCatalogParts.json';
import { batchCatalog } from '../../tools/ipr-3d/batches.mjs';

const read = file => JSON.parse(readFileSync(new URL(`../../tools/ipr-3d/${file}`, import.meta.url), 'utf8'));
const plan = read('bbox-streams.json');
const key = tile => tile.join('/');
const overlap = (a, b) => a[0] <= b[1] && b[0] <= a[1];
const previousPlans = ['p2-streams.json', 'p3-streams.json', 'p7-streams.json', 'p8-streams.json', 'p56-streams.json'];
const tileForFile = file => file.replace(/\.bin$/, '').slice(2).split('_').map(Number);

it('přidělí všech 170 dlaždic s budovami OSM v pořadí od centra', () => {
  const streams = plan.streams;
  const assigned = plan.tiles.filter(tile => tile.stream !== null);
  expect(assigned).toHaveLength(170);
  expect(plan.tiles).toHaveLength(180);
  expect(plan.tiles.filter(tile => tile.osmBuildings === 0)).toHaveLength(10);
  expect(assigned.every(tile => tile.osmBuildings > 0)).toBe(true);
  expect(new Set(assigned.map(tile => key(tile.tile))).size).toBe(170);
  expect(streams).toHaveLength(45);
  expect(plan.tiles.map(tile => tile.distanceM)).toEqual(
    [...plan.tiles.map(tile => tile.distanceM)].sort((a, b) => a - b),
  );
  expect(streams.map(stream => stream.nearestDistanceM)).toEqual(
    [...streams.map(stream => stream.nearestDistanceM)].sort((a, b) => a - b),
  );

  const previousTiles = new Set();
  const existingRanges = [];
  for (const file of previousPlans) {
    const existing = read(file);
    for (const stream of existing.streams) {
      if (Array.isArray(stream.slots)) existingRanges.push(stream.slots);
      for (const tile of stream.tiles) previousTiles.add(key(tile));
    }
  }
  const optionalP1b = new URL('../../tools/ipr-3d/p1b-streams.json', import.meta.url);
  if (existsSync(optionalP1b)) {
    const existing = JSON.parse(readFileSync(optionalP1b, 'utf8'));
    for (const stream of existing.streams) {
      if (Array.isArray(stream.slots)) existingRanges.push(stream.slots);
      for (const tile of stream.tiles) previousTiles.add(key(tile));
    }
  }
  const tileByKey = new Map(plan.tiles.map(tile => [key(tile.tile), tile]));
  for (const tile of plan.tiles) {
    expect(previousTiles.has(key(tile.tile)), key(tile.tile)).toBe(false);
  }
  // Po vydání může být dlaždice BBOX obsazena, ale jen v oddílu svého proudu.
  // Mapy BINů a částí musí souhlasit; nevydané dlaždice zůstávají volné.
  for (const [file, section] of Object.entries(catalogParts)) {
    const planned = tileByKey.get(key(tileForFile(file)));
    if (!planned) continue;
    expect(planned.stream, file).not.toBeNull();
    expect(section, file).toBe(planned.section);
    expect(buildingTiles[file], file).toBeDefined();
  }
  for (const file of Object.keys(buildingTiles)) {
    const planned = tileByKey.get(key(tileForFile(file)));
    if (!planned) continue;
    expect(planned.stream, file).not.toBeNull();
    expect(catalogParts[file], file).toBe(planned.section);
  }

  const groupedTiles = new Map();
  for (const [index, stream] of streams.entries()) {
    expect(stream.stream).toMatch(/^[A-Z]\d{2}$/);
    expect(stream.section).toMatch(/^[a-z0-9]+-\d{2}$/);
    expect(stream.tiles.length).toBeGreaterThanOrEqual(2);
    expect(stream.tiles.length).toBeLessThanOrEqual(4);
    expect(stream.slots).toEqual([36000 + index * 256, 36000 + index * 256 + 255]);
    expect(stream.slots[0]).toBeGreaterThanOrEqual(36000);
    expect(stream.slots[1]).toBeLessThan(60000);
    expect(overlap(stream.slots, [23000, 23255])).toBe(false);
    expect(overlap(stream.slots, [60000, 65535])).toBe(false);
    for (const range of existingRanges) expect(overlap(stream.slots, range)).toBe(false);
    for (const tile of stream.tiles) {
      const row = plan.tiles.find(candidate => key(candidate.tile) === key(tile));
      expect(row).toMatchObject({
        districtCode: stream.districtCode,
        stream: stream.stream,
        section: stream.section,
        slots: stream.slots,
      });
      groupedTiles.set(key(tile), stream.stream);
    }
  }
  expect(groupedTiles.size).toBe(170);
  for (const tile of assigned) expect(groupedTiles.get(key(tile.tile))).toBe(tile.stream);

  const streamByTile = new Map(streams.flatMap(stream => stream.tiles.map(tile => [key(tile), stream])));
  for (let i = 0; i < streams.length; i++) {
    for (const other of streams.slice(i + 1)) expect(overlap(streams[i].slots, other.slots)).toBe(false);
  }
  const released = Object.entries(batchCatalog().registry).flatMap(([file, rows]) =>
    rows.map(row => ({ file, slot: row.slot, tileKey: key(tileForFile(file)) })));
  const releasedSlots = released.map(row => row.slot);
  expect(new Set(releasedSlots).size).toBe(releasedSlots.length);
  for (const { file, slot, tileKey } of released) {
    const owner = streamByTile.get(tileKey);
    if (owner) {
      expect(slot, file).toBeGreaterThanOrEqual(owner.slots[0]);
      expect(slot, file).toBeLessThanOrEqual(owner.slots[1]);
      expect(catalogParts[file], file).toBe(owner.section);
    } else {
      for (const stream of streams) {
        if (!(slot < stream.slots[0] || slot > stream.slots[1])) throw new Error(`${file}: slot ${slot} × ${stream.stream}`);
      }
    }
  }
});

it('přiděluje jedinečné jednopísmenné řady a ponechává prázdné dlaždice bez oddílu', () => {
  const expected = [
    [500119, 'p4', 'M'], [500216, 'p9', 'O'], [500224, 'p10', 'N'],
    [539694, 'p13', 'C'], [547034, 'p11', 'D'], [547140, 'plys', 'E'],
    [547158, 'pneb', 'F'], [547271, 'psuch', 'G'], [547328, 'ptroja', 'H'],
    [547417, 'p18', 'I'],
  ];
  expect(plan.districts.map(({ districtCode, prefix, streamPrefix }) => [districtCode, prefix, streamPrefix]))
    .toEqual(expected);
  const letters = plan.streams.map(stream => stream.stream[0]);
  expect(new Set(letters)).toEqual(new Set(expected.map(([, , letter]) => letter)));
  for (const tile of plan.tiles.filter(row => row.osmBuildings === 0)) {
    expect(tile.stream).toBeNull();
    expect(tile.section).toBeNull();
    expect(tile.slots).toBeNull();
    expect(tile.reason).toBe('bez záznamů OSM');
  }
  expect(plan.excludedDistricts.map(d => d.districtCode)).toEqual([539678, 547298, 547387]);
  expect(plan.outsideDistricts.map(d => d.districtCode)).toEqual([547361, 547051]);
});
