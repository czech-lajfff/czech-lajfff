// Budovy okolí Prahy z OSM (čistá logika, bez IO): obrys → natočený kvádr (minimální obdélník), odhad výšky
// a střechy podle tagů a plochy, rozdělení do dlaždic. Sdílí tools/build-region.mjs a unit testy.
import { elementRings, ringArea, pointInRing } from './regionBuild.mjs';

/** nejmenší plocha obrysu (m²), menší stavby (kůlny, budky) se vynechají */
export const MIN_AREA = 16;

const SHED = new Set(['garage', 'garages', 'shed', 'carport', 'hut', 'kiosk', 'service', 'cabin', 'toilets', 'transformer_tower', 'bunker', 'container', 'allotment_house']);
const HOUSE = new Set(['house', 'detached', 'semidetached_house', 'bungalow', 'villa', 'farm', 'terrace', 'static_caravan', 'chapel']);
const BLOCK = new Set(['apartments', 'dormitory', 'hotel', 'residential']);
const INDUSTRY = new Set(['industrial', 'warehouse', 'manufacture', 'retail', 'commercial', 'supermarket', 'storage_tank', 'hangar', 'factory', 'office']);
const CIVIC = new Set(['school', 'public', 'hospital', 'civic', 'university', 'college', 'kindergarten', 'government', 'church', 'sports_hall', 'farm_auxiliary', 'barn', 'cowshed', 'stable', 'greenhouse', 'train_station', 'fire_station', 'sports_centre', 'grandstand']);
const GABLE_SHAPES = new Set(['gabled', 'hipped', 'half-hipped', 'pyramidal', 'mansard', 'gambrel', 'saltbox', 'side_hipped', 'skillion']);

/** deterministický hash 0..1 z celého čísla (id OSM) */
export function hash01(n) {
  let h = (n * 2654435761) >>> 0;
  h ^= h >>> 15; h = Math.imul(h, 2246822519) >>> 0; h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/** minimální natočený obdélník obalu bodů [x0, z0, ...]: { cx, cz, l (delší strana), w, a (směr delší strany, rad) } */
export function minAreaRect(p) {
  const n = p.length / 2;
  let best = null;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ex = p[j * 2] - p[i * 2], ez = p[j * 2 + 1] - p[i * 2 + 1];
    const len = Math.hypot(ex, ez);
    if (len < 0.3) continue;
    const ux = ex / len, uz = ez / len;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (let k = 0; k < n; k++) {
      const x = p[k * 2], z = p[k * 2 + 1];
      const a = x * ux + z * uz, b = -x * uz + z * ux;
      if (a < a0) a0 = a; if (a > a1) a1 = a; if (b < b0) b0 = b; if (b > b1) b1 = b;
    }
    const area = (a1 - a0) * (b1 - b0);
    if (!best || area < best.area - 1e-6) best = { area, ux, uz, a0, a1, b0, b1 };
  }
  if (!best) return null;
  const { ux, uz, a0, a1, b0, b1 } = best;
  const ca = (a0 + a1) / 2, cb = (b0 + b1) / 2;
  const cx = ca * ux - cb * uz, cz = ca * uz + cb * ux;
  let l = a1 - a0, w = b1 - b0, ang = Math.atan2(uz, ux);
  if (w > l) { [l, w] = [w, l]; ang += Math.PI / 2; }
  ang %= Math.PI; if (ang < 0) ang += Math.PI;
  return { cx, cz, l, w, a: ang };
}

const num = (v) => { const f = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(f) ? f : null; };

/** třída, výška (m) a sedlová střecha podle tagů a plochy */
export function buildingShape(tags, area, rnd) {
  const b = tags.building ?? 'yes';
  let cls = 0, h, gable;
  if (SHED.has(b) || (b === 'yes' && area < 35)) { h = 2.8 + rnd * 0.8; gable = false; }
  else if (HOUSE.has(b) || (b === 'yes' && area < 260) || (b === 'residential' && area < 260)) { h = 7 + rnd * 2.5; gable = true; }
  else if (BLOCK.has(b)) { cls = 1; h = area > 900 ? 18 + rnd * 9 : 12 + rnd * 4; gable = area < 450; }
  else if (INDUSTRY.has(b) || area > 2500) { cls = 2; h = 8 + rnd * 4; gable = false; }
  else if (CIVIC.has(b)) { cls = 3; h = /church|chapel/.test(b) ? 15 : /barn|cowshed|stable|farm_auxiliary|greenhouse/.test(b) ? 7 + rnd * 2 : 11 + rnd * 3; gable = /church|barn|cowshed|stable|farm_auxiliary/.test(b); }
  else { cls = area > 700 ? 2 : 1; h = area > 700 ? 9 + rnd * 3 : 9.5 + rnd * 3; gable = area < 500; }
  const lv = num(tags['building:levels']);
  const ht = num(tags.height);
  if (ht !== null && ht > 1.5 && ht < 200) h = ht;
  else if (lv !== null && lv >= 1 && lv < 60) h = lv * 3 + (gable ? 2.5 : 1) + (num(tags['roof:levels']) ?? 0) * 2.5;
  if (lv !== null && lv >= 5 && cls === 0) cls = 1;
  const rs = tags['roof:shape'];
  if (rs === 'flat') gable = false;
  else if (rs && GABLE_SHAPES.has(rs)) gable = true;
  return { cls, h: Math.round(h * 2) / 2, gable };
}

/**
 * OSM elementy budov (out geom) → natočené kvádry v lokálních m. Vynechá stavby menší než MIN_AREA, podzemní,
 * části budov a budovy se středem v `skipRect` (herní oblast, tam jsou detailní budovy města) nebo v některém
 * z `skipRings` (areál letiště, tam kreslí budovy Airport). Výstup je seřazený podle id (deterministický).
 */
export function extractRegionBuildings(elements, toLocal, { rect = null, skipRect = null, skipRings = [] } = {}) {
  const out = [];
  for (const el of elements) {
    const t = el.tags ?? {};
    if (!t.building || t.building === 'no' || t['building:part'] || t.location === 'underground') continue;
    if ((num(t.layer) ?? 0) < 0 || (num(t.min_height) ?? 0) > 3 || (num(t['building:min_level']) ?? 0) > 0) continue;
    const rings = elementRings(el, toLocal);
    if (!rings) continue;
    const outer = rings.outer.slice().sort((a, b) => ringArea(b) - ringArea(a))[0];
    if (!outer || outer.length < 6) continue;
    let area = ringArea(outer);
    for (const h of rings.inner) area -= ringArea(h);
    if (area < MIN_AREA) continue;
    const r = minAreaRect(outer);
    if (!r) continue;
    const { cx, cz } = r;
    if (rect && (cx < rect.minX || cx > rect.maxX || cz < rect.minZ || cz > rect.maxZ)) continue;
    if (skipRect && cx >= skipRect.minX && cx <= skipRect.maxX && cz >= skipRect.minZ && cz <= skipRect.maxZ) continue;
    if (skipRings.some((ring) => pointInRing(cx, cz, ring))) continue;
    // L-tvary a dvory: obdélník zmenšit tak, aby měl plochu obrysu (silueta zůstane, plocha nenaroste)
    let { l, w } = r;
    const fill = area / Math.max(1, l * w);
    if (fill < 0.7) { const k = Math.sqrt(Math.max(0.25, fill / 0.7)); l *= k; w *= k; }
    const rnd = hash01(el.id + (el.type === 'relation' ? 7919 : 0));
    const sh = buildingShape(t, area, rnd);
    // sedlová střecha jen na rozumně úzkých stavbách
    const gable = sh.gable && w < 22;
    out.push({ id: el.id * 2 + (el.type === 'relation' ? 1 : 0), x: cx, z: cz, l, w, a: r.a, h: sh.h, s: (gable ? 1 : 0) | (sh.cls << 1) });
  }
  out.sort((a, b) => a.id - b.id);
  return out;
}

/** rozdělí budovy do dlaždic `tile` m od (x0, z0); uvnitř dlaždice řazení po řádcích (lepší komprese) */
export function tileBuildings(list, x0, z0, tile, ntx, ntz) {
  const map = new Map();
  for (const b of list) {
    const tx = Math.max(0, Math.min(ntx - 1, Math.floor((b.x - x0) / tile)));
    const tz = Math.max(0, Math.min(ntz - 1, Math.floor((b.z - z0) / tile)));
    const k = tz * ntx + tx;
    let t = map.get(k);
    if (!t) { t = { tx, tz, b: [] }; map.set(k, t); }
    t.b.push(b);
  }
  const tiles = [...map.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]);
  for (const t of tiles) t.b.sort((p, q) => Math.floor(p.z / 20) - Math.floor(q.z / 20) || p.x - q.x || p.id - q.id);
  return { tile, x0, z0, ntx, ntz, tiles };
}
