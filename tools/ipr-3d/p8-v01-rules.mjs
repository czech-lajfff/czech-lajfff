// Čistá pravidla společného výběru proudu V01 (Praha 8, p8-01).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const V01_TILES = Object.freeze([[7, -5], [6, -5]]);
export const V01_SECTION = 'p8-01';
export const V01_FIRST_SLOT = 13_000;
export const LOD1_MARGIN = 64;
export const V01_LIMITS = Object.freeze({ tileObjects: 128, slots: 256, fragments: 8,
  tileTriangles: 2_000, lod1Margin: LOD1_MARGIN, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const SHEETS = new Map([
  ['7/-5', ['55-0']],
  ['6/-5', ['55-0']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu ${V01_SECTION}.`);
  return [...sheets];
}

/** Sloty řadí dlaždice podle přidělení oddílu a objekty podle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(V01_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu ${V01_SECTION}.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: V01_FIRST_SLOT + i }));
}

/**
 * Hladový výběr podle přínosu/ceny přes oba cílové listy. Každá dlaždice má samostatný
 * rozpočet LOD0 i LOD1; odhad LOD1 drží rezervu 64 tris proti měření celé geometrie.
 */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map();
  const levels = new Map(V01_TILES.map(tile => [key(tile), { lod0: 0, lod1: 0 }]));
  const objectCounts = new Map(V01_TILES.map(tile => [key(tile), 0]));
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile), current = levels.get(tile);
    if (!current) throw new Error(`Dlaždice ${tile} nepatří oddílu ${V01_SECTION}.`);
    if (selected.length >= V01_LIMITS.slots) {
      blocked.set(entry.key, `limit ${V01_LIMITS.slots} slotů oddílu`); continue;
    }
    if (objectCounts.get(tile) >= V01_LIMITS.tileObjects) {
      blocked.set(entry.key, `limit ${V01_LIMITS.tileObjects} objektů dlaždice ${tile}`); continue;
    }
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > V01_LIMITS.tileTriangles ||
        next.lod1 > V01_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${V01_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${V01_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overObjects = [...size.tiles].find(([, tileSize]) => (tileSize.objects ?? 0) > V01_LIMITS.tileObjects);
    if (overObjects) {
      blocked.set(entry.key, `limit ${V01_LIMITS.tileObjects} objektů dlaždice ${overObjects[0]} (${overObjects[1].objects})`); continue;
    }
    const overFragments = [...size.tiles].find(([, tileSize]) => (tileSize.fragments ?? 0) > V01_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${V01_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, tileSize]) => tileSize.binGzip > V01_LIMITS.binGzip);
    if (overBin) {
      blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue;
    }
    if (size.partGzip > V01_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
    objectCounts.set(tile, objectCounts.get(tile) + 1);
  }
  const triangles = new Map(V01_TILES.map(tile => {
    const tileKey = key(tile), { lod0, lod1 } = levels.get(tileKey);
    return [tileKey, { lod0, lod1, max: Math.max(lod0, lod1) }];
  }));
  return { selected: assignSlots(selected), blocked, triangles, objectCounts };
}
