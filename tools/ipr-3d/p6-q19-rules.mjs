// Čistá pravidla společného výběru Q19 (Praha 6, oddíl p6-19).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const P6Q19_TILES = Object.freeze([[-11, -5], [-12, -1], [-12, 0], [-12, -2]]);
export const P6Q19_FIRST_SLOT = 34608;
export const LOD1_MARGIN = 64;
export const P6Q19_LIMITS = Object.freeze({ slots: 256, tileObjects: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const key = tile => `${tile[0]}/${tile[1]}`;

const SHEETS = new Map([
  ['-11/-5', ['28-9', '29-9', '58-0', '59-0']],
  ['-12/-1', ['59-0', '59-1']],
  ['-12/0', ['59-1']],
  ['-12/-2', ['59-0']],
]);

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p6-19.`);
  return [...sheets];
}

/** Je obdélník v EPSG:5514 celý uvnitř sjednocení obálek vybraných listů? */
export function extentUnionContains(bounds, extents) {
  if (!Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isFinite) ||
      bounds[0] > bounds[2] || bounds[1] > bounds[3] || !Array.isArray(extents) || !extents.length ||
      extents.some(e => !Array.isArray(e) || e.length !== 4 || !e.every(Number.isFinite) || e[0] > e[2] || e[1] > e[3])) {
    return false;
  }
  const xs = [...new Set([bounds[0], bounds[2], ...extents.flatMap(e => [e[0], e[2]])
    .filter(x => x > bounds[0] && x < bounds[2])])].sort((a, b) => a - b);
  const zs = [...new Set([bounds[1], bounds[3], ...extents.flatMap(e => [e[1], e[3]])
    .filter(z => z > bounds[1] && z < bounds[3])])].sort((a, b) => a - b);
  const covered = (x, z) => extents.some(e => x >= e[0] - 1e-6 && x <= e[2] + 1e-6 &&
    z >= e[1] - 1e-6 && z <= e[3] + 1e-6);
  // Hranice obdélníků rozdělují rovinu na oblasti, v nichž pokrytí konstantní.
  for (let xi = 0; xi < xs.length; xi++) for (let zi = 0; zi < zs.length; zi++) {
    if (!covered(xs[xi], zs[zi])) return false;
    if (xi + 1 < xs.length && zi + 1 < zs.length &&
        !covered((xs[xi] + xs[xi + 1]) / 2, (zs[zi] + zs[zi + 1]) / 2)) return false;
  }
  return true;
}

/** Sloty jsou souvislé od 34608, v pořadí přidělení dlaždic a výběru uvnitř ní. */
export function assignSlots(entries) {
  const order = new Map(P6Q19_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p6-19.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: P6Q19_FIRST_SLOT + i }));
}

/** Hladový společný výběr podle přínosu/ceny; LOD0 a LOD1 se limitují samostatně. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!P6Q19_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p6-19.`);
    if (selected.length >= P6Q19_LIMITS.slots) {
      blocked.set(entry.key, `limit ${P6Q19_LIMITS.slots} slotů oddílu`); continue;
    }
    if (selected.filter(row => key(row.tile) === tile).length >= P6Q19_LIMITS.tileObjects) {
      blocked.set(entry.key, `limit ${P6Q19_LIMITS.tileObjects} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > P6Q19_LIMITS.tileTriangles ||
        next.lod1 > P6Q19_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${P6Q19_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${P6Q19_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (error) { blocked.set(entry.key, `BIN/oddíl po přidání: ${error.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > P6Q19_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${P6Q19_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > P6Q19_LIMITS.binGzip);
    if (overBin) {
      blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue;
    }
    if (size.partGzip > P6Q19_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, {
    ...sums, max: Math.max(sums.lod0, sums.lod1),
  }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
