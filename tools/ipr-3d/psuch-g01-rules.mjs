// Čistá pravidla společného výběru proudu G01 (Praha-Suchdol, čtyři dlaždice).
import { rankByBenefit } from './p2-n05-rules.mjs';

export const G01_TILES = Object.freeze([
  Object.freeze([-6, -10]), Object.freeze([-7, -10]), Object.freeze([-6, -11]), Object.freeze([-8, -10]),
]);
export const G01_FIRST_SLOT = 41376;
export const LOD1_MARGIN = 64;
export const G01_LIMITS = Object.freeze({ slots: 256, tileObjects: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const TILE_KEYS = new Set(G01_TILES.map(tile => tile.join('/')));
const TILE_SHEETS = new Map([
  ['-6/-10', ['27-8', '27-9', '28-8', '28-9']],
  ['-7/-10', ['27-8', '27-9', '28-8', '28-9']],
  ['-6/-11', ['27-8', '28-8']],
  ['-8/-10', ['28-8', '28-9']],
]);

const key = tile => `${tile[0]}/${tile[1]}`;

/** Okno dla výběru a soutěže IPR včetně stometrového lemu. */
export function tileWindow(tile, margin = 100) {
  if (!Array.isArray(tile) || tile.length !== 2 || !tile.every(Number.isSafeInteger) ||
      !Number.isFinite(margin) || margin < 0) throw new Error('Neplatná dlaždice nebo lem.');
  return [tile[0] * 500 - margin, tile[1] * 500 - margin,
    tile[0] * 500 + 500 + margin, tile[1] * 500 + 500 + margin];
}

export function sheetsFor(tile) {
  const tileKey = key(tile);
  const sheets = TILE_SHEETS.get(tileKey);
  if (!TILE_KEYS.has(tileKey) || !sheets) throw new Error(`Dlaždice ${tileKey} nepatří oddílu psuch-01.`);
  return [...sheets];
}

/** Souvislé sloty se přidělují v pořadí společného výběru, od 41376. */
export function assignSlots(entries) {
  for (const entry of entries) if (!TILE_KEYS.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu psuch-01.`);
  }
  if (entries.length > G01_LIMITS.slots) throw new Error(`Oddíl psuch-01 překročil ${G01_LIMITS.slots} slotů.`);
  return entries.map((entry, index) => ({ ...entry, slot: G01_FIRST_SLOT + index }));
}

/** Hladový výběr přes všechny dlaždice; ΔLOD0 a ΔLOD1 se omezují zvlášť. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map();
  const levels = new Map(G01_TILES.map(tile => [key(tile), { lod0: 0, lod1: 0 }]));
  const counts = new Map(G01_TILES.map(tile => [key(tile), 0]));
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!TILE_KEYS.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu psuch-01.`);
    if (selected.length >= G01_LIMITS.slots) {
      blocked.set(entry.key, `limit ${G01_LIMITS.slots} slotů oddílu`); continue;
    }
    if (counts.get(tile) >= G01_LIMITS.tileObjects) {
      blocked.set(entry.key, `limit ${G01_LIMITS.tileObjects} objektů dlaždice ${tile}`); continue;
    }
    const previous = levels.get(tile);
    const lod0 = previous.lod0 + entry.lod0Triangles;
    const lod1 = previous.lod1 + entry.lod1Triangles;
    if (lod0 > G01_LIMITS.tileTriangles || lod1 > G01_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${G01_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${lod0}, ΔLOD1 ${lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${G01_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (error) { blocked.set(entry.key, `BIN/oddíl po přidání: ${error.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, value]) => (value.fragments ?? 0) > G01_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${G01_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, value]) => value.binGzip > G01_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > G01_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, { lod0, lod1 });
    counts.set(tile, counts.get(tile) + 1);
  }
  const triangles = new Map([...levels].map(([tile, value]) => [tile,
    { ...value, max: Math.max(value.lod0, value.lod1) }]));
  return { selected: assignSlots(selected), blocked, triangles, levels };
}
