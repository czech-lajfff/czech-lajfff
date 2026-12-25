// Čistá pravidla společného výběru M13 (dlaždice 3/11, 8/8, 7/9, 4/11; oddíl p4-13).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const M13_TILES = Object.freeze([[3, 11], [8, 8], [7, 9], [4, 11]]);
// Blok oddílu p4-13: 43424–43679.
export const M13_FIRST_SLOT = 43424;
export const LOD1_MARGIN = 64;
export const M13_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
// Po prvním převodu `8/8` naměřilo celé LOD1 +2 019 tris. Odebráno šest
// nejméně přínosných střech z konce pořadí této dlaždice.
export const M13_MEASURED_TRIMS = Object.freeze([61596595, 61604417, 61596748, 61596735, 61598776, 61596572]);
// Bezpečnostní výjimky: gable test našel uzavírací trojúhelník ve fasádě;
// ridge test po průniku s obrysem OSM nenašel žádný kontrolní vrchol.
export const M13_GABLE_REJECTED_OSM_IDS = Object.freeze([61596280]);
export const M13_RIDGELESS_REJECTED_OSM_IDS = Object.freeze([90467606]);

const SHEETS = new Map([
  ['3/11', ['56-4']],
  ['8/8', ['55-3', '55-4']],
  ['7/9', ['55-3', '55-4', '56-3', '56-4']],
  ['4/11', ['56-4']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p4-13.`);
  return [...sheets];
}

/** Sloty řadí dlaždice podle přidělení oddílu a objekty podle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(M13_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p4-13.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: M13_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny; LOD0 i LOD1 mají samostatný limit celé dlaždice. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!M13_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p4-13.`);
    if (selected.length >= M13_LIMITS.slots) {
      blocked.set(entry.key, `limit ${M13_LIMITS.slots} slotů oddílu`); continue;
    }
    const tileObjects = selected.filter(row => key(row.tile) === tile).length;
    if (tileObjects >= M13_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${M13_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > M13_LIMITS.tileTriangles ||
        next.lod1 > M13_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${M13_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${M13_LIMITS.tileTriangles - LOD1_MARGIN})`); continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > M13_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${M13_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > M13_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > M13_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, {
    ...sums, max: Math.max(sums.lod0, sums.lod1),
  }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
