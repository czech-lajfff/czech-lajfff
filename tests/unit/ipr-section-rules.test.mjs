import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import { tileWindow as sharedTileWindow } from '../../tools/ipr-3d/p2-n10-rules.mjs';
import { LOD1_MARGIN as SHARED_P2_LOD1_MARGIN } from '../../tools/ipr-3d/p2-variant-b.mjs';
import { IPR_SECTION_RULES } from './ipr-section-rules-data.mjs';

const sections = await Promise.all(IPR_SECTION_RULES.map(async section => ({
  ...section,
  rules: await import(/* @vite-ignore */ `../../tools/ipr-3d/${section.ruleFile}`),
})));
const tileKey = tile => `${tile[0]}/${tile[1]}`;
const sequence = (start, length) => Array.from({ length }, (_, i) => start + i);
const ruleValue = (rules, pattern) => Object.entries(rules).find(([name]) => pattern.test(name))?.[1];

// These rule generations return measured fragment counts either as a numeric section total
// or as a per-tile Map. Preserve both interfaces in one synthetic measurement.
class FragmentCounts extends Map {
  [Symbol.toPrimitive]() { return [...this.values()].reduce((sum, count) => sum + count, 0); }
}

function candidate(key, tile, lod0Triangles = 0, lod1Triangles = 0, fragments = 0, benefit = 1000 - key) {
  return {
    key, tile: [...tile], osmId: Number(key) || key, areaM2: benefit, benefitPerCost: benefit,
    cameraTriangles: Math.max(lod0Triangles, lod1Triangles),
    nearTriangles: lod0Triangles, farTriangles: lod1Triangles,
    lod0Triangles, lod1Triangles, lod0Delta: lod0Triangles, lod1Delta: lod1Triangles,
    deltaLod0: lod0Triangles, deltaLod1: lod1Triangles, fragments,
  };
}

function measureFor(section, rows, overrides = {}) {
  const fragments = new Map(section.tiles.map(({ xy }) => [tileKey(xy), 0]));
  const objects = new Map(section.tiles.map(({ xy }) => [tileKey(xy), 0]));
  for (const row of rows) {
    const key = tileKey(row.tile);
    fragments.set(key, (fragments.get(key) ?? 0) + (row.fragments ?? 0));
    objects.set(key, (objects.get(key) ?? 0) + 1);
  }
  if (overrides.fragmentTile) fragments.set(tileKey(overrides.fragmentTile), overrides.fragments);
  if (overrides.objectTile) objects.set(tileKey(overrides.objectTile), overrides.objects);

  const tiles = new Map(section.tiles.map(({ xy }) => {
    const key = tileKey(xy);
    return [`t_${xy[0]}_${xy[1]}.bin`, {
      binGzip: overrides.binTile && key === tileKey(overrides.binTile) ? overrides.binGzip : 0,
      fragments: fragments.get(key) ?? 0,
      objects: objects.get(key) ?? 0,
    }];
  }));
  return {
    tiles,
    partGzip: overrides.partGzip ?? 0,
    fragments: new FragmentCounts(fragments),
  };
}

function select(section, rows, overrides) {
  return section.rules.selectAcrossTiles(rows, trial => measureFor(section, trial, overrides));
}

function normalizedCaps(section) {
  const limits = ruleValue(section.rules, /_LIMITS$/);
  const slotCount = limits.slots ?? limits.sectionSlots ?? limits.slotBlock ?? limits.objects ?? limits.slotCount ??
    ruleValue(section.rules, /_SLOT_COUNT$/);
  const triangleGuard = limits.triangleGuard ?? ruleValue(section.rules, /_TRIANGLE_GUARD$/) ?? null;
  return {
    slots: slotCount,
    perTileObjects: limits.objectsPerTile ?? limits.slotsPerTile ?? limits.tileObjects ?? limits.buildingsPerTile ??
      limits.perTileSlots ?? (slotCount === 128 ? 128 : undefined),
    fragments: limits.fragments ?? limits.fragmentsPerTile,
    tileTriangles: limits.tileTriangles ?? limits.trianglesPerLod,
    binGzip: limits.binGzip ?? limits.binGzipBytes,
    partGzip: limits.partGzip ?? limits.partGzipBytes,
    drawCalls: limits.drawCalls ?? 0,
    triangleGuard,
  };
}

describe.each(sections)('$section · pravidla IPR', section => {
  it('odpovídá pevnému přidělení dlaždic a souvislému bloku slotů', () => {
    const actualTiles = section.cap === null
      ? section.rules.P1B01_TILES
      : ruleValue(section.rules, /_TILES$/) ?? [section.rules.TILE];
    expect(actualTiles).toEqual(section.tiles.map(({ xy }) => xy));

    const actualFirst = section.cap === null
      ? section.rules.P1B01_ROOFS[0].slot
      : ruleValue(section.rules, /_FIRST_SLOT$/);
    expect(actualFirst).toBe(section.firstSlot);
    expect(section.rejectedTile).toHaveLength(2);
    expect(section.tiles.some(({ xy }) => tileKey(xy) === tileKey(section.rejectedTile))).toBe(false);

    const allocationFile = JSON.parse(readFileSync(new URL(`../../tools/ipr-3d/${section.allocation}`, import.meta.url), 'utf8'));
    const allocation = allocationFile.streams.find(row => row.stream === section.stream);
    expect(allocation, section.stream).toBeDefined();
    expect(allocation.section).toBe(section.section);
    expect(allocation.tiles).toEqual(section.tiles.map(({ xy }) => xy));
    if (allocation.slots) {
      expect(allocation.slots).toEqual([section.firstSlot, section.firstSlot + section.slotBlockSize - 1]);
    }
    if (['p2-n10-rules.mjs', 'p2-n11-rules.mjs', 'p2-n12-rules.mjs', 'p3-t12-rules.mjs', 'p3-t18-rules.mjs']
      .includes(section.ruleFile)) {
      expect(SHARED_P2_LOD1_MARGIN).toBe(section.lod1Reserve);
    }
    if (section.rules.T18_LOD1_LIMIT !== undefined) expect(section.rules.T18_LOD1_LIMIT).toBe(section.cap.lod1Max);

    if (section.cap === null) {
      expect(section.rules.P1B01_SHEETS).toEqual(Object.fromEntries(section.tiles.map(({ xy, sheets }) => [tileKey(xy), sheets])));
      expect(section.rules.P1B01_ROOFS).toHaveLength(11);
      return;
    }

    expect(section.cap).toMatchObject({ slots: expect.any(Number), perTileObjects: 128,
      fragments: 8, tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024 });
    expect(normalizedCaps(section)).toEqual({
      slots: section.cap.slots,
      perTileObjects: section.cap.perTileObjects,
      fragments: section.cap.fragments,
      tileTriangles: section.cap.tileTriangles,
      binGzip: section.cap.binGzip,
      partGzip: section.cap.partGzip,
      drawCalls: section.cap.drawCalls,
      triangleGuard: section.cap.triangleGuard,
    });
    const exportedSlotCount = ruleValue(section.rules, /_SLOT_COUNT$/);
    if (exportedSlotCount !== undefined) expect(exportedSlotCount).toBe(section.cap.slots);
    if (section.rules.R21_LAST_SLOT !== undefined) {
      expect(section.rules.R21_LAST_SLOT).toBe(section.firstSlot + section.slotBlockSize - 1);
    }
    const exportedMargin = ruleValue(section.rules, /LOD1_MARGIN$/);
    if (exportedMargin !== undefined) expect(exportedMargin).toBe(section.lod1Reserve);
    if (section.rules.R21_SHEET_MARGIN_M !== undefined) expect(section.rules.R21_SHEET_MARGIN_M).toBe(100);
    expect(section.cap.lod0Max).toBe(section.cap.triangleGuard ?? section.cap.tileTriangles);
    expect(section.cap.lod1Max).toBe(section.cap.triangleGuard ?? section.cap.tileTriangles - section.lod1Reserve);
  });

  it('ověřuje okna dlaždic s 100m lemem a přesné úplné listy', () => {
    for (const row of section.tiles) {
      const getWindow = section.rules.tileWindow ?? sharedTileWindow;
      expect(getWindow(row.xy), tileKey(row.xy)).toEqual(row.window);
      if (section.cap === null) {
        expect(section.rules.P1B01_SHEETS[tileKey(row.xy)]).toEqual(row.sheets);
      } else if (typeof section.rules.sheetsFor === 'function') {
        expect(section.rules.sheetsFor(row.xy), tileKey(row.xy)).toEqual(row.sheets);
      }
      expect(buildingSheetSources({ tile: row.xy, bounds: row.window, sheets: row.sheets })
        .map(source => source.sheet)).toEqual([...row.sheets].sort());
    }

    if (typeof section.rules.sheetsFor === 'function') {
      expect(() => section.rules.sheetsFor(section.rejectedTile)).toThrow(/nepatří oddílu/);
    }
  });

  if (section.cap === null) return;

  it('odmítá cizí dlaždici a přiřazuje sloty souvisle od prvního slotu', () => {
    const input = [...section.tiles].reverse().flatMap(({ xy }, tileIndex) => [
      candidate(tileIndex * 2 + 1, xy), candidate(tileIndex * 2 + 2, xy),
    ]);
    const assigned = section.rules.assignSlots(input);
    expect(assigned.map(row => row.key).sort((a, b) => a - b)).toEqual(input.map(row => row.key).sort((a, b) => a - b));
    expect(assigned.map(row => row.slot).sort((a, b) => a - b)).toEqual(sequence(section.firstSlot, input.length));
    expect(assigned.every(row => section.tiles.some(({ xy }) => tileKey(xy) === tileKey(row.tile)))).toBe(true);
    expect(() => section.rules.assignSlots([candidate(999, section.rejectedTile)])).toThrow(/nepatří/i);
  });

  for (const row of section.tiles) {
    it(`dlaždice ${tileKey(row.xy)}: stropy LOD, objekty, fragmenty a BIN`, () => {
      const mixed = select(section, [
        candidate(1, row.xy, 1000, 500, 0, 30),
        candidate(2, row.xy, 500, 1000, 0, 20),
        candidate(3, row.xy, section.cap.lod0Max - 1499, 0, 0, 10),
      ]);
      expect(mixed.selected.map(item => item.key)).toEqual([1, 2]);
      expect(mixed.blocked.has(3)).toBe(true);

      const lod0 = select(section, [
        candidate(4, row.xy, section.cap.lod0Max, 0, 0, 20),
        candidate(5, row.xy, 1, 0, 0, 10),
      ]);
      expect(lod0.selected.map(item => item.key)).toEqual([4]);
      expect(lod0.blocked.has(5)).toBe(true);

      const lod1 = select(section, [
        candidate(6, row.xy, 0, section.cap.lod1Max, 0, 20),
        candidate(7, row.xy, 0, 1, 0, 10),
      ]);
      expect(lod1.selected.map(item => item.key)).toEqual([6]);
      expect(lod1.blocked.has(7)).toBe(true);

      const many = Array.from({ length: section.cap.perTileObjects + 1 }, (_, i) =>
        candidate(i + 1, row.xy, 0, 0, 0, 1000 - i));
      const objects = select(section, many);
      expect(objects.selected).toHaveLength(section.cap.perTileObjects);
      expect(objects.blocked.size).toBeGreaterThan(0);

      const inputFragments = select(section, [candidate(1001, row.xy, 0, 0, 9, 10)]);
      expect(inputFragments.selected).toHaveLength(0);
      const measuredFragments = section.rules.selectAcrossTiles(
        [candidate(1002, row.xy, 0, 0, 0, 10)],
        trial => measureFor(section, trial, { fragmentTile: row.xy, fragments: section.cap.fragments + 1 }),
      );
      expect(measuredFragments.selected).toHaveLength(0);

      const blockedBin = section.rules.selectAcrossTiles(
        [candidate(2001, row.xy, 0, 0, 0, 10)],
        trial => measureFor(section, trial, { binTile: row.xy, binGzip: section.cap.binGzip + 1 }),
      );
      expect(blockedBin.selected).toHaveLength(0);
      expect(blockedBin.blocked.size).toBeGreaterThan(0);
    });
  }

  it('omezuje oddíl na počet slotů tabulky a 48 KiB gzip', () => {
    const count = section.cap.slots + 1;
    const many = Array.from({ length: count }, (_, i) =>
      candidate(i + 1, section.tiles[i % section.tiles.length].xy, 0, 0, 0, count - i));
    const selected = section.rules.selectAcrossTiles(many, trial => measureFor(section, trial));
    expect(selected.selected).toHaveLength(section.cap.slots);
    expect(selected.blocked.size).toBeGreaterThan(0);
    expect(selected.selected.map(row => row.slot).sort((a, b) => a - b))
      .toEqual(sequence(section.firstSlot, section.cap.slots));
    expect(selected.selected.every(row => row.slot < section.firstSlot + section.slotBlockSize)).toBe(true);

    const oversized = section.rules.selectAcrossTiles(
      [candidate(3001, section.tiles[0].xy, 0, 0, 0, 10)],
      trial => measureFor(section, trial, { partGzip: section.cap.partGzip + 1 }),
    );
    expect(oversized.selected).toHaveLength(0);
    expect(oversized.blocked.size).toBeGreaterThan(0);
  });
});

describe('Přehled všech oddílů IPR', () => {
  it('nepřekrývá přidělené dlaždice ani rezervované bloky slotů', () => {
    const tileOwners = new Map();
    const tileOverlaps = [];
    for (const section of sections) for (const { xy } of section.tiles) {
      const key = tileKey(xy), previous = tileOwners.get(key);
      if (previous) tileOverlaps.push(`${key}: ${previous} / ${section.section}`);
      else tileOwners.set(key, section.section);
    }
    expect(tileOverlaps).toEqual([]);

    const slotOverlaps = [];
    for (let i = 0; i < sections.length; i++) for (let j = i + 1; j < sections.length; j++) {
      const a = sections[i], b = sections[j];
      const aEnd = a.firstSlot + a.slotBlockSize, bEnd = b.firstSlot + b.slotBlockSize;
      if (a.firstSlot < bEnd && b.firstSlot < aEnd) slotOverlaps.push(`${a.section} / ${b.section}`);
    }
    expect(slotOverlaps).toEqual([]);
  });

  it('tabulka pokrývá původní řady a dovoluje přidání dalšího řádku', () => {
    const excludedHelpers = new Set(['p2-n05-rules.mjs', 'p2-n07-rules.mjs', 'p2-n08-rules.mjs', 'p2-n09-rules.mjs']);
    const legacyRulePattern = /^p(?:1b-01|2-n\d{2}|3-t\d{2}|5-r\d{2}|6-q\d{2}|7-u\d{2}|8-v\d{2})-rules\.mjs$/;
    const ruleFiles = readdirSync(new URL('../../tools/ipr-3d/', import.meta.url))
      .filter(file => legacyRulePattern.test(file))
      .filter(file => !excludedHelpers.has(file)).sort();
    const tabulatedLegacyRuleFiles = sections.map(section => section.ruleFile)
      .filter(file => legacyRulePattern.test(file)).sort();
    expect(tabulatedLegacyRuleFiles).toEqual(ruleFiles);
    expect(sections.map(section => section.ruleFile)).toHaveLength(new Set(sections.map(section => section.ruleFile)).size);
    expect(sections.map(section => section.section)).toHaveLength(new Set(sections.map(section => section.section)).size);
    expect(sections.map(section => section.stream)).toHaveLength(new Set(sections.map(section => section.stream)).size);
  });
});
