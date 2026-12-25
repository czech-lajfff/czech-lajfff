// Čistá pravidla společného výběru R19 (čtyři dlaždice oddílu p5-19).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };
export const R19_TILES = Object.freeze([[-10, 7], [-8, 9], [-12, 4], [-11, 6]]);
export const R19_FIRST_SLOT = 28608;
export const LOD1_MARGIN = 64;
export const R19_LIMITS = Object.freeze({ sectionSlots: 256, objectsPerTile: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const SHEETS = new Map([
  ['-10/7', ['59-2', '59-3']],
  ['-8/9', ['58-3', '59-3']],
  ['-12/4', ['59-2']],
  ['-11/6', ['59-2']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p5-19.`);
  return [...sheets];
}

/** Sloty řadí dlaždice podle přidělení R19 a objekty podle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(R19_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p5-19.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: R19_FIRST_SLOT + i }));
}

/** Výběr podle přínosu/ceny; limity dlaždic se posuzují po úrovních zvlášť. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), counts = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!R19_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p5-19.`);
    if (selected.length >= R19_LIMITS.sectionSlots) {
      blocked.set(entry.key, `limit ${R19_LIMITS.sectionSlots} slotů oddílu`); continue;
    }
    const count = counts.get(tile) ?? 0;
    if (count >= R19_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${R19_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > R19_LIMITS.tileTriangles ||
        next.lod1 > R19_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${R19_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${R19_LIMITS.tileTriangles - LOD1_MARGIN})`); continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overObjects = [...size.tiles].find(([, t]) => (t.objects ?? 0) > R19_LIMITS.objectsPerTile);
    if (overObjects) { blocked.set(entry.key, `limit ${R19_LIMITS.objectsPerTile} objektů dlaždice ${overObjects[0]} (${overObjects[1].objects})`); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > R19_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${R19_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > R19_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > R19_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
    counts.set(tile, count + 1);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, {
    ...sums, max: Math.max(sums.lod0, sums.lod1),
  }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
