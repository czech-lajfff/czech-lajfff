import { alignKrizikovaSlots } from '../../src/data/krizikovaParking.mjs';
import { parkedCarHash } from '../../src/data/parkedCarHash.mjs';
// Stání podél ulic z OSM (#213): strany s parkováním podle tagů `parking:*` (nové schéma) a `parking:lane:*` (staré),
// u neoznačených obytných ulic pravidlo „podélně po obou stranách“. Místa po PARK_STEP metrech, ne u křižovatek.
// Sdílí pipeline (tools/build-world.mjs) a unit testy.

/** rozestup podélných stání (m): auto 4,1–5 m a mezera */
export const PARK_STEP = 5.9;
/** bez stání do této vzdálenosti od křižovatky (m) */
export const JUNCTION_GAP = 9;
/** volno kolem napojení pěší cesty na vozovku (přechod): zákon o silničním provozu zakazuje stát 5 m před přechodem */
export const CROSSING_GAP = 5;
/** auto blíž ose koleje stojí na kolejích (vyřadit); do TRAM_CLEAR se odsune od koleje k chodníku */
export const TRAM_ON = 1.7;
/** u zastávky se nestojí: 30 m před označníkem a 5 m za ním (zákon o silničním provozu), ve směru jízdy auta */
export const STOP_BEFORE = 30;
export const STOP_AFTER = 5;
export const TRAM_CLEAR = 2.3;
/** podíl obsazených míst */
export const OCCUPANCY = 0.85;

const PARKED = new Set(['lane', 'yes', 'street_side', 'on_kerb', 'half_on_kerb', 'shoulder', 'separate']);
const OLD_PARKED = new Set(['parallel', 'diagonal', 'perpendicular', 'marked', 'yes', 'inline', 'orthogonal']);
const RULE_ROADS = new Set(['residential', 'unclassified', 'tertiary']);
/** omezený vjezd: pravidlo bez tagů neplatí (Nerudova motor_vehicle=delivery) */
const CLOSED = new Set(['no', 'delivery', 'private', 'agricultural', 'forestry', 'emergency', 'bus', 'psv']);
const NO_PARK = new Set(['no_stopping', 'no_parking', 'no']);

/** stojí se na této straně? null = tag chybí, false = ne, true = ano.
 * Omezení může být u strany (`parking:left:restriction` / `parking:lane:left:restriction`) i u `both`;
 * omezení strany má přednost před omezením `both` i když je základ `parking:*` nebo `parking:lane:*` jen u `both`. */
function sideTag(t, side) {
  for (const s of [side, 'both']) {
    const v = t[`parking:${s}`];
    if (v !== undefined) {
      if (!PARKED.has(v)) return false;
      const r = t[`parking:${side}:restriction`] ?? t[`parking:both:restriction`];
      return !(r && NO_PARK.has(r));
    }
    const o = t[`parking:lane:${s}`];
    if (o !== undefined) {
      if (!OLD_PARKED.has(o)) return false;
      const r = t[`parking:lane:${side}:restriction`] ?? t[`parking:lane:both:restriction`];
      return !(r && NO_PARK.has(r));
    }
  }
  return null;
}

/**
 * Strany s parkováním: { left, right } (vlevo / vpravo od směru cesty v OSM). Když cesta nemá žádný tag parkování,
 * obytná ulice (residential, unclassified, tertiary nejvýš o dvou pruzích) s volným vjezdem má stání po obou
 * stranách, ostatní žádné.
 */
export function parkingSides(t, highway) {
  const tagged = Object.keys(t).some((k) => k.startsWith('parking:'));
  if (!tagged) {
    const open = ![t.access, t.vehicle, t.motor_vehicle, t.motorcar].some((v) => v !== undefined && CLOSED.has(v));
    const narrow = highway !== 'tertiary' || !(parseInt(t.lanes, 10) > 2);
    const rule = RULE_ROADS.has(highway) && open && narrow && t.service === undefined && t.area !== 'yes';
    return { left: rule, right: rule };
  }
  return { left: sideTag(t, 'left') === true, right: sideTag(t, 'right') === true };
}

/** hash 0–1 z celých čísel (deterministický výběr obsazených míst, karoserie a barvy) */
export function hash01(a, b) {
  let x = (Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663)) | 0;
  x = Math.imul((x >>> 16) ^ x, 0x45d9f3b); x = Math.imul((x >>> 16) ^ x, 0x45d9f3b);
  return (((x >>> 16) ^ x) >>> 0) / 4294967296;
}

/**
 * Místa podél lomené čáry p (x = východ, z = jih) na straně side (+1 vlevo od směru, −1 vpravo) ve vzdálenosti off
 * od osy. Auto stojí po směru jízdy své strany (vpravo po směru cesty, vlevo proti). `blocked(x, z)` = místo je
 * u křižovatky nebo v budově. Vrací [x, z, natočení, …]; natočení h otočí +z modelu na (sin h, cos h).
 */
export function parkingSlots(p, side, off, blocked, wayId) {
  const out = [];
  let carry = PARK_STEP / 2;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 1e-3) continue;
    const dx = (bx - ax) / len, dz = (bz - az) / len;
    // vlevo od směru: sever při jízdě na východ → (dz, −dx)
    const nx = dz * side, nz = -dx * side;
    const h = Math.atan2(dx, dz) + (side > 0 ? Math.PI : 0);
    let s = carry;
    for (; s < len; s += PARK_STEP) {
      const x = ax + dx * s + nx * off, z = az + dz * s + nz * off;
      if (!blocked(x, z, ax + dx * s, az + dz * s)) out.push(Math.round(x * 10) / 10, Math.round(z * 10) / 10, h);
    }
    carry = s - len;
  }
  if (wayId === 4353208 && side === -1) alignKrizikovaSlots(out);
  return out;
}

/** klíč bodu pro hledání křižovatek (0,1 m) */
export const ptKey = (x, z) => `${Math.round(x * 10)},${Math.round(z * 10)}`;

/** Orientace sama nezakládá právo parkovat; rozestavení podle samotného starého parking:lane:* se nemění. */
export function parkingOrientation(t, side) {
  const name = side > 0 ? 'left' : 'right';
  const o = t[`parking:${name}:orientation`] ?? t['parking:both:orientation'];
  return ['parallel', 'diagonal', 'perpendicular'].includes(o) ? o : null;
}

/** Výslovně široký vnější pás mimo chodník. Pro stání v jízdním pruhu nebo na obrubníku
 * neumíme bez další geometrie vyhradit prostor; nevymýšlíme ho z pouhé orientace. */
export function taggedParkingBand(t, side, half) {
  const name = side > 0 ? 'left' : 'right';
  const value = (key) => t[`parking:${name}${key}`] ?? t[`parking:both${key}`];
  const type = value(':position') ?? value('');
  const sw = t[`sidewalk:${name}`] ?? t['sidewalk:both'] ?? t.sidewalk;
  if (!['street_side', 'shoulder'].includes(type) || !['no', 'separate'].includes(sw)) return null;
  const raw = value(':width')?.trim() ?? '';
  const width = /^\d+(?:[.,]\d+)?(?:\s*m)?$/.test(raw) ? parseFloat(raw.replace(',', '.')) : 0;
  return width >= 2 && width <= 12 ? [half, half + width] : null;
}

/** Průseky normály s obrysem stání tvoří dvojice vzdáleností od osy. Vybíráme jen pás na dané straně. */
export function parkingBandAt(ring, cx, cz, nx, nz, half, innerTolerance = 0) {
  const hits = [];
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const ax = ring[j] - cx, az = ring[j + 1] - cz, bx = ring[i] - cx, bz = ring[i + 1] - cz;
    const a = ax * nz - az * nx, b = bx * nz - bz * nx;
    if ((a > 0) === (b > 0)) continue;
    const u = a / (a - b);
    hits.push((ax + (bx - ax) * u) * nx + (az + (bz - az) * u) * nz);
  }
  hits.sort((a, b) => a - b);
  for (let i = 0; i + 1 < hits.length; i += 2) {
    if (hits[i + 1] > half && hits[i] >= 0) return [Math.max(half, hits[i] - innerTolerance), hits[i + 1]];
  }
  return null;
}

const angleOf = (o) => o === 'perpendicular' ? Math.PI / 2 : o === 'diagonal' ? Math.PI / 3 : 0;
/** Mezery mezi příčnými osami šikmých míst: 2,5 m měřeno kolmo na jejich osu. */
export const parkingPitch = (o, angle = angleOf(o)) => o === 'parallel' ? PARK_STEP : 2.5 / Math.sin(angle);

/** Největší obdélníky podle BODY_SPECS; úzké pásy mohou pojmout krátký hatchback (prvních 25 % v passengerBody).
 * Rezerva zahrnuje kvantování úhlu a souřadnic; zkoušíme až rozměry karoserie pro výsledný zaokrouhlený střed. */
export function parkingFootprint(x, z, h) {
  const small = parkedCarHash(Math.round(x * 10), Math.round(z * 10)) < 0.25;
  const l = small ? 2.10 : 2.40, w = small ? 0.94 : 0.98;
  return { x, z, l, w, fx: Math.sin(h), fz: Math.cos(h) };
}

/** Vzorky nejvýš půl metru od sebe v obdélníku včetně hran. Pro pásy a kmeny přidává volající 0,36 m,
 * aby žádná překážka nepropadla mezi vzorky. */
export function parkingFootprintHits({ x, z, l, w, fx, fz }, hit) {
  const a = Math.ceil(4 * l), b = Math.ceil(4 * w);
  for (let i = 0; i <= a; i++) for (let j = 0; j <= b; j++) {
    const u = l * (2 * i / a - 1), v = w * (2 * j / b - 1);
    if (hit(x + u * fx + v * fz, z + u * fz - v * fx)) return true;
  }
  return false;
}

/** Pás se ověřuje i pod celým půdorysem, nejen pod středem. Úhel ukládáme ve stejném kroku jako TileData.
 * Stání u zlomu využije jen úsek, podél kterého se vejde celý půdorys. */
export function orientedParkingSlots(p, side, orientation, bandAt, blocked, { facing = 1, degrees } = {}) {
  const angle0 = degrees == null ? angleOf(orientation) : degrees * Math.PI / 180;
  const out = [], pitch = parkingPitch(orientation, angle0);
  let carry = pitch / 2;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const ax = p[i], az = p[i + 1], vx = p[i + 2] - ax, vz = p[i + 3] - az;
    const len = Math.hypot(vx, vz);
    if (len < 1e-3) continue;
    const dx = vx / len, dz = vz / len, nx = dz * side, nz = -dx * side;
    const roadH = Math.atan2(dx, dz) + (side > 0 ? Math.PI : 0);
    // Čelo směřuje k vozovce, aby vozidlo k použití mohlo vyjet.
    const delta = angle0 * facing;
    const angle = roadH + delta + (facing < 0 && orientation !== 'parallel' ? Math.PI : 0);
    const h = Math.round(angle * 128 / Math.PI) * Math.PI / 128;
    let s = carry;
    for (; s < len; s += pitch) {
      const cx = ax + s * dx, cz = az + s * dz;
      const band = bandAt(cx, cz, nx, nz);
      if (!band) continue;
      const off = (band[0] + band[1]) / 2;
      // Úzký nebo nepravidelný pás: ověř několik poloh v rámci téhož stání. Podélnou rozteč neměníme.
      for (const shift of [0, -0.1, 0.1, -0.2, 0.2]) {
        const x = Math.round((cx + nx * (off + shift)) * 10) / 10, z = Math.round((cz + nz * (off + shift)) * 10) / 10;
        const box = parkingFootprint(x, z, h);
        if (parkingFootprintHits(box, (px, pz) => {
          const along = (px - ax) * dx + (pz - az) * dz;
          if (along < 0 || along > len) return true;
          const b = bandAt(ax + along * dx, az + along * dz, nx, nz);
          const d = (px - ax) * nx + (pz - az) * nz;
          return !b || d < b[0] || d > b[1];
        }) || blocked(box, cx, cz, roadH)) continue;
        out.push(x, z, h);
        break;
      }
    }
    carry = s - len;
  }
  return out;
}

/** Odstupy se počítají od nárazníku / boku v projekci do směru ulice. */
export function parkingAccessBlocked(box, cx, cz, roadH, junctions, crossings, explicitCrossings) {
  const x = Math.sin(roadH), z = Math.cos(roadH);
  const reach = box.l * Math.abs(x * box.fx + z * box.fz) + box.w * Math.abs(x * box.fz - z * box.fx);
  return junctions.near(cx, cz, JUNCTION_GAP + reach) || crossings.near(cx, cz, CROSSING_GAP + reach)
    || explicitCrossings.near(cx, cz, CROSSING_GAP + reach);
}
