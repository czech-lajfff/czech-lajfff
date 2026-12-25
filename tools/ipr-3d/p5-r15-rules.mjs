// Čistá pravidla společného výběru R15 (Praha 5, čtyři dlaždice).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const R15_TILES = Object.freeze([[-6, 9], [-11, 3], [-4, 10], [-9, 7]]);
export const R15_FIRST_SLOT = 27584;
export const LOD1_MARGIN = 64;
export const R15_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const tileKey = tile => `${tile[0]}/${tile[1]}`;
const TILE_ORDER = new Map(R15_TILES.map((tile, index) => [tileKey(tile), index]));
const SHEETS = new Map([
  ['-6/9', ['58-3']],
  ['-11/3', ['59-1', '59-2']],
  ['-4/10', ['57-3', '57-4', '58-3', '58-4']],
  ['-9/7', ['58-2', '58-3', '59-2', '59-3']],
]);

export function sheetsFor(tile) {
  const sheets = SHEETS.get(tileKey(tile));
  if (!sheets) throw new Error(`Dlaždice ${tileKey(tile)} nepatří oddílu p5-15.`);
  return [...sheets];
}

/** Sloty oddílu p5-15 jsou souvislé od 27584; pořadí dlaždic určuje přidělení bloku. */
export function assignSlots(entries) {
  for (const entry of entries) if (!TILE_ORDER.has(tileKey(entry.tile))) {
    throw new Error(`Dlaždice ${tileKey(entry.tile)} nepatří oddílu p5-15.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => TILE_ORDER.get(tileKey(a.entry.tile)) - TILE_ORDER.get(tileKey(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: R15_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny přes oddíl; trojúhelníky se sčítají odděleně po dlaždicích a LOD. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), perTileCount = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = tileKey(entry.tile);
    if (!TILE_ORDER.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p5-15.`);
    if (selected.length >= R15_LIMITS.slots) {
      blocked.set(entry.key, `limit ${R15_LIMITS.slots} slotů bloku R15`); continue;
    }
    if ((perTileCount.get(tile) ?? 0) >= R15_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${R15_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const lod0 = current.lod0 + entry.lod0Triangles;
    const lod1 = current.lod1 + entry.lod1Triangles;
    if (lod0 > R15_LIMITS.tileTriangles || lod1 > R15_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${R15_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${lod0}, ΔLOD1 ${lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${R15_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > R15_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${R15_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > R15_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > R15_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, { lod0, lod1 });
    perTileCount.set(tile, (perTileCount.get(tile) ?? 0) + 1);
  }
  const triangles = new Map([...levels].map(([tile, value]) =>
    [tile, { ...value, max: Math.max(value.lod0, value.lod1) }]));
  return { selected: assignSlots(selected), blocked, triangles, levels };
}
