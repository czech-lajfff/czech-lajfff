// Výběr pro p10-07: čtyři dlaždice, varianta B, 100m lem a pevný blok 40864–41119.

export const N07_TILES = Object.freeze([[8, 6], [10, 2], [9, 5], [10, 3]]);
export const N07_FIRST_SLOT = 40864;
export const N07_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragmentsPerTile: 8,
  tileTriangles: 2_000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
export const LOD1_MARGIN = 64;

const key = tile => `${tile[0]}/${tile[1]}`;
const tileOrder = new Map(N07_TILES.map((tile, index) => [key(tile), index]));
const labels = new Map(N07_TILES.map(tile => [key(tile), `${tile[0]}/${tile[1]}`]));

export function tileWindow([tx, tz], margin = 100) {
  if (!Number.isInteger(tx) || !Number.isInteger(tz) || !Number.isFinite(margin) || margin < 0) {
    throw new Error('Neplatná dlaždice nebo lem.');
  }
  return [tx * 500 - margin, tz * 500 - margin, tx * 500 + 500 + margin, tz * 500 + 500 + margin];
}

export function sheetsFor(tile) {
  const found = N07_TILE_SHEETS[key(tile)];
  if (!found) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p10-07.`);
  return [...found];
}

const N07_TILE_SHEETS = Object.freeze({
  '8/6': Object.freeze(['55-3']),
  '10/2': Object.freeze(['54-2', '55-2']),
  '9/5': Object.freeze(['55-2', '55-3']),
  '10/3': Object.freeze(['54-2', '55-2']),
});

export function assignSlots(entries) {
  for (const entry of entries) if (!tileOrder.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p10-07.`);
  }
  if (entries.length > N07_LIMITS.slots) throw new Error('Blok slotů 40864–41119 je plný.');
  return entries.map((entry, index) => ({ entry, index }))
    .sort((a, b) => tileOrder.get(key(a.entry.tile)) - tileOrder.get(key(b.entry.tile)) || a.index - b.index)
    .map(({ entry }, index) => ({ ...entry, slot: N07_FIRST_SLOT + index }));
}

function levels(entry) {
  return { lod0: entry.lod0Triangles, lod1: entry.lod1Triangles };
}

function rankByBenefit(rows) {
  return [...rows].sort((a, b) => b.benefitPerCost - a.benefitPerCost ||
    b.areaM2 - a.areaM2 || a.osmId - b.osmId);
}

/** Globální pořadí přínos/cena, limity trojúhelníků a počtu objektů samostatně po dlaždicích. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), sums = new Map(), objectCounts = new Map();
  const current = tile => sums.get(key(tile)) ?? { lod0: 0, lod1: 0 };
  for (const entry of rankByBenefit(eligible)) {
    const tileKey = key(entry.tile), label = labels.get(tileKey);
    if (!tileOrder.has(tileKey)) throw new Error(`Dlaždice ${tileKey} nepatří oddílu p10-07.`);
    if (selected.length >= N07_LIMITS.slots) {
      blocked.set(entry.key, 'blok slotů 40864–41119 je plný'); continue;
    }
    if ((objectCounts.get(tileKey) ?? 0) >= N07_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${N07_LIMITS.objectsPerTile} objektů dlaždice ${label}`); continue;
    }
    const before = current(entry.tile), add = levels(entry);
    const next = { lod0: before.lod0 + add.lod0, lod1: before.lod1 + add.lod1 };
    if (next.lod0 > N07_LIMITS.tileTriangles || next.lod1 > N07_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${N07_LIMITS.tileTriangles} tris dlaždice ${label} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${N07_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    let size;
    try { size = measure(assignSlots([...selected, entry])); }
    catch (error) { blocked.set(entry.key, `BIN/oddíl po přidání: ${error.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, tile]) => (tile.fragments ?? 0) > N07_LIMITS.fragmentsPerTile);
    if (overFragments) {
      blocked.set(entry.key, `limit ${N07_LIMITS.fragmentsPerTile} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, tile]) => tile.binGzip > N07_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > N07_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    sums.set(tileKey, next);
    objectCounts.set(tileKey, (objectCounts.get(tileKey) ?? 0) + 1);
  }
  const triangles = new Map([...sums].map(([tile, row]) => [tile, { ...row, max: Math.max(row.lod0, row.lod1) }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
