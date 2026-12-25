// Pravidla společného výběru N03 pro Prahu 10 (oddíl p10-03).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const N03_TILES = Object.freeze([[7, 3], [5, 6], [6, 5], [7, 4]]);
export const N03_FIRST_SLOT = 38048;
export const LOD1_MARGIN = 64;
export const N03_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const TILE_SHEETS = new Map([
  ['7/3', ['55-2']],
  ['5/6', ['56-3']],
  ['6/5', ['55-2', '55-3', '56-2', '56-3']],
  ['7/4', ['55-2', '55-3']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = TILE_SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p10-03.`);
  return [...sheets];
}

/** Sloty řadí dlaždice podle přidělení oddílu a uvnitř dlaždice podle výběru. */
export function assignSlots(entries) {
  if (entries.length > N03_LIMITS.slots) throw new Error('Překročen 256slotový blok N03.');
  const order = new Map(N03_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p10-03.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: N03_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny přes všechny dlaždice; rozpočty platí po dlaždicích. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  const tileCounts = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!TILE_SHEETS.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p10-03.`);
    if (selected.length >= N03_LIMITS.slots) {
      blocked.set(entry.key, `konec 256slotového bloku 38048–38303`); continue;
    }
    if ((tileCounts.get(tile) ?? 0) >= N03_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${N03_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > N03_LIMITS.tileTriangles || next.lod1 > N03_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${N03_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${N03_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    let size;
    try { size = measure(assignSlots([...selected, entry])); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > N03_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${N03_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > N03_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > N03_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
    tileCounts.set(tile, (tileCounts.get(tile) ?? 0) + 1);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, {
    ...sums, max: Math.max(sums.lod0, sums.lod1),
  }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
