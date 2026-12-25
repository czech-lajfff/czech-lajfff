// Výklady Ultra podle druhu provozovny a její otevírací doby (docs/ULTRA-POVRCHY.md). Druh a zavírací hodiny ukládá
// do atributů štítů (gableFrames.ts), které zdi s výlohou jinak nevyužijí; síť domů ani trojúhelníky se nemění.
import type { BufferAttribute, BufferGeometry } from 'three';
import type { PoiRec } from '../../data/types';
import type { ShopFront } from '../lampLight';
import { snapFacade } from '../facade';
import { bayOwners, SHOP_PACK_MIN } from '../shopFrontPlan';
import { openSpans, wallU } from '../shopRooms';

export { shopClock } from '../shopHours';

/** pořadí = číslo druhu v datech (tools/shop-kinds.mjs) i v shaderu; nový druh jen na konec, nejvýš 16 */
export const SHOP_KIND = { general: 0, food: 1, clothes: 2, restaurant: 3, bar: 4, pharmacy: 5, books: 6, flowers: 7, hair: 8,
  office: 9, empty: 10, wine: 11, gifts: 12, tech: 13, furniture: 14, cafe: 15 } as const;
/** otevírá v hodinu podle druhu; zavírání má každá provozovna své */
export const OPENS = [9, 7, 10, 11, 16, 8, 9, 8, 9, 9, 99, 12, 10, 9, 10, 8] as const;

/** zavírací doba: 0 = zavřeno, 1–14 = 13–26 h (po půlnoci 24+), 15 = nonstop */
export interface ShopHours { week: number; sat: number; sun: boolean }
export interface ShopInfo extends ShopHours { kind: number; /** rozestavění 0–3 (LOOKS), v datech není */ look?: number; /** velká prodejna se zákazem prodeje o svátcích */ ban?: true }
/** druh 4 b, všední den 4 b, sobota 4 b, neděle otevřeno 1 b, sváteční zákaz 1 b */
export const unpackShop = (code: number): ShopInfo => ({ kind: code & 15, week: (code >> 4) & 15, sat: (code >> 8) & 15, sun: (code & 4096) !== 0, ...(code & 8192 ? { ban: true } : {}) });
/** obvyklé hodiny druhu, když je provozovna v datech nemá; stejná tabulka doplňuje data v tools/shop-kinds.mjs */
export const USUAL: readonly (readonly [week: number, sat: number, sun: 0 | 1])[] = [[6, 1, 0], [8, 8, 1], [7, 6, 1], [11, 11, 1], [13, 14, 1], [6, 1, 0], [6, 1, 0],
  [6, 5, 1], [7, 1, 0], [5, 0, 0], [0, 0, 0], [8, 8, 1], [7, 6, 1], [6, 1, 0], [6, 1, 0], [8, 8, 1]];
export const usual = (kind: number): ShopInfo => ({ kind, week: USUAL[kind][0], sat: USUAL[kind][1], sun: USUAL[kind][2] === 1 });

const BY_POI: Record<string, number> = { shop: 0, mall: 2, cafe: 15, restaurant: 3, fast_food: 3, food_court: 3, pub: 4, bar: 4, bank: 9, pharmacy: 5 };
export interface ShopFile { ids: number[]; codes: number[] }
export type ShopTable = ReadonlyMap<number, ShopInfo>;

/** Rozestavění jednoho druhu: bar má 0–1, pivnice 2–3 (OSM je rozlišuje, druh mají společný), ostatní 0–3. U potravin a oblečení
 *  je 3 jen velká prodejna se svátečním zákazem; vnitřek jejich výlohy na rozestavění nezávisí, shader ji tak pozná bez dalšího bitu. */
const LOOKS = { bar: [0, 1], pub: [2, 3], ban: [3], small: [0, 1, 2], other: [0, 1, 2, 3] } as const;
/** stejné provozovny blíž než tolik metrů mají mít různé rozestavění */
const LOOK_REACH = 40;
const lookCache = new WeakMap<ShopTable, WeakMap<readonly PoiRec[], ReadonlyMap<PoiRec, ShopInfo>>>();

/** Druh, hodiny a rozestavění provozoven dlaždice; každá má jiné než nejbližší provozovny téhož druhu. */
export function shopLooks(pois: readonly PoiRec[], table: ShopTable): ReadonlyMap<PoiRec, ShopInfo> {
  let byPois = lookCache.get(table);
  if (!byPois) lookCache.set(table, byPois = new WeakMap());
  const known = byPois.get(pois);
  if (known) return known;
  const groups = new Map<string, { poi: PoiRec; info: ShopInfo; looks: readonly number[] }[]>(), out = new Map<PoiRec, ShopInfo>();
  for (const poi of pois) {
    if (!(poi.k in BY_POI)) continue;
    const info = { ...(table.get(poi.id) ?? usual(BY_POI[poi.k])) }, banned = info.kind === SHOP_KIND.food || info.kind === SHOP_KIND.clothes,
      set = banned ? info.ban ? 'ban' : 'small' : info.kind !== SHOP_KIND.bar ? 'other' : poi.k === 'pub' ? 'pub' : 'bar', key = `${info.kind}${set}`;
    let group = groups.get(key);
    if (!group) groups.set(key, group = []);
    info.look = LOOKS[set][poi.id % LOOKS[set].length];
    group.push({ poi, info, looks: LOOKS[set] });
    out.set(poi, info);
  }
  for (const group of groups.values()) {
    const near = (a: typeof group[number], b: typeof group[number]): number => (a.poi.x - b.poi.x) ** 2 + (a.poi.z - b.poi.z) ** 2;
    // rozestavění, které mají sousedé co nejdál; při shodě zůstane dosavadní
    const settle = (a: typeof group[number], others: readonly typeof group[number][]): boolean => {
      const cost = [0, 0, 0, 0], was = a.info.look!;
      for (const b of others) { const d2 = near(a, b); if (b !== a && d2 < LOOK_REACH * LOOK_REACH) cost[b.info.look!] += 1 / (d2 + 1) ** 2; }
      for (const l of a.looks) if (cost[l] < cost[a.info.look!] * (1 - 1e-9)) a.info.look = l;
      return a.info.look !== was;
    };
    // postupně od nejbližší k už hotovým, v řadě se tak střídají i dvě rozestavění; pak pár kol oprav
    const done = [group[0]], rest = group.slice(1), gap = rest.map((g) => near(g, group[0]));
    while (rest.length) {
      let i = 0;
      for (let k = 1; k < rest.length; k++) if (gap[k] < gap[i]) i = k;
      const [next] = rest.splice(i, 1);
      gap.splice(i, 1);
      settle(next, done);
      done.push(next);
      for (let k = 0; k < rest.length; k++) gap[k] = Math.min(gap[k], near(rest[k], next));
    }
    for (let round = 0; round < 4 && group.map((g) => settle(g, group)).some(Boolean); round++);
  }
  byPois.set(pois, out);
  return out;
}

/** ID uzlů OSM jsou vzestupně, uložené jako rozdíly */
export function readShops(file: ShopFile): ShopTable {
  let id = 0;
  return new Map(file.ids.map((d, i) => [id += d, unpackShop(file.codes[i])]));
}

/** stejné pravidlo jako v shaderu (facadeShader.ts), pro testy a kontrolu dat */
export function shopOpen(s: ShopInfo, [hour, at]: readonly [number, number]): boolean {
  const day = at % 4;
  if (at >= 4 && s.ban) return false;
  const code = day === 0 ? s.week : day === 2 && !s.sun ? 0 : s.sat;
  const late = 0.1 * ((s.kind * 5 + code) & 3); // 0–18 minut, ať ulice nezhasne naráz
  return code === 15 || (code > 0 && hour >= OPENS[s.kind] - late && hour < 12 + code + late);
}

const float = new Float32Array(1), bits = new Uint32Array(float.buffer);
/** druh pro každé pole výlohy: nejbližší provozovna, jinak neutrální obchod, dárky nebo kancelář; bez `look` je pole bez provozovny */
export function bayShops(ax: number, az: number, dx: number, dz: number, len: number, pois: readonly PoiRec[], table: ShopTable): ShopInfo[] {
  const near: { u: number; off: number; info: ShopInfo }[] = [];
  for (const [p, info] of shopLooks(pois, table)) {
    const x = p.x - ax, z = p.z - az;
    near.push({ u: x * dx + z * dz, off: Math.abs(x * dz - z * dx), info });
  }
  return bayOwners(len, near).map((k) => {
    if (k >= 0) return near[k].info;
    // rušná ulice má výlohy v celém parteru i tam, kde mapa provozovnu nemá
    const h = Math.abs(Math.round(ax * 7 + az * 13)) % 10;
    return usual(h < 5 ? SHOP_KIND.general : h < 7 ? SHOP_KIND.gifts : SHOP_KIND.office);
  });
}

/** 120 bitů do pěti přesných čísel: druhy 2 × 16 b a nad nimi rozestavění 2 × 8 b (aGab.xy), hodiny 3 × 24 b (aGabEnds) */
export function packBays(shops: readonly ShopInfo[]): [number, number, number, number, number] {
  let k0 = 0, k1 = 0, week = 0, sat = 0, sun = 0;
  shops.forEach((s, i) => {
    const cell = (s.kind << (4 * (i & 3))) | ((s.look ?? 0) << (16 + 2 * (i & 3)));
    if (i < 4) k0 |= cell; else k1 |= cell;
    week += s.week * 16 ** i; sat += s.sat * 16 ** i; if (s.sun) sun |= 1 << i;
  });
  const M = 2 ** 24;
  return [k0, k1, week % M, sat % M, Math.floor(week / M) + Math.floor(sat / M) * 256 + sun * 65536];
}

/** doplní výlohám druhy; volá se po addGableFrames, opakování zapíše totéž */
export function addShopKinds(geo: BufferGeometry, pois: readonly PoiRec[], table: ShopTable): number {
  const { position, aFac, aGab, aGabEnds } = geo.attributes as Record<string, BufferAttribute>;
  if (!aGab || !geo.index) return 0;
  const p = position.array, f = aFac.array, at = (i: number): number => wallU(f[i * 4]), idx = geo.index.array, main = aGab.array, ends = aGabEnds.array;
  const walls = new Map<string, { ax: number; az: number; bx: number; bz: number; shops: ShopInfo[]; ids: Set<number> }>();
  for (let t = 0; t < idx.length; t += 3) {
    const v = [idx[t], idx[t + 1], idx[t + 2]], packed = f[v[0] * 4 + 2];
    if (packed < SHOP_PACK_MIN) continue;
    // směr zdi z vrcholů nejdál od sebe podél zdi
    let a = v[0], b = v[1];
    for (const [i, j] of [[v[1], v[2]], [v[0], v[2]]]) if (Math.abs(at(j) - at(i)) > Math.abs(at(b) - at(a))) { a = i; b = j; }
    const du = at(b) - at(a);
    if (Math.abs(du) < 0.05) continue;
    const dx = (p[b * 3] - p[a * 3]) / du, dz = (p[b * 3 + 2] - p[a * 3 + 2]) / du, ax = p[a * 3] - dx * at(a), az = p[a * 3 + 2] - dz * at(a);
    const key = `${packed},${Math.round(ax * 4)},${Math.round(az * 4)},${Math.round(dx * 50)}`;
    let wall = walls.get(key);
    if (!wall) {
      float[0] = packed;
      const len = (bits[0] & 0xfff) * 0.05;
      walls.set(key, wall = { ax, az, bx: ax + dx * len, bz: az + dz * len, shops: bayShops(ax, az, dx, dz, len, pois, table), ids: new Set() });
    }
    for (const i of v) wall.ids.add(i);
  }
  // výlohy bez provozovny si vyberou až po ostatních, jinak než navazující průčelí se stejným druhem
  const taken: { x: number; z: number; kind: number; look: number }[] = [];
  const take = (w: { ax: number; az: number; bx: number; bz: number }, shops: ShopInfo[]): void => {
    const first = shops[0], last = shops[shops.length - 1];
    taken.push({ x: w.ax, z: w.az, kind: first.kind, look: first.look! }, { x: w.bx, z: w.bz, kind: last.kind, look: last.look! });
  };
  const list = [...walls.values()], free = list.filter((w) => w.shops[0].look === undefined);
  for (const w of list) if (w.shops[0].look !== undefined) take(w, w.shops);
  for (const w of free) {
    const used = new Set(taken.filter((s) => s.kind === w.shops[0].kind && Math.min((s.x - w.ax) ** 2 + (s.z - w.az) ** 2, (s.x - w.bx) ** 2 + (s.z - w.bz) ** 2) < 9).map((s) => s.look));
    const start = Math.abs(Math.round(w.ax * 3 + w.az * 5)) & 3, look = [0, 1, 2, 3].map((i) => (start + i) & 3).find((l) => !used.has(l)) ?? start;
    w.shops = w.shops.map((s) => ({ ...s, look }));
    take(w, w.shops);
  }
  for (const w of list) {
    const data = packBays(w.shops);
    // los domu (addHouseDraws) uhne hodinám do aGab.z, o jedna větší; opakované volání už ho nepřepíše
    for (const i of w.ids) { if (!main[i * 4 + 2]) main[i * 4 + 2] = ends[i * 3] + 1; main[i * 4] = data[0]; main[i * 4 + 1] = data[1]; ends[i * 3] = data[2]; ends[i * 3 + 1] = data[3]; ends[i * 3 + 2] = data[4]; }
  }
  if (list.length) aGab.needsUpdate = aGabEnds.needsUpdate = true;
  return list.length;
}

/** Průčelí pro záři na chodníku: jen souvislé úseky, kde je právě otevřeno. */
export const openFronts = (front: ShopFront, shops: readonly ShopInfo[], now: readonly [number, number]): ShopFront[] => openSpans(front, shops.map((s) => shopOpen(s, now)));
/** druhy a hodiny polí průčelí ze seznamu výloh dlaždice */
export function frontShops(f: ShopFront, pois: readonly PoiRec[], table: ShopTable): ShopInfo[] {
  const len = Math.hypot(f.bx - f.ax, f.bz - f.az) || 1;
  // zalomené průčelí dělí na pole shader celé najednou, počátek leží v prodloužení hrany (stejně jako v addShopKinds)
  const dx = (f.bx - f.ax) / len, dz = (f.bz - f.az) / len, start = f.start ?? 0;
  return bayShops(f.ax - dx * start, f.az - dz * start, dx, dz, f.run ? snapFacade(f.run) : len, pois, table);
}

/** Druhy, rozestavění a neděle jsou bity pod sebou. Bez přičtení 0,5: nad 2^23 by se liché číslo zaokrouhlilo na další. Rozbalení ve vertex shaderu: druhy, zavírací doba ve všední den a v sobotu (4 b na pole), otevřené neděle (8 b) a rozestavění (2 b na pole) */
export const shopVertex = /* glsl */ `
vShops = uvec4(0u);
// hodiny jsou až 2^24: interpolované by se pixel od pixelu lišily o jedničku a obsah oken by šuměl, dál proto jde jen los domu
if (vShopPlan != 0u) { vGabEnds = vec3(max(aGab.z - 1.0, 0.0), 0.0, 0.0); vGabK = vec2(0.0); uvec3 e = uvec3(aGabEnds); uvec2 k = uvec2(aGab.xy); vShops = uvec4((k.x & 65535u) | (k.y << 16u), e.x | ((e.z & 255u) << 24u), e.y | (((e.z >> 8u) & 255u) << 24u), (e.z >> 16u) | ((k.x >> 16u) << 8u) | ((k.y >> 16u) << 16u)); }
`;
