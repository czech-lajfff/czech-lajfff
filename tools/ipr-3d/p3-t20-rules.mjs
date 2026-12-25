// Čistá pravidla společného výběru T20 (tři dlaždice, oddíl p3-20).
// Cena i limit trojúhelníků se počítají podle max(ΔLOD0, ΔLOD1), nikoli jejich součtu.
import { rankByBenefit } from './p2-n05-rules.mjs';
import { LEVEL_LIMIT, LOD1_MARGIN, levelsFit } from './p2-variant-b.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const T20_TILES = Object.freeze([[7, -2], [8, -3], [9, -3]]);
export const T20_FIRST_SLOT = 7000 + (20 - 1) * 128;
export const T20_LIMITS = Object.freeze({ tileObjects: 128, slots: 128, fragments: 8,
  tileTriangles: LEVEL_LIMIT, lod1Margin: LOD1_MARGIN,
  binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const SHEETS = new Map([
  ['7/-2', ['55-1']],
  ['8/-3', ['55-0', '55-1']],
  ['9/-3', ['55-0', '55-1']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p3-20.`);
  return [...sheets];
}

export function assignSlots(entries) {
  const order = new Map(T20_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p3-20.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: T20_FIRST_SLOT + i }));
}

/**
 * Hladový výběr podle plochy/ceny přes celý oddíl. Každá dlaždice má samostatné rozpočty
 * LOD0 a LOD1; překročení se posuzuje podle jejich maxima. Měřicí funkce kontroluje i BINy,
 * počet objektů, úlomky a velikost oddílu.
 */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map();
  const levels = new Map(T20_TILES.map(tile => [key(tile), { lod0: 0, lod1: 0 }]));
  const countByTile = new Map(T20_TILES.map(tile => [key(tile), 0]));

  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile), current = levels.get(tile);
    if (selected.length >= T20_LIMITS.slots) {
      blocked.set(entry.key, `limit ${T20_LIMITS.slots} slotů oddílu`); continue;
    }
    if ((countByTile.get(tile) ?? 0) >= T20_LIMITS.tileObjects) {
      blocked.set(entry.key, `limit ${T20_LIMITS.tileObjects} objektů dlaždice ${tile}`); continue;
    }
    const lod0 = current.lod0 + entry.lod0Triangles;
    const lod1 = current.lod1 + entry.lod1Triangles;
    const max = Math.max(lod0, lod1);
    if (!levelsFit({ near: lod0, far: lod1 })) {
      blocked.set(entry.key, `limit varianty B dlaždice ${tile} (ΔLOD0 ${lod0} / ${T20_LIMITS.tileTriangles}, ` +
        `ΔLOD1 ${lod1} / ${T20_LIMITS.tileTriangles - T20_LIMITS.lod1Margin}, rezerva LOD1 ${T20_LIMITS.lod1Margin}; max ${max})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overObjects = [...size.tiles].find(([, t]) => (t.objects ?? 0) > T20_LIMITS.tileObjects);
    if (overObjects) {
      blocked.set(entry.key, `limit ${T20_LIMITS.tileObjects} objektů dlaždice ${overObjects[0]} (${overObjects[1].objects})`); continue;
    }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > T20_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${T20_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > T20_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > T20_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, { lod0, lod1 });
    countByTile.set(tile, countByTile.get(tile) + 1);
  }

  const triangles = new Map(T20_TILES.map(tile => {
    const tileKey = key(tile), { lod0, lod1 } = levels.get(tileKey);
    return [tileKey, { lod0, lod1, max: Math.max(lod0, lod1) }];
  }));
  return { selected: assignSlots(selected), blocked, triangles, levels };
}
