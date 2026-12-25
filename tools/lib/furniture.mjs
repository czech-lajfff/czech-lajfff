// Mobiliář z OSM (data-raw/osm-street.json): druh podle tagů, natočení k nejbližší cestě a odsun z vozovky.
// Sdílí pipeline (tools/build-world.mjs) a unit testy; druhy v pořadí FURN_KINDS z src/data/worldCodec.mjs.
import { FURN_KINDS } from '../../src/data/worldCodec.mjs';

const K = Object.fromEntries(FURN_KINDS.map((k, i) => [k, i]));

/** druh mobiliáře (index do FURN_KINDS) podle tagů uzlu, nebo -1 */
export function furnitureKind(t) {
  if (!t) return -1;
  if (t.amenity === 'bench') return K.bench;
  if (t.amenity === 'waste_basket') return K.waste_basket;
  if (t.amenity === 'recycling') return t.recycling_type === 'centre' ? -1 : K.recycling;
  if (t.amenity === 'bicycle_parking') return t.bicycle_parking === 'building' || t.bicycle_parking === 'shed' || t.covered === 'yes' ? -1 : K.bicycle_parking;
  if (t.amenity === 'drinking_water') return K.drinking_water;
  if (t.barrier === 'bollard') return K.bollard;
  if (t.advertising === 'column') return K.advertising_column;
  if (t.leisure === 'picnic_table') return K.picnic_table;
  if (t.amenity === 'shelter' && t.shelter_type === 'public_transport') return K.shelter;
  return -1;
}

/** OSM `direction` (stupně od severu po směru hodin, kam lavička hledí) → natočení v rovině x = východ, z = jih */
export function osmDirection(v) {
  if (v == null) return null;
  const d = Number(String(v).trim());
  if (!Number.isFinite(d)) return null;
  // model hledí do +z; natočení h otočí +z na (sin h, cos h), sever = −z
  return wrap(Math.PI - (d * Math.PI) / 180);
}

const wrap = (a) => { const t = a % (Math.PI * 2); return t < 0 ? t + Math.PI * 2 : t; };

/** úsečky cest v mřížce: nejbližší bod cesty k uzlu */
export class SegIndex {
  constructor(cell = 25) { this.cell = cell; this.m = new Map(); }
  /** p = lomená čára [x0, z0, x1, z1, …], half = polovina šířky, car = vozovka aut */
  add(p, half, car) {
    const c = this.cell;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const s = [p[i], p[i + 1], p[i + 2], p[i + 3], half, car];
      for (let a = Math.floor(Math.min(s[0], s[2]) / c); a <= Math.floor(Math.max(s[0], s[2]) / c); a++) {
        for (let b = Math.floor(Math.min(s[1], s[3]) / c); b <= Math.floor(Math.max(s[1], s[3]) / c); b++) {
          const k = `${a},${b}`, l = this.m.get(k);
          if (l) l.push(s); else this.m.set(k, [s]);
        }
      }
    }
  }
  /** nejbližší cesta do r metrů: { px, pz, d, half, car, dx, dz } (dx, dz = směr úsečky) nebo null */
  nearest(x, z, r, filter) {
    const c = this.cell;
    let best = null;
    for (let a = Math.floor((x - r) / c); a <= Math.floor((x + r) / c); a++) {
      for (let b = Math.floor((z - r) / c); b <= Math.floor((z + r) / c); b++) {
        for (const s of this.m.get(`${a},${b}`) ?? []) {
          if (filter && !filter(s)) continue;
          const dx = s[2] - s[0], dz = s[3] - s[1], l2 = dx * dx + dz * dz;
          if (l2 < 1e-6) continue;
          const t = Math.max(0, Math.min(1, ((x - s[0]) * dx + (z - s[1]) * dz) / l2));
          const px = s[0] + dx * t, pz = s[1] + dz * t, d = Math.hypot(x - px, z - pz);
          // vozovka má přednost před chodníkem ve stejné vzdálenosti od okraje
          const edge = d - s[4];
          if (d <= r && (!best || edge < best.edge)) {
            const l = Math.sqrt(l2);
            best = { px, pz, d, edge, half: s[4], car: s[5], dx: dx / l, dz: dz / l };
          }
        }
      }
    }
    return best;
  }
}

/**
 * Umístění kusu mobiliáře: odsun z vozovky aut na okraj (kromě sloupků, ty stojí v ústí ulic záměrně) a natočení
 * k nejbližší cestě (lavička k ní hledí, stojan na kola k ní míří oblouky). Vrací [x, z, h].
 */
export function placeFurniture(x, z, kind, tags, roads) {
  let h = null;
  const near = roads.nearest(x, z, 15);
  if (near && near.car && kind !== K.bollard && near.d < near.half + 0.4) {
    // na vozovce: na okraj na straně uzlu (uzel přesně na ose → doprava od směru cesty)
    let nx = x - near.px, nz = z - near.pz;
    const l = Math.hypot(nx, nz);
    if (l < 0.05) { nx = -near.dz; nz = near.dx; } else { nx /= l; nz /= l; }
    x = near.px + nx * (near.half + 0.6); z = near.pz + nz * (near.half + 0.6);
  }
  h = osmDirection(tags?.direction);
  if (h === null) {
    const n = roads.nearest(x, z, 15);
    if (n) {
      const vx = n.px - x, vz = n.pz - z;
      // na ose cesty (pěší zóna, park): podél cesty, hledí na její stranu
      h = Math.hypot(vx, vz) > 0.3 ? Math.atan2(vx, vz) : Math.atan2(-n.dz, n.dx);
    } else h = 0;
  }
  return [Math.round(x * 10) / 10, Math.round(z * 10) / 10, wrap(h)];
}

/** délka jednoho přístřešku (model ve src/city/furnitureModels.ts), hloubka a odstup středu od okraje vozovky */
export const SHELTER_LEN = 4;
export const SHELTER_DEPTH = 1.5;
/**
 * Střed přístřešku aspoň tak daleko od okraje vozovky: chodci ve hře chodí 0,4–1,8 m od obrubníku
 * (src/city/Pedestrians.ts), přístřešek stojí za nimi, aby jím neprocházeli.
 */
export const SHELTER_SETBACK = 2.65;
/** zastávka s `shelter=yes` dostane přístřešek, jen když do této vzdálenosti žádný zakreslený není */
export const SHELTER_DEDUP = 25;
/** lavička z OSM blíž středu přístřešku je jeho vlastní (model ji má) */
export const SHELTER_BENCH = 2.2;

/**
 * Umístění přístřešku zastávky: od vozovky aut aspoň SHELTER_SETBACK (když by tím stál v domě, zůstane na místě,
 * jen ne na vozovce), otevřenou stranou (+z modelu) k silnici. `blocked(x, z)` = dům, `tracks` = SegIndex kolejí tramvaje.
 * Vrací [x, z, h].
 */
export function placeShelter(x, z, roads, blocked, tracks = null) {
  const placed = besideRoad(x, z, roads, blocked);
  const bad = (px, pz) => roads.nearest(px, pz, 15, (s) => s[5])?.edge < 0.1 || (tracks?.nearest(px, pz, SHELTER_RAIL)?.d ?? 9) < SHELTER_RAIL;
  if (!bad(placed[0], placed[1])) return placed;
  // Ostrůvek: odstup od jednoho pásu by přístřešek postavil do druhého nebo na kolej. Zůstane u místa z OSM, celý mimo
  // vozovky i průjezd tramvaje, otevřený ke koleji.
  const rail = tracks?.nearest(x, z, 7), to = rail ?? roads.nearest(x, z, 15, (s) => s[5]);
  if (!to) return placed;
  let vx = to.px - x, vz = to.pz - z;
  const l = Math.hypot(vx, vz);
  if (l < 0.05) { vx = -to.dz; vz = to.dx; } else { vx /= l; vz /= l; }
  for (let i = 0; i <= 24; i++) for (const k of i ? [i, -i] : [0]) {
    const cx = x + vx * k * 0.25, cz = z + vz * k * 0.25;
    const corners = [-1, 0, 1].flatMap((u) => [-1, 1].map((v) => [cx - vz * u * SHELTER_LEN / 2 + vx * v * SHELTER_DEPTH / 2, cz + vx * u * SHELTER_LEN / 2 + vz * v * SHELTER_DEPTH / 2]));
    if (corners.some(([px, pz]) => (roads.nearest(px, pz, 15, (s) => s[5])?.edge ?? 9) < 0 || blocked(px, pz) || (tracks?.nearest(px, pz, SHELTER_RAIL - SHELTER_DEPTH / 2)))) continue;
    // po posunu přes osu koleje se otevřená strana obrátí
    const side = Math.sign((to.px - cx) * vx + (to.pz - cz) * vz) || 1;
    return [Math.round(cx * 10) / 10, Math.round(cz * 10) / 10, wrap(Math.atan2(vx * side, vz * side))];
  }
  return placed;
}

/** nejmenší vzdálenost středu přístřešku od osy koleje: průjezdný profil, místo k nástupu a polovina hloubky (m) */
const SHELTER_RAIL = 2.4;

function besideRoad(x, z, roads, blocked) {
  const near = roads.nearest(x, z, 15, (s) => s[5]);
  if (near) {
    let nx = x - near.px, nz = z - near.pz;
    const l = Math.hypot(nx, nz);
    if (l < 0.05) { nx = -near.dz; nz = near.dx; } else { nx /= l; nz /= l; }
    const min = near.half + SHELTER_SETBACK, kerb = near.half + SHELTER_DEPTH / 2 + 0.2;
    let d = Math.max(l, min);
    // za chodníkem dům: přístřešek na původním místě, aspoň u obrubníku
    if (blocked(near.px + nx * d, near.pz + nz * d) || blocked(near.px + nx * (d + SHELTER_DEPTH / 2), near.pz + nz * (d + SHELTER_DEPTH / 2))) d = Math.max(l, kerb);
    x = near.px + nx * d; z = near.pz + nz * d;
    return [Math.round(x * 10) / 10, Math.round(z * 10) / 10, wrap(Math.atan2(-nx, -nz))];
  }
  return placeFurniture(x, z, K.shelter, null, roads);
}

/**
 * Přístřešky z obrysu (OSM `way`): podél delší strany jeden nebo několik modelů po SHELTER_LEN.
 * Vrací středy [x, z, …] před umístěním (placeShelter).
 */
export function shelterUnits(ring) {
  let best = 0, ax = 0, az = 0, cx = 0, cz = 0, n = 0;
  for (let i = 0; i + 3 < ring.length; i += 2) {
    const dx = ring[i + 2] - ring[i], dz = ring[i + 3] - ring[i + 1], l = Math.hypot(dx, dz);
    if (l > best) { best = l; ax = dx / l; az = dz / l; }
  }
  const closed = ring.length > 2 && ring[0] === ring[ring.length - 2] && ring[1] === ring[ring.length - 1];
  for (let i = 0; i < ring.length - (closed ? 2 : 0); i += 2) { cx += ring[i]; cz += ring[i + 1]; n++; }
  cx /= n || 1; cz /= n || 1;
  const k = Math.max(1, Math.min(4, Math.round(best / (SHELTER_LEN + 0.2))));
  const out = [];
  for (let j = 0; j < k; j++) {
    const o = (j - (k - 1) / 2) * (SHELTER_LEN + 0.2);
    out.push(cx + ax * o, cz + az * o);
  }
  return out;
}
