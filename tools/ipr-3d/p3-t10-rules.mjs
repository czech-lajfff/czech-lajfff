// Čistá pravidla inventury a výběru T10 pro dlaždici 7/−1, oddíl p3-10.

export const T10_TILES = Object.freeze([[7, -1]]);
// Praha 3: 7000 + (10 − 1) · 128.
export const T10_FIRST_SLOT = 7000 + 9 * 128;
export const T10_LIMITS = Object.freeze({
  slots: 128,
  fragments: 8,
  tileTriangles: 2000,
  // Rezerva na rozdíl mezi izolovaným odhadem a celým blokem LOD1 ve fallbacku.
  triangleGuard: 1900,
  binGzip: 16 * 1024,
  partGzip: 48 * 1024,
});

const tileKey = tile => `${tile[0]}/${tile[1]}`;

function rankByBenefit(rows) {
  return [...rows].sort((a, b) => b.benefitPerCost - a.benefitPerCost || b.areaM2 - a.areaM2 || a.osmId - b.osmId);
}

/** Dlaždice 500 m se 100m lemem pro soutěž sousedních obrysů. */
export function tileWindow([tx, tz], margin = 100) {
  if (!Number.isInteger(tx) || !Number.isInteger(tz)) throw new Error('Neplatná dlaždice.');
  return [tx * 500 - margin, tz * 500 - margin, tx * 500 + 500 + margin, tz * 500 + 500 + margin];
}

const SHEETS = new Map([['7/-1', ['55-1']]]);
export function sheetsFor(tile) {
  const sheets = SHEETS.get(tileKey(tile));
  if (!sheets) throw new Error(`Dlaždice ${tileKey(tile)} nepatří oddílu p3-10.`);
  return [...sheets];
}

/** Sloty jsou souvislé v pořadí dlaždic oddílu. */
export function assignSlots(entries, tiles = T10_TILES, firstSlot = T10_FIRST_SLOT) {
  const order = new Map(tiles.map((tile, i) => [tileKey(tile), i]));
  for (const entry of entries) if (!order.has(tileKey(entry.tile))) {
    throw new Error(`Dlaždice ${tileKey(entry.tile)} nepatří oddílu p3-10.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(tileKey(a.entry.tile)) - order.get(tileKey(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: firstSlot + i }));
}

/**
 * Hladový výběr podle přínosu/ceny napříč oddílem.
 * Trojúhelníky se sčítají pro každý stav zvlášť; rozpočet je max(ΔLOD0, ΔLOD1).
 */
export function selectAcrossTiles(eligible, measure, limits = T10_LIMITS, tiles = T10_TILES,
  firstSlot = T10_FIRST_SLOT) {
  const selected = [], blocked = new Map(), triangles = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const key = tileKey(entry.tile);
    if (selected.length >= limits.slots) {
      blocked.set(entry.key, `limit ${limits.slots} slotů oddílu`);
      continue;
    }
    const current = triangles.get(key) ?? { lod0: 0, lod1: 0, fragments: 0 };
    const lod0 = current.lod0 + Math.max(0, entry.lod0Triangles ?? 0);
    const lod1 = current.lod1 + Math.max(0, entry.lod1Triangles ?? 0);
    const fragmentCount = current.fragments + Math.max(0, entry.fragments ?? 0);
    const maxDelta = Math.max(lod0, lod1);
    const triangleLimit = limits.triangleGuard ?? limits.tileTriangles;
    if (maxDelta > triangleLimit) {
      blocked.set(entry.key,
        `limit max(ΔLOD0, ΔLOD1) +${limits.tileTriangles} tris dlaždice ${key} ` +
        `(odhad ${maxDelta}, interní mez ${triangleLimit})`);
      continue;
    }
    if (fragmentCount > limits.fragments) {
      blocked.set(entry.key, `limit ${limits.fragments} úlomků dlaždice ${key} (odhad ${fragmentCount})`);
      continue;
    }
    const trial = assignSlots([...selected, entry], tiles, firstSlot);
    let size;
    try { size = measure(trial); } catch (e) {
      blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`);
      continue;
    }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overBin = [...size.tiles].find(([, tile]) => tile.binGzip > limits.binGzip);
    if (overBin) {
      blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B gzip)`);
      continue;
    }
    const overFragments = [...size.tiles].find(([, tile]) => (tile.fragments ?? 0) > limits.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${limits.fragments} úlomků ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    if (size.partGzip > limits.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B gzip)`);
      continue;
    }
    selected.push(entry);
    triangles.set(key, { lod0, lod1, fragments: fragmentCount, max: maxDelta });
  }
  return { selected: assignSlots(selected, tiles, firstSlot), blocked, triangles };
}
