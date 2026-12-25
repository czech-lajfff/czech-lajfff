// Přístřešky zastávek zakreslené v OSM i jako budova; tools/build-world.mjs je do dlaždic nezapíše.
import { SHELTER_DEPTH, shelterUnits } from './furniture.mjs';

/** přístřešky, které mají schválený přesný model IPR (vazba v public/data/ipr-3d/osm-links*.json): zůstávají budovou */
export const IPR_SHELTERS = new Set([1447884404]);

/**
 * Přístřešek zastávky, který má v OSM zároveň `building` (`outlines` = id obrysů přístřešků z osm-street.json): stavěl se
 * jako plný dům a jeho obrys pak na místo nepustil model. Střechy (`building=roof`) zůstávají budovou.
 */
export const isShelterHouse = (id, building, outlines) => outlines.has(id) && building !== 'roof' && !IPR_SHELTERS.has(id);

/**
 * Přístřešky místo takového domu: středy podle obrysu, zadní stěna podél delší strany a otevřená strana k nejbližší vozovce
 * nebo koleji (`rails` je SegIndex os kolejí). Jen přístřešek zasahující do vozovky ustoupí k obrubníku. Vrací [x, z, h, …].
 */
export function outlineShelters(ring, roads, rails) {
  let best = 0, ax = 1, az = 0;
  for (let i = 0; i < ring.length; i += 2) {
    const j = (i + 2) % ring.length, dx = ring[j] - ring[i], dz = ring[j + 1] - ring[i + 1], l = Math.hypot(dx, dz);
    if (l > best) { best = l; ax = dx / l; az = dz / l; }
  }
  const u = shelterUnits(ring), out = [];
  const cx = (u[0] + u[u.length - 2]) / 2, cz = (u[1] + u[u.length - 1]) / 2;
  const road = roads.nearest(cx, cz, 15, (s) => s[5]), rail = rails?.nearest(cx, cz, 15);
  const to = road && rail ? (rail.edge < road.edge ? rail : road) : road ?? rail ?? roads.nearest(cx, cz, 15);
  let nx = -az, nz = ax;
  if (to && nx * (to.px - cx) + nz * (to.pz - cz) < 0) { nx = -nx; nz = -nz; }
  const min = road ? road.half + SHELTER_DEPTH / 2 + 0.2 : 0;
  const heading = (Math.atan2(nx, nz) + Math.PI * 2) % (Math.PI * 2);
  let sx = 0, sz = 0;
  if (road && road.d > 0.05 && road.d < min) { const k = (min - road.d) / road.d; sx = (cx - road.px) * k; sz = (cz - road.pz) * k; }
  for (let i = 0; i < u.length; i += 2) out.push(Math.round((u[i] + sx) * 10) / 10, Math.round((u[i + 1] + sz) * 10) / 10, heading);
  return out;
}
