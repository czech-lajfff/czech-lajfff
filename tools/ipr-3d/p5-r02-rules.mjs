// Čistá pravidla společného výběru R02 (Praha 5, oddíl p5-02).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';
import { krovakBounds } from './projection.mjs';

export { tileWindow };

export const R02_TILES = Object.freeze([[-5, 2], [-3, 4], [-5, 3], [-4, 4]]);
export const R02_FIRST_SLOT = 24256;
export const LOD1_MARGIN = 64;
export const R02_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const SHEETS = new Map([
  ['-5/2', ['57-1', '57-2', '58-1', '58-2']],
  ['-3/4', ['57-2']],
  ['-5/3', ['57-2', '58-2']],
  ['-4/4', ['57-2', '58-2']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

/** Ověří, že sjednocení obálek listů pokrývá celý obdélník (nejen jeho rohy). */
export function coveredBySheetUnion(box, extents) {
  if (!Array.isArray(box) || box.length !== 4 || !box.every(Number.isFinite) ||
      box[0] >= box[2] || box[1] >= box[3] || !Array.isArray(extents) || !extents.length ||
      extents.some(e => !Array.isArray(e) || e.length !== 4 || !e.every(Number.isFinite))) return false;
  const xValues = [box[0], box[2], ...extents.flatMap(e => [e[0], e[2]])];
  const yValues = [box[1], box[3], ...extents.flatMap(e => [e[1], e[3]])];
  const xs = [...new Set(xValues.filter(x => x >= box[0] && x <= box[2]))].sort((a, b) => a - b);
  const ys = [...new Set(yValues.filter(y => y >= box[1] && y <= box[3]))].sort((a, b) => a - b);
  const covered = (x, y) => extents.some(e => x >= e[0] && x <= e[2] && y >= e[1] && y <= e[3]);
  for (const x of xs) for (const y of ys) if (!covered(x, y)) return false;
  for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < ys.length; j++) {
    if (!covered((xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2)) return false;
  }
  return true;
}

/** Pokrytí konzervativní obálky půdorysu OSM rozšířené o 100 m všemi listy dávky. */
export function footprintInSheets(points, extents) {
  if (!points || points.length < 6 || points.length % 2 || !Array.from(points).every(Number.isFinite)) return false;
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    minX = Math.min(minX, points[i]); maxX = Math.max(maxX, points[i]);
    minZ = Math.min(minZ, points[i + 1]); maxZ = Math.max(maxZ, points[i + 1]);
  }
  return coveredBySheetUnion(krovakBounds([minX - 100, minZ - 100, maxX + 100, maxZ + 100]), extents);
}

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p5-02.`);
  return [...sheets];
}

/** Sloty řadí dlaždice podle přidělení oddílu a objekty podle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(R02_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p5-02.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: R02_FIRST_SLOT + i }));
}

/** Výběr podle přínosu/ceny; všechny rozpočty dlaždic se hlídají samostatně. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), counts = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!R02_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p5-02.`);
    if (selected.length >= R02_LIMITS.slots) {
      blocked.set(entry.key, `limit ${R02_LIMITS.slots} slotů oddílu`); continue;
    }
    if ((counts.get(tile) ?? 0) >= R02_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${R02_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > R02_LIMITS.tileTriangles || next.lod1 > R02_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${R02_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${R02_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > R02_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${R02_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > R02_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > R02_LIMITS.partGzip) {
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
