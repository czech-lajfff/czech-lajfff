// Výběrová pravidla Q13 (Praha 6, čtyři dlaždice; oddíl p6-13).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const Q13_TILES = Object.freeze([[-8, -6], [-10, -1], [-10, 0], [-5, -9]]);
export const Q13_FIRST_SLOT = 33072;
export const LOD1_MARGIN = 64;
export const Q13_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const SHEETS = new Map([
  ['-8/-6', ['28-9', '58-0']],
  ['-10/-1', ['58-0', '58-1', '59-0', '59-1']],
  ['-10/0', ['58-1', '59-1']],
  ['-5/-9', ['27-9']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p6-13.`);
  return [...sheets];
}

/** Sloty řadí dlaždice podle přidělení oddílu a v nich podle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(Q13_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p6-13.`);
  }
  if (entries.length > Q13_LIMITS.slots) throw new Error(`Oddíl p6-13 překročil blok ${Q13_LIMITS.slots} slotů.`);
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: Q13_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny; limity platí po dlaždicích a oddílu. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), counts = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!Q13_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p6-13.`);
    if (selected.length >= Q13_LIMITS.slots) {
      blocked.set(entry.key, `konec bloku ${Q13_FIRST_SLOT}–${Q13_FIRST_SLOT + Q13_LIMITS.slots - 1} (${Q13_LIMITS.slots} slotů)`);
      continue;
    }
    const count = counts.get(tile) ?? 0;
    if (count >= Q13_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${Q13_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > Q13_LIMITS.tileTriangles || next.lod1 > Q13_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${Q13_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${Q13_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    let size;
    try { size = measure(assignSlots([...selected, entry])); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overObjects = [...(size.tiles ?? [])].find(([, t]) => t.objects > Q13_LIMITS.objectsPerTile);
    if (overObjects) { blocked.set(entry.key, `limit ${Q13_LIMITS.objectsPerTile} objektů dlaždice ${overObjects[0]}`); continue; }
    const overFragments = [...(size.tiles ?? [])].find(([, t]) => (t.fragments ?? 0) > Q13_LIMITS.fragments);
    if (overFragments) { blocked.set(entry.key, `limit ${Q13_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue; }
    const overBin = [...(size.tiles ?? [])].find(([, t]) => t.binGzip > Q13_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > Q13_LIMITS.partGzip) { blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue; }
    selected.push(entry);
    levels.set(tile, next);
    counts.set(tile, count + 1);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, { ...sums, max: Math.max(sums.lod0, sums.lod1) }]));
  return { selected: assignSlots(selected), blocked, triangles, levels, counts };
}
