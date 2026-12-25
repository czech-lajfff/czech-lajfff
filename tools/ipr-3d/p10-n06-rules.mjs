// Čistá pravidla společného výběru N06 (Praha 10, čtyři dlaždice; oddíl p10-06).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const N06_TILES = Object.freeze([[9, 3], [9, 4], [10, 0], [10, 1]]);
export const N06_FIRST_SLOT = 39840;
export const LOD1_MARGIN = 64;
export const N06_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const SHEETS = new Map([
  ['9/3', ['55-2']],
  ['9/4', ['55-2', '55-3']],
  ['10/0', ['54-1', '54-2', '55-1', '55-2']],
  ['10/1', ['54-2', '55-1', '55-2']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p10-06.`);
  return [...sheets];
}

/** Sloty řadí dlaždice podle přidělení oddílu a objekty podle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(N06_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p10-06.`);
  }
  if (entries.length > N06_LIMITS.slots) throw new Error(`Proud N06 překročil blok ${N06_LIMITS.slots} slotů.`);
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: N06_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny; rozpočty LOD0 a LOD1 jsou samostatné pro každou dlaždici. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), counts = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!SHEETS.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p10-06.`);
    if (selected.length >= N06_LIMITS.slots) {
      blocked.set(entry.key, `limit ${N06_LIMITS.slots} slotů bloku N06`); continue;
    }
    if ((counts.get(tile) ?? 0) >= N06_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${N06_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > N06_LIMITS.tileTriangles ||
        next.lod1 > N06_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${N06_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${N06_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overObjects = [...size.tiles].find(([, t]) => (t.objects ?? 0) > N06_LIMITS.objectsPerTile);
    if (overObjects) {
      blocked.set(entry.key, `limit ${N06_LIMITS.objectsPerTile} objektů dlaždice ${overObjects[0]} (${overObjects[1].objects})`); continue;
    }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > N06_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${N06_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > N06_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > N06_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
    counts.set(tile, (counts.get(tile) ?? 0) + 1);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, {
    ...sums, max: Math.max(sums.lod0, sums.lod1),
  }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
