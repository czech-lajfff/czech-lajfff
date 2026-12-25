// Výběr dávek podle varianty B (docs/IPR-3D-PRAHA2.md, „Mez trojúhelníků dávky“): mez +2 000
// trojúhelníků na herní dlaždici platí pro LOD0 a LOD1 zvlášť, odhad = max(ΣΔLOD0, ΣΔLOD1).
// Čistá logika bez závislosti na Vite nebo datech světa.
export const LEVEL_LIMIT = 2_000;
// Součet LOD1 po budovách se od sloučeného bloku dlaždice liší až o +20 trojúhelníků (A/B 17. 12. 2026:
// 1/4 +16, 0/4 +10, 2/4 +20), LOD0 sedí přesně. Výběr proto nechává v LOD1 rezervu.
export const LOD1_MARGIN = 32;

/** Přírůstek jedné budovy po úrovních. Záznam bez rozdělení (starší výběry) počítá celý odhad jako LOD0. */
export function entryLevels(entry) {
  return Number.isFinite(entry.nearTriangles) && Number.isFinite(entry.farTriangles)
    ? { near: entry.nearTriangles, far: entry.farTriangles }
    : { near: entry.cameraTriangles, far: 0 };
}

export function addLevels(sum, entry, sign = 1) {
  const levels = entryLevels(entry);
  return { near: sum.near + sign * levels.near, far: sum.far + sign * levels.far };
}

export const levelSums = entries => entries.reduce((sum, entry) => addLevels(sum, entry), { near: 0, far: 0 });
export const levelEstimate = ({ near, far }) => Math.max(near, far);
/** Vejdou se součty do meze? LOD1 s rezervou na sloučení bloku. */
export const levelsFit = ({ near, far }, limit = LEVEL_LIMIT) => near <= limit && far <= limit - LOD1_MARGIN;

/**
 * Vydaná dávka v doplňovaném výběru: každou vydanou budovu najde mezi způsobilými kandidáty
 * (`match(entry, released)`) a ponechá jí slot. Pořadí i sloty zůstávají jako v dávce.
 */
export function keepReleased(released, eligible, match) {
  return released.map(building => {
    const entry = eligible.find(candidate => match(candidate, building));
    if (!entry) {
      throw new Error(`Vydaná budova OSM ${building.id} (IPR ${building.iprId}) už není způsobilá, dávku nelze doplnit.`);
    }
    return { ...entry, slot: building.slot, kept: true };
  });
}

/** Další sloty bloku oddílu za nejvyšším použitým; blok má 128 slotů od `firstSlot`. */
export function nextSlots(firstSlot, used, count, size = 128) {
  const start = Math.max(firstSlot - 1, ...used) + 1;
  if (start + count > firstSlot + size) throw new Error(`Blok slotů ${firstSlot}–${firstSlot + size - 1} je plný.`);
  return Array.from({ length: count }, (_, i) => start + i);
}

/**
 * Kolik vydaných střech odebrat, aby dlaždice vešla do meze v obou úrovních (LOD1 s rezervou): postupně od nejnižšího
 * přínosu (`rank` = pořadí ve výběru, vyšší = nižší přínos), jen budovy, které úroveň nad mezí snižují.
 */
export function trimToLimit(entries, limit = LEVEL_LIMIT) {
  let sums = levelSums(entries);
  const before = sums, removed = [];
  const order = [...entries].sort((a, b) => b.rank - a.rank);
  for (const entry of order) {
    if (levelsFit(sums, limit)) break;
    const levels = entryLevels(entry);
    const helps = (sums.near > limit && levels.near > 0) || (sums.far > limit - LOD1_MARGIN && levels.far > 0);
    if (!helps) continue;
    removed.push(entry);
    sums = addLevels(sums, entry, -1);
  }
  return { before, after: sums, removed, fits: levelsFit(sums, limit) };
}
