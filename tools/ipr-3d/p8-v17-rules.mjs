// Čistá pravidla společného výběru V17 pro sever Prahy 8 (oddíl p8-17).
import { rankByBenefit } from './p2-n05-rules.mjs';

export const P8V17_TILES = Object.freeze([[-1, -10], [9, -10]]);
export const P8V17_SECTION = 'p8-17';
export const P8V17_FIRST_SLOT = 18_536;
export const LOD1_MARGIN = 64;
export const P8V17_LIMITS = Object.freeze({ slots: 128, tileObjects: 128, fragments: 8,
  tileTriangles: 2_000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const SHEETS = new Map([
  ['-1/-10', ['26-8', '26-9', '27-8', '27-9']],
  ['9/-10', ['24-9', '25-9']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

/** Soutěžní okno dlaždice včetně 100m lemu. */
export function tileWindow([tx, tz], margin = 100) {
  if (!Number.isInteger(tx) || !Number.isInteger(tz) || !Number.isFinite(margin) || margin < 0) {
    throw new Error('Neplatná dlaždice nebo lem V17.');
  }
  return [tx * 500 - margin, tz * 500 - margin,
    tx * 500 + 500 + margin, tz * 500 + 500 + margin];
}

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu ${P8V17_SECTION}.`);
  return [...sheets];
}

/** Sloty se přidělují souvisle od počátku bloku a podle pořadí dlaždic V17. */
export function assignSlots(entries) {
  const order = new Map(P8V17_TILES.map((tile, index) => [key(tile), index]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu ${P8V17_SECTION}.`);
  }
  return entries.map((entry, index) => ({ entry, index }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.index - b.index)
    .map(({ entry }, index) => ({ ...entry, slot: P8V17_FIRST_SLOT + index }));
}

/** Hladový výběr podle přínosu/ceny napříč oběma dlaždicemi a samostatnými LOD. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map();
  const levels = new Map(P8V17_TILES.map(tile => [key(tile), { lod0: 0, lod1: 0 }]));
  const counts = new Map(P8V17_TILES.map(tile => [key(tile), 0]));
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile), current = levels.get(tile);
    if (!current) throw new Error(`Dlaždice ${tile} nepatří oddílu ${P8V17_SECTION}.`);
    if (selected.length >= P8V17_LIMITS.slots) {
      blocked.set(entry.key, `limit ${P8V17_LIMITS.slots} slotů oddílu`); continue;
    }
    if (counts.get(tile) >= P8V17_LIMITS.tileObjects) {
      blocked.set(entry.key, `limit ${P8V17_LIMITS.tileObjects} objektů dlaždice ${tile}`); continue;
    }
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > P8V17_LIMITS.tileTriangles ||
        next.lod1 > P8V17_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit varianty B dlaždice ${tile} ` +
        `(odhad ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${P8V17_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (error) { blocked.set(entry.key, `BIN/oddíl po přidání: ${error.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overObjects = [...size.tiles].find(([, row]) => row.objects > P8V17_LIMITS.tileObjects);
    if (overObjects) {
      blocked.set(entry.key, `limit ${P8V17_LIMITS.tileObjects} objektů dlaždice ${overObjects[0]} (${overObjects[1].objects})`); continue;
    }
    const overFragments = [...size.tiles].find(([, row]) => row.fragments > P8V17_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${P8V17_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, row]) => row.binGzip > P8V17_LIMITS.binGzip);
    if (overBin) {
      blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue;
    }
    if (size.partGzip > P8V17_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
    counts.set(tile, counts.get(tile) + 1);
  }
  const triangles = new Map(P8V17_TILES.map(candidate => {
    const tile = key(candidate), sum = levels.get(tile);
    return [tile, { ...sum, max: Math.max(sum.lod0, sum.lod1) }];
  }));
  return { selected: assignSlots(selected), blocked, triangles };
}
