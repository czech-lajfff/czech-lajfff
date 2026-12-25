// Čistá pravidla společného výběru U08 (Praha 7 a 8; oddíl p7-08).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const U08_TILES = Object.freeze([[3, -4], [2, -4], [-2, -5]]);
export const U08_FIRST_SLOT = 11792;
export const LOD1_MARGIN = 64;
export const U08_LIMITS = Object.freeze({ slots: 256, tileObjects: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024 });

// Přesné obálky již definovaných listů 56-0 a 57-0 z building-sheets.mjs.
// Jde pouze o kontrolní čtení existujících definic, nikoli o nové listy.
const SHEET_EXTENTS = Object.freeze({
  '56-0': [-742508, -1042035, -739991, -1039998],
  '57-0': [-745032, -1042011, -742473, -1039951],
});
const SHEETS = new Map([
  ['3/-4', ['56-0']],
  ['2/-4', ['56-0']],
  ['-2/-5', ['57-0']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p7-08.`);
  return [...sheets];
}

/** Obálka půdorysu rozšířená o 100 m lemu musí celá ležet v definovaných listech. */
export function footprintWithinDefinedSheets(tile, points, krovakBounds) {
  const sheets = sheetsFor(tile);
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < points.length; i += 2) {
    box[0] = Math.min(box[0], points[i]); box[1] = Math.min(box[1], points[i + 1]);
    box[2] = Math.max(box[2], points[i]); box[3] = Math.max(box[3], points[i + 1]);
  }
  const projected = krovakBounds([box[0] - 100, box[1] - 100, box[2] + 100, box[3] + 100]);
  const [x0, y0, x1, y1] = projected;
  return sheets.some(sheet => {
    const [sx0, sy0, sx1, sy1] = SHEET_EXTENTS[sheet];
    return x0 >= sx0 && y0 >= sy0 && x1 <= sx1 && y1 <= sy1;
  });
}

/** Sloty řadí dlaždice v přidělení oddílu a objekty podle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(U08_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p7-08.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: U08_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny; LOD0 a LOD1 mají oddělené stropy. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!U08_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p7-08.`);
    if (selected.length >= U08_LIMITS.slots) {
      blocked.set(entry.key, `limit ${U08_LIMITS.slots} slotů oddílu`); continue;
    }
    if (selected.filter(row => key(row.tile) === tile).length >= U08_LIMITS.tileObjects) {
      blocked.set(entry.key, `limit ${U08_LIMITS.tileObjects} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > U08_LIMITS.tileTriangles ||
        next.lod1 > U08_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${U08_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${U08_LIMITS.tileTriangles - LOD1_MARGIN})`); continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > U08_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${U08_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > U08_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > U08_LIMITS.partGzip) {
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
