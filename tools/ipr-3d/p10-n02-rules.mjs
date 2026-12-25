// Čistá pravidla společného výběru N02 (Praha 10, čtyři dlaždice p10-02).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const N02_TILES = Object.freeze([[5, 4], [6, 3], [5, 5], [6, 4]]);
export const N02_FIRST_SLOT = 37024;
export const LOD1_MARGIN = 64;
export const N02_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const SHEETS = new Map([
  ['5/4', ['55-2', '55-3', '56-2', '56-3']],
  ['6/3', ['55-2', '56-2']],
  ['5/5', ['55-3', '56-2', '56-3']],
  ['6/4', ['55-2', '55-3', '56-2', '56-3']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p10-02.`);
  return [...sheets];
}

/** Sloty řadí dlaždice podle přidělení oddílu, uvnitř dlaždice podle výběru. */
export function assignSlots(entries) {
  const order = new Map(N02_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p10-02.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: N02_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny; limity trojúhelníků se počítají po dlaždicích a LOD zvlášť. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), perTileObjects = new Map();
  const zero = { lod0: 0, lod1: 0 };
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!N02_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p10-02.`);
    if (selected.length >= N02_LIMITS.slots) {
      blocked.set(entry.key, `slotový blok 37024–37279 (256 slotů oddílu)`); continue;
    }
    const objectCount = (perTileObjects.get(tile) ?? 0) + 1;
    if (objectCount > N02_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${N02_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? zero;
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > N02_LIMITS.tileTriangles || next.lod1 > N02_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${N02_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${N02_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > N02_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${N02_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > N02_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > N02_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
    perTileObjects.set(tile, objectCount);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, {
    ...sums, max: Math.max(sums.lod0, sums.lod1),
  }]));
  return { selected: assignSlots(selected), blocked, triangles, levels, perTileObjects };
}
