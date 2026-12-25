// Čistá pravidla společného výběru proudu Q04 (čtyři dlaždice Prahy 6).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const Q04_TILES = Object.freeze([[-6, -3], [-5, -5], [-4, -6], [-6, -4]]);
export const Q04_FIRST_SLOT = 30768;
export const LOD1_MARGIN = 64;
export const Q04_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const tileKey = tile => `${tile[0]}/${tile[1]}`;
const tileSet = new Set(Q04_TILES.map(tileKey));

export function sheetsFor(tile) {
  const key = tileKey(tile);
  if (!tileSet.has(key)) throw new Error(`Dlaždice ${key} nepatří oddílu p6-04.`);
  // Přesná množina listů, jejichž obálka protíná okno 500 m dlaždice včetně 100m lemu.
  return key === '-4/-6' ? ['27-9', '57-0'] : ['57-0', '58-0'];
}

/** Sloty jsou souvislé od začátku bloku a respektují dané pořadí vybraných záznamů. */
export function assignSlots(entries) {
  for (const entry of entries) if (!tileSet.has(tileKey(entry.tile))) {
    throw new Error(`Dlaždice ${tileKey(entry.tile)} nepatří oddílu p6-04.`);
  }
  return entries.map((entry, i) => ({ ...entry, slot: Q04_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny; LOD0 a LOD1 a počty objektů hlídají každou dlaždici zvlášť. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), counts = new Map();
  const zero = { lod0: 0, lod1: 0 };
  for (const entry of rankByBenefit(eligible)) {
    const tile = tileKey(entry.tile);
    if (!tileSet.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p6-04.`);
    if (selected.length >= Q04_LIMITS.slots) {
      blocked.set(entry.key, `limit ${Q04_LIMITS.slots} slotů oddílu`); continue;
    }
    const count = (counts.get(tile) ?? 0) + 1;
    if (count > Q04_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${Q04_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? zero;
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > Q04_LIMITS.tileTriangles || next.lod1 > Q04_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${Q04_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${Q04_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > Q04_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${Q04_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > Q04_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > Q04_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
    counts.set(tile, count);
  }
  const triangles = new Map([...levels].map(([tile, value]) => [tile,
    { ...value, max: Math.max(value.lod0, value.lod1) }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
