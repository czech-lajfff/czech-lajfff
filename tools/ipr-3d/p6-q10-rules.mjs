// Čistá pravidla společného výběru Q10 (Praha 6; čtyři dlaždice, oddíl p6-10).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const Q10_TILES = Object.freeze([[-7, -6], [-9, -1], [-9, 0], [-9, -2]]);
export const Q10_FIRST_SLOT = 32304;
export const LOD1_MARGIN = 64;
export const Q10_LIMITS = Object.freeze({ slotBlock: 256, slotsPerTile: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

/** Celý obdélník půdorysu rozšířený o lem musí ležet ve sjednocení obálek zadaných listů. */
export function isBoxCoveredByExtents(box, extents) {
  if (!Array.isArray(box) || box.length !== 4 || !box.every(Number.isFinite) ||
      box[0] >= box[2] || box[1] >= box[3] || !Array.isArray(extents)) {
    throw new Error('Neplatná obálka půdorysu nebo listů IPR.');
  }
  const xs = new Set([box[0], box[2]]), ys = new Set([box[1], box[3]]);
  for (const extent of extents) {
    if (!Array.isArray(extent) || extent.length !== 4 || !extent.every(Number.isFinite) ||
        extent[0] > extent[2] || extent[1] > extent[3]) throw new Error('Neplatná obálka listu IPR.');
    if (extent[0] > box[0] && extent[0] < box[2]) xs.add(extent[0]);
    if (extent[2] > box[0] && extent[2] < box[2]) xs.add(extent[2]);
    if (extent[1] > box[1] && extent[1] < box[3]) ys.add(extent[1]);
    if (extent[3] > box[1] && extent[3] < box[3]) ys.add(extent[3]);
  }
  const partitions = values => {
    const edges = [...values].sort((a, b) => a - b), samples = new Set(edges);
    for (let i = 0; i + 1 < edges.length; i++) samples.add((edges[i] + edges[i + 1]) / 2);
    return [...samples];
  };
  const probesX = partitions(xs), probesY = partitions(ys);
  return probesX.every(x => probesY.every(y => extents.some(extent =>
    x >= extent[0] && x <= extent[2] && y >= extent[1] && y <= extent[3])));
}

const SHEETS = new Map([
  ['-7/-6', ['28-9', '58-0']],
  ['-9/-1', ['58-0', '58-1']],
  ['-9/0', ['58-1']],
  ['-9/-2', ['58-0', '58-1']],
]);
const tileKey = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(tileKey(tile));
  if (!sheets) throw new Error(`Dlaždice ${tileKey(tile)} nepatří oddílu p6-10.`);
  return [...sheets];
}

/** Sloty jsou souvislé od 32304; pořadí skupin odpovídá přidělení proudu Q10. */
export function assignSlots(entries) {
  const order = new Map(Q10_TILES.map((tile, i) => [tileKey(tile), i]));
  const counts = new Map();
  for (const entry of entries) {
    const key = tileKey(entry.tile);
    if (!order.has(key)) throw new Error(`Dlaždice ${key} nepatří oddílu p6-10.`);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  if (entries.length > Q10_LIMITS.slotBlock) throw new Error('Blok slotů p6-10 32304–32559 je plný.');
  const over = [...counts].find(([, count]) => count > Q10_LIMITS.slotsPerTile);
  if (over) throw new Error(`Dlaždice ${over[0]} překročila limit ${Q10_LIMITS.slotsPerTile} objektů.`);
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(tileKey(a.entry.tile)) - order.get(tileKey(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: Q10_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny přes celý oddíl; rozpočty platí zvlášť pro každou dlaždici. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), counts = new Map();
  const zero = { lod0: 0, lod1: 0 };
  for (const entry of rankByBenefit(eligible)) {
    const tile = tileKey(entry.tile);
    if (!SHEETS.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p6-10.`);
    if (selected.length >= Q10_LIMITS.slotBlock) {
      blocked.set(entry.key, 'blok slotů oddílu 32304–32559 je plný');
      continue;
    }
    const count = counts.get(tile) ?? 0;
    if (count >= Q10_LIMITS.slotsPerTile) {
      blocked.set(entry.key, `limit ${Q10_LIMITS.slotsPerTile} objektů dlaždice ${tile}`);
      continue;
    }
    const current = levels.get(tile) ?? zero;
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > Q10_LIMITS.tileTriangles || next.lod1 > Q10_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${Q10_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${Q10_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > Q10_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${Q10_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > Q10_LIMITS.binGzip);
    if (overBin) {
      blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`);
      continue;
    }
    if (size.partGzip > Q10_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`);
      continue;
    }
    selected.push(entry);
    counts.set(tile, count + 1);
    levels.set(tile, next);
  }
  const triangles = new Map([...levels].map(([tile, sum]) => [tile,
    { ...sum, max: Math.max(sum.lod0, sum.lod1) }]));
  return { selected: assignSlots(selected), blocked, triangles, levels };
}
