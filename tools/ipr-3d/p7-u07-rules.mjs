// Společná pravidla výběru U07 (dlaždice 0/−3 a −2/−4, oddíl p7-07).
// Limity a pořadí vycházejí z rozhodnutí vlastníka 17. 12. 2026, varianta B.
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const U07_TILES = Object.freeze([[0, -3], [-2, -4]]);
export const U07_FIRST_SLOT = 11536;
export const LOD1_MARGIN = 64;
export const U07_LIMITS = Object.freeze({ objectsPerTile: 128, slots: 256, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024 });

// Výběr je přes celý oddíl podle přínosu/ceny, limity geometrie se ale vedou pro každou dlaždici.
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const name = key(tile);
  if (name === '0/-3') return ['56-0', '57-0', '56-1', '57-1'];
  if (name === '-2/-4') return ['57-0'];
  throw new Error(`Dlaždice ${name} nepatří oddílu p7-07.`);
}

/** Sloty jsou souvislé od začátku bloku; dlaždice i jejich pořadí jsou pevné. */
export function assignSlots(entries) {
  const order = new Map(U07_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p7-07.`);
  }
  if (entries.length > U07_LIMITS.slots) throw new Error(`Blok slotů p7-07 má jen ${U07_LIMITS.slots} míst.`);
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: U07_FIRST_SLOT + i }));
}

/**
 * Hladový výběr podle přínosu/ceny napříč oddílem.
 * ΔLOD0 a ΔLOD1 se posuzují odděleně; pro LOD1 se ponechá rezerva 64 tris.
 */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), tileCounts = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!U07_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p7-07.`);
    if (selected.length >= U07_LIMITS.slots) {
      blocked.set(entry.key, `limit ${U07_LIMITS.slots} slotů oddílu`); continue;
    }
    const count = tileCounts.get(tile) ?? 0;
    if (count >= U07_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${U07_LIMITS.objectsPerTile} objektů na dlaždici ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > U07_LIMITS.tileTriangles || next.lod1 > U07_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${U07_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${U07_LIMITS.tileTriangles - LOD1_MARGIN})`); continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > U07_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${U07_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > U07_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > U07_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
    tileCounts.set(tile, count + 1);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, {
    ...sums, max: Math.max(sums.lod0, sums.lod1),
  }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
