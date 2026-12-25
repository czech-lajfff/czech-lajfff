// Pravidla inventury a výběru proudu T13: jedna dlaždice, oddíl p3-13.
// Všechny meze trojúhelníků se počítají zvlášť pro LOD0 a LOD1.

export const T13_TILES = Object.freeze([[8, -2]]);
export const T13_FIRST_SLOT = 7000 + (13 - 1) * 128;
export const T13_LIMITS = Object.freeze({
  slots: 128,
  objectsPerTile: 128,
  fragmentsPerTile: 8,
  tileTriangles: 2000,
  binGzip: 16 * 1024,
  partGzip: 48 * 1024,
});

export function tileWindow([tx, tz], margin = 100) {
  if (!Number.isInteger(tx) || !Number.isInteger(tz)) throw new Error('Neplatná dlaždice.');
  return [tx * 500 - margin, tz * 500 - margin, tx * 500 + 500 + margin, tz * 500 + 500 + margin];
}

export function sheetsFor(tile) {
  if (tile[0] !== 8 || tile[1] !== -2) throw new Error(`Dlaždice ${tile[0]}/${tile[1]} nepatří oddílu p3-13.`);
  return ['55-1'];
}

const keyOf = tile => `${tile[0]}/${tile[1]}`;

export function assignSlots(entries, tiles = T13_TILES, firstSlot = T13_FIRST_SLOT) {
  const order = new Map(tiles.map((tile, i) => [keyOf(tile), i]));
  for (const entry of entries) if (!order.has(keyOf(entry.tile))) {
    throw new Error(`Dlaždice ${keyOf(entry.tile)} nepatří oddílu p3-13.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(keyOf(a.entry.tile)) - order.get(keyOf(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: firstSlot + i }));
}

function rank(rows) {
  return [...rows].sort((a, b) => b.benefitPerCost - a.benefitPerCost || b.areaM2 - a.areaM2 || a.osmId - b.osmId);
}

/**
 * Hladový výběr podle přínosu/ceny. `lod0Delta` a `lod1Delta` jsou podepsané
 * změny; limit kontroluje max(součet LOD0, součet LOD1), nikdy jejich součet.
 */
export function selectAcrossTiles(eligible, measure, limits = T13_LIMITS, tiles = T13_TILES,
  firstSlot = T13_FIRST_SLOT) {
  const selected = [], blocked = new Map(), triangles = new Map();
  for (const entry of rank(eligible)) {
    const tileKey = keyOf(entry.tile);
    if (selected.length >= limits.slots) {
      blocked.set(entry.key, `limit ${limits.slots} slotů oddílu`);
      continue;
    }
    const before = triangles.get(tileKey) ?? { lod0: 0, lod1: 0 };
    const after = { lod0: before.lod0 + entry.lod0Delta, lod1: before.lod1 + entry.lod1Delta };
    const maxDelta = Math.max(after.lod0, after.lod1);
    if (maxDelta > limits.tileTriangles) {
      blocked.set(entry.key, `limit +${limits.tileTriangles} tris dlaždice ${tileKey} (max ΔLOD0 ${after.lod0}, ΔLOD1 ${after.lod1})`);
      continue;
    }
    const trial = assignSlots([...selected, entry], tiles, firstSlot);
    let size;
    try { size = measure(trial); } catch (e) {
      blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`);
      continue;
    }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overObjects = [...size.tiles].find(([, tile]) => tile.objects > limits.objectsPerTile);
    if (overObjects) {
      blocked.set(entry.key, `limit ${limits.objectsPerTile} objektů na dlaždici ${overObjects[0]}`);
      continue;
    }
    const overFragments = [...size.tiles].find(([, tile]) => tile.fragments > limits.fragmentsPerTile);
    if (overFragments) {
      blocked.set(entry.key, `limit ${limits.fragmentsPerTile} fragmentů na dlaždici ${overFragments[0]}`);
      continue;
    }
    const overBin = [...size.tiles].find(([, tile]) => tile.binGzip > limits.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > limits.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`);
      continue;
    }
    selected.push(entry);
    triangles.set(tileKey, after);
  }
  return { selected: assignSlots(selected, tiles, firstSlot), blocked, triangles };
}
