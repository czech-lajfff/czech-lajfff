// Čistá pravidla společného výběru V16 (dlaždice 3/−9, oddíl p8-16).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const V16_TILES = Object.freeze([[3, -9]]);
export const V16_FIRST_SLOT = 18280;
export const LOD1_MARGIN = 64;
export const V16_LIMITS = Object.freeze({ slots: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const TILE = '3/-9';
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  if (key(tile) !== TILE) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p8-16.`);
  return ['26-9'];
}

/** Sloty v oddílu p8-16 začínají souvisle od 18280. */
export function assignSlots(entries) {
  for (const entry of entries) if (key(entry.tile) !== TILE) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p8-16.`);
  }
  return entries.map((entry, i) => ({ ...entry, slot: V16_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny; LOD0 a LOD1 mají samostatný limit. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map();
  let lod0 = 0, lod1 = 0;
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (tile !== TILE) throw new Error(`Dlaždice ${tile} nepatří oddílu p8-16.`);
    if (selected.length >= V16_LIMITS.slots) {
      blocked.set(entry.key, `limit ${V16_LIMITS.slots} slotů oddílu`); continue;
    }
    const nextLod0 = lod0 + entry.lod0Triangles;
    const nextLod1 = lod1 + entry.lod1Triangles;
    if (nextLod0 > V16_LIMITS.tileTriangles || nextLod1 > V16_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${V16_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${nextLod0}, ΔLOD1 ${nextLod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${V16_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > V16_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${V16_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > V16_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > V16_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    lod0 = nextLod0;
    lod1 = nextLod1;
  }
  const triangles = new Map(selected.length ? [[TILE, { lod0, lod1, max: Math.max(lod0, lod1) }]] : []);
  return { selected: assignSlots(selected), blocked, triangles };
}
