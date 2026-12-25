// Čistá pravidla společného výběru M07 (dlaždice 2/9, 6/7, 3/9, 5/8; oddíl p4-07).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const M07_TILES = Object.freeze([[2, 9], [6, 7], [3, 9], [5, 8]]);
export const M07_FIRST_SLOT = 39328;
export const LOD1_MARGIN = 64;
export const M07_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const SHEETS = new Map([
  ['2/9', ['56-3', '56-4', '57-3', '57-4']],
  ['6/7', ['55-3', '56-3']],
  ['3/9', ['56-3', '56-4']],
  ['5/8', ['56-3', '56-4']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p4-07.`);
  return [...sheets];
}

/** Obálka půdorysu s lemem převedená do souřadnic obálek SHP. */
export function bufferedFootprintBounds(points, projectBounds, margin = 100) {
  if (!points || points.length < 4 || points.length % 2 || typeof projectBounds !== 'function' ||
      !Number.isFinite(margin) || margin < 0) throw new Error('Neplatný půdorys nebo lem listů IPR.');
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    const x = points[i], z = points[i + 1];
    if (!Number.isFinite(x) || !Number.isFinite(z)) throw new Error('Neplatný bod půdorysu OSM.');
    minX = Math.min(minX, x); minZ = Math.min(minZ, z);
    maxX = Math.max(maxX, x); maxZ = Math.max(maxZ, z);
  }
  return projectBounds([minX - margin, minZ - margin, maxX + margin, maxZ + margin]);
}

/** Konzervativně ověří, že celý obdélník půdorysu s lemem pokrývá sjednocení obálek SHP. */
export function footprintInSheetUnion(points, extents, projectBounds, margin = 100) {
  const box = bufferedFootprintBounds(points, projectBounds, margin);
  if (!Array.isArray(box) || box.length !== 4 || !box.every(Number.isFinite) ||
      !Array.isArray(extents) || !extents.length || extents.some(e => !Array.isArray(e) || e.length !== 4 ||
        !e.every(Number.isFinite) || e[0] >= e[2] || e[1] >= e[3])) {
    throw new Error('Neplatná obálka listu IPR.');
  }
  const xs = [...new Set([box[0], box[2], ...extents.flatMap(e => [Math.max(box[0], e[0]), Math.min(box[2], e[2])])]
    .filter(x => x >= box[0] && x <= box[2]))].sort((a, b) => a - b);
  for (let i = 0; i < xs.length - 1; i++) {
    const x = (xs[i] + xs[i + 1]) / 2;
    const ranges = extents.filter(e => e[0] <= x && e[2] >= x)
      .map(e => [Math.max(box[1], e[1]), Math.min(box[3], e[3])])
      .filter(([a, b]) => a <= b).sort((a, b) => a[0] - b[0]);
    let covered = box[1];
    for (const [a, b] of ranges) {
      if (a > covered + 1e-6) break;
      covered = Math.max(covered, b);
    }
    if (covered < box[3] - 1e-6) return false;
  }
  return xs.length >= 2;
}

/** Sloty řadí dlaždice podle přidělení oddílu a uvnitř nich zachovávají pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(M07_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p4-07.`);
  }
  if (entries.length > M07_LIMITS.slots) throw new Error(`Oddíl p4-07 překračuje blok ${M07_LIMITS.slots} slotů.`);
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: M07_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny napříč oddílem; stavy LOD mají samostatný rozpočet. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!M07_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p4-07.`);
    if (selected.length >= M07_LIMITS.slots) {
      blocked.set(entry.key, `limit ${M07_LIMITS.slots} slotů oddílu`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0, objects: 0 };
    if (current.objects >= M07_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${M07_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles,
      objects: current.objects + 1 };
    if (next.lod0 > M07_LIMITS.tileTriangles ||
        next.lod1 > M07_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${M07_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${M07_LIMITS.tileTriangles - LOD1_MARGIN})`); continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > M07_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${M07_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > M07_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > M07_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, {
    lod0: sums.lod0, lod1: sums.lod1, objects: sums.objects, max: Math.max(sums.lod0, sums.lod1),
  }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
