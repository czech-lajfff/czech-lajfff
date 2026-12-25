// Čistá pravidla společného výběru R11 (Praha 5, oddíl p5-11).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const R11_TILES = Object.freeze([[-9, 4], [-2, 9], [-10, 2], [-3, 9]]);
export const R11_FIRST_SLOT = 26560;
export const LOD1_MARGIN = 64;
export const R11_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
// V A/B odhalil v kvadrantu 3 dlaždice −3/9 při pohledu přes východní hranici +1 skutečný draw call:
// nové IPR obálky dostaly dříve oříznutý mesh do frusta. Tato oblast proto zůstává na OSM náhradě.
export const R11_DRAW_CALL_EXCLUSIONS = Object.freeze({ '-3/9': Object.freeze([3]) });
// Test hotové geometrie ukázal u tohoto objektu nesoulad normály štítu v LOD0 i LOD1.
export const R11_GEOMETRY_EXCLUSIONS = Object.freeze({ '-2/9': Object.freeze([59584763]) });

const SHEETS = new Map([
  ['-9/4', ['58-2', '59-2']],
  ['-2/9', ['57-3', '57-4']],
  ['-10/2', ['58-1', '58-2', '59-1', '59-2']],
  ['-3/9', ['57-3', '58-3']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p5-11.`);
  return [...sheets];
}

/** Kvadrant LOD0 podle středu obálky půdorysu, ve stejném pořadí jako buildTileQuadrants. */
export function tileQuadrant(tile, footprint) {
  const tx = tile[0] * 500, tz = tile[1] * 500;
  const xs = footprint.filter((_, i) => i % 2 === 0), zs = footprint.filter((_, i) => i % 2 === 1);
  const x = (Math.min(...xs) + Math.max(...xs)) / 2, z = (Math.min(...zs) + Math.max(...zs)) / 2;
  return Number(x >= tx + 250) + 2 * Number(z >= tz + 250);
}

export function hasDrawCallExclusion(tile, footprint) {
  return R11_DRAW_CALL_EXCLUSIONS[key(tile)]?.includes(tileQuadrant(tile, footprint)) ?? false;
}

export function hasGeometryExclusion(tile, osmId) {
  return R11_GEOMETRY_EXCLUSIONS[key(tile)]?.includes(osmId) ?? false;
}

/** Sloty řadí dlaždice podle přidělení R11 a objekty podle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(R11_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p5-11.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: R11_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny; rozpočty dlaždic a LODů jsou nezávislé. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), objectsPerTile = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!SHEETS.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p5-11.`);
    if (selected.length >= R11_LIMITS.slots) {
      blocked.set(entry.key, `limit ${R11_LIMITS.slots} slotů oddílu`); continue;
    }
    const tileCount = objectsPerTile.get(tile) ?? 0;
    if (tileCount >= R11_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${R11_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > R11_LIMITS.tileTriangles || next.lod1 > R11_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${R11_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${R11_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    let size;
    try { size = measure(assignSlots([...selected, entry])); }
    catch (error) { blocked.set(entry.key, `BIN/oddíl po přidání: ${error.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overObjects = [...size.tiles].find(([, info]) => (info.objects ?? 0) > R11_LIMITS.objectsPerTile);
    if (overObjects) {
      blocked.set(entry.key, `limit ${R11_LIMITS.objectsPerTile} objektů dlaždice ${overObjects[0]} (${overObjects[1].objects})`);
      continue;
    }
    const overFragments = [...size.tiles].find(([, info]) => (info.fragments ?? 0) > R11_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${R11_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, info]) => info.binGzip > R11_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > R11_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
    objectsPerTile.set(tile, tileCount + 1);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, { ...sums, max: Math.max(sums.lod0, sums.lod1) }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
