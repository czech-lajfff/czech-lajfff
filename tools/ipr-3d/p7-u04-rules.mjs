// Čistá pravidla společného výběru U04 (Praha 7 a 8; oddíl p7-04).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };
export const U04_TILES = Object.freeze([[1, -4], [3, -6], [0, -6]]);
export const U04_FIRST_SLOT = 10768;
export const LOD1_MARGIN = 64;
export const U04_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024 });

// Rozsahy obálek SHP v EPSG:5514, opsané z aktuálních definic listů.
const SHEET_EXTENTS = Object.freeze({
  // Severní řada listů (#900): obálky podle tools/ipr-3d/building-sheets.mjs.
  '26-9': [-742513, -1040008, -739982, -1037960],
  '27-9': [-745014, -1040060, -742490, -1037968],
  '56-0': [-742508, -1042035, -739991, -1039998],
  '57-0': [-745032, -1042011, -742473, -1039951],
});
const SHEETS = new Map([
  ['1/-4', ['56-0']],
  ['3/-6', ['56-0']],
  ['0/-6', ['26-9', '27-9', '56-0', '57-0']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p7-04.`);
  return [...sheets];
}

/** Ověří, že celý obdélník (včetně požadovaného lemu) kryje sjednocení obálek listů. */
export function coveredBySheets(box, sheets, padding = 0) {
  if (!Array.isArray(box) || box.length !== 4 || !box.every(Number.isFinite) ||
      !Array.isArray(sheets) || !sheets.length || !Number.isFinite(padding) || padding < 0) return false;
  const [minX, minY, maxX, maxY] = [box[0] - padding, box[1] - padding, box[2] + padding, box[3] + padding];
  const extents = sheets.map(sheet => SHEET_EXTENTS[sheet]);
  if (extents.some(e => !e)) return false;
  // Skenujeme všechny x-pásy; každý musí mít po celé výšce alespoň jednu pokrývající obálku.
  const edges = [...new Set([minX, maxX, ...extents.flatMap(e => [Math.max(minX, e[0]), Math.min(maxX, e[2])])]
    .filter(x => x >= minX && x <= maxX))].sort((a, b) => a - b);
  if (edges.length < 2) return false;
  for (let i = 0; i + 1 < edges.length; i++) {
    const a = edges[i], b = edges[i + 1], mid = (a + b) / 2;
    if (!extents.some(e => e[0] <= a && e[2] >= b && e[1] <= minY && e[3] >= maxY && mid >= e[0] && mid <= e[2])) return false;
  }
  return extents.some(e => e[0] <= minX && e[2] >= maxX && e[1] <= minY && e[3] >= maxY) || edges.every((x, i) => i === 0 ||
    extents.some(e => e[0] <= edges[i - 1] && e[2] >= x && e[1] <= minY && e[3] >= maxY));
}

export function assignSlots(entries) {
  const order = new Map(U04_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p7-04.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: U04_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny; LOD0 a LOD1 se rozpočtují odděleně. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), counts = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!U04_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p7-04.`);
    if (selected.length >= U04_LIMITS.slots) {
      blocked.set(entry.key, `limit ${U04_LIMITS.slots} slotů oddílu`); continue;
    }
    if ((counts.get(tile) ?? 0) >= U04_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${U04_LIMITS.objectsPerTile} objektů na dlaždici ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > U04_LIMITS.tileTriangles || next.lod1 > U04_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${U04_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${U04_LIMITS.tileTriangles - LOD1_MARGIN})`); continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > U04_LIMITS.fragments);
    if (overFragments) { blocked.set(entry.key, `limit ${U04_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue; }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > U04_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > U04_LIMITS.partGzip) { blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue; }
    selected.push(entry);
    levels.set(tile, next);
    counts.set(tile, (counts.get(tile) ?? 0) + 1);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, { ...sums, max: Math.max(sums.lod0, sums.lod1) }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
