// Vnitřek a svícení výloh bez Ultra: otevírací doba nejbližší provozovny, z ní i druh místnosti. Kód se přičítá k délce podél zdi
// (aFac.x) po 256 m, takže dům nemá navíc atribut, trojúhelník ani draw call; ve vertex shaderu se zase odečte.
import type { PoiRec } from '../data/types';
import { bayCount, snapFacade } from './facade';
import type { ShopFront } from './lampLight';
import { ROOM_HOURS } from './shopHours';
import { bayOwners, SHOP_MAX_BAYS, SHOP_PACK_MIN } from './shopFrontPlan';

/** obchod = police a bedny, stůl = restaurace a kavárna, bar = pult a lahve, lékárna = bílé police, služby = pult a závěs */
export const ROOM = { shop: 0, table: 1, bar: 2, pharmacy: 3, office: 4 } as const;
/** krok kódu v metrech, delší než nejdelší průčelí s výlohou (12 bitů po 5 cm) */
export const ROOM_STEP = 256;
/** délka podél zdi bez kódu výlohy */
export const wallU = (x: number): number => x < ROOM_STEP - 1 ? x : x - Math.floor((x + 0.5) / ROOM_STEP) * ROOM_STEP;
/** otevírací doba (ROOM_HOURS) kategorie, když ji provozovna v datech nemá */
const BY_POI: Record<string, number> = { shop: 0, mall: 8, cafe: 6, restaurant: 9, fast_food: 7, food_court: 7, pub: 12, bar: 12, bank: 15, pharmacy: 13 };
export interface RoomShop { x: number; z: number; /** pořadí v ROOM_HOURS, určuje i druh místnosti */ hours: number }
/** Provozovny dlaždice s otevírací dobou; `line` = jedna šestnáctková číslice na provozovnu ve stejném pořadí (shopHours.json). */
export function roomShops(pois: readonly Pick<PoiRec, 'x' | 'z' | 'k'>[], line = ''): RoomShop[] {
  const own = pois.filter((p) => p.k in BY_POI), known = line.length === own.length; // jiný počet = jiná verze dlaždice
  return own.map((p, i) => ({ x: p.x, z: p.z, hours: known ? parseInt(line[i], 16) : BY_POI[p.k] }));
}
/** otevírací doba každého pole výlohy podle nejbližší provozovny */
export function bayRooms(ax: number, az: number, dx: number, dz: number, len: number, shops: readonly RoomShop[]): number[] {
  const near = shops.map((p) => {
    const x = p.x - ax, z = p.z - az;
    return { u: x * dx + z * dz, off: Math.abs(x * dz - z * dx) };
  });
  // výloha na rušné ulici bez provozovny v mapě: obchod, dárky nebo služby jako v Ultra (bayShops)
  const h = Math.abs(Math.round(ax * 7 + az * 13)) % 10, spare = h < 5 ? 0 : h < 7 ? 1 : 15;
  return bayOwners(len, near).map((k) => k < 0 ? spare : shops[k].hours);
}

/** Dvě otevírací doby a poslední pole první z nich, vybrané tak, aby nesedělo co nejméně polí: první + 16 · druhá + 256 · pole. */
export function packRooms(rooms: readonly number[]): number {
  let best = 0, miss = Infinity;
  for (let last = 0; last < Math.max(1, rooms.length - 1); last++) for (const a of new Set(rooms)) for (const b of new Set(rooms)) {
    const m = rooms.reduce((n, k, i) => n + (k === (i <= last ? a : b) ? 0 : 1), 0);
    if (m < miss) { miss = m; best = a + 16 * b + 256 * last; }
  }
  return best;
}
export const roomAt = (code: number, bay: number): number => bay <= code >> 8 ? code & 15 : (code >> 4) & 15;

/** Kód hrany ze seznamu výloh dlaždice; pole jdou přes celé zalomené průčelí, stejně jako frontShops v Ultra. */
export function frontRooms(f: ShopFront, shops: readonly RoomShop[]): number {
  const l = Math.hypot(f.bx - f.ax, f.bz - f.az) || 1, dx = (f.bx - f.ax) / l, dz = (f.bz - f.az) / l, start = f.start ?? 0;
  return packRooms(bayRooms(f.ax - dx * start, f.az - dz * start, dx, dz, f.run ? snapFacade(f.run) : l, shops));
}
/** Je pole výlohy otevřené? Stejné pravidlo má `roomOpenGlsl`. */
export function roomOpen(mask: number, code: number, bay: number, len: number): boolean {
  const hours = roomAt(code, bay), late = (Math.round(len * 20) + hours) & 1;
  return ((mask >> (hours + 16 * late)) & 1) === 1;
}
/** Souvislé otevřené úseky hrany pro záři na chodníku. */
export function openSpans(front: ShopFront, open: readonly boolean[]): ShopFront[] {
  const out: ShopFront[] = [], n = open.length, dx = front.bx - front.ax, dz = front.bz - front.az, len = Math.hypot(dx, dz) || 1, start = front.start ?? 0, bay = (front.run ?? len) / n;
  for (let i = 0; i < n; i++) {
    if (!open[i]) continue;
    const from = i;
    while (i + 1 < n && open[i + 1]) i++;
    // pole jdou přes celé průčelí, hrana domu je jeho část
    const a = Math.max(0, (from * bay - start) / len), b = Math.min(1, i + 1 === n ? 1 : ((i + 1) * bay - start) / len);
    if (b > a) out.push({ ...front, ax: front.ax + dx * a, az: front.az + dz * a, bx: front.ax + dx * b, bz: front.az + dz * b });
  }
  return out;
}
/** Záře bez Ultra: otevřené části hrany podle jejího kódu a bitů openRooms. */
export function openRoomFronts(front: ShopFront, mask: number): ShopFront[] {
  const len = snapFacade(front.run ?? Math.hypot(front.bx - front.ax, front.bz - front.az));
  return openSpans(front, Array.from({ length: Math.min(SHOP_MAX_BAYS, bayCount(len)) }, (_, i) => roomOpen(mask, front.rooms ?? 0, i, len)));
}

const float = new Float32Array(1), bits = new Uint32Array(float.buffer);
/** Zapíše otevírací doby do hotové sítě domů; volá se jednou, hned po stavbě ve workeru. Vrací počet průčelí. */
export function addShopRooms(geo: { position: ArrayLike<number>; extra: Float32Array; index: ArrayLike<number> }, shops: readonly RoomShop[]): number {
  const { position: p, extra: f, index } = geo, codes = new Map<string, number>(), add = new Map<number, number>();
  for (let t = 0; t < index.length; t += 3) {
    const v = [index[t], index[t + 1], index[t + 2]], packed = f[v[0] * 4 + 2];
    if (packed < SHOP_PACK_MIN) continue;
    // směr zdi z vrcholů nejdál od sebe podél zdi
    let a = v[0], b = v[1];
    for (const [i, j] of [[v[1], v[2]], [v[0], v[2]]]) if (Math.abs(f[j * 4] - f[i * 4]) > Math.abs(f[b * 4] - f[a * 4])) { a = i; b = j; }
    const du = f[b * 4] - f[a * 4];
    if (Math.abs(du) < 0.05) continue;
    const dx = (p[b * 3] - p[a * 3]) / du, dz = (p[b * 3 + 2] - p[a * 3 + 2]) / du, ax = p[a * 3] - dx * f[a * 4], az = p[a * 3 + 2] - dz * f[a * 4];
    const key = `${packed},${Math.round(ax * 4)},${Math.round(az * 4)},${Math.round(dx * 50)}`;
    let code = codes.get(key);
    if (code === undefined) {
      float[0] = packed;
      codes.set(key, code = packRooms(bayRooms(ax, az, dx, dz, (bits[0] & 0xfff) * 0.05, shops)));
    }
    if (code) for (const i of v) add.set(i, code);
  }
  for (const [i, code] of add) f[i * 4] += code * ROOM_STEP;
  return codes.size;
}

/** ve vertex shaderu u průčelí s výlohou: kód do horních bitů plánu, délka zpět na metry */
export const roomVertex = /* glsl */ `float roomCode = floor((aFac.x + 0.5) / ${ROOM_STEP}.0);
  vShopPlan |= uint(roomCode) << 20u;
  wallU -= roomCode * ${ROOM_STEP}.0;`;

/** Vlastní geometrie výkladce: aFac.z, jen se záporným v (u kostelů je v kladné).
 * aFac.xy = poloha za sklem (x, -1 - výška), aFac.w = index v ROOM_HOURS. */
export const DINING_PANE = -701;
/** Vlastní tabule. Patra mají z = MODEL_PANE a y = −číslo řady.
 * Výloha používá běžný plán v z pro addShopRooms a y = MODEL_PANE − číslo pole. */
export const MODEL_PANE = -702;
/** Ručně barvené sklo, které má používat společné svícení jen v noční variantě. */
export const NIGHT_MODEL_PANE = -704;
/** Sloupec noční tabule od této hodnoty: velké řadové průčelí svítí tlumeně a jen zčásti (Buildings.ts). */
export const SOFT_PANE = 1000;
export const diningRoomGLSL = /* glsl */ `vec3 diningRoom(vec2 back, float inside, float r) {
  vec3 room;
  float tx = abs(fract(back.x / 1.35 + 0.5 * floor(r * 2.0)) - 0.5) * 1.35, ty = back.y;
  room = mix(vec3(0.30, 0.17, 0.09), vec3(0.50, 0.42, 0.31), step(1.12, ty));
  float chair = step(abs(tx - 0.56), 0.05) * step(ty, 1.02) + step(abs(tx - 0.50), 0.11) * step(0.86, ty) * step(ty, 1.02);
  room = mix(room, vec3(0.13, 0.08, 0.05), inside * min(1.0, chair));
  room = mix(room, vec3(0.62, 0.58, 0.50), inside * step(tx, 0.40) * step(0.72, ty) * step(ty, 0.80));
  room = mix(room, vec3(0.10, 0.07, 0.05), inside * step(tx, 0.03) * step(ty, 0.72));
  float shade = 2.42 - ty;
  room = mix(room, vec3(0.75, 0.50, 0.22), inside * step(0.0, shade) * step(shade, 0.22) * step(tx, 0.05 + 0.6 * shade));
  room = mix(room, vec3(0.08), inside * step(tx, 0.012) * step(2.42, ty));
  return room;
}`;

/** Kód pole a jeho svícení: výloha, mezipatro nad ní i chodník se ptají stejně (roomOpen). */
export const roomOpenGlsl = /* glsl */ `
uint roomHours(float bi) { return (vShopPlan >> (uint(bi) <= vShopPlan >> 28u ? 20u : 24u)) & 15u; }
bool roomOpenHours(int hours, float len) { return ((uRoomsOpen >> (hours + 16 * ((int(len * 20.0 + 0.5) + hours) & 1))) & 1) == 1; }
bool roomOpen(float bi, float len) { return roomOpenHours(int(roomHours(bi)), len); }`;
/** Po zavření zůstane u části podniků tlumené světlo, ve všech oknech stejné. */
export const roomLit = /* glsl */ `float own = bh(vec3(float(roomHours(bi)) + 0.5, 3.0, len));
        lit = isWin * (1.0 - frame) * (roomOpen(bi, len) ? 0.45 : step(0.5, fract(own * 7.31)) * 0.07);`;

/** `room` = barva zadní roviny v bodě `back` (m od osy pole a nad podlahou); `stock` = bod patří výloze, ne dveřím */
export const roomFragment = /* glsl */ `const uint kinds[16] = uint[16](${ROOM_HOURS.map((h) => `${h.room}u`).join(', ')});
        uint roomKind = kinds[roomHours(bi)];
        float inside = step(abs(back.x), bay * 0.37) * (1.0 - isDoor) * broad, item = 0.0;
        vec3 room;
        if (roomKind == 1u) { // jídelna: světlá stěna s obložením, stolky, opěradla a lampy nad nimi
          room = diningRoom(back, inside, r);
        } else if (roomKind == 2u) { // bar: tmavá stěna, dvě police lahví a pult
          room = vec3(0.19, 0.11, 0.07);
          float row = (back.y - 1.42) / 0.46, slot = back.x * 8.0 + r;
          item = fract(floor(slot) * 0.618 + floor(row) * 0.38 + r);
          float rows = inside * step(0.0, row) * step(row, 2.0), neck = step(0.42, fract(row));
          float bottle = step(abs(fract(slot) - 0.5), mix(0.30, 0.11, neck)) * step(fract(row), 0.58 + 0.12 * item) * step(0.12, item);
          room = mix(room, item < 0.4 ? vec3(0.12, 0.27, 0.15) : item < 0.75 ? vec3(0.46, 0.24, 0.08) : vec3(0.48, 0.52, 0.50), rows * bottle);
          room = mix(room, vec3(0.36, 0.23, 0.13), rows * step(fract(row), 0.07));
          room = mix(room, vec3(0.25, 0.14, 0.08) * (0.8 + 0.2 * step(0.06, fract(back.x * 1.8))), inside * step(back.y, 1.06));
          room = mix(room, vec3(0.45, 0.30, 0.17), inside * step(1.06, back.y) * step(back.y, 1.12));
          // za sklem dveří je vidět konec pultu a dvě lampy
          float entry = isDoor * broad, lamp = abs(abs(back.x) - 0.32), hood = 2.18 - back.y;
          room = mix(room, vec3(0.115, 0.066, 0.04) * (0.8 + 0.2 * step(0.06, fract(back.x * 2.6))), entry * step(back.y, 1.06));
          room = mix(room, vec3(0.45, 0.30, 0.17), entry * step(1.06, back.y) * step(back.y, 1.13));
          room = mix(room, vec3(0.75, 0.50, 0.22), entry * step(0.0, hood) * step(hood, 0.20) * step(lamp, 0.04 + 0.55 * hood));
          room = mix(room, vec3(0.06), entry * step(lamp, 0.012) * step(2.18, back.y));
        } else if (roomKind == 3u) { // lékárna: světlá stěna, bílé police a drobné krabičky
          room = vec3(0.50, 0.55, 0.53);
          float row = (back.y - 0.62) / 0.40, slot = back.x * 6.5 + r;
          item = fract(floor(slot) * 0.618 + floor(row) * 0.38 + r);
          float rows = inside * step(0.0, row) * step(row, 5.0);
          float boxes = step(abs(fract(slot) - 0.5), 0.40) * step(fract(row), 0.34 + 0.26 * item) * step(0.15, item);
          room = mix(room, item < 0.45 ? vec3(0.66, 0.70, 0.70) : item < 0.72 ? vec3(0.30, 0.55, 0.42) : vec3(0.32, 0.46, 0.62), rows * boxes);
          room = mix(room, vec3(0.76, 0.78, 0.77), rows * step(fract(row), 0.10));
        } else if (roomKind == 4u) { // služby: pult a po stranách závěs
          room = mix(vec3(0.42, 0.40, 0.36), vec3(0.33, 0.27, 0.20), step(back.y, 1.08));
          room = mix(room, vec3(0.55, 0.52, 0.46), inside * step(1.04, back.y) * step(back.y, 1.12));
          float fold = 0.5 + 0.5 * sin(back.x * 34.0);
          room = mix(room, vec3(0.50, 0.49, 0.45) * (0.72 + 0.28 * fold * fine), step(bay * 0.20, abs(back.x)) * (1.0 - isDoor));
        } else { // obchod: tři police zboží, dole bedny; za sklem dveří totéž drobněji, aby se do nich vešly aspoň tři kusy vedle sebe
          float entry = isDoor * broad, row = (back.y - 0.62) / 0.74, wide = step(row, 1.0), slot = back.x * mix(mix(2.9, 1.7, wide), 4.4, entry) + r;
          item = fract(floor(slot) * 0.618 + floor(row) * 0.38 + r);
          float goods = step(abs(fract(slot) - 0.5), mix(0.18 + 0.20 * item, 0.42, wide)) * step(fract(row), mix(0.32 + 0.44 * item, 0.40, wide));
          float rows = (inside + entry) * step(0.0, row) * step(row, 2.9);
          room = vec3(0.26, 0.20, 0.14);
          vec3 crate = vec3(0.42, 0.29, 0.16) * (0.75 + 0.25 * step(0.3, fract(back.y * 8.0)));
          room = mix(room, mix(mix(vec3(0.58, 0.25, 0.11), vec3(0.25, 0.49, 0.44), item), crate, wide), rows * goods);
          room = mix(room, vec3(0.12, 0.09, 0.07), rows * step(fract(row), 0.09));
        }
        room *= 0.65 + 0.35 * smoothstep(0.5, 2.7, back.y);
        room *= mix(1.0, 0.50, step(bay * 0.40, abs(back.x)));`;
