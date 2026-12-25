// Zahrádky kaváren a restaurací (#213): stolky se židlemi, slunečníky a truhlíky na chodníku před podnikem.
// Zdroj: podniky s `outdoor_seating=yes` (data-raw/osm.json) a plochy `leisure=outdoor_seating`
// (data-raw/osm-street.json). Zahrádka stojí podél fasády mezi domem a ulicí tak, aby chodcům zůstal průchod
// u obrubníku (chodci ve hře chodí 0,4–1,8 m od okraje vozovky, src/city/Pedestrians.ts). Sezónu (duben až říjen)
// řeší hra (src/city/StreetFurniture.ts). Sdílí pipeline (tools/build-world.mjs) a unit testy.
import { FURN_KINDS } from '../../src/data/worldCodec.mjs';

const K = Object.fromEntries(FURN_KINDS.map((k, i) => [k, i]));
/** druh stolku zahrádky (index do FURN_KINDS) */
export const CAFE_TABLE = K.cafe_table;

/** podniky, které mívají zahrádku (amenity) */
export const CAFE_AMENITIES = new Set(['cafe', 'restaurant', 'pub', 'bar', 'ice_cream', 'biergarten']);
/** původní rozestup sloupců stolků (1,9 m); podle něj se hledají mezery mezi sloupci u vstupů */
export const TABLE_PITCH = 1.9;
/** délka stolku podél fasády (dvě židle, FURN_FOOT.cafe_table[0] = 0,9 m) a šířka průchodu mezi stolky */
export const TABLE_LENGTH = 1.8;
export const TABLE_GAP = 1.2;
/** nový rozestup středů stolků podél fasády: stolek + průchod pro hráče (poloměr 0,35 m) i slunečník */
export const TABLE_SPACING = TABLE_LENGTH + TABLE_GAP;
/** rezerva na truhlík u vchodu: truhlík na kraji zahrádky nesmí stát v průchodu k podniku */
export const PLANTER_CLEAR = 1.2;
/** odstup od kraje stolku na stranu průchodu; slunečník tak nestojí uprostřed průchodu */
const PARASOL_EDGE = 0.15;
export const ROW_DEPTH = 1.7;
/** odstup první řady od fasády (ke středu stolku): běžně, a nejméně na úzkém chodníku */
export const WALL_GAP = 1.0;
export const WALL_GAP_MIN = 0.55;
/** průchod u obrubníku, který zahrádka nechá volný u silnice (od okraje vozovky) */
export const PASSAGE_CAR = 2.2;
/**
 * u pěší cesty (chodník zakreslený zvlášť, pěší zóna) volný pruh od její osy: chodci ve hře chodí po ose
 * s rozptylem asi ±0,7 m
 */
export const PED_AXIS_CLEAR = 0.8;
/** hloubka stolku od středu ke kraji (židle stojí podél fasády) */
const TABLE_HALF = 0.45;
/**
 * odstup středu truhlíku od středu krajního stolku podél fasády: podélná poloosa stolku 0,9 m
 * (FURN_FOOT.cafe_table) + podélná poloosa truhlíku 0,5 m (FURN_FOOT.planter) + rezerva 0,2 m
 * na zaokrouhlení polohy na 0,1 m, aby se kolizní obdélníky nepřekrývaly
 */
export const PLANTER_OFFSET = 1.6;
/** nejvýš stolků podél fasády a řad */
export const MAX_TABLES = 6;
export const MAX_ROWS = 2;
/** fasáda se hledá do této vzdálenosti od okraje cesty */
const FACADE_SEARCH = 25;
/** podnik s `outdoor_seating=yes` blíž zakreslené zahrádce se vynechá */
export const GARDEN_DEDUP = 15;

/** podnik má zahrádku */
export const hasGarden = (t) => !!t && CAFE_AMENITIES.has(t.amenity) && t.outdoor_seating === 'yes';

/** deterministické číslo 0–1 podle polohy */
const hash = (x, z) => { const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453; return s - Math.floor(s); };
const wrap = (a) => { const t = a % (Math.PI * 2); return t < 0 ? t + Math.PI * 2 : t; };
const r1 = (v) => Math.round(v * 10) / 10;

/** mezery mezi sloupci starého rozmístění (střed starého stolku ± TABLE_PITCH / 2) */
function oldGaps(s0, n) {
  const gaps = [];
  for (let k = 0; k < n - 1; k++) gaps.push(s0 + (k + 0.5 - (n - 1) / 2) * TABLE_PITCH);
  return gaps;
}

/**
 * Středy n stolků v nové síti s průchody TABLE_GAP: jedna mezera je ukotvená na `gapS`, další po TABLE_SPACING.
 * Vybere n středů nejblíž původnímu středu zahrádky `s0`, takže řada zůstane před podnikem.
 */
function tableCenters(s0, n, gapS) {
  const all = [];
  for (let k = -MAX_TABLES; k <= MAX_TABLES; k++) all.push(gapS + (k + 0.5) * TABLE_SPACING);
  all.sort((a, b) => Math.abs(a - s0) - Math.abs(b - s0) || a - b);
  return all.slice(0, n).sort((a, b) => a - b);
}

/**
 * Zahrádka u podniku (x, z): nejbližší cesta do 40 m, od jejího okraje směrem k podniku fasáda (`blocked` = dům),
 * mezi fasádou a průchodem u obrubníku 1–2 řady stolků podél fasády, nejvýš MAX_TABLES na délku (podle polohy 3 až
 * MAX_TABLES). Bez fasády (náměstí, park) kolem podniku, pokud nestojí v domě. Vrací kusy [x, z, druh, h, …]:
 * stolky (natočené podél fasády), slunečník u každého druhého stolku a truhlíky na koncích u průchodu; prázdné
 * pole, když se zahrádka nevejde.
 * `access` je nepovinné pole souřadnic [x, z, …] dveří/podniků u fasády (promítnuté do tvaru fasády); průchod
 * zahrádkou se zarovná k nejbližší staré mezeře u přístupu, aby se dveře neocitly za stolem. Bez přístupů se
 * zarovná k mezeře nejblíž středu zahrádky.
 */
export function placeGarden(x, z, roads, blocked, why = null, access = null) {
  const no = (r) => { if (why) why[r] = (why[r] ?? 0) + 1; return []; };
  const near = roads.nearest(x, z, 40);
  if (!near) return no('bez cesty');
  let nx = x - near.px, nz = z - near.pz;
  const l = Math.hypot(nx, nz);
  if (l < 0.5) return no('na ose cesty');
  nx /= l; nz /= l;
  const tx = near.dx, tz = near.dz;
  // fasáda: první bod v domě od okraje cesty směrem k podniku
  let facade = -1;
  for (let d = near.half + 0.5; d <= near.half + FACADE_SEARCH; d += 0.25) {
    if (blocked(near.px + nx * d, near.pz + nz * d)) { facade = d; break; }
  }
  const limit = near.car ? near.half + PASSAGE_CAR : PED_AXIS_CLEAR;
  let rows, d0;
  if (facade > 0) {
    const room = facade - limit;
    // vnější hrana poslední řady (TABLE_HALF za středem stolku) nesmí do průchodu; na úzkém chodníku stojí
    // stolky blíž ke zdi (nejméně WALL_GAP_MIN)
    if (room < WALL_GAP_MIN + TABLE_HALF) return no(near.car ? 'úzký chodník u silnice' : 'úzko u pěší cesty');
    const gap = Math.max(WALL_GAP_MIN, Math.min(WALL_GAP, room - TABLE_HALF));
    rows = Math.min(MAX_ROWS, 1 + Math.floor((room - gap - TABLE_HALF + 1e-6) / ROW_DEPTH));
    d0 = facade - gap; // první řada u fasády, další blíž k cestě
  } else {
    if (blocked(x, z) || l < limit + TABLE_HALF) return no('bez fasády');
    rows = 1; d0 = l;
  }
  const n = 3 + Math.floor(hash(x, z) * (MAX_TABLES - 2));
  // střed podél fasády = průmět podniku; delší strana stolku (dvě židle, lokální +x) leží podél fasády
  const out = [];
  const h = wrap(Math.atan2(tx, tz) - Math.PI / 2);
  const at = (s, d) => [near.px + tx * s + nx * d, near.pz + tz * s + nz * d];
  const s0 = (x - near.px) * tx + (z - near.pz) * tz;
  // přístupy (dveře/podniky) na stejné straně ulice; jejich průmět podél fasády rozhodne, kde zůstane průchod
  const accessS = [];
  if (access) {
    for (let i = 0; i + 1 < access.length; i += 2) {
      const ax = access[i], az = access[i + 1];
      const dn = (ax - near.px) * nx + (az - near.pz) * nz;
      if (dn < 0.5) continue;
      const s = (ax - near.px) * tx + (az - near.pz) * tz;
      if (Math.abs(s - s0) <= (n - 1) / 2 * TABLE_PITCH + TABLE_SPACING + PLANTER_OFFSET) accessS.push(s);
    }
  }
  let targetS = s0;
  if (accessS.length) {
    let best = Infinity;
    for (let i = 0; i + 1 < access.length; i += 2) {
      const ax = access[i], az = access[i + 1];
      const dn = (ax - near.px) * nx + (az - near.pz) * nz;
      if (dn < 0.5) continue;
      const d = Math.hypot(ax - x, az - z);
      if (d < best) { best = d; targetS = (ax - near.px) * tx + (az - near.pz) * tz; }
    }
  }
  // průchod zarovnat k nejbližší staré mezeře mezi sloupci (tam býval volný prostor u dveří)
  const gaps = oldGaps(s0, n);
  let gapS = gaps[0], bestGap = Infinity;
  for (const g of gaps) {
    const d = Math.abs(g - targetS);
    if (d < bestGap - 1e-9 || (Math.abs(d - bestGap) <= 1e-9 && g > gapS)) { bestGap = d; gapS = g; }
  }
  const slots = tableCenters(s0, n, gapS);
  const pieces = [];
  for (let r = 0; r < rows; r++) {
    const d = d0 - r * ROW_DEPTH;
    for (let i = 0; i < n; i++) {
      const [px, pz] = at(slots[i], d);
      if (blocked(px, pz) || onRoad(roads, px, pz)) continue;
      pieces.push([px, pz, K.cafe_table, h, r, i]);
    }
  }
  if (pieces.length < 2) return no('stolky v domě nebo na silnici');
  for (const p of pieces) {
    out.push(r1(p[0]), r1(p[1]), p[2], p[3]);
    // slunečník nad každým druhým stolkem první řady, těsně u okraje stolku (ne uprostřed průchodu)
    if (p[4] === 0 && p[5] % 2 === 0 && p[5] < n - 1) {
      const s = slots[p[5]] + TABLE_LENGTH / 2 + PARASOL_EDGE;
      const [px, pz] = at(s, d0);
      if (!blocked(px, pz)) out.push(r1(px), r1(pz), K.parasol, h);
    }
  }
  // truhlíky na koncích zahrádky na straně průchodu, ve stejné hloubce jako poslední řada stolků;
  // truhlík nesmí stát v průchodu před dveřmi podniku
  if (facade > 0) {
    const d = d0 - (rows - 1) * ROW_DEPTH;
    for (const e of [-1, 1]) {
      const s = (e < 0 ? slots[0] : slots[n - 1]) + e * PLANTER_OFFSET;
      if (accessS.some((a) => Math.abs(a - s) < PLANTER_CLEAR)) continue;
      const [px, pz] = at(s, d);
      if (!blocked(px, pz) && !onRoad(roads, px, pz)) out.push(r1(px), r1(pz), K.planter, h);
    }
  }
  return out;
}

/** bod na vozovce aut nebo kolejích (ne na chodníku) */
function onRoad(roads, x, z) {
  const n = roads.nearest(x, z, 12, (s) => s[5]);
  return !!n && n.d < n.half + 0.3;
}

const PLAYER_RADIUS = 0.35;
export const ACCESS_REACH = 45;

// Chodník je buď zakreslená pěší cesta, nebo volný pruh na straně dveří u vozovky.
function accessPaths(access, roads, ax, az) {
  const paths = [];
  for (let i = 0; i + 1 < access.length; i += 2) {
    const x = access[i], z = access[i + 1];
    const near = roads.nearest(x, z, ACCESS_REACH);
    if (!near) continue;
    const inset = near.car ? near.half + PASSAGE_CAR / 2 : 0;
    const step = Math.max(0, near.d - inset) / (near.d || 1) / 2;
    const dx = (near.px - x) * step, dz = (near.pz - z) * step;
    const mx = x + dx, mz = z + dz;
    paths.push({ u: mx * ax + mz * az, v: mz * ax - mx * az, du: dx * ax + dz * az, dv: dz * ax - dx * az });
  }
  return paths;
}

/** Průnik úsečky s kolizním obdélníkem rozšířeným o poloměr hráče. */
function blocksAccess(paths, x, z, ax, az, halfLength, halfDepth) {
  const u = x * ax + z * az, v = z * ax - x * az;
  const hu = halfLength + PLAYER_RADIUS, hv = halfDepth + PLAYER_RADIUS;
  return paths.some(p => {
    const a = p.u - u, b = p.v - v, du = Math.abs(p.du), dv = Math.abs(p.dv);
    return Math.abs(a) <= hu + du && Math.abs(b) <= hv + dv &&
      Math.abs(a * p.dv - b * p.du) <= hu * dv + hv * du;
  });
}

/**
 * Zakreslená zahrádka (obrys `leisure=outdoor_seating`): stolky v mřížce po TABLE_PITCH × ROW_DEPTH uvnitř obrysu,
 * natočené podél nejdelší strany, slunečník u každého druhého; nejvýš 40 stolků. Vrací kusy [x, z, druh, h, …].
 * access: souřadnice [x, z, …] dveří a vstupů k podnikům. Dřív než se kus zapíše, musí zůstat volný průchod k cestě.
 */
export function fillGarden(ring, roads, blocked, access = []) {
  let best = 0, ax = 1, az = 0;
  for (let i = 0; i + 3 < ring.length; i += 2) {
    const dx = ring[i + 2] - ring[i], dz = ring[i + 3] - ring[i + 1], l = Math.hypot(dx, dz);
    if (l > best) { best = l; ax = dx / l; az = dz / l; }
  }
  const bx = -az, bz = ax;
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (let i = 0; i < ring.length; i += 2) {
    const u = ring[i] * ax + ring[i + 1] * az, v = ring[i] * bx + ring[i + 1] * bz;
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
  }
  const h = wrap(Math.atan2(ax, az) - Math.PI / 2), out = [];
  const paths = accessPaths(access, roads, ax, az);
  // Rozměry kolizních obdélníků z FURN_FOOT. Testujeme skutečný zaokrouhlený střed.
  const tableBlocks = (x, z) => blocksAccess(paths, r1(x), r1(z), ax, az, TABLE_LENGTH / 2, 0.36);
  const parasolBlocks = (x, z) => blocksAccess(paths, r1(x), r1(z), ax, az, 0.06, 0.06);
  let n = 0, k = 0;
  for (let v = v0 + ROW_DEPTH / 2; v <= v1 - ROW_DEPTH / 2 + 1e-6 && n < 40; v += ROW_DEPTH, k++) {
    let j = 0;
    for (let u = u0 + TABLE_PITCH / 2; u <= u1 - TABLE_PITCH / 2 + 1e-6 && n < 40; u += TABLE_PITCH, j++) {
      const x = ax * u + bx * v, z = az * u + bz * v;
      if (!inRing(x, z, ring) || blocked(x, z) || onRoad(roads, x, z) || tableBlocks(x, z)) continue;
      out.push(r1(x), r1(z), K.cafe_table, h);
      n++;
      if ((j + k) % 2 === 0) {
        const px = x + ax * TABLE_PITCH / 2, pz = z + az * TABLE_PITCH / 2;
        if (inRing(px, pz, ring) && !blocked(px, pz) && !parasolBlocks(px, pz)) out.push(r1(px), r1(pz), K.parasol, h);
      }
    }
  }
  // malá plocha: aspoň jeden stolek uprostřed
  if (!n) {
    let cx = 0, cz = 0, m = 0;
    for (let i = 0; i < ring.length; i += 2) { cx += ring[i]; cz += ring[i + 1]; m++; }
    cx /= m; cz /= m;
    if (!blocked(cx, cz) && !onRoad(roads, cx, cz) && !tableBlocks(cx, cz)) out.push(r1(cx), r1(cz), K.cafe_table, h);
  }
  return out;
}

function inRing(x, z, r) {
  let ins = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const xi = r[i], zi = r[i + 1], xj = r[j], zj = r[j + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) ins = !ins;
  }
  return ins;
}
