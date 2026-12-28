// Úseky hladiny Vltavy mezi jezy (#31) ve hře: maska řeky s indexem úseku a výškou hladiny, rozdělení
// trojúhelníků vody podél jezů a geometrie přepadu. Bez three.js (testovatelné v Node, sdílí Terrain i Environment).
import type { AreaRec } from '../data/types';
import { RIVER_CELL, waterRaster, labelRaster, gridSize, extendLine } from './riverPools.mjs';
import { pointInRing } from '../core/util';
import type { SparseRaster } from './sparseRaster.mjs';

type Rect = { minX: number; minZ: number; maxX: number; maxZ: number };

/**
 * Osa umělého slalomového kanálu v Troji, od horního vtoku k dolnímu výtoku (lokální ENU metry).
 * Body jsou odvozené ze středu vodního polygonu OSM way/172484551; obrys v mapových datech se proto
 * nemění. Městský turistický portál potvrzuje vodní slalom a rafting; délku, šířku a spád uvádí
 * přehled centra. OSM je pod ODbL (atribuce je v public/data/LICENSE-DATA.md).
 */
export const TROJA_CHANNEL_AXIS: readonly (readonly [number, number])[] = [
  [480, -2786], [411, -2797], [323, -2814], [245, -2835], [173, -2856], [90, -2887], [75, -2898],
];
export const TROJA_CHANNEL_WIDTH_M = 12;
export const TROJA_CHANNEL_LENGTH_M = 410;
export const TROJA_CHANNEL_DROP_M = 3.6;
export const TROJA_COMPETITION_LENGTH_M = 300;

/** Zjednodušený proud v korytě: rychlost roste s podílem skutečného spádu; lodí lze pádlujícím vstupem korigovat. */
export function trojaCurrentSpeed(progress: number): number {
  const p = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
  return 1.1 + Math.sqrt(2 * 9.81 * TROJA_CHANNEL_DROP_M * p) * 0.18;
}

/** Nízký profil stojatých vln v měřených peřejích, v metrech; čas posouvá jemné vlnění po proudu. */
export function trojaWaveHeight(distance: number, time: number): number {
  if (!Number.isFinite(distance) || !Number.isFinite(time)) return 0;
  const centres = [48, 101, 166, 229, 286, 352];
  let crest = 0;
  for (let i = 0; i < centres.length; i++) {
    const d = (distance - centres[i] - (time * (0.55 + i * 0.025))) / 5.2;
    crest = Math.max(crest, Math.exp(-d * d) * (i % 2 ? 0.18 : 0.14));
  }
  return crest + Math.sin(distance * 1.8 - time * 3.2) * 0.025;
}

/** public/data/river.json (OSM) spojený s výškami z river-levels.json (DMR 5G), viz `joinRiver` v riverPools.mjs */
export interface RiverData {
  /** nadmořská výška y = 0 (hladina pod Staroměstským jezem), stejná jako TerrainData.waterLevelAsl */
  datum: number;
  bbox: Rect;
  /** buňka rastru úseků (m) */
  cell: number;
  /** úseky po proudu: level = hladina v m nad y = 0 */
  pools: { id: string; name: string; level: number; asl: number; dem: number | null; seeds: [number, number][] }[];
  /** jezy, vrata komor a ruční přepážky (lomené čáry, ext = prodloužení konců v m) */
  cuts: { name: string; kind: 'weir' | 'lock'; ext: number; p: number[]; /** kratší prodloužení začátku a konce (m), viz shoreReach */ reach?: [number, number] }[];
}

/**
 * Maska řeky: 0 = souš nebo voda mimo řeku (rybníky, tůně), k = úsek k − 1. Stejná mřížka a algoritmus
 * jako v pipeline (src/world/riverPools.mjs), takže úseky odpovídají vyhloubenému terénu.
 * Bez river.json (starší data) je celá voda v úrovni Vltavy jeden úsek v y = 0 (dřívější chování).
 */
export class RiverMask {
  /** hodnoty buněk (0 = není řeka, k = úsek k − 1); paměť jen v blocích, kde řeka je */
  readonly grid: SparseRaster;
  private full?: WeakRef<Uint8Array>;
  readonly nx: number;
  readonly nz: number;
  readonly bbox: Rect;
  readonly cell: number;
  /** hladina podle hodnoty buňky (index 0 nepoužitý) */
  readonly levels = new Float32Array(256);
  /** běžné hladiny; povodeň mění jen `levels` */
  readonly baseLevels = new Float32Array(256);
  readonly pools: RiverData['pools'];
  readonly cuts: RiverData['cuts'];
  /** Přesné hladiny komor a rejd u vrat; původní rastr zůstává pro břehy a mosty. */
  lockLevelAt?: (x: number, z: number) => number | undefined;
  /** Úsek, jehož hladina sahá za masku až ke břehu (shoreWater.ts); tam se brodí, neplave. */
  shoreAt?: (x: number, z: number) => number;
  /** Úsek, jehož hladina se v bodě kreslí uvnitř obrysu, i když ho hrubá maska vynechala (shoreWater.ts). */
  rimAt?: (x: number, z: number) => number;

  /** Přesný obrys úzkého koryta (canal.ts): je bod ve vodě? `undefined` = platí rastr. */
  exact?: (x: number, z: number) => boolean | undefined;

  constructor(areas: AreaRec[], river: RiverData | null, fallbackBbox: Rect, fallbackRiverAreas?: AreaRec[]) {
    if (river) {
      this.bbox = river.bbox;
      this.cell = river.cell || RIVER_CELL;
      const mask = waterRaster(this.bbox, this.cell, areas.filter((a) => a.k === 'water'));
      const seeds = river.pools.flatMap((p, k) => p.seeds.map(([x, z]) => ({ x, z, pool: k })));
      const r = labelRaster(mask, this.bbox, this.cell, river.cuts, seeds);
      if (r.leaks.length || r.missing.length) console.warn('river.json: úseky řeky neodpovídají datům', r.leaks, r.missing);
      this.grid = r.grid;
      river.pools.forEach((p, k) => { this.levels[k + 1] = this.baseLevels[k + 1] = p.level; });
      this.pools = river.pools;
      const water = areas.filter((a) => a.k === 'water');
      this.cuts = river.cuts.map((c) => (c.kind === 'weir' ? { ...c, reach: shoreReach(c, water) } : c));
    } else {
      this.bbox = fallbackBbox;
      this.cell = RIVER_CELL;
      this.grid = waterRaster(this.bbox, this.cell, fallbackRiverAreas ?? areas);
      this.pools = [{ id: 'vltava', name: 'Vltava', level: 0, asl: 0, dem: null, seeds: [] }];
      this.cuts = [];
    }
    const g = gridSize(this.bbox, this.cell);
    this.nx = g.nx;
    this.nz = g.nz;
  }

  /**
   * Plné pole hodnot po řádcích, jen ke čtení. Skládá se na vyžádání a hra ho nedrží (pro celou Prahu
   * má desítky MB); na jednotlivé buňky se ptej přes `pool` nebo `grid`.
   */
  get labels(): Uint8Array {
    let full = this.full?.deref();
    if (!full) this.full = new WeakRef(full = this.grid.dense());
    return full;
  }

  /** hodnota buňky (0 = není řeka, k = úsek k − 1) */
  pool(x: number, z: number): number {
    const wet = this.exact?.(x, z);
    if (wet !== undefined) return wet ? this.poolNear(x, z) : 0;
    const ix = Math.floor((x - this.bbox.minX) / this.cell), iz = Math.floor((z - this.bbox.minZ) / this.cell);
    if (ix < 0 || iz < 0 || ix >= this.nx || iz >= this.nz) return 0;
    return this.grid.at(ix, iz);
  }

  isWater(x: number, z: number): boolean { return this.pool(x, z) > 0; }

  /** hladina řeky v bodě (mimo řeku 0) */
  levelAt(x: number, z: number, pool = this.pool(x, z)): number { return pool ? this.lockLevelAt?.(x, z) ?? this.levels[pool] : 0; }

  /** úsek, ve kterém se v bodě plave: maska a k ní úzké okraje hladiny, které její buňky vynechaly */
  swimPool(x: number, z: number): number { return this.pool(x, z) || (this.rimAt?.(x, z) ?? 0); }

  /** hladina v pásu mezi maskou a břehem, kde se dá brodit; jinde a za povodně (tam platí zaplavení) undefined */
  shoreLevel(x: number, z: number): number | undefined {
    const pool = this.shoreAt?.(x, z);
    return pool && !this.pool(x, z) && this.levels[pool] <= this.baseLevels[pool] + 0.05 ? this.levels[pool] : undefined;
  }

  /** hladina nad tím, kdo stojí na dně: v pásu u břehu i na mělčině v masce; v komorách undefined */
  wadeLevel(x: number, z: number): number | undefined {
    const pool = this.swimPool(x, z);
    return pool ? this.lockLevelAt?.(x, z) === undefined ? this.levels[pool] : undefined : this.shoreLevel(x, z);
  }

  /** úsek v okolí bodu (nejbližší buňka řeky do r buněk, po prstencích; 0 = nic) */
  poolNear(x: number, z: number, r = 3): number {
    const ix = Math.floor((x - this.bbox.minX) / this.cell), iz = Math.floor((z - this.bbox.minZ) / this.cell);
    for (let d = 0; d <= r; d++)
      for (let dz = -d; dz <= d; dz++)
        for (let dx = -d; dx <= d; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== d) continue;
          const x2 = ix + dx, z2 = iz + dz;
          if (x2 < 0 || z2 < 0 || x2 >= this.nx || z2 >= this.nz) continue;
          const v = this.grid.at(x2, z2);
          if (v) return v;
        }
    return 0;
  }
}

/** vzdálenost bodu od lomené čáry */
function lineDistance(p: ArrayLike<number>, x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], t = Math.max(0, Math.min(1, ((x - p[i]) * dx + (z - p[i + 1]) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - p[i] - dx * t, z - p[i + 1] - dz * t));
  }
  return best;
}

/**
 * Prodloužení jezu se zakousne do břehu, ale úzký pilíř nesmí přejít: za ním je jiná voda (nátok elektrárny v Troji) a řez by
 * v ní udělal přepad. Kde čára po souši znovu vstoupí do vody, končí uprostřed té souše.
 */
function shoreReach(cut: RiverData['cuts'][number], water: readonly AreaRec[]): [number, number] {
  const p = cut.p, n = p.length, ext = cut.ext ?? 6;
  const wet = (x: number, z: number) => water.some((a) => pointInRing(x, z, a.p) && !(a.holes ?? []).some((h) => pointInRing(x, z, h)));
  const end = (x: number, z: number, bx: number, bz: number): number => {
    const l = Math.hypot(x - bx, z - bz) || 1, tx = (x - bx) / l, tz = (z - bz) / l;
    let dry = -1;
    for (let s = 0.5; s <= ext; s += 0.5) {
      const w = wet(x + tx * s, z + tz * s);
      if (!w && dry < 0) dry = s;
      // užší souš jsou zdi propustí a pilíře v jezu, u nich řez pokračuje
      if (w && dry >= 0) { if (s - dry >= 6) return (s + dry) / 2; dry = -1; }
    }
    return ext;
  };
  return [end(p[0], p[1], p[2], p[3]), end(p[n - 2], p[n - 1], p[n - 4], p[n - 3])];
}

/** Jez, který končí kousek vedle konce tohoto, se k němu dotáhne: mezi nimi by zůstala mezera bez přepadu a cíp horní vody. */
function meet(cut: RiverData['cuts'][number], cuts: RiverData['cuts'], end: number): [number, number] | null {
  const x = cut.p[end], z = cut.p[end + 1];
  if (cuts.some((c) => c !== cut && c.kind === 'weir' && lineDistance(c.p, x, z) < 3)) return null;
  for (const c of cuts) if (c !== cut && c.kind === 'weir') for (const i of [0, c.p.length - 2])
    if (Math.hypot(c.p[i] - x, c.p[i + 1] - z) < 5 && lineDistance(cut.p, c.p[i], c.p[i + 1]) < 3) return [c.p[i], c.p[i + 1]];
  return null;
}

/**
 * Čára řezu s prodlouženými konci. Konec, na který hned navazuje další jez (propust mezi zdmi), se neprodlužuje: přepad
 * by se nakreslil napříč podruhé a voda za ním by se propadla na dolní hladinu.
 */
export function cutLine(cut: RiverData['cuts'][number], cuts: RiverData['cuts']): number[] {
  const p = extendLine(cut.p, cut.ext ?? 6), n = cut.p.length;
  if (cut.kind !== 'weir' || p.length === n) return p;
  const joined = (x: number, z: number) => cuts.some((c) => c !== cut && c.kind === 'weir' && lineDistance(c.p, x, z) < 3);
  for (const [end, at] of [[n - 2, p.length - 2], [0, 0]]) {
    if (joined(cut.p[end], cut.p[end + 1])) { p.splice(at, 2); continue; }
    const to = meet(cut, cuts, end);
    if (to) { p.splice(at ? at - 2 : 0, 4, ...to); continue; }
    const k = (cut.reach?.[at ? 1 : 0] ?? Infinity) / (cut.ext ?? 6);
    if (k < 1) { p[at] = cut.p[end] + (p[at] - cut.p[end]) * k; p[at + 1] = cut.p[end + 1] + (p[at + 1] - cut.p[end + 1]) * k; }
  }
  return p;
}

/**
 * Hrany jezů ke kreslení: řezy téhož jezu, které na sebe navazují, tvoří jednu čáru. Rastr a dělení hladiny řežou podle
 * `cutLine`, kde se prodloužené konce můžou překrývat; nakreslený přepad by se v tom místě křížil a odraz by se lámal.
 */
export function weirLines(cuts: RiverData['cuts']): { name: string; p: number[] }[] {
  const ends = (c: RiverData['cuts'][number]) => { const p = c.p.slice(); for (const i of [0, p.length - 2]) { const to = meet(c, cuts, i); if (to) p.splice(i, 2, ...to); } return p; };
  const chains = cuts.filter((c) => c.kind === 'weir').map((c) => ({ cut: c, p: ends(c), reach: c.reach ?? [Infinity, Infinity] as [number, number], parts: [c] }));
  const flip = (p: number[]) => { const q: number[] = []; for (let i = p.length - 2; i >= 0; i -= 2) q.push(p[i], p[i + 1]); return q; };
  const cos = (ax: number, az: number, bx: number, bz: number) => (ax * bx + az * bz) / (Math.hypot(ax, az) * Math.hypot(bx, bz) || 1);
  const join = (a: number[], b: number[]): number[] | null => {
    const n = a.length, gx = b[0] - a[n - 2], gz = b[1] - a[n - 1], gap = Math.hypot(gx, gz);
    const ax = a[n - 2] - a[n - 4], az = a[n - 1] - a[n - 3], bx = b[2] - b[0], bz = b[3] - b[1];
    if (gap > 5 || cos(ax, az, bx, bz) < 0.5) return null;
    if (gap < 1) {
      // roh v průsečíku obou řezů, aby koruna ležela na svém řezu i těsně u něj
      const d = ax * bz - az * bx, t = (gx * bz - gz * bx) / d, x = a[n - 2] + ax * t, z = a[n - 1] + az * t;
      const near = Math.abs(d) > 1e-6 && Math.hypot(x - a[n - 2], z - a[n - 1]) < 1.5;
      return [...a.slice(0, -2), ...(near ? [x, z] : [a[n - 2] + gx / 2, a[n - 1] + gz / 2]), ...b.slice(2)];
    }
    return cos(ax, az, gx, gz) > 0.5 && cos(gx, gz, bx, bz) > 0.5 ? [...a, ...b] : null;
  };
  const step = (): boolean => {
    for (const a of chains) for (const b of chains) {
      if (a === b || a.cut.name !== b.cut.name) continue;
      let from = a.reach[0], to = b.reach[1], p = join(a.p, b.p);
      if (!p && (p = join(a.p, flip(b.p)))) to = b.reach[0];
      if (!p && (p = join(flip(a.p), b.p))) from = a.reach[1];
      if (!p) continue;
      a.p = p; a.reach = [from, to]; a.parts.push(...b.parts); chains.splice(chains.indexOf(b), 1);
      return true;
    }
    return false;
  };
  while (step());
  return chains.map(({ cut, p, reach, parts }) => {
    const line = cutLine({ ...cut, p, reach }, cuts.filter((c) => !parts.includes(c)));
    // body v přímce nenesou tvar a u krátkých úseček by se společný roh překlopil
    for (let i = line.length - 4; i >= 2; i -= 2) {
      if (cos(line[i] - line[i - 2], line[i + 1] - line[i - 1], line[i + 2] - line[i], line[i + 3] - line[i + 1]) > 0.9998) line.splice(i, 2);
    }
    return { name: cut.name, p: line };
  });
}

/** úsečky řezů [ax, az, bx, bz] (konce prodloužené jako v rastru) */
export function cutSegments(cuts: RiverData['cuts']): number[][] {
  const out: number[][] = [];
  for (const c of cuts) {
    const p = cutLine(c, cuts);
    for (let i = 0; i + 3 < p.length; i += 2) out.push([p[i], p[i + 1], p[i + 2], p[i + 3]]);
  }
  return out;
}

/**
 * Rozdělí konvexní mnohoúhelník (x, z, …) úsečkami řezů: kde úsečka protíná jeho vnitřek, rozřízne se
 * přímkou úsečky a obě části se zpracují znovu. Výsledné kusy leží každý celý v jednom úseku řeky.
 */
export function splitByCuts(poly: number[], segs: number[][], out: number[][], depth = 0): void {
  if (depth < 16) {
    for (const s of segs) {
      const parts = cutConvex(poly, s);
      if (parts) {
        splitByCuts(parts[0], segs, out, depth + 1);
        splitByCuts(parts[1], segs, out, depth + 1);
        return;
      }
    }
  }
  out.push(poly);
}

const EPS = 1e-3;

/** rozřízne konvexní mnohoúhelník přímkou úsečky s, pokud úsečka zasahuje do jeho vnitřku; jinak null */
export function cutConvex(poly: number[], s: number[]): [number[], number[]] | null {
  const [ax, az, bx, bz] = s;
  const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
  if (len < 1e-6) return null;
  const n = poly.length / 2;
  const side: number[] = [];
  let pos = false, neg = false;
  for (let i = 0; i < n; i++) {
    const d = (dx * (poly[2 * i + 1] - az) - dz * (poly[2 * i] - ax)) / len;
    side.push(d);
    if (d > EPS) pos = true;
    else if (d < -EPS) neg = true;
  }
  if (!pos || !neg) return null;
  // průsečíky přímky s obvodem → interval parametru t podél úsečky; řez jen když zasahuje do (0, 1)
  const P: number[] = [], M: number[] = [];
  let t0 = Infinity, t1 = -Infinity;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const xi = poly[2 * i], zi = poly[2 * i + 1], si = side[i], sj = side[j];
    if (si >= -EPS) P.push(xi, zi);
    if (si <= EPS) M.push(xi, zi);
    if ((si > EPS && sj < -EPS) || (si < -EPS && sj > EPS)) {
      const k = si / (si - sj);
      const x = xi + (poly[2 * j] - xi) * k, z = zi + (poly[2 * j + 1] - zi) * k;
      P.push(x, z);
      M.push(x, z);
      const t = ((x - ax) * dx + (z - az) * dz) / (len * len);
      if (t < t0) t0 = t;
      if (t > t1) t1 = t;
    } else if (Math.abs(si) <= EPS) {
      const t = ((xi - ax) * dx + (zi - az) * dz) / (len * len);
      if (t < t0) t0 = t;
      if (t > t1) t1 = t;
    }
  }
  if (t1 <= 0 || t0 >= 1 || P.length < 6 || M.length < 6) return null;
  return [P, M];
}

/** těžiště mnohoúhelníku (průměr vrcholů stačí pro konvexní kusy) */
export function polyCenter(poly: number[]): [number, number] {
  let x = 0, z = 0;
  const n = poly.length / 2;
  for (let i = 0; i < n; i++) { x += poly[2 * i]; z += poly[2 * i + 1]; }
  return [x / n, z / n];
}

/**
 * Úsek kusu vody: buňka v těžišti; leží-li těžiště u řezu (bariéra v rastru patří horní vodě), vzorkuje se
 * bod 9 m od přímky řezu na téže straně, kde už rastr odpovídá skutečné straně jezu.
 */
export function piecePool(mask: RiverMask, poly: number[], segs: number[][]): number {
  let [cx, cz] = polyCenter(poly);
  let best = Infinity, bs: number[] | null = null;
  for (const s of segs) {
    const [ax, az, bx, bz] = s;
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    // Rozhoduje jen úsečka blíž než 9 m: vzdálenější se vyřadí podle obdélníku, bez počítání vzdálenosti.
    if (l2 < 1e-9 || (ax < bx ? cx < ax - 9 || cx > bx + 9 : cx < bx - 9 || cx > ax + 9) || (az < bz ? cz < az - 9 || cz > bz + 9 : cz < bz - 9 || cz > az + 9)) continue;
    const t = Math.max(0, Math.min(1, ((cx - ax) * dx + (cz - az) * dz) / l2));
    const d = Math.hypot(cx - ax - dx * t, cz - az - dz * t);
    if (d < best) { best = d; bs = s; }
  }
  if (bs && best < 9) {
    const [ax, az, bx, bz] = bs;
    const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
    let nx = -dz / len, nz = dx / len;
    const sd = (cx - ax) * nx + (cz - az) * nz;
    if (sd < 0) { nx = -nx; nz = -nz; }
    const push = 9 - Math.abs(sd);
    cx += nx * push; cz += nz * push;
  }
  return mask.poolNear(cx, cz, 3);
}

/** Jak daleko po proudu od hrany jezu doklesá přepad na dolní hladinu (m). */
export const weirRun = (drop: number): number => Math.min(5, 1.5 + drop * 0.8);

/** Hrany jezů: úsečka, směr k nižší hladině a úseky nad jezem a pod ním. */
export function weirEdges(river: Pick<RiverMask, 'cuts' | 'poolNear' | 'levels'>): { ax: number; az: number; bx: number; bz: number; nx: number; nz: number; drop: number; upper: number; lower: number }[] {
  const out: ReturnType<typeof weirEdges> = [];
  for (const cut of river.cuts) {
    if (cut.kind !== 'weir') continue;
    const p = cutLine(cut, river.cuts);
    for (let i = 0; i + 3 < p.length; i += 2) {
      const [ax, az, bx, bz] = [p[i], p[i + 1], p[i + 2], p[i + 3]], len = Math.hypot(bx - ax, bz - az);
      if (len < 0.5) continue;
      const nx = -(bz - az) / len, nz = (bx - ax) / len, mx = (ax + bx) / 2, mz = (az + bz) / 2;
      const a = river.poolNear(mx + nx * 7, mz + nz * 7, 2), b = river.poolNear(mx - nx * 7, mz - nz * 7, 2);
      if (!a || !b || a === b) continue;
      const la = river.levels[a], lb = river.levels[b], drop = Math.abs(la - lb), s = la > lb ? -1 : 1;
      if (drop >= 0.15) out.push({ ax, az, bx, bz, nx: nx * s, nz: nz * s, drop, upper: la > lb ? a : b, lower: la > lb ? b : a });
    }
  }
  return out;
}

/**
 * Přepad přes jez (a stěna vrat u komor) podél řezů: pásy z horní hladiny na řezu dolů na dolní hladinu
 * ve směru po proudu, plus pěna na dolní vodě. Vrací trojúhelníky jako pole vrcholů [x, y, z, foam]
 * (foam 1–2 = přepad shora dolů, 2–3 = pěna za jezem doznívající, −1 = vrata komory); `names` dostane jméno řezu ke každému vrcholu
 * a `way` dvojici metrů: podél hrany jezu a od ní po spádu (prameny vody v Ultra tak projdou i lomem hrany).
 */
export function weirGeometry(mask: RiverMask, skipLockFace?: (name: string, x: number, z: number) => boolean, names?: string[], way?: number[]): number[] {
  const out: number[] = [];
  let name = '';
  const quad = (a: number[], b: number[], c: number[], d: number[]) => { out.push(...a, ...b, ...c, ...a, ...c, ...d); for (let i = 0; i < 6; i++) names?.push(name); };
  /** stejné pořadí vrcholů jako quad: od hrany `s0`–`s1` po spádu mezi `from` a `to` */
  const mark = (s0: number, s1: number, from: number, to: number) => { way?.push(s0, from, s1, from, s1, to, s0, from, s1, to, s0, to); };
  const lines = [
    ...weirLines(mask.cuts).map((l) => ({ ...l, lock: false })),
    ...mask.cuts.filter((c) => c.kind === 'lock').map((c) => ({ name: c.name, p: cutLine(c, mask.cuts), lock: true })),
  ];
  for (const { p, lock, ...line } of lines) {
    name = line.name;
    // Pás pěny je vizuální doplněk. Čertovka má krátký doběh v úzkém korytě pod můstkem.
    const foamRun = name === 'Čertovka (jez u Velkopřevorského mlýna)' ? 2.4 : 9;
    // Směr odsazení v lomu společný oběma stranám: pata i konec pěny navazují bez klínu a bez překrytí.
    const corner = (i: number): number[] => {
      const normal = (k: number) => { const x = p[k + 2] - p[k], z = p[k + 3] - p[k + 1], l = Math.hypot(x, z) || 1; return [-z / l, x / l]; };
      const a = normal(Math.max(0, i - 2)), b = normal(Math.min(p.length - 4, i));
      if (lock) return b;
      const k = 1 / Math.max(0.5, 1 + a[0] * b[0] + a[1] * b[1]);
      return [(a[0] + b[0]) * k, (a[1] + b[1]) * k];
    };
    let crest = 0;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3];
      const len = Math.hypot(bx - ax, bz - az), along = crest;
      crest += len;
      if (len < 0.5) continue;
      const ca = corner(i), cb = lock ? ca : corner(i + 2);
      const tx = (bx - ax) / len, tz = (bz - az) / len, nx = -tz, nz = tx;
      const steps = Math.max(1, Math.ceil(len / 2));
      for (let k = 0; k < steps; k++) {
        const s0 = (k / steps) * len, s1 = ((k + 1) / steps) * len, sm = (s0 + s1) / 2;
        const mx = ax + tx * sm, mz = az + tz * sm;
        if (lock && skipLockFace?.(name, mx, mz)) continue;
        const pa = mask.poolNear(mx + nx * 7, mz + nz * 7, 1), pb = mask.poolNear(mx - nx * 7, mz - nz * 7, 1);
        if (!pa || !pb || pa === pb) continue;
        const la = mask.levels[pa], lb = mask.levels[pb];
        if (Math.abs(la - lb) < 0.15) continue;
        // směr po proudu (k nižší hladině)
        const sgn = la > lb ? -1 : 1;
        const up = Math.max(la, lb), dn = Math.min(la, lb);
        const x0 = ax + tx * s0, z0 = az + tz * s0, x1 = ax + tx * s1, z1 = az + tz * s1;
        const run = lock ? 0.25 : weirRun(up - dn);
        const t0 = k / steps, t1 = (k + 1) / steps;
        const ax0 = (ca[0] + (cb[0] - ca[0]) * t0) * sgn, az0 = (ca[1] + (cb[1] - ca[1]) * t0) * sgn;
        const ax1 = (ca[0] + (cb[0] - ca[0]) * t1) * sgn, az1 = (ca[1] + (cb[1] - ca[1]) * t1) * sgn;
        const px0 = x0 + ax0 * run, pz0 = z0 + az0 * run, px1 = x1 + ax1 * run, pz1 = z1 + az1 * run;
        if (lock) {
          quad([x0, up + 0.15, z0, -1], [x1, up + 0.15, z1, -1], [px1, dn - 0.3, pz1, -1], [px0, dn - 0.3, pz0, -1]);
          mark(0, 0, 0, 0);
          continue;
        }
        quad([x0, up, z0, 1], [x1, up, z1, 1], [px1, dn + 0.03, pz1, 2], [px0, dn + 0.03, pz0, 2]);
        quad([px0, dn + 0.03, pz0, 2], [px1, dn + 0.03, pz1, 2], [px1 + ax1 * foamRun, dn + 0.03, pz1 + az1 * foamRun, 3], [px0 + ax0 * foamRun, dn + 0.03, pz0 + az0 * foamRun, 3]);
        const slide = Math.hypot(run, up - dn);
        mark(along + s0, along + s1, 0, slide);
        mark(along + s0, along + s1, slide, slide + foamRun);
      }
    }
  }
  return out;
}
