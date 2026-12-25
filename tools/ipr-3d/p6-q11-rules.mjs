// Čistá pravidla společného výběru Q11 (Praha 6; čtyři přidělené dlaždice).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const Q11_TILES = Object.freeze([[-9, 1], [-5, -8], [-8, -5], [-9, -3]]);
export const Q11_SECTION = 'p6-11';
export const Q11_FIRST_SLOT = 32_560;
export const LOD1_MARGIN = 64;
export const Q11_LIMITS = Object.freeze({ slots: 256, tileObjects: 128, fragments: 8,
  tileTriangles: 2_000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const SHEETS = new Map([
  ['-9/1', ['58-1', '59-1']],
  ['-5/-8', ['27-9']],
  ['-8/-5', ['28-9', '58-0']],
  ['-9/-3', ['58-0']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

/** Vrací úplnou sadu listů okna s povinným stometrovým lemem. */
export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu ${Q11_SECTION}.`);
  return [...sheets];
}

/** Souvisle přiděluje blok 32560–32815 podle pořadí dlaždic Q11. */
export function assignSlots(entries) {
  const order = new Map(Q11_TILES.map((tile, index) => [key(tile), index]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu ${Q11_SECTION}.`);
  }
  return entries.map((entry, index) => ({ entry, index }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.index - b.index)
    .map(({ entry }, index) => ({ ...entry, slot: Q11_FIRST_SLOT + index }));
}

/** Hladový výběr napříč oddílem s oddělenými limity LOD0 a LOD1 na dlaždici. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map();
  const levels = new Map(Q11_TILES.map(tile => [key(tile), { lod0: 0, lod1: 0 }]));
  const counts = new Map(Q11_TILES.map(tile => [key(tile), 0]));

  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile), current = levels.get(tile);
    if (!current) throw new Error(`Dlaždice ${tile} nepatří oddílu ${Q11_SECTION}.`);
    if (selected.length >= Q11_LIMITS.slots) {
      blocked.set(entry.key, `limit ${Q11_LIMITS.slots} slotů oddílu`); continue;
    }
    if (counts.get(tile) >= Q11_LIMITS.tileObjects) {
      blocked.set(entry.key, `limit ${Q11_LIMITS.tileObjects} objektů dlaždice ${tile}`); continue;
    }
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > Q11_LIMITS.tileTriangles || next.lod1 > Q11_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit varianty B dlaždice ${tile} ` +
        `(odhad ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${Q11_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }

    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (error) { blocked.set(entry.key, `BIN/oddíl po přidání: ${error.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overObjects = [...size.tiles].find(([, row]) => (row.objects ?? 0) > Q11_LIMITS.tileObjects);
    if (overObjects) {
      blocked.set(entry.key, `limit ${Q11_LIMITS.tileObjects} objektů dlaždice ${overObjects[0]} (${overObjects[1].objects})`); continue;
    }
    const overFragments = [...size.tiles].find(([, row]) => (row.fragments ?? 0) > Q11_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${Q11_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, row]) => row.binGzip > Q11_LIMITS.binGzip);
    if (overBin) {
      blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue;
    }
    if (size.partGzip > Q11_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }

    selected.push(entry);
    levels.set(tile, next);
    counts.set(tile, counts.get(tile) + 1);
  }

  const triangles = new Map(Q11_TILES.map(candidate => {
    const tile = key(candidate), sum = levels.get(tile);
    return [tile, { ...sum, max: Math.max(sum.lod0, sum.lod1) }];
  }));
  return { selected: assignSlots(selected), blocked, triangles };
}
