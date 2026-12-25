// Pravidla společného výběru N04 (Praha 10; oddíl p10-04), bez závislosti na datech světa.
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const N04_TILES = Object.freeze([
  Object.freeze([6, 6]), Object.freeze([8, 3]), Object.freeze([7, 5]), Object.freeze([8, 4]),
]);
export const N04_FIRST_SLOT = 38560;
export const LOD1_MARGIN = 64;
export const N04_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const key = tile => `${tile[0]}/${tile[1]}`;
const tileOrder = new Map(N04_TILES.map((tile, index) => [key(tile), index]));
const SHEETS = new Map([
  ['6/6', ['55-3', '56-3']],
  ['8/3', ['55-2']],
  ['7/5', ['55-2', '55-3']],
  ['8/4', ['55-2', '55-3']],
]);

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p10-04.`);
  return [...sheets];
}

/** Souvislé sloty v pořadí dlaždic oddílu; uvnitř dlaždice zachovají pořadí výběru. */
export function assignSlots(entries) {
  if (entries.length > N04_LIMITS.slots) throw new Error(`Oddíl p10-04 přesáhl blok ${N04_LIMITS.slots} slotů.`);
  for (const entry of entries) if (!tileOrder.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p10-04.`);
  }
  return entries.map((entry, index) => ({ entry, index }))
    .sort((a, b) => tileOrder.get(key(a.entry.tile)) - tileOrder.get(key(b.entry.tile)) || a.index - b.index)
    .map(({ entry }, index) => ({ ...entry, slot: N04_FIRST_SLOT + index }));
}

/** Ověří, že celý obdélník EPSG:5514 leží v sjednocení obálek připnutých listů. */
export function sheetBoundsCover(bounds, extents) {
  if (!Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isFinite) ||
      bounds[0] > bounds[2] || bounds[1] > bounds[3] || !Array.isArray(extents) || !extents.length ||
      extents.some(extent => !Array.isArray(extent) || extent.length !== 4 || !extent.every(Number.isFinite))) return false;

  // Krytí obdélníků se může změnit jen na hranici některé obálky. Ověříme
  // každý takový řez i střed všech pásů, přičemž ve směru N spojíme intervaly E.
  const cuts = [...new Set([bounds[1], bounds[3], ...extents.flatMap(extent => [extent[1], extent[3]])
    .filter(north => north > bounds[1] && north < bounds[3])])].sort((a, b) => a - b);
  const probes = new Set(cuts);
  for (let i = 0; i < cuts.length - 1; i++) probes.add((cuts[i] + cuts[i + 1]) / 2);

  return [...probes].every(north => {
    const intervals = extents.filter(extent => extent[1] <= north + 1e-6 && extent[3] >= north - 1e-6 &&
      extent[0] <= bounds[2] && extent[2] >= bounds[0])
      .map(extent => [Math.max(extent[0], bounds[0]), Math.min(extent[2], bounds[2])])
      .sort((a, b) => a[0] - b[0]);
    let covered = bounds[0];
    for (const [left, right] of intervals) {
      if (left > covered + 1e-6) return false;
      covered = Math.max(covered, right);
      if (covered >= bounds[2] - 1e-6) return true;
    }
    return covered >= bounds[2] - 1e-6;
  });
}

/** Hladový společný výběr podle přínosu/ceny; LOD0 a LOD1 mají oddělené meze. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), counts = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!tileOrder.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p10-04.`);
    if (selected.length >= N04_LIMITS.slots) {
      blocked.set(entry.key, `limit ${N04_LIMITS.slots} slotů oddílu`); continue;
    }
    if ((counts.get(tile) ?? 0) >= N04_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${N04_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }

    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > N04_LIMITS.tileTriangles || next.lod1 > N04_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${N04_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${N04_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }

    let size;
    try { size = measure(assignSlots([...selected, entry])); }
    catch (error) { blocked.set(entry.key, `BIN/oddíl po přidání: ${error.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, value]) => (value.fragments ?? 0) > N04_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${N04_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, value]) => value.binGzip > N04_LIMITS.binGzip);
    if (overBin) {
      blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue;
    }
    if (size.partGzip > N04_LIMITS.partGzip) {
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
