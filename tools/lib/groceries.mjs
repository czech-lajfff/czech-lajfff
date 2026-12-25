// Potraviny z OSM pro mapu: jen prodejny, do kterých se v simulaci dá vejít (POI `shop` v dlaždicích se stěnou v dosahu).

/** jen tyto druhy */
export const GROCERY_KINDS = ['convenience', 'supermarket'];
/** nejdelší vzdálenost bodu od stěny a odstup vchodu od ní (m), stejně jako dveře v src/activities/Places.ts */
const REACH = 18, STEP = 0.9, CELL = 50;

const inside = (x, z, p) => {
  let hit = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2)
    if (p[i + 1] > z !== p[j + 1] > z && x < ((p[j] - p[i]) * (z - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) hit = !hit;
  return hit;
};

/** Obrysy nádraží a zdravotnických zařízení: prodejna uvnitř má výjimku ze svátečního zákazu (§ 1 odst. 3 písm. d a e zákona č. 223/2016 Sb.). */
export function exemptAreas(elements, toLocal) {
  const ring = points => points.flatMap(p => toLocal(p.lat, p.lon)), areas = [];
  for (const { tags, geometry, members } of elements) {
    if (!tags || !(tags.building === 'train_station' || tags.building === 'hospital' || ['bus_station', 'hospital', 'clinic'].includes(tags.amenity) || tags.aeroway === 'terminal')) continue;
    if (geometry) areas.push(ring(geometry));
    else for (const m of members ?? []) if (m.role === 'outer' && m.geometry) areas.push(ring(m.geometry));
  }
  return areas.filter(p => p.length >= 6);
}

/** Domy v mřížce podle obálky; `canopy` = přístřešek bez stěn. */
function wallGrid(buildings, isCanopy) {
  const grid = new Map(), seen = new Set();
  for (const b of buildings) {
    if (seen.has(b.id)) continue;
    seen.add(b.id);
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < b.p.length; i += 2) { x0 = Math.min(x0, b.p[i]); x1 = Math.max(x1, b.p[i]); z0 = Math.min(z0, b.p[i + 1]); z1 = Math.max(z1, b.p[i + 1]); }
    const entry = { id: b.id, p: b.p, canopy: isCanopy(b) };
    for (let i = Math.floor((x0 - REACH) / CELL); i <= Math.floor((x1 + REACH) / CELL); i++)
      for (let j = Math.floor((z0 - REACH) / CELL); j <= Math.floor((z1 + REACH) / CELL); j++) {
        const k = i + ' ' + j;
        (grid.get(k) ?? grid.set(k, []).get(k)).push(entry);
      }
  }
  return grid;
}

/** Vchod před nejbližší stěnou, vždy na vnější straně domu; null = žádná stěna v dosahu. */
function entrance(x, z, grid) {
  const near = grid.get(Math.floor(x / CELL) + ' ' + Math.floor(z / CELL)) ?? [];
  for (const canopies of [false, true]) {
    let best = null, bd = REACH;
    for (const { id, p, canopy } of near) {
      if (canopy !== canopies) continue;
      for (let k = 0; k < p.length; k += 2) {
        const ax = p[k], az = p[k + 1], dx = p[(k + 2) % p.length] - ax, dz = p[(k + 3) % p.length] - az, l = Math.hypot(dx, dz);
        if (!l) continue;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (l * l)));
        const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz);
        if (d < bd - 1e-6 || (best && d < bd + 1e-6 && id < best.id)) { bd = Math.min(bd, d); best = { id, p, px, pz, nx: dz / l, nz: -dx / l }; }
      }
    }
    if (!best) continue;
    const { p, px, pz, nx, nz } = best, side = inside(px + nx * 0.1, pz + nz * 0.1, p) ? -1 : 1;
    return [px + nx * STEP * side, pz + nz * STEP * side];
  }
  return null;
}

/** Zápis opening_hours bez volného textu v uvozovkách (může v něm být jméno); nejasný zápis se vynechá. */
export function cleanHours(value) {
  const text = value?.replace(/\s+/g, ' ').trim();
  return text && text.length <= 120 && /^[A-Za-z0-9:;,+\-/ ]+$/.test(text) ? text : null;
}

/**
 * `elements` = prvky OSM, `pois` a `buildings` = obsah vydaných dlaždic. Názvy ani značky se nepřebírají.
 * Výstup: `shops` = [ID OSM, x, z, druh (0 večerka, 1 supermarket, 2 supermarket s výjimkou ze svátečního zákazu), pořadí v `hours` nebo -1] podle ID.
 */
export function buildGroceries(elements, pois, buildings, snapshot, isCanopy = () => false, exempt = []) {
  const tags = new Map();
  for (const e of elements) if (GROCERY_KINDS.includes(e.tags?.shop)) tags.set(e.id, e.tags);
  const grid = wallGrid(buildings, isCanopy), rows = new Map(), dropped = [];
  for (const poi of pois) {
    const t = poi.k === 'shop' && !rows.has(poi.id) && tags.get(poi.id);
    if (!t) continue;
    const at = entrance(poi.x, poi.z, grid);
    if (at) rows.set(poi.id, { at, kind: t.shop !== 'supermarket' ? 0 : exempt.some(p => inside(poi.x, poi.z, p)) ? 2 : 1, hours: cleanHours(t.opening_hours) });
    else dropped.push(poi.id);
  }
  const hours = [...new Set([...rows.values()].map(r => r.hours).filter(Boolean))].sort();
  const shops = [...rows].sort((a, b) => a[0] - b[0])
    .map(([id, r]) => [id, Math.round(r.at[0]), Math.round(r.at[1]), r.kind, r.hours ? hours.indexOf(r.hours) : -1]);
  return { data: { version: 2, snapshot, hours, shops }, source: tags.size, dropped };
}
