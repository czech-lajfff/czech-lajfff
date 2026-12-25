// Čistá pravidla společného výběru M16 (dlaždice 8/10, 9/10, 10/9; oddíl p4-16).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const M16_TILES = Object.freeze([[8, 10], [9, 10], [10, 9]]);
export const M16_FIRST_SLOT = 45728;
export const LOD1_MARGIN = 64;
export const M16_LIMITS = Object.freeze({ slots: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const TILE_ORDER = new Map(M16_TILES.map((tile, i) => [`${tile[0]}/${tile[1]}`, i]));
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  if (!TILE_ORDER.has(key(tile))) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p4-16.`);
  return ['55-4'];
}

/** Sloty řadí dlaždice podle přidělení oddílu a objekty podle pořadí výběru. */
export function assignSlots(entries) {
  for (const entry of entries) if (!TILE_ORDER.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p4-16.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => TILE_ORDER.get(key(a.entry.tile)) - TILE_ORDER.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: M16_FIRST_SLOT + i }));
}

/** Odebere položky z konce pořadí vybrané dlaždice po nevyhovujícím měření celé geometrie. */
export function dropTail(entries, tile, count) {
  if (!TILE_ORDER.has(key(tile))) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p4-16.`);
  if (!Number.isSafeInteger(count) || count < 1) throw new Error('Počet odebraných střech musí být kladné celé číslo.');
  const tail = entries.filter(entry => key(entry.tile) === key(tile)).slice(-count);
  if (tail.length !== count) throw new Error(`Z dlaždice ${key(tile)} nelze odebrat ${count} střech.`);
  const removed = new Set(tail.map(entry => entry.key));
  return { kept: assignSlots(entries.filter(entry => !removed.has(entry.key))), removed: tail };
}

/** Hladový výběr napříč oddílem; rozpočet LOD0/LOD1 platí zvlášť pro každou dlaždici. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!TILE_ORDER.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p4-16.`);
    if (selected.length >= M16_LIMITS.slots) {
      blocked.set(entry.key, `limit ${M16_LIMITS.slots} slotů oddílu`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > M16_LIMITS.tileTriangles || next.lod1 > M16_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${M16_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${M16_LIMITS.tileTriangles - LOD1_MARGIN})`); continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > M16_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${M16_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > M16_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > M16_LIMITS.partGzip) {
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
