// Čistá pravidla společného výběru Q20 (čtyři dlaždice, oddíl p6-20).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const Q20_TILES = Object.freeze([[-12, 1], [-12, -3], [-12, -4], [-12, -5]]);
export const Q20_FIRST_SLOT = 34864;
export const LOD1_MARGIN = 64;
export const Q20_LIMITS = Object.freeze({ sectionSlots: 256, tileObjects: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const TILE_SHEETS = new Map([
  ['-12/1', ['59-1']],
  ['-12/-3', ['59-0']],
  ['-12/-4', ['59-0']],
  ['-12/-5', ['29-9', '59-0']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const value = TILE_SHEETS.get(key(tile));
  if (!value) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p6-20.`);
  return [...value];
}

/** Sloty v oddílu p6-20 začínají souvisle od 34864 a nepřekročí blok 256 slotů. */
export function assignSlots(entries) {
  if (entries.length > Q20_LIMITS.sectionSlots) throw new Error('Oddíl p6-20 překračuje blok 256 slotů.');
  const counts = new Map();
  for (const entry of entries) {
    const tile = key(entry.tile);
    if (!TILE_SHEETS.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p6-20.`);
    counts.set(tile, (counts.get(tile) ?? 0) + 1);
    if (counts.get(tile) > Q20_LIMITS.tileObjects) {
      throw new Error(`Dlaždice ${tile} překračuje limit 128 objektů.`);
    }
  }
  return entries.map((entry, i) => ({ ...entry, slot: Q20_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny; LOD0 a LOD1 mají samostatný limit na každé dlaždici. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), tileCounts = new Map(), tileTriangles = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!TILE_SHEETS.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p6-20.`);
    if (selected.length >= Q20_LIMITS.sectionSlots) {
      blocked.set(entry.key, 'limit 256 slotů oddílu'); continue;
    }
    if ((tileCounts.get(tile) ?? 0) >= Q20_LIMITS.tileObjects) {
      blocked.set(entry.key, `limit ${Q20_LIMITS.tileObjects} objektů dlaždice ${tile}`); continue;
    }
    const before = tileTriangles.get(tile) ?? { lod0: 0, lod1: 0 };
    const nextLod0 = before.lod0 + entry.lod0Triangles;
    const nextLod1 = before.lod1 + entry.lod1Triangles;
    const lod1Ceiling = Q20_LIMITS.tileTriangles - LOD1_MARGIN;
    if (nextLod0 > Q20_LIMITS.tileTriangles || nextLod1 > lod1Ceiling) {
      blocked.set(entry.key, `limit +${Q20_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${nextLod0}, ΔLOD1 ${nextLod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${lod1Ceiling})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > Q20_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${Q20_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > Q20_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > Q20_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    tileCounts.set(tile, (tileCounts.get(tile) ?? 0) + 1);
    tileTriangles.set(tile, { lod0: nextLod0, lod1: nextLod1 });
  }
  const triangles = new Map([...tileTriangles].map(([tile, sums]) =>
    [tile, { ...sums, max: Math.max(sums.lod0, sums.lod1) }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
