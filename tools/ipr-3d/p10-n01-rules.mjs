// Čistá pravidla společného výběru N01 (Praha 10; oddíl p10-01).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const N01_TILES = Object.freeze([[4, 3], [4, 4], [5, 3], [4, 5]]);
export const N01_FIRST_SLOT = 36000;
export const LOD1_MARGIN = 64;
export const N01_LIMITS = Object.freeze({ slotsPerTile: 128, slotBlock: 256, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
// Kvalitativní brána tests/unit/ipr-gables.test.ts; podezřelou stěnu ponechat na OSM náhradě.
export const N01_WALL_REJECTIONS = new Map([
  [49730212, 'tests/unit/ipr-gables.test.ts: nesouhlas normály stěny (index 360 LOD0, index 330 LOD1); náhradní geometrie.'],
]);

const TILE_ORDER = new Map(N01_TILES.map((tile, i) => [`${tile[0]}/${tile[1]}`, i]));
const key = tile => `${tile[0]}/${tile[1]}`;

const SHEETS = new Map([
  ['4/3', ['56-2']],
  ['4/4', ['56-2']],
  ['5/3', ['55-2', '56-2']],
  ['4/5', ['56-2', '56-3']],
]);

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p10-01.`);
  return [...sheets];
}

/** Sloty v oddílu p10-01 začínají souvisle od 36000; pořadí dlaždic je přiděleno v bbox-streams. */
export function assignSlots(entries) {
  for (const entry of entries) if (!TILE_ORDER.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p10-01.`);
  }
  return entries.map((entry, order) => ({ entry, order }))
    .sort((a, b) => TILE_ORDER.get(key(a.entry.tile)) - TILE_ORDER.get(key(b.entry.tile)) || a.order - b.order)
    .map(({ entry }, index) => ({ ...entry, slot: N01_FIRST_SLOT + index }));
}

/** Hladový výběr podle přínosu/ceny; LOD0/LOD1 mají samostatný limit na každé dlaždici. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map();
  const levels = new Map(N01_TILES.map(tile => [key(tile), { lod0: 0, lod1: 0 }]));
  const tileCounts = new Map(N01_TILES.map(tile => [key(tile), 0]));
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile), sum = levels.get(tile);
    if (!sum) throw new Error(`Dlaždice ${tile} nepatří oddílu p10-01.`);
    if (selected.length >= N01_LIMITS.slotBlock) {
      blocked.set(entry.key, `limit ${N01_LIMITS.slotBlock} slotů bloku oddílu`); continue;
    }
    if (tileCounts.get(tile) >= N01_LIMITS.slotsPerTile) {
      blocked.set(entry.key, `limit ${N01_LIMITS.slotsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const nextLod0 = sum.lod0 + entry.lod0Triangles;
    const nextLod1 = sum.lod1 + entry.lod1Triangles;
    if (nextLod0 > N01_LIMITS.tileTriangles || nextLod1 > N01_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${N01_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${nextLod0}, ΔLOD1 ${nextLod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${N01_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    let size;
    try { size = measure(assignSlots([...selected, entry])); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > N01_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${N01_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > N01_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > N01_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, { lod0: nextLod0, lod1: nextLod1 });
    tileCounts.set(tile, tileCounts.get(tile) + 1);
  }
  const triangles = new Map([...levels].filter(([, sum]) => sum.lod0 || sum.lod1)
    .map(([tile, sum]) => [tile, { ...sum, max: Math.max(sum.lod0, sum.lod1) }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
