// Kóty střech pro budovy ve world/ (#1419): `building-heights.json` (kóty, IPR Praha, CC BY 4.0) a vedle něj
// `building-heights-links.json` (ID cest a relací OSM, ODbL 1.0). Jeden záznam = stejné pořadí v obou souborech.
// Sdílí nástroj (tools/build-heights.mjs) i hra (src/world/roofHeights.ts).

export const HEIGHTS_FORMAT = 2;

/** ID vzestupně → první číslo a rozdíly proti předchozímu */
export const packIds = (ids) => ids.map((id, i) => (i ? id - ids[i - 1] : id));

/** Spojí oba soubory do mapy ID → [kóta střechy v m n. m., výška střechy nad okapem v m nebo null]. Vyhodí chybu, když k sobě nepatří nebo je některý poškozený. */
export function joinRoofHeights(heights, links) {
  const asl = heights?.asl, rise = heights?.rise, ids = links?.ids;
  if (heights?.format !== HEIGHTS_FORMAT || links?.format !== HEIGHTS_FORMAT || !Array.isArray(asl) || !Array.isArray(rise) || !Array.isArray(ids))
    throw new Error('Výšky budov: neznámý formát.');
  if (!heights.version || heights.version !== links.version || asl.length !== ids.length || rise.length !== ids.length
      || heights.count !== asl.length || links.count !== ids.length)
    throw new Error('Výšky budov: soubory k sobě nepatří.');
  const slots = heights.ridgeSlots ?? [];
  if (!Array.isArray(slots) || slots.some((slot, i) => !Number.isInteger(slot) || slot < 0 ||
      slot >= ids.length || i > 0 && slot <= slots[i - 1]))
    throw new Error('Výšky budov: neplatný výběr hřebenů.');
  const rows = links.facadeRows ?? [];
  if (!Array.isArray(rows) || rows.some((entry, i) => !Array.isArray(entry) || entry.length !== 2 ||
      !Number.isInteger(entry[0]) || entry[0] < 0 || entry[0] >= ids.length || i > 0 && entry[0] <= rows[i - 1][0] ||
      !Number.isInteger(entry[1]) || entry[1] < 2 || entry[1] > 24))
    throw new Error('Výšky budov: neplatné řady průčelí.');
  const out = new Map();
  let id = 0, ridge = 0, row = 0;
  for (let i = 0; i < ids.length; i++) {
    if (!Number.isInteger(ids[i]) || ids[i] <= 0 || !Number.isFinite(asl[i]) || !(rise[i] === null || rise[i] >= 0)) throw new Error('Výšky budov: neplatný záznam.');
    id += ids[i];
    const keepRidge = slots[ridge] === i ? true : undefined;
    if (keepRidge) ridge++;
    const facadeRows = rows[row]?.[0] === i ? rows[row++][1] : undefined;
    out.set(id, facadeRows !== undefined ? [asl[i], rise[i], undefined, keepRidge, facadeRows]
      : keepRidge ? [asl[i], rise[i], undefined, keepRidge] : [asl[i], rise[i]]);
  }
  return out;
}
