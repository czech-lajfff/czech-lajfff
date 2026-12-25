// Čistá pravidla společného výběru G02 (Suchdol, dlaždice −7/−11, −8/−11 a −9/−11).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';
export const LOD1_MARGIN = 64;

export { tileWindow };

export const G02_TILES = Object.freeze([[-7, -11], [-8, -11], [-9, -11]]);
export const G02_FIRST_SLOT = 44448;
export const G02_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const TILE_ORDER = new Map(G02_TILES.map((tile, i) => [`${tile[0]}/${tile[1]}`, i]));
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const name = key(tile);
  if (!TILE_ORDER.has(name)) throw new Error(`Dlaždice ${name} nepatří oddílu psuch-02.`);
  return name === '-7/-11' ? ['27-8', '28-8'] : ['28-8'];
}

/** Sloty řadí dlaždice podle přidělení oddílu, záznamy uvnitř dlaždice podle pořadí výběru. */
export function assignSlots(entries) {
  for (const entry of entries) if (!TILE_ORDER.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu psuch-02.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => TILE_ORDER.get(key(a.entry.tile)) - TILE_ORDER.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: G02_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny; limity LOD0 a LOD1 platí samostatně pro každou dlaždici. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), counts = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!TILE_ORDER.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu psuch-02.`);
    if (selected.length >= G02_LIMITS.slots) {
      blocked.set(entry.key, `limit bloku ${G02_FIRST_SLOT}–${G02_FIRST_SLOT + G02_LIMITS.slots - 1} (${G02_LIMITS.slots} slotů)`);
      continue;
    }
    if ((counts.get(tile) ?? 0) >= G02_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${G02_LIMITS.objectsPerTile} objektů dlaždice ${tile}`);
      continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > G02_LIMITS.tileTriangles || next.lod1 > G02_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${G02_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${G02_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > G02_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${G02_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > G02_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > G02_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    counts.set(tile, (counts.get(tile) ?? 0) + 1);
    levels.set(tile, next);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, { ...sums, max: Math.max(sums.lod0, sums.lod1) }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
