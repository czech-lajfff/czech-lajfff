// Otevírací doba obchodů, kaváren, restaurací a hospod z OSM pro dveře (src/data/shopOpenings.ts). Provozovna bez čitelného údaje v datech není, platí pro ni odhad.
import { cleanHours } from './groceries.mjs';

/** druhy bodů v dlaždicích, které mají dveře do podniku s jídlem (POI_TO_INTERIOR v src/activities/Places.ts) */
export const FOOD_KINDS = new Set(['cafe', 'restaurant', 'fast_food', 'pub', 'bar']);

/** `readable` = zápis umí přečíst src/activities/groceryHours.ts; `skip` = ID, která už mají vlastní data. */
export function buildOpenings(elements, pois, skip, snapshot, readable) {
  const wanted = new Map(pois.filter(p => (p.k === 'shop' || p.k === 'mall' || FOOD_KINDS.has(p.k)) && !skip.has(p.id)).map(p => [p.id, FOOD_KINDS.has(p.k)])), rows = new Map(), unread = [];
  let tagged = 0;
  for (const e of elements) {
    if (!e.tags?.opening_hours || !wanted.has(e.id) || !(wanted.get(e.id) ? FOOD_KINDS.has(e.tags.amenity) : e.tags.shop) || (rows.has(e.id) && e.type !== 'node')) continue;
    tagged++;
    const hours = cleanHours(e.tags.opening_hours);
    if (hours && readable(hours)) rows.set(e.id, { hours, ban: !wanted.get(e.id) && (e.tags.shop === 'mall' || e.tags.shop === 'department_store') });
    else unread.push(e.tags.opening_hours);
  }
  const ids = [...rows.keys()].sort((a, b) => a - b), hours = [...new Set(ids.map(id => rows.get(id).hours))].sort(), at = new Map(hours.map((h, i) => [h, i]));
  return {
    data: { version: 1, snapshot, hours, ids: ids.map((id, i) => id - (ids[i - 1] ?? 0)), at: ids.map(id => at.get(rows.get(id).hours)), ban: ids.flatMap((id, i) => rows.get(id).ban ? [i] : []) },
    source: wanted.size, tagged, unread,
  };
}
