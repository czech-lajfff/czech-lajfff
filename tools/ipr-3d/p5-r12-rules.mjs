// Čistá pravidla společného výběru R12 (Praha 5, oddíl p5-12).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const R12_TILES = Object.freeze([[-8, 6], [-7, 7], [-10, 3], [-9, 5]]);
export const R12_FIRST_SLOT = 26816;
export const LOD1_MARGIN = 64;
export const R12_LIMITS = Object.freeze({ slots: 256, tileObjects: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

// Pochybnou shodu ponecháváme na OSM geometrii: test celé dávky odhalil změnu stěny/štítu.
export const R12_REJECTIONS = new Map([
  [50918732, 'tests/unit/ipr-gables.test.ts: IPR stěna u indexu 219 mění normálu X; ponechat náhradní geometrii.'],
]);

const tileKey = tile => `${tile[0]}/${tile[1]}`;
const SHEETS = new Map([
  ['-8/6', ['58-2', '58-3']],
  ['-7/7', ['58-2', '58-3']],
  ['-10/3', ['58-1', '58-2', '59-1', '59-2']],
  ['-9/5', ['58-2', '59-2']],
]);

export function sheetsFor(tile) {
  const sheets = SHEETS.get(tileKey(tile));
  if (!sheets) throw new Error(`Dlaždice ${tileKey(tile)} nepatří oddílu p5-12.`);
  return [...sheets];
}

/** Sloty kandidátů se přidělují souvisle od začátku bloku p5-12. */
export function assignSlots(entries) {
  for (const entry of entries) if (!SHEETS.has(tileKey(entry.tile))) {
    throw new Error(`Dlaždice ${tileKey(entry.tile)} nepatří oddílu p5-12.`);
  }
  return entries.map((entry, i) => ({ ...entry, slot: R12_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny; limity LOD0 a LOD1 se hlídají zvlášť pro každou dlaždici. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = tileKey(entry.tile);
    if (!SHEETS.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p5-12.`);
    if (selected.length >= R12_LIMITS.slots) {
      blocked.set(entry.key, `limit ${R12_LIMITS.slots} slotů oddílu`); continue;
    }
    const tileObjects = selected.filter(row => tileKey(row.tile) === tile).length;
    if (tileObjects >= R12_LIMITS.tileObjects) {
      blocked.set(entry.key, `limit ${R12_LIMITS.tileObjects} objektů dlaždice ${tile}`); continue;
    }
    const prev = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const lod0 = prev.lod0 + entry.lod0Triangles;
    const lod1 = prev.lod1 + entry.lod1Triangles;
    if (lod0 > R12_LIMITS.tileTriangles || lod1 > R12_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${R12_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${lod0}, ΔLOD1 ${lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${R12_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > R12_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${R12_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > R12_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > R12_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, { lod0, lod1 });
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, { ...sums, max: Math.max(sums.lod0, sums.lod1) }]));
  return { selected: assignSlots(selected), blocked, triangles, levels };
}
