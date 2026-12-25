// Les v dálce (Petřín z Karlova mostu, Letná, Vítkov): stromy dlaždic končí na střední 550 m od kamery, za nimi by zbyl
// holý zelený kopec. Zalesněné plochy z přehledu města proto dostanou řídkou síť velkých korun se stejnými druhy a
// obdobím. Kreslí je jediný InstancedMesh a jen tam, kde nejsou skutečné stromy. Čistá logika (tests/unit/farWoods.test.ts).
import type { AreaRec } from '../data/types';
import { KIND, TREE_KINDS, UNKNOWN } from './treeKinds';
import { hash01 } from '../core/util';
import { kindAt } from './planting';
import { TREE_SHAPE } from './treeShapes';
import { inViewClearing } from './viewClearings';
import type { HeightFn } from './woodland';

/** rozteč korun (m) a jejich zvětšení do šířky: jedna zastoupí dva až tři stromy lesa */
const STEP = 18, WIDE = 1.75;
/** nejvíc korun v záběru (8 trojúhelníků na kus) a nejvzdálenější dlaždice (m) */
export const WOODS_CAP = 1500, FAR_REACH = 2600;
/** méně korun v záběru se nekreslí vůbec */
const FEW = 40;
/** za touto vzdáleností (m, ± 40 m hystereze) stačí každá druhá koruna, zato širší o THIN_WIDE */
export const THIN_FROM = 900, THIN_WIDE = 1.4;
/** čísel na strom: x, y, z, druh, varianta, výška */
export const FAR_STRIDE = 6;

export interface FarWoods {
  trees: Float32Array;
  /** po blocích (čtvrtinách dlaždice): [bx, bz, první strom, počet, z toho řídká síť na začátku]… */
  blocks: Int32Array;
}

export const BLOCK_STRIDE = 5;

/** čísel na hranu obrysu v řádku: obrys (0 = vnější, dál díry), x a z obou konců */
const EDGE_STRIDE = 5;

/** Leží bod v ploše? `edges` jsou hrany, které zasahují do jeho řádku; výsledek je do bitu stejný jako u `pointInRing`. */
function inRow(edges: readonly number[], x: number, z: number): boolean {
  let outer = false, ring = 0, odd = false;
  for (let e = 0; e < edges.length; e += EDGE_STRIDE) {
    if (edges[e] !== ring) {
      if (!ring) outer = odd; else if (odd) return false;
      ring = edges[e]; odd = false;
    }
    const zi = edges[e + 2], zj = edges[e + 4];
    if ((zi > z) !== (zj > z)) { const xi = edges[e + 1]; if (x < ((edges[e + 3] - xi) * (z - zi)) / (zj - zi) + xi) odd = !odd; }
  }
  return ring ? outer && !odd : odd;
}

const OUT = 0, IN = 1, EDGE = 2;

/**
 * Buňky mřížky, které plocha zakrývá: venku, celé uvnitř, nebo na obrysu. Obrys se prochází jednou po řádcích, takže se
 * bod nezkouší proti celému obrysu a prázdné buňky obdélníku kolem plochy nestojí skoro nic.
 */
function coverage(a: AreaRec) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < a.p.length; i += 2) { x0 = Math.min(x0, a.p[i]); x1 = Math.max(x1, a.p[i]); z0 = Math.min(z0, a.p[i + 1]); z1 = Math.max(z1, a.p[i + 1]); }
  const i0 = Math.floor(x0 / STEP), j0 = Math.floor(z0 / STEP), w = Math.floor(x1 / STEP) - i0 + 1, h = Math.floor(z1 / STEP) - j0 + 1;
  const rows: number[][] = Array.from({ length: h }, () => []), cells = new Uint8Array(w * h);
  for (const [ring, p] of [a.p, ...(a.holes ?? [])].entries()) for (let i = 0, k = p.length - 2; i < p.length; k = i, i += 2) {
    const xi = p[i], zi = p[i + 1], xj = p[k], zj = p[k + 1];
    const last = Math.min(h - 1, Math.floor(Math.max(zi, zj) / STEP) - j0);
    for (let j = Math.max(0, Math.floor(Math.min(zi, zj) / STEP) - j0); j <= last; j++) {
      rows[j].push(ring, xi, zi, xj, zj);
      // úsek hrany uvnitř řádku
      const top = (j + j0) * STEP, flat = zi === zj, t = flat ? 0 : Math.max(0, Math.min(1, (top - zi) / (zj - zi)));
      const u = flat ? 1 : Math.max(0, Math.min(1, (top + STEP - zi) / (zj - zi))), xa = xi + (xj - xi) * t, xb = xi + (xj - xi) * u;
      const to = Math.min(w - 1, Math.floor(Math.max(xa, xb) / STEP) - i0);
      for (let c = Math.max(0, Math.floor(Math.min(xa, xb) / STEP) - i0); c <= to; c++) cells[j * w + c] = EDGE;
    }
  }
  // mezi buňkami obrysu se stav nemění, stačí ho zjistit jednou
  let most = 0;
  for (let j = 0; j < h; j++) for (let i = 0, state = -1; i < w; i++) {
    if (cells[j * w + i] === EDGE) state = -1;
    else cells[j * w + i] = state = state >= 0 ? state : inRow(rows[j], (i + i0 + 0.5) * STEP, (j + j0 + 0.5) * STEP) ? IN : OUT;
    if (state) most++;
  }
  /** `most` = nejvíc korun, které se do plochy vejdou */
  return { i0, j0, w, h, rows, cells, most, orchard: a.k === 'orchard' };
}

/** `n`-té číslo řady `mulberry32(seed)` (od 1), bez zakládání generátoru pro každou korunu */
function draw(seed: number, n: number): number {
  const a = (seed + n * 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), a | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Koruny v lesích, zalesněných parcích a sadech přehledu; `areas` už mají `wooded` (markWooded). */
export function plantFar(areas: readonly AreaRec[], size: number, height: HeightFn): FarWoods {
  const half = size / 2, taken = new Set<number>(), id = (i: number, j: number) => (i + 5000) * 10000 + j + 5000;
  // les uvnitř parku a sad v lese by jinak vyšly dvakrát; sad má přednost, jeho stromy jsou menší
  const order = [...areas.filter((a) => a.k === 'orchard'), ...areas.filter((a) => a.k === 'forest' || a.wooded)].map(coverage);
  const most = order.reduce((n, a) => n + a.most, 0);
  /** koruny v pořadí nálezu a skupina každé z nich: blok × 2 + pole šachovnice */
  const found = new Float32Array(most * FAR_STRIDE), group = new Int32Array(most);
  /** pořadí bloku podle místa; bloky [bx, bz] a počty korun ve skupinách */
  const blockAt = new Map<number, number>(), places: number[] = [], counts: number[] = [];
  let n = 0;
  for (const { i0, j0, w, h, rows, cells, orchard } of order) {
    for (let c = 0; c < w; c++) for (let r = 0; r < h; r++) {
      const cell = cells[r * w + c];
      if (cell === OUT) continue;
      const i = i0 + c, j = j0 + r, key = id(i, j);
      if (taken.has(key)) continue;
      const seed = Math.floor(hash01(i * 7919 + j * 104729) * 2 ** 31) + 77;
      const x = (i + 0.15 + draw(seed, 1) * 0.7) * STEP, z = (j + 0.15 + draw(seed, 2) * 0.7) * STEP;
      if ((cell === EDGE && !inRow(rows[r], x, z)) || inViewClearing(x, z)) continue;
      taken.add(key);
      const kind = orchard ? KIND.ovocny : kindAt(UNKNOWN, 'wood', x, z, draw(seed, 3), draw(seed, 4)), next = orchard ? 3 : 5;
      const bx = Math.floor(x / half), bz = Math.floor(z / half), at = id(bx, bz);
      let block = blockAt.get(at);
      if (block === undefined) { blockAt.set(at, block = blockAt.size); places.push(bx, bz); counts.push(0, 0); }
      counts[group[n] = block * 2 + ((i + j) & 1)]++;
      const o = n++ * FAR_STRIDE;
      found[o] = x; found[o + 1] = height(x, z); found[o + 2] = z; found[o + 3] = kind; found[o + 4] = draw(seed, next);
      found[o + 5] = TREE_SHAPE[TREE_KINDS[kind]].height * (0.85 + draw(seed, next + 1) * 0.25);
    }
  }
  // šachovnice: první polovina bloku ho sama pokryje rovnoměrně
  const trees = new Float32Array(n * FAR_STRIDE), blocks = new Int32Array(blockAt.size * BLOCK_STRIDE), start = new Int32Array(counts.length);
  for (let b = 0, first = 0; b < blockAt.size; b++) {
    const even = counts[b * 2], count = even + counts[b * 2 + 1];
    blocks.set([places[b * 2], places[b * 2 + 1], first, count, even || count], b * BLOCK_STRIDE);
    start[b * 2] = first; start[b * 2 + 1] = first + even;
    first += count;
  }
  for (let t = 0; t < n; t++) {
    const from = t * FAR_STRIDE, to = start[group[t]]++ * FAR_STRIDE;
    for (let k = 0; k < FAR_STRIDE; k++) trees[to + k] = found[from + k];
  }
  return { trees, blocks };
}

/** Matice koruny (posun, otočení, měřítko) do `out` od čísla `o`; `wide` rozšíří koruny řídké sítě. */
export function farMatrix(trees: Float32Array, i: number, out: Float32Array, o: number, wide = 1): void {
  const [x, y, z, kind, variant, h] = trees.subarray(i * FAR_STRIDE, (i + 1) * FAR_STRIDE);
  const s = h / TREE_SHAPE[TREE_KINDS[kind]].height, w = s * WIDE * wide, c = Math.cos(variant * 50) * w, si = Math.sin(variant * 50) * w;
  out.set([c, 0, -si, 0, 0, s, 0, 0, si, 0, c, 0, x, y, z, 1], o);
}

/** Kolik korun bloku se kreslí. */
export const farCount = (f: FarWoods, k: number, thin: ReadonlySet<number>): number => f.blocks[k + (thin.has(k) ? 4 : 3)];

/**
 * Bloky, které má kreslit vzdálený les, od nejbližšího: v dosahu, v záběru a bez skutečných stromů (`real` po dlaždicích).
 * @param size hrana dlaždice (m), blok má poloviční
 * @param dir vodorovný směr pohledu (jednotkový)
 * @param half půlka vodorovného úhlu záběru i s rezervou na otočení (rad)
 * @param hidden blok zakrytý domy nebo terénem
 * @param thin bloky kreslené řídce; přepisuje se tu, aby přepnutí mělo hysterezi
 */
export function farBlocks(f: FarWoods, size: number, cam: { x: number; z: number }, dir: { x: number; z: number }, real: (key: string) => boolean,
  half = 1.13, hidden: (k: number) => boolean = () => false, thin = new Set<number>()): number[] {
  const c = Math.cos(half), s = Math.sin(half), edge = size / 2, r = edge * 0.71;
  const found: { d: number; k: number }[] = [];
  for (let k = 0; k < f.blocks.length; k += BLOCK_STRIDE) {
    const bx = f.blocks[k], bz = f.blocks[k + 1], x = (bx + 0.5) * edge - cam.x, z = (bz + 0.5) * edge - cam.z, d = Math.hypot(x, z);
    // kužel záběru rozšířený o kružnici kolem bloku
    const ahead = x * dir.x + z * dir.z, side = Math.abs(x * dir.z - z * dir.x);
    if (d > FAR_REACH || side * c - ahead * s > r || (ahead < 0 && d > r) || real(`${bx >> 1},${bz >> 1}`) || hidden(k)) continue;
    if (d > THIN_FROM + 40) thin.add(k); else if (d < THIN_FROM - 40) thin.delete(k);
    found.push({ d, k });
  }
  found.sort((a, b) => a.d - b.d);
  const out: number[] = [];
  let n = 0;
  for (const { k } of found) { if ((n += farCount(f, k, thin)) > WOODS_CAP) break; out.push(k); }
  // pár korun ve škvíře ulice za samostatné kreslení nestojí
  return Math.min(n, WOODS_CAP) < FEW ? [] : out;
}

/** směrů, ve kterých se zkouší, zda je z bloku něco vidět */
const RAYS = 8, GAP = 3, OPEN = 8;

/**
 * Kolik volných směrů (0–`GAP`) vede z oka na blok? V každé z osmi výsečí pohledu se zkouší koruna, která nad obzor
 * vyčnívá nejvýš. `blocked` řekne, jestli výhled z oka na bod kryjí domy nebo terén.
 */
export function farFree(f: FarWoods, k: number, eye: { x: number; y: number; z: number }, blocked: (x: number, y: number, z: number) => boolean): number {
  const from = f.blocks[k + 2] * FAR_STRIDE, to = from + f.blocks[k + 3] * FAR_STRIDE, mid = f.blocks[k + 3] >> 1;
  const mx = f.trees[from + mid * FAR_STRIDE] - eye.x, mz = f.trees[from + mid * FAR_STRIDE + 2] - eye.z;
  let a0 = Infinity, a1 = -Infinity;
  const angle = (i: number) => { const x = f.trees[i] - eye.x, z = f.trees[i + 2] - eye.z; return Math.atan2(mx * z - mz * x, mx * x + mz * z); };
  for (let i = from; i < to; i += FAR_STRIDE) { const a = angle(i); a0 = Math.min(a0, a); a1 = Math.max(a1, a); }
  const best = new Int32Array(RAYS).fill(-1), rise = new Float64Array(RAYS).fill(-Infinity);
  for (let i = from; i < to; i += FAR_STRIDE) {
    const b = Math.min(RAYS - 1, Math.floor((angle(i) - a0) / (a1 - a0 || 1) * RAYS));
    const t = (f.trees[i + 1] + f.trees[i + 5] - eye.y) / Math.hypot(f.trees[i] - eye.x, f.trees[i + 2] - eye.z);
    if (t > rise[b]) { rise[b] = t; best[b] = i; }
  }
  // blok, který celý leží v jedné dvou výsečích, je vidět i jediným směrem
  const seen = GAP / Math.min(GAP, best.reduce((n, i) => n + +(i >= 0), 0));
  let free = 0;
  for (const i of best) if (i >= 0 && !blocked(f.trees[i], f.trees[i + 1] + f.trees[i + 5], f.trees[i + 2]) && (free += seen) >= GAP) break;
  return free;
}

/**
 * Kolik volných směrů blok potřebuje, aby se kreslil. V ulici, odkud je vidět jen pár bloků, škvíra mezi domy nestačí;
 * z mostu nebo z vyhlídky stačí jediný směr, aby se les při chůzi neobjevoval až zpola odkrytý.
 */
export function farNeed(free: Iterable<number>, before = GAP): number {
  let n = 0;
  for (const v of free) if (v > 0) n++;
  return n < (before === 1 ? OPEN - 3 : OPEN) ? GAP : 1;
}

/** Zpráva workeru s lesem a buffery, které se předávají bez kopie. */
export const farWoodsMessage = (woods: FarWoods): [{ t: 'farWoods'; woods: FarWoods }, ArrayBuffer[]] =>
  [{ t: 'farWoods', woods }, [woods.trees.buffer as ArrayBuffer, woods.blocks.buffer as ArrayBuffer]];
