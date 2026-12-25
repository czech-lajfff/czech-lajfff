// Čistá pravidla inventury a výběru T04 pro dlaždici 4/2, oddíl p3-04.

export const T04_TILES = Object.freeze([[4, 2]]);
// Praha 3: 7000 + (04 − 1) · 128.
export const T04_FIRST_SLOT = 7000 + 3 * 128;
export const T04_LIMITS = Object.freeze({ slots: 128, fragments: 8, tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024 });
// Rezerva 20 tris na rozdíl mezi součtem izolovaných domů a celým blokem LOD1.
export const T04_TRIANGLE_GUARD = 1980;

const tileKey = tile => `${tile[0]}/${tile[1]}`;

function rankByBenefit(rows) {
  return [...rows].sort((a, b) => b.benefitPerCost - a.benefitPerCost || b.areaM2 - a.areaM2 || a.osmId - b.osmId);
}

/** Dlaždice 500 m se 100m lemem pro soutěž sousedních obrysů. */
export function tileWindow([tx, tz], margin = 100) {
  if (!Number.isInteger(tx) || !Number.isInteger(tz)) throw new Error('Neplatná dlaždice.');
  return [tx * 500 - margin, tz * 500 - margin, tx * 500 + 500 + margin, tz * 500 + 500 + margin];
}

const SHEETS = new Map([['4/2', ['56-2']]]);
export function sheetsFor(tile) {
  const sheets = SHEETS.get(tileKey(tile));
  if (!sheets) throw new Error(`Dlaždice ${tileKey(tile)} nepatří oddílu p3-04.`);
  return [...sheets];
}

/** Sloty jsou souvislé v pořadí dlaždic oddílu (T04 zatím obsahuje jedinou dlaždici). */
export function assignSlots(entries, tiles = T04_TILES, firstSlot = T04_FIRST_SLOT) {
  const order = new Map(tiles.map((tile, i) => [tileKey(tile), i]));
  for (const entry of entries) if (!order.has(tileKey(entry.tile))) {
    throw new Error(`Dlaždice ${tileKey(entry.tile)} nepatří oddílu p3-04.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(tileKey(a.entry.tile)) - order.get(tileKey(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: firstSlot + i }));
}

/**
 * Hladový výběr podle přínosu/ceny napříč oddílem.
 * Rozpočet trojúhelníků je na dlaždici max(ΔLOD0, ΔLOD1), nikoli jejich součet.
 */
export function selectAcrossTiles(eligible, measure, limits = T04_LIMITS, tiles = T04_TILES,
  firstSlot = T04_FIRST_SLOT) {
  const selected = [], blocked = new Map(), triangles = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const key = tileKey(entry.tile);
    if (selected.length >= limits.slots) {
      blocked.set(entry.key, `limit ${limits.slots} slotů oddílu`);
      continue;
    }
    const current = triangles.get(key) ?? { lod0: 0, lod1: 0 };
    const lod0 = current.lod0 + Math.max(0, entry.lod0Triangles ?? 0);
    const lod1 = current.lod1 + Math.max(0, entry.lod1Triangles ?? 0);
    const maxDelta = Math.max(lod0, lod1);
    const guard = limits.tileTriangleGuard ?? T04_TRIANGLE_GUARD;
    if (maxDelta > guard) {
      blocked.set(entry.key,
        `rezerva výběru pro limit max(ΔLOD0, ΔLOD1) +${limits.tileTriangles} tris dlaždice ${key} (odhad ${maxDelta}, interní mez ${guard})`);
      continue;
    }
    const trial = assignSlots([...selected, entry], tiles, firstSlot);
    let size;
    try { size = measure(trial); } catch (e) {
      blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`);
      continue;
    }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, tile]) => (tile.fragments ?? 0) > limits.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${limits.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, tile]) => tile.binGzip > limits.binGzip);
    if (overBin) {
      blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`);
      continue;
    }
    if (size.partGzip > limits.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`);
      continue;
    }
    selected.push(entry);
    triangles.set(key, { lod0, lod1, max: maxDelta });
  }
  return { selected: assignSlots(selected, tiles, firstSlot), blocked, triangles };
}
