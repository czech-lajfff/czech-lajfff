// Čistá pravidla společného výběru R06 (Praha 5, oddíl p5-06).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const R06_TILES = Object.freeze([[-4, 6], [-2, 7], [-6, 5], [-8, 2]]);
export const R06_FIRST_SLOT = 25280;
export const LOD1_MARGIN = 64;
export const R06_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const sheetByTile = new Map([
  ['-4/6', ['57-2', '57-3', '58-2', '58-3']],
  ['-2/7', ['57-3']],
  ['-6/5', ['58-2']],
  ['-8/2', ['58-1', '58-2']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = sheetByTile.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p5-06.`);
  return [...sheets];
}

/** Sloty oddílu p5-06 jsou souvislé od 25280 a respektují pořadí vybraných záznamů. */
export function assignSlots(entries) {
  for (const entry of entries) if (!sheetByTile.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p5-06.`);
  }
  return entries.map((entry, i) => ({ ...entry, slot: R06_FIRST_SLOT + i }));
}

/** Výběr napříč oddílem; limity trojúhelníků, počtu objektů a BIN platí pro každou dlaždici zvlášť. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), objectCounts = new Map();
  const levelFor = tile => levels.get(key(tile)) ?? { lod0: 0, lod1: 0 };
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!sheetByTile.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p5-06.`);
    if (selected.length >= R06_LIMITS.slots) {
      blocked.set(entry.key, `limit ${R06_LIMITS.slots} slotů oddílu`); continue;
    }
    if ((objectCounts.get(tile) ?? 0) >= R06_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${R06_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const prev = levelFor(entry.tile), next = { lod0: prev.lod0 + entry.lod0Triangles, lod1: prev.lod1 + entry.lod1Triangles };
    if (next.lod0 > R06_LIMITS.tileTriangles || next.lod1 > R06_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${R06_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${R06_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overObjects = [...(size.tiles ?? [])].find(([, t]) => (t.objects ?? 0) > R06_LIMITS.objectsPerTile);
    if (overObjects) { blocked.set(entry.key, `limit ${R06_LIMITS.objectsPerTile} objektů dlaždice ${overObjects[0]}`); continue; }
    const overFragments = [...(size.tiles ?? [])].find(([, t]) => (t.fragments ?? 0) > R06_LIMITS.fragments);
    if (overFragments) { blocked.set(entry.key, `limit ${R06_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue; }
    const overBin = [...(size.tiles ?? [])].find(([, t]) => t.binGzip > R06_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > R06_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
    objectCounts.set(tile, (objectCounts.get(tile) ?? 0) + 1);
  }
  const triangles = new Map([...levels].map(([tile, value]) => [tile, { ...value, max: Math.max(value.lod0, value.lod1) }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
