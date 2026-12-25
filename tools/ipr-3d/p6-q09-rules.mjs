// Čistá pravidla společného výběru Q09 (čtyři dlaždice, oddíl p6-09).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const Q09_TILES = Object.freeze([
  Object.freeze([-8, -3]), Object.freeze([-4, -8]),
  Object.freeze([-8, -4]), Object.freeze([-6, -7]),
]);
export const Q09_FIRST_SLOT = 32048;
export const Q09_LAST_SLOT = 32303;
export const LOD1_MARGIN = 64;
export const Q09_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const SHEETS = new Map([
  ['-8/-3', ['58-0']],
  ['-4/-8', ['27-9']],
  ['-8/-4', ['58-0']],
  ['-6/-7', ['27-9', '28-9']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;
const tileOrder = new Map(Q09_TILES.map((tile, i) => [key(tile), i]));

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p6-09.`);
  return [...sheets];
}

/** Sloty jsou souvislé od 32048, ve schváleném pořadí dlaždic a výběru. */
export function assignSlots(entries) {
  if (entries.length > Q09_LIMITS.slots) {
    throw new Error(`Blok slotů p6-09 ${Q09_FIRST_SLOT}–${Q09_LAST_SLOT} nestačí.`);
  }
  for (const entry of entries) if (!tileOrder.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p6-09.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => tileOrder.get(key(a.entry.tile)) - tileOrder.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: Q09_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny; oba LODy mají samostatný strop na dlaždici. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), counts = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!tileOrder.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p6-09.`);
    if (selected.length >= Q09_LIMITS.slots) {
      blocked.set(entry.key, `limit bloku slotů p6-09 ${Q09_FIRST_SLOT}–${Q09_LAST_SLOT} (${Q09_LIMITS.slots} slotů)`);
      continue;
    }
    const count = counts.get(tile) ?? 0;
    if (count >= Q09_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${Q09_LIMITS.objectsPerTile} objektů dlaždice ${tile}`);
      continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    const lod1Ceiling = Q09_LIMITS.tileTriangles - LOD1_MARGIN;
    if (next.lod0 > Q09_LIMITS.tileTriangles || next.lod1 > lod1Ceiling) {
      blocked.set(entry.key, `limit ${Q09_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${lod1Ceiling})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (error) { blocked.set(entry.key, `BIN/oddíl po přidání: ${error.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, row]) => (row.fragments ?? 0) > Q09_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${Q09_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, row]) => row.binGzip > Q09_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > Q09_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
    counts.set(tile, count + 1);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, {
    ...sums, max: Math.max(sums.lod0, sums.lod1),
  }]));
  return { selected: assignSlots(selected), blocked, triangles, levels, counts };
}
