// Čistá pravidla společného výběru U06 (tři dlaždice, oddíl p7-06).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const U06_TILES = Object.freeze([[0, -4], [2, -3], [-2, -3]]);
export const U06_FIRST_SLOT = 11280;
export const LOD1_MARGIN = 64;
export const U06_LIMITS = Object.freeze({ slots: 256, tileObjects: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const key = tile => `${tile[0]}/${tile[1]}`;

const SHEETS = new Map([
  ['0/-4', ['56-0', '57-0']],
  ['2/-3', ['56-0', '56-1']],
  ['-2/-3', ['57-0', '57-1']],
]);

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p7-06.`);
  return [...sheets];
}

/** Sloty řadí dlaždice podle přidělení oddílu a objekty podle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(U06_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p7-06.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: U06_FIRST_SLOT + i }));
}

/**
 * Hladový výběr podle přínosu/ceny napříč oddílem.
 * Každá dlaždice má samostatné rozpočty LOD0 a LOD1; prolnutí jejich součet neomezuje.
 */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map();
  const levels = new Map(U06_TILES.map(tile => [key(tile), { lod0: 0, lod1: 0 }]));
  const objectCounts = new Map(U06_TILES.map(tile => [key(tile), 0]));

  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile), current = levels.get(tile);
    if (!current) throw new Error(`Dlaždice ${tile} nepatří oddílu p7-06.`);
    if (selected.length >= U06_LIMITS.slots) {
      blocked.set(entry.key, `limit ${U06_LIMITS.slots} slotů oddílu`); continue;
    }
    if (objectCounts.get(tile) >= U06_LIMITS.tileObjects) {
      blocked.set(entry.key, `limit ${U06_LIMITS.tileObjects} objektů dlaždice ${tile}`); continue;
    }
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > U06_LIMITS.tileTriangles ||
        next.lod1 > U06_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${U06_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${U06_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }

    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (error) { blocked.set(entry.key, `BIN/oddíl po přidání: ${error.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overObjects = [...size.tiles].find(([, info]) => (info.objects ?? 0) > U06_LIMITS.tileObjects);
    if (overObjects) {
      blocked.set(entry.key, `limit ${U06_LIMITS.tileObjects} objektů dlaždice ${overObjects[0]} (${overObjects[1].objects})`);
      continue;
    }
    const overFragments = [...size.tiles].find(([, info]) => (info.fragments ?? 0) > U06_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${U06_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, info]) => info.binGzip > U06_LIMITS.binGzip);
    if (overBin) {
      blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue;
    }
    if (size.partGzip > U06_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
    objectCounts.set(tile, objectCounts.get(tile) + 1);
  }

  const triangles = new Map([...levels].map(([tile, sums]) => [tile, {
    ...sums, max: Math.max(sums.lod0, sums.lod1), objects: objectCounts.get(tile),
  }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
