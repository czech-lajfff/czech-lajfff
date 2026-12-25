// Čistá pravidla společného výběru N05 (Praha 10, čtyři dlaždice).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const N05_TILES = Object.freeze([[9, 1], [9, 2], [7, 6], [8, 5]]);
export const N05_FIRST_SLOT = 39072;
export const LOD1_MARGIN = 64;
export const N05_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const tileKey = tile => `${tile[0]}/${tile[1]}`;
const TILE_ORDER = new Map(N05_TILES.map((tile, index) => [tileKey(tile), index]));

export function sheetsFor(tile) {
  const sheets = new Map([
    ['9/1', ['55-1', '55-2']], ['9/2', ['55-2']],
    ['7/6', ['55-3']], ['8/5', ['55-2', '55-3']],
  ]);
  const result = sheets.get(tileKey(tile));
  if (!result) throw new Error(`Dlaždice ${tileKey(tile)} nepatří oddílu p10-05.`);
  return [...result];
}

/** Přiřadí souvislé sloty od začátku oddílu, nejprve podle pořadí jeho dlaždic. */
export function assignSlots(entries) {
  for (const entry of entries) if (!TILE_ORDER.has(tileKey(entry.tile))) {
    throw new Error(`Dlaždice ${tileKey(entry.tile)} nepatří oddílu p10-05.`);
  }
  return entries.map((entry, index) => ({ entry, index }))
    .sort((a, b) => TILE_ORDER.get(tileKey(a.entry.tile)) - TILE_ORDER.get(tileKey(b.entry.tile)) || a.index - b.index)
    .map(({ entry }, index) => ({ ...entry, slot: N05_FIRST_SLOT + index }));
}

/** Zda celý obdélník (např. půdorys s lemem 100 m) pokrývá sjednocení obálek listů. */
export function coveredBySheetEnvelopes(bounds, extents) {
  if (!Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isFinite) ||
      bounds[0] > bounds[2] || bounds[1] > bounds[3]) throw new Error('Neplatný půdorys budovy IPR.');
  if (!Array.isArray(extents) || !extents.length) return false;
  const xs = [...new Set([bounds[0], bounds[2], ...extents.flatMap(e => [e[0], e[2]])
    .filter(x => x > bounds[0] && x < bounds[2])])].sort((a, b) => a - b);
  const ys = [...new Set([bounds[1], bounds[3], ...extents.flatMap(e => [e[1], e[3]])
    .filter(y => y > bounds[1] && y < bounds[3])])].sort((a, b) => a - b);
  for (let ix = 0; ix < xs.length - 1; ix++) for (let iy = 0; iy < ys.length - 1; iy++) {
    const x = (xs[ix] + xs[ix + 1]) / 2, y = (ys[iy] + ys[iy + 1]) / 2;
    if (!extents.some(e => e[0] <= x && x <= e[2] && e[1] <= y && y <= e[3])) return false;
  }
  return true;
}

/** Hladový výběr podle přínosu/ceny; limity LOD0/LOD1 platí zvlášť pro každou dlaždici. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), counts = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const key = tileKey(entry.tile);
    if (!TILE_ORDER.has(key)) throw new Error(`Dlaždice ${key} nepatří oddílu p10-05.`);
    if (selected.length >= N05_LIMITS.slots) {
      blocked.set(entry.key, `limit ${N05_LIMITS.slots} slotů oddílu`); continue;
    }
    if ((counts.get(key) ?? 0) >= N05_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${N05_LIMITS.objectsPerTile} objektů dlaždice ${key}`); continue;
    }
    const old = levels.get(key) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: old.lod0 + entry.lod0Triangles, lod1: old.lod1 + entry.lod1Triangles };
    if (next.lod0 > N05_LIMITS.tileTriangles || next.lod1 > N05_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${N05_LIMITS.tileTriangles} tris dlaždice ${key} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${N05_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, tile]) => (tile.fragments ?? 0) > N05_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${N05_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, tile]) => tile.binGzip > N05_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > N05_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(key, next);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const triangles = new Map([...levels].map(([key, value]) => [key, { ...value, max: Math.max(value.lod0, value.lod1) }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
