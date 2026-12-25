// Čistá pravidla společného výběru V30 (dlaždice −2/−11, 2/−8, 0/−9; oddíl p8-30).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';
// Rozhodnutí vlastníka 17. 12. 2026, varianta B: rezerva pro podhodnocení LOD1 až o 56 tris.
export const LOD1_MARGIN = 64;

export { tileWindow };

export const P8V30_TILES = Object.freeze([[-2, -11], [2, -8], [0, -9]]);
// Blok oddílu p8-30 začíná na slotu 21864; sloty jdou souvisle od začátku bloku.
export const P8V30_FIRST_SLOT = 21864;
export const P8V30_LIMITS = Object.freeze({ slots: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024 });

const SHEETS = new Map([
  ['-2/-11', ['26-8', '26-9', '27-8', '27-9']],
  ['2/-8', ['26-9']],
  ['0/-9', ['26-9']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p8-30.`);
  return [...sheets];
}

/** Sloty řadí dlaždice podle přidělení oddílu a objekty podle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(P8V30_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p8-30.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: P8V30_FIRST_SLOT + i }));
}

/**
 * Hladový výběr podle přínosu/ceny napříč oddílem.
 * Rozpočet +2 000 tris platí pro každou dlaždici a každý stav zvlášť;
 * pás LOD0/LOD1 se nezapočítává jako součet.
 */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!P8V30_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p8-30.`);
    if (selected.length >= P8V30_LIMITS.slots) {
      blocked.set(entry.key, `limit ${P8V30_LIMITS.slots} slotů oddílu`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > P8V30_LIMITS.tileTriangles ||
        next.lod1 > P8V30_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${P8V30_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${P8V30_LIMITS.tileTriangles - LOD1_MARGIN})`); continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > P8V30_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${P8V30_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > P8V30_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > P8V30_LIMITS.partGzip) {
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
