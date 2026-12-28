// Stěny domů ve vodě (#1408): dveře, výloha a okna přízemí pod hladinou se nekreslí, spodek zdi je kamenný sokl.
// Rozhoduje skutečná hladina před každou osou průčelí, hladina ani břeh se nemění.
import type { AreaRec } from '../data/types';
import { bayCount, packStreet, parterOpenings, PARTER_H, SHOP_WINDOW, snapFacade, STREET_FLAG, streetRise, WINDOW } from './facade';

/** hladina vody v bodě, jen uvnitř vodní plochy */
export type WaterAt = (x: number, z: number) => number | undefined;
/** pole průčelí ve vodě: rozsah po délce průčelí, vrch soklu a vrch zdi bez otvoru (výšky nad patou domu). `as` = posun
 * délky průčelí, ze které se tu zeď kreslí: místo dveří sousední okno, místo zatopeného okna dva kusy zdi mezi okny. Bez něj je zeď hladká. */
export interface FloodCell { u0: number; u1: number; stone: number; plain: number; as?: number;
  /** výška přízemí držená vodorovně, i když chodník podél stěny stoupá */
  flat?: number;
  /** pata zdi nad patou domu (záporná), když dno koryta leží níž, než kam zeď běžně sahá */
  foot?: number;
  /** délka průčelí bez výlohy: pole u vody se kreslí jako obyčejný dům */
  house?: number }

/** jak daleko před stěnou se hledá voda a o kolik musí být hladina nad dnem i nad prahem (m) */
const REACH = [0.5, 1, 1.5, 2], DEPTH = 0.1;
/** nad hladinou je tak vysoko jen kamenný sokl, žádný otvor (m) */
export const CLEAR = 0.8;
/** na stěně, která má vodu blíž než tohle, nejsou dveře ani výloha, i když je práh vysoko (m) */
const BANK = 1.5;
/** dveře se u domu na břehu nekreslí ani nad vodou, když je před nimi terén o tolik níž než práh (m) */
const DROP = 1;
/** pod patou domu (v ≤ 0) kreslí shader holou barvu: podezdívka nad vodou proto leží o SINK výš a chodník s ní, `BED` = jak hluboký terén ji odkryje */
const SINK = 4, FOOT = 0.02, BED = 0.3;
/** o kolik zeď domu sahá pod jeho patu (buildingGeometry.ts) a o kolik má zapustit do dna (m) */
const WALL_FOOT = 3, SET = 0.3;
const NEAR = 2.5;
/** o kolik smí chodník podél soklu stoupnout, než sokl v ose mezi okny odskočí (m) */
const LEDGE = 0.6;

const BAND = 16;
/** totéž co `pointInRing`, hrany jsou ale rozdělené do pásů podle z: dotaz projde jen ty, které mohou bod protnout */
function bandedRing(p: ArrayLike<number>): (x: number, z: number) => boolean {
  const bands = new Map<number, number[]>();
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const from = Math.floor(Math.min(p[i + 1], p[j + 1]) / BAND), to = Math.floor(Math.max(p[i + 1], p[j + 1]) / BAND);
    for (let k = from; k <= to; k++) {
      const list = bands.get(k);
      if (list) list.push(p[i], p[i + 1], p[j], p[j + 1]); else bands.set(k, [p[i], p[i + 1], p[j], p[j + 1]]);
    }
  }
  return (x, z) => {
    const e = bands.get(Math.floor(z / BAND));
    let inside = false;
    if (e) for (let k = 0; k < e.length; k += 4) {
      const xi = e[k], zi = e[k + 1], xj = e[k + 2], zj = e[k + 3];
      if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    }
    return inside;
  };
}

/** Pro dlaždici vybere domy u vody; ostatní hladinu vůbec nehledají. */
export function waterNearHouses(water: readonly AreaRec[], levelAt: WaterAt, minX: number, minZ: number, size: number): (p: ArrayLike<number>) => WaterAt | undefined {
  // domy sahají i přes hranici dlaždice
  const x0 = minX - size, z0 = minZ - size, x1 = minX + 2 * size, z1 = minZ + 2 * size;
  const areas: AreaRec[] = [], edges: number[] = [];
  for (const a of water) {
    if (a.k !== 'water') continue;
    let ax = Infinity, az = Infinity, bx = -Infinity, bz = -Infinity;
    for (let i = 0; i < a.p.length; i += 2) { ax = Math.min(ax, a.p[i]); bx = Math.max(bx, a.p[i]); az = Math.min(az, a.p[i + 1]); bz = Math.max(bz, a.p[i + 1]); }
    if (ax > x1 || bx < x0 || az > z1 || bz < z0) continue;
    areas.push(a);
    for (const r of [a.p, ...(a.holes ?? [])]) for (let i = 0; i < r.length; i += 2) {
      const j = (i + 2) % r.length, px = Math.min(r[i], r[j]), qx = Math.max(r[i], r[j]), pz = Math.min(r[i + 1], r[j + 1]), qz = Math.max(r[i + 1], r[j + 1]);
      if (px <= x1 && qx >= x0 && pz <= z1 && qz >= z0) edges.push(px, pz, qx, qz);
    }
  }
  // obrysy řeky mají tisíce vrcholů: bod mimo obdélník plochy se neprochází
  const boxes = areas.map((a) => {
    const b = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < a.p.length; i += 2) { b[0] = Math.min(b[0], a.p[i]); b[1] = Math.min(b[1], a.p[i + 1]); b[2] = Math.max(b[2], a.p[i]); b[3] = Math.max(b[3], a.p[i + 1]); }
    return b;
  });
  const rings = new Map<ArrayLike<number>, (x: number, z: number) => boolean>();
  const within = (p: ArrayLike<number>, x: number, z: number): boolean => {
    let test = rings.get(p);
    if (!test) rings.set(p, test = bandedRing(p));
    return test(x, z);
  };
  const inside = (x: number, z: number): boolean => areas.some((a, i) => {
    const b = boxes[i];
    return x >= b[0] - 1e-6 && x <= b[2] + 1e-6 && z >= b[1] && z <= b[3] && within(a.p, x, z) && !a.holes?.some((h) => within(h, x, z));
  });
  const at: WaterAt = (x, z) => inside(x, z) ? levelAt(x, z) : undefined;
  return (p) => {
    if (!areas.length) return undefined;
    let ax = Infinity, az = Infinity, bx = -Infinity, bz = -Infinity;
    for (let i = 0; i < p.length; i += 2) { ax = Math.min(ax, p[i]); bx = Math.max(bx, p[i]); az = Math.min(az, p[i + 1]); bz = Math.max(bz, p[i + 1]); }
    ax -= NEAR; az -= NEAR; bx += NEAR; bz += NEAR;
    for (let i = 0; i < edges.length; i += 4) if (edges[i] <= bx && edges[i + 2] >= ax && edges[i + 1] <= bz && edges[i + 3] >= az) return at;
    return inside(p[0], p[1]) ? at : undefined;
  };
}

/**
 * Pole jedné hrany průčelí, u kterých hladina přesahuje práh. `point` vrací bod na stěně v délce `u` od začátku průčelí,
 * `solid` = plášť s vlastním členěním přízemí (panel, kancelář, hala): bez otvorů zůstane celé pole.
 */
export function floodCells(o: { from: number; to: number; run: number; shop: boolean; solid: boolean; base: number; nx: number; nz: number;
  point: (u: number) => [number, number]; ground: (x: number, z: number) => number; water: WaterAt;
  /** dno před stěnou, když ho výškopis nezná (koryto Čertovky) */ bed?: (x: number, z: number) => number }): FloodCell[] {
  const len = snapFacade(o.run), count = bayCount(len), bay = len / count, bedAt = o.bed ?? o.ground, out: FloodCell[] = [], rises: (number | undefined)[] = [];
  const openings = parterOpenings(o.run, false); // výlohu nad vodou nahradí okna domu
  // chodník jako v shaderu: spojnice výšek v rozích, ne terén před osou
  const walk = (u: number): number => { const [x, z] = o.point(u); return streetRise(o.ground(x, z) - o.base); }, r0 = walk(o.from), r1 = walk(o.to);
  for (let i = 0; i < count; i++) {
    const u0 = Math.max(o.from, i ? i * bay : 0), u1 = Math.min(o.to, i === count - 1 ? Infinity : (i + 1) * bay);
    if (u1 - u0 < 1e-3) continue;
    let level = -Infinity, bed = Infinity;
    for (const f of [0.17, 0.5, 0.83]) {
      const [x, z] = o.point((i + f) * bay);
      for (const d of REACH) {
        const px = x + o.nx * d, pz = z + o.nz * d, w = o.water(px, pz), y = bedAt(px, pz);
        bed = Math.min(bed, y);
        if (w !== undefined && w > level && y < w - DEPTH && (d <= BANK || w > o.base)) level = w;
      }
    }
    const f = Math.max(0, Math.min(1, ((i + 0.5) * bay - o.from) / (o.to - o.from))), rise = r0 + (r1 - r0) * f, v = level - o.base;
    const opening = openings[i], door = !o.solid && opening?.y0 === 0, top = rise + PARTER_H; // celé přízemí i s obloukem dveří
    const next = [i + 1, i - 1].find((k) => openings[k] && openings[k].y0 > 0), window = door && next !== undefined ? (next - i) * bay : undefined;
    const wet = level > -Infinity, foot = wet && bed - o.base < SET - WALL_FOOT ? bed - o.base - SET : undefined;
    const add = (c: FloodCell, r: number | undefined): void => {
      if (foot !== undefined) c.foot = foot;
      if (o.shop && !o.solid && wet) c.house = len;
      out.push(c); rises.push(r);
    };
    // sokl sahá CLEAR nad hladinu; `sill` = nejnižší hrana otvoru v poli
    const sill = rise + (opening?.y0 ?? 0), high = Math.max(FOOT, v + CLEAR), low = bed < o.base - BED;
    const steep = door && !o.shop && bed < o.base + rise - DROP;
    if (!wet && !low && !steep) continue;
    if (!wet && o.shop) { add({ u0, u1, stone: FOOT, plain: FOOT }, undefined); continue; }
    // místo dveří okno jako vedle, dokud voda nesahá i k němu
    if (window !== undefined && (wet || steep) && high <= rise + WINDOW.trimSill) {
      add({ u0, u1, stone: Math.min(high, rise + WINDOW.trimSill - 0.05), plain: top, as: window }, rise);
      continue;
    }
    const drowned = o.solid ? v + CLEAR > rise : opening !== undefined && (v + CLEAR > sill || (wet && door));
    // dům s jediným polem dveře nad suchým srázem nahradí hladkou zdí
    if (!wet && steep) { add({ u0, u1, stone: FOOT, plain: top }, rise); continue; }
    if (!drowned) {
      const stone = opening && !o.solid ? Math.min(high, Math.max(FOOT, sill - 0.05)) : high;
      add({ u0, u1, stone, plain: stone }, !o.solid && opening && opening.y0 > 0 ? rise : undefined);
      continue;
    }
    const stone = high, plain = Math.max(stone, top);
    if (o.solid || count < 2) { add({ u0, u1, stone, plain }, o.solid ? undefined : rise); continue; }
    // každá polovina pole ukáže zeď kolem nejbližší meziokenní osy, vedle které nejsou dveře s ostěním
    for (const half of [0, 1]) {
      const mid = (i + 0.25 + half * 0.5) * bay, a = Math.max(u0, half ? (i + 0.5) * bay : u0), b = Math.min(u1, half ? u1 : (i + 0.5) * bay);
      let axis = 0, best = Infinity;
      for (let k = 1; k < count; k++) {
        const far = Math.abs(k * bay - mid) + (openings[k - 1]?.y0 && openings[k]?.y0 ? 0 : 1e3);
        if (far < best) { best = far; axis = k * bay; }
      }
      if (b - a > 1e-3) add({ u0: a, u1: b, stone, plain, as: axis - mid }, rise);
    }
  }
  // skutečný sokl je vodorovný: souvislá řada polí drží nejvyšší přízemí, po LEDGE odskočí
  for (let i = 0; i < out.length;) {
    let low = rises[i], high = low, j = i + 1;
    if (low === undefined || high === undefined) { i++; continue; }
    for (; j < out.length && Math.abs(out[j].u0 - out[j - 1].u1) < 1e-3; j++) {
      const q = rises[j];
      if (q === undefined || Math.max(high, q) - Math.min(low, q) > LEDGE) break;
      low = Math.min(low, q); high = Math.max(high, q);
    }
    const flat = streetRise(high);
    for (; i < j; i++) { const c = out[i]; c.flat = flat; if (c.plain > c.stone) c.plain = Math.max(c.stone, flat + PARTER_H); }
  }
  return out;
}

/** Má výloha v bodě stěny pod sebou vodu, takže ji `floodCells` nahradí zdí? */
export function shopDrowned(x: number, z: number, nx: number, nz: number, ground: (x: number, z: number) => number, water: WaterAt, bed = ground): boolean {
  const sill = ground(x, z) + SHOP_WINDOW.sill;
  return REACH.some((d) => { const px = x + nx * d, pz = z + nz * d, w = water(px, pz); return w !== undefined && (d <= BANK || w + CLEAR > sill) && bed(px, pz) < w - DEPTH; });
}

/** Vrchol stěny: délka průčelí `u`, výška `v` nad patou, kód průčelí `w` a kód fasády `pack` (viz aFac). */
export interface FloodCorner { x: number; y: number; z: number; u: number; v: number; w: number; pack: number;
  /** přesná výška chodníku: `pack` ji nese po čtvrt metru a zaokrouhlení by se řez od řezu sčítalo */
  rise?: number }

const riseOf = (pack: number): number => pack < 0 ? Math.floor(-pack / STREET_FLAG) * 0.25 : 0;
const plainPack = (pack: number): number => pack < 0 ? (-pack - Math.floor(-pack / STREET_FLAG) * STREET_FLAG) / 20 : pack;

function mix(a: FloodCorner, b: FloodCorner, t: number): FloodCorner {
  const m = (p: number, q: number): number => p + (q - p) * t;
  const rise = m(a.rise ?? riseOf(a.pack), b.rise ?? riseOf(b.pack));
  return { x: m(a.x, b.x), y: m(a.y, b.y), z: m(a.z, b.z), u: m(a.u, b.u), v: m(a.v, b.v), w: a.w,
    rise, pack: packStreet(plainPack(a.pack), rise) };
}

/** část mnohoúhelníku s hodnotou nad (`side` 1) nebo pod (−1) mezí */
function clip(poly: FloodCorner[], axis: 'u' | 'v', at: number, side: 1 | -1): FloodCorner[] {
  const out: FloodCorner[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], da = (a[axis] - at) * side, db = (b[axis] - at) * side;
    if (da >= 0) out.push(a);
    if ((da > 0 && db < 0) || (da < 0 && db > 0)) { const c = mix(a, b, da / (da - db)); c[axis] = at; out.push(c); }
  }
  return out;
}

const area = (p: FloodCorner[]): number => {
  let s = 0;
  for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a.u * b.v - b.u * a.v; }
  return Math.abs(s) / 2;
};

/** sousední pole se stejným soklem a bez jiné kresby nad ním jsou jeden kus stěny */
const joined = (cells: readonly FloodCell[]): FloodCell[] => cells.reduce<FloodCell[]>((all, c) => {
  const p = all[all.length - 1];
  if (p && Math.abs(p.u1 - c.u0) < 1e-3 && p.stone === c.stone && p.flat === c.flat && p.foot === c.foot && p.house === c.house && p.plain <= p.stone && c.plain <= c.stone) p.u1 = c.u1;
  else all.push({ ...c });
  return all;
}, []);

/** Rozdělí mnohoúhelník stěny podle polí ve vodě; pořadí vrcholů (přední strana) zůstává. Horní pás pater má výšku fasády
 * posunutou proti patě domu `base` a vlastní práh přízemí, proto zůstane celý. */
export function splitFlooded(poly: FloodCorner[], cells: readonly FloodCell[], base = 0): FloodCorner[][] {
  if (poly.some((c) => Math.abs(c.y - c.v - base) > 0.02)) return [poly];
  const out: FloodCorner[][] = [], add = (p: FloodCorner[]): void => { if (p.length > 2 && area(p) > 1e-6) out.push(p.map((c) => ({ ...c, rise: undefined }))); };
  let rest = poly;
  for (const { u0, u1, stone, plain, as, flat, foot: deep, house } of joined(cells)) {
    if (rest.length < 3) break;
    add(clip(rest, 'u', u0, -1));
    rest = clip(rest, 'u', u0, 1);
    const part = clip(rest, 'u', u1, -1), cell = house === undefined ? part : part.map((c) => ({ ...c, w: house }));
    rest = clip(rest, 'u', u1, 1);
    if (cell.length < 3) continue;
    // Pod chodníkem kreslí shader kamenný sokl, práh dveří je až nad ním. Průčelí nulové délky je omítka bez otvorů.
    const high = Math.ceil(stone * 4) / 4, sink = deep === undefined ? SINK : Math.max(SINK, Math.ceil(-deep) + 1);
    const foot = clip(cell, 'v', stone, -1).map((c) => deep === undefined || c.v > 0.1 - WALL_FOOT ? c : { ...c, y: base + deep, v: deep });
    add(clip(foot, 'v', FOOT, -1).map((c) => ({ ...c, v: c.v + sink, pack: packStreet(plainPack(c.pack), high + sink) })));
    add(clip(foot, 'v', FOOT, 1).map((c) => ({ ...c, pack: packStreet(plainPack(c.pack), high) })));
    const above = clip(cell, 'v', stone, 1).map((c) => flat === undefined ? c : { ...c, rise: flat, pack: packStreet(plainPack(c.pack), flat) });
    if (plain > stone) add(clip(above, 'v', plain, -1).map((c) => as === undefined ? { ...c, w: 0 } : { ...c, u: c.u + as }));
    add(clip(above, 'v', plain, 1));
  }
  add(rest);
  return out;
}
