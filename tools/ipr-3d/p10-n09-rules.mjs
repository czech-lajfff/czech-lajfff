// Čistá pravidla společného výběru N09 (Praha 10, čtyři dlaždice p10-09).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const N09_TILES = Object.freeze([[11, 2], [10, 5], [11, 3], [9, 7]]);
export const N09_FIRST_SLOT = 43168;
export const LOD1_MARGIN = 64;
export const N09_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const SHEETS = new Map([
  ['11/2', ['54-2', '55-2']],
  ['10/5', ['55-3']],
  ['11/3', ['54-2', '55-2']],
  ['9/7', ['55-3']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

/** Kontroluje přesné pokrytí obdélníku sjednocením obálek listů EPSG:5514. */
export function rectangleCoveredByExtents(rect, extents) {
  if (!Array.isArray(rect) || rect.length !== 4 || !rect.every(Number.isFinite) ||
      rect[0] >= rect[2] || rect[1] >= rect[3] || !Array.isArray(extents) ||
      extents.some(e => !Array.isArray(e) || e.length !== 4 || !e.every(Number.isFinite) || e[0] >= e[2] || e[1] >= e[3])) {
    throw new Error('Neplatná obálka listu IPR.');
  }
  const [x0, y0, x1, y1] = rect, epsilon = 1e-7;
  const cuts = new Set([x0, x1]);
  for (const extent of extents) for (const x of [extent[0], extent[2]]) {
    if (x > x0 && x < x1) cuts.add(x);
  }
  const edges = [...cuts].sort((a, b) => a - b);
  const samples = [...edges, ...edges.slice(1).map((x, i) => (edges[i] + x) / 2)];
  for (const x of samples) {
    const spans = extents.filter(extent => x >= extent[0] - epsilon && x <= extent[2] + epsilon)
      .map(extent => [extent[1], extent[3]]).sort((a, b) => a[0] - b[0]);
    let coveredTo = y0;
    for (const [minY, maxY] of spans) {
      if (minY > coveredTo + epsilon) break;
      coveredTo = Math.max(coveredTo, maxY);
      if (coveredTo >= y1 - epsilon) break;
    }
    if (coveredTo < y1 - epsilon) return false;
  }
  return true;
}

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p10-09.`);
  return [...sheets];
}

/** Sloty jsou souvislé od 43168; pořadí dlaždic odpovídá přidělení v bbox-streams.json. */
export function assignSlots(entries) {
  const order = new Map(N09_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p10-09.`);
  }
  if (entries.length > N09_LIMITS.slots) throw new Error('Blok slotů 43168–43423 je plný.');
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: N09_FIRST_SLOT + i }));
}

/**
 * Hladový společný výběr podle přínosu/ceny. LOD0 a LOD1 mají samostatný
 * limit pro každou dlaždici; odhad LOD1 drží rezervu 64 trojúhelníků.
 */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), counts = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!N09_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p10-09.`);
    if (selected.length >= N09_LIMITS.slots) {
      blocked.set(entry.key, 'limit 256 slotů oddílu'); continue;
    }
    const count = counts.get(tile) ?? 0;
    if (count >= N09_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${N09_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > N09_LIMITS.tileTriangles || next.lod1 > N09_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${N09_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, ` +
        `strop ${N09_LIMITS.tileTriangles - LOD1_MARGIN})`); continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > N09_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${N09_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > N09_LIMITS.binGzip);
    if (overBin) {
      blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue;
    }
    if (size.partGzip > N09_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
    counts.set(tile, count + 1);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, {
    ...sums, objects: counts.get(tile) ?? 0, max: Math.max(sums.lod0, sums.lod1),
  }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
