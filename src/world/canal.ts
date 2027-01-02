// Čertovka na Kampě (#1368): kolmé zdi koryta místo svahu. Výškopis má uzly po 10 m, takže dno úzkého ramene přecházelo do
// břehu šikmo přes 5–10 m: část dlažby ležela pod hladinou a jinde z koryta trčely hromádky. Uzly v korytě a těsně u něj proto
// dostanou výšku okolního břehu a uvnitř obrysu z OSM se terén nekreslí; dno a zdi jsou samostatná síť (canalMesh.ts).
// Čistá logika pro hlavní vlákno i worker, bez three.js. Soubor terrain.bin se nemění.
import { levelStreetGround, type StreetLevels } from './streetLevels';
import { pointInRing } from '../core/util';
import { sampleHeight } from './heightfield';
import { UJEZD_CUT_GLSL } from './ujezdCut';
import type { AreaRec, TerrainData } from '../data/types';
import type { RiverMask } from './river';

/** vodní plochy OSM: Vltava s ramenem u Kampy a jižní část Čertovky */
const ARMS = [19221, 156392957];
/** výřez, ve kterém se koryto řeže (m); na severu a jihu končí až na dně Vltavy */
export const CANAL_BOX = { minX: -1050, maxX: -885, minZ: 10, maxZ: 592 } as const;
/** východní mez výřezu: jen u severního ústí sahá do -885, jižněji by zabrala i nábřeží Kampy u Vltavy */
const eastEnd = (z: number) => z > RIVER_FROM ? RIVER_X : z < 60 ? CANAL_BOX.maxX : -903;
/** v tomhle užším výřezu se zvedají uzly, aby u ústí nevznikl val ve Vltavě */
const RAISE = { minX: -1060, maxX: -916, minZ: 20, maxZ: 565 } as const;
/** jižně od Sovových mlýnů je východní obrys už břeh Vltavy, ten řeší nábřeží */
const RIVER_FROM = 430, RIVER_X = -960;
/** uzel blíž k obrysu než tohle nese kus dna, výšku bere od souše dál (m) */
const SPOILT = 9.5;
/**
 * Uzly výškopisu u ústí (x, z, výška). Krok 10 m tu míchá břeh se dnem: v úžině severně od Kampy dělal břehový uzel sedlo (dřív 3,3 m)
 * a břehy kolem ústí ležely pod hladinou (dřív −3 až −2,2 m), takže za korunou zdi prosvítala voda.
 */
const MOUTH_NODES: readonly (readonly [number, number, number])[] = [
  [-860, -10, 1.6], [-910, 30, 2.1], [-900, 20, 2], [-900, 10, 2.4], [-890, 10, -1.5], [-880, 10, -0.8], [-870, 10, 0.4],
];
/** východní a severní mez všech změněných uzlů */
const MOUTH_X = -860, MOUTH_Z = -10;
/** krok masky řezu (m) a vzdálenost, kterou její bajt pokryje na obě strany obrysu (m) */
const CELL = 1, SPAN = 4;
export const CANAL_SPAN = SPAN;
/** řez terénu začíná 0,2 m za obrysem, pod krycí deskou zdi; hodnota masky v shaderu (0–1) */
export const CANAL_CUT = ((128 - 0.2 * 127 / SPAN) / 255).toFixed(4);
/** totéž pro stébla trávy: nerostou ani pod krycí deskou zdi (0,55 m, canalMesh.ts) */
export const CANAL_GRASS_CUT = ((128 - 0.55 * 127 / SPAN) / 255).toFixed(4);
/**
 * Maska řezu pro shader leží v nevyužité alfě šumu země (NOISE × NOISE bodů), aby země nepotřebovala další texturu.
 * Celý výřez se tam nevejde, koryto ale vede šikmo: řádek j začíná bodem PACK_START − (j · PACK_SKEW >> 8) a má PACK_WIDTH bodů.
 */
const PACK_WIDTH = 112, PACK_SKEW = 40, PACK_START = 68, NOISE = 256;
/** pořadí bodu masky v alfě, −1 = mimo pás (daleko od vody) */
export function canalTexel(i: number, j: number): number {
  const k = i - PACK_START + ((j * PACK_SKEW) >> 8);
  return k < 0 || k >= PACK_WIDTH ? -1 : j * PACK_WIDTH + k;
}
/** Zapíše masku do alfy textury šumu (RGBA, NOISE × NOISE). */
export function packCanal({ nx, nz, data }: Canal['mask'], rgba: Uint8Array): void {
  if (nz * PACK_WIDTH > NOISE * NOISE || rgba.length !== NOISE * NOISE * 4) throw new Error('maska koryta se nevejde do alfy šumu');
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const k = canalTexel(i, j); if (k >= 0) rgba[k * 4 + 3] = data[j * nx + i]; }
}
/** čtení masky ve fragmentu; `uCanalRect` = počátek a rozměr výřezu, nulový = bez koryta. Stejně se vyřízne i zářez lanovky u Újezdu (ujezdCut.ts), tráva o 0,35 m dál než terén. */
export const CANAL_GLSL = `uniform vec4 uCanalRect;
${UJEZD_CUT_GLSL}
float canalTexel(ivec2 p) {
  int i = p.x - ${PACK_START} + ((p.y * ${PACK_SKEW}) >> 8), k = p.y * ${PACK_WIDTH} + i;
  return i < 0 || i >= ${PACK_WIDTH} ? 0.0 : texelFetch(uNoise, ivec2(k % ${NOISE}, k / ${NOISE}), 0).a;
}
bool inCanalOver(vec2 p, float cut) {
  if (inUjezdCut(p, (${CANAL_CUT} - cut) * ${(SPAN * 255 / 127).toFixed(3)})) return true;
  p = (p - uCanalRect.xy) / ${CELL}.0;
  if (p.x < 0.0 || p.y < 0.0 || p.x >= uCanalRect.z || p.y >= uCanalRect.w) return false;
  ivec2 i = ivec2(p); vec2 f = fract(p);
  return mix(mix(canalTexel(i), canalTexel(i + ivec2(1, 0)), f.x), mix(canalTexel(i + ivec2(0, 1)), canalTexel(i + ivec2(1, 1)), f.x), f.y) > cut;
}
bool inCanalCut(vec2 p) { return inCanalOver(p, ${CANAL_CUT}); }`;
/** dno pod hladinou (m) */
export const CANAL_DEPTH = 2.2;

export interface CanalEdge { ax: number; az: number; bx: number; bz: number; /** jednotková normála ven z vody */ nx: number; nz: number }
export interface Canal {
  /** bajt 128 = obrys, víc = voda (m od obrysu × 127 / SPAN) */
  mask: { x0: number; z0: number; nx: number; nz: number; cell: number; data: Uint8Array };
  /** hrany koryta, za kterými je souš */
  edges: CanalEdge[];
}

const inBox = (b: { minX: number; maxX: number; minZ: number; maxZ: number }, x: number, z: number) => x > b.minX && x < Math.min(b.maxX, eastEnd(z)) && z > b.minZ && z < b.maxZ;

/** Vzdálenost od obrysu koryta v dosahu SPAN (m, kladná ve vodě); mimo výřez −SPAN. */
export function canalInset({ mask: { x0, z0, nx, nz, cell, data } }: Canal, x: number, z: number): number {
  const u = (x - x0) / cell, v = (z - z0) / cell, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
  if (i < 0 || j < 0 || i > nx - 2 || j > nz - 2) return -SPAN;
  const k = j * nx + i, s = (data[k] * (1 - a) + data[k + 1] * a) * (1 - b) + (data[k + nx] * (1 - a) + data[k + nx + 1] * a) * b;
  return (s - 128) * SPAN / 127;
}
/** Voda začíná 0,15 m od obrysu: konce mostků v mapě leží přesně na něm a mají stát na břehu. */
const EDGE = 0.15;
export const inCanal = (c: Canal, x: number, z: number): boolean => inBox(CANAL_BOX, x, z) && canalInset(c, x, z) > EDGE;

/** Obrys koryta z vodních ploch; `null`, když data Kampu neobsahují. */
export function canalOf(areas: readonly AreaRec[]): Canal | null {
  const arms = areas.filter((a) => a.k === 'water' && ARMS.includes(a.id));
  if (arms.length < ARMS.length) return null;
  const rings = arms.flatMap((a) => [a.p, ...(a.holes ?? [])]);
  const water = (x: number, z: number) => arms.some((a) => pointInRing(x, z, a.p) && !a.holes?.some((h) => pointInRing(x, z, h)));
  const edges: CanalEdge[] = [], B = CANAL_BOX;
  for (const p of rings) for (let i = 0, n = p.length; i < n; i += 2) {
    const ax = p[i], az = p[i + 1], bx = p[(i + 2) % n], bz = p[(i + 3) % n], len = Math.hypot(bx - ax, bz - az);
    if (len < 0.05 || Math.max(ax, bx) < B.minX || Math.min(ax, bx) > eastEnd((az + bz) / 2) || Math.max(az, bz) < B.minZ || Math.min(az, bz) > B.maxZ) continue;
    if ((ax + bx) / 2 > RIVER_X && (az + bz) / 2 > RIVER_FROM) continue;
    let nx = (bz - az) / len, nz = -(bx - ax) / len;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2, off = 0.3;
    if (water(mx + nx * off, mz + nz * off)) { nx = -nx; nz = -nz; }
    // společná hrana dvou vodních ploch není břeh
    if (water(mx + nx * off, mz + nz * off) || !water(mx - nx * off, mz - nz * off)) continue;
    edges.push({ ax, az, bx, bz, nx, nz });
  }
  const x0 = B.minX, z0 = B.minZ, nx = (B.maxX - x0) / CELL + 1, nz = (B.maxZ - z0) / CELL + 1, d = new Float32Array(nx * nz).fill(SPAN);
  for (const e of edges) {
    const dx = e.bx - e.ax, dz = e.bz - e.az, l2 = dx * dx + dz * dz;
    for (let j = Math.max(0, Math.floor((Math.min(e.az, e.bz) - SPAN - z0) / CELL)); j <= Math.min(nz - 1, Math.ceil((Math.max(e.az, e.bz) + SPAN - z0) / CELL)); j++)
      for (let i = Math.max(0, Math.floor((Math.min(e.ax, e.bx) - SPAN - x0) / CELL)); i <= Math.min(nx - 1, Math.ceil((Math.max(e.ax, e.bx) + SPAN - x0) / CELL)); i++) {
        const x = x0 + i * CELL - e.ax, z = z0 + j * CELL - e.az, t = Math.max(0, Math.min(1, (x * dx + z * dz) / l2));
        d[j * nx + i] = Math.min(d[j * nx + i], Math.hypot(x - dx * t, z - dz * t));
      }
  }
  // vnitřek po řádcích (sudá–lichá), obě plochy zvlášť kvůli společné hraně
  const wet = new Uint8Array(nx * nz);
  for (const a of arms) for (let j = 0; j < nz; j++) {
    const z = z0 + j * CELL + 1e-4, xs: number[] = [];
    for (const p of [a.p, ...(a.holes ?? [])]) for (let i = 0, n = p.length; i < n; i += 2) {
      const az = p[i + 1], bz = p[(i + 3) % n];
      if ((az > z) !== (bz > z)) xs.push(p[i] + (p[(i + 2) % n] - p[i]) * (z - az) / (bz - az));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) for (let i = Math.max(0, Math.ceil((xs[k] - x0) / CELL)); i < nx && x0 + i * CELL < xs[k + 1]; i++) wet[j * nx + i] = 1;
  }
  const data = new Uint8Array(nx * nz);
  for (let k = 0; k < data.length; k++) if (inBox(B, x0 + (k % nx) * CELL, z0 + Math.floor(k / nx) * CELL)) data[k] = Math.max(0, Math.min(255, Math.round(128 + (wet[k] ? 1 : -1) * d[k] * 127 / SPAN)));
  const canal: Canal = { mask: { x0, z0, nx, nz, cell: CELL, data }, edges };
  // drobný zub obrysu maska s krokem 1 m zakulatí a terén by přečníval před líc zdi: přidej tolik, aby řez sahal za obrys
  for (const e of edges) {
    const len = Math.hypot(e.bx - e.ax, e.bz - e.az);
    for (let s = 0; s <= len; s += 0.1) {
      const x = e.ax + (e.bx - e.ax) * s / len - e.nx * 0.05, z = e.az + (e.bz - e.az) * s / len - e.nz * 0.05;
      const i = Math.floor((x - x0) / CELL), j = Math.floor((z - z0) / CELL), k = j * nx + i, lack = -0.17 - canalInset(canal, x, z);
      // na okraji výřezu dál platí rastr řeky (exactCanal)
      if (lack <= 0 || ![[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]].every(([a, b]) => inBox(B, x0 + a * CELL, z0 + b * CELL))) continue;
      for (const q of [k, k + 1, k + nx, k + nx + 1]) data[q] = Math.min(255, data[q] + Math.ceil(lack * 127 / SPAN));
    }
  }
  return canal;
}

/** Uzly u koryta na výšku břehu. Vrátí původní výšky změněných uzlů (podle indexu); výšky domů se počítají z nich. */
export function raiseBanks(data: TerrainData, canal: Canal, areas: readonly AreaRec[]): Map<number, number> {
  const { x0, z0, cell, nx, nz, heights } = data, was = new Map<number, number>(), R = RAISE, pad = 40;
  const rings = areas.filter((a) => a.k === 'water' && ARMS.includes(a.id)).flatMap((a) => [a.p, ...(a.holes ?? [])]);
  const near: number[] = [];
  for (const p of rings) for (let i = 0, n = p.length; i < n; i += 2) {
    const ax = p[i], az = p[i + 1], bx = p[(i + 2) % n], bz = p[(i + 3) % n];
    if (Math.max(ax, bx) > R.minX - pad && Math.min(ax, bx) < R.maxX + pad && Math.max(az, bz) > R.minZ - pad && Math.min(az, bz) < R.maxZ + pad) near.push(ax, az, bx, bz);
  }
  const shore = (x: number, z: number) => {
    let d = Infinity;
    for (let i = 0; i < near.length; i += 4) {
      const dx = near[i + 2] - near[i], dz = near[i + 3] - near[i + 1], t = Math.max(0, Math.min(1, ((x - near[i]) * dx + (z - near[i + 1]) * dz) / (dx * dx + dz * dz || 1)));
      d = Math.min(d, Math.hypot(x - near[i] - dx * t, z - near[i + 1] - dz * t));
    }
    return d;
  };
  const wetAt = (x: number, z: number) => areas.some((a) => a.k === 'water' && ARMS.includes(a.id) && pointInRing(x, z, a.p) && !a.holes?.some((h) => pointInRing(x, z, h)));
  const good: [number, number, number][] = [], fix: [number, number, number, boolean][] = [];
  for (let j = Math.max(0, Math.ceil((R.minZ - pad - z0) / cell)); j <= Math.min(nz - 1, (R.maxZ + pad - z0) / cell); j++)
    for (let i = Math.max(0, Math.ceil((R.minX - pad - x0) / cell)); i <= Math.min(nx - 1, (R.maxX + pad - x0) / cell); i++) {
      const x = x0 + i * cell, z = z0 + j * cell, k = j * nx + i, wet = wetAt(x, z), d = shore(x, z);
      if (!wet && d >= SPOILT) good.push([x, z, heights[k]]);
      else if (inBox(R, x, z) && (wet || canal.edges.some((e) => edgeGap(e, x, z) < SPOILT))) fix.push([x, z, k, wet]);
    }
  for (const [x, z, k, wet] of fix) {
    let sum = 0, all = 0;
    for (const [gx, gz, h] of good) {
      const d2 = (gx - x) ** 2 + (gz - z) ** 2;
      if (d2 > 45 * 45) continue;
      const w = 1 / (d2 * d2);
      sum += w * h; all += w;
    }
    if (!all) continue;
    const h = Math.fround(wet ? sum / all : Math.max(heights[k], sum / all));
    if (h === heights[k]) continue;
    was.set(k, heights[k]);
    heights[k] = h;
  }
  for (const [x, z, y] of MOUTH_NODES) {
    const k = Math.round((z - z0) / cell) * nx + Math.round((x - x0) / cell);
    if (heights[k] === Math.fround(y)) continue;
    was.set(k, heights[k]);
    heights[k] = y;
  }
  return was;
}

/** Výška terénu před zvednutím břehů: střechy domů zůstanou na svých kótách. */
export function groundBefore(data: TerrainData, was: ReadonlyMap<number, number> | null | undefined): (x: number, z: number) => number {
  if (!was?.size) return (x, z) => sampleHeight(data, x, z);
  const { x0, z0, cell, nx, nz, heights } = data;
  return (x, z) => {
    if (x < RAISE.minX - cell || x > MOUTH_X + cell || z < MOUTH_Z - cell || z > RAISE.maxZ + cell) return sampleHeight(data, x, z);
    const i = Math.max(0, Math.min(nx - 2, Math.floor((x - x0) / cell))), j = Math.max(0, Math.min(nz - 2, Math.floor((z - z0) / cell)));
    const a = Math.max(0, Math.min(1, (x - x0) / cell - i)), b = Math.max(0, Math.min(1, (z - z0) / cell - j)), k = j * nx + i, h = (q: number) => was.get(q) ?? heights[q];
    return (h(k) * (1 - a) + h(k + 1) * a) * (1 - b) + (h(k + nx) * (1 - a) + h(k + nx + 1) * a) * b;
  };
}

/**
 * Výška, ze které dům bere patu a střechu: jako `sampleHeight`, ale uzly posunuté u nájezdů mostů mají původní
 * výšku, i v mřížce ulic v zářezu (`cut`). Hladiny a povrchy tím počítat nesmí, jde o kopii jen pro domy.
 */
export function groundBeforeFit(data: TerrainData, fitted: ReadonlyMap<number, number> | null | undefined,
  levels?: StreetLevels): (x: number, z: number) => number {
  if (!fitted?.size) return (x, z) => sampleHeight(data, x, z);
  const heights = Float32Array.from(data.heights);
  for (const [i, y] of fitted) heights[i] = y;
  let { cut } = data;
  if (cut) {
    // Mřížku ulic v zářezu spočítá znovu stejný postup jako ve hře; jiné než posunuté uzly zůstanou, jak jsou.
    const again = { ...data, heights };
    levelStreetGround(again, levels);
    const grid = cut.grid, own = Float32Array.from(grid.heights), fresh = again.cut!.grid;
    const a = Math.round((grid.x0 - data.x0) / data.cell), b = Math.round((grid.z0 - data.z0) / data.cell);
    const fa = Math.round((fresh.x0 - data.x0) / data.cell), fb = Math.round((fresh.z0 - data.z0) / data.cell);
    for (const i of fitted.keys()) {
      const ix = i % data.nx - a, iz = Math.floor(i / data.nx) - b;
      if (ix >= 0 && iz >= 0 && ix < grid.nx && iz < grid.nz) own[iz * grid.nx + ix] = fresh.heights[(iz + b - fb) * fresh.nx + ix + a - fa];
    }
    cut = { ...cut, grid: { ...grid, heights: own } };
  }
  const before = { ...data, heights, cut };
  return (x, z) => sampleHeight(before, x, z);
}

/** Výška pro střechy domů: před nájezdy mostů i před zvednutím břehů Čertovky. */
export function houseSampler(data: TerrainData, beforeBanks: (x: number, z: number) => number,
  beforeFit: (x: number, z: number) => number): (x: number, z: number) => number {
  return (x, z) => beforeFit(x, z) + beforeBanks(x, z) - sampleHeight(data, x, z);
}

function edgeGap(e: CanalEdge, x: number, z: number): number {
  const dx = e.bx - e.ax, dz = e.bz - e.az, t = Math.max(0, Math.min(1, ((x - e.ax) * dx + (z - e.az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - e.ax - dx * t, z - e.az - dz * t);
}

/** Místa žebříků ve zdi (nejbližší hrana k bodu): otevřené břehy mimo domy, z každé strany jezu u mlýna. */
const LADDERS: readonly [number, number][] = [[-950, 69], [-940, 88], [-988, 200], [-976, 265], [-998, 352], [-1012, 420], [-1032, 500], [-1014, 540]];

/** Žebříky z vody na břeh: kolmou zeď vysokou 2–3 m plavec jinak nepřeleze. */
export function canalLadders(canal: Canal, ground: (x: number, z: number) => number, level: (x: number, z: number) => number) {
  return LADDERS.map(([px, pz]) => {
    let best = canal.edges[0], x = 0, z = 0, near = Infinity;
    for (const e of canal.edges) {
      const len = Math.hypot(e.bx - e.ax, e.bz - e.az);
      if (len < 1.6) continue;
      const t = Math.max(0.8 / len, Math.min(1 - 0.8 / len, ((px - e.ax) * (e.bx - e.ax) + (pz - e.az) * (e.bz - e.az)) / (len * len)));
      const qx = e.ax + (e.bx - e.ax) * t, qz = e.az + (e.bz - e.az) * t, d = Math.hypot(px - qx, pz - qz);
      if (d < near) { near = d; best = e; x = qx; z = qz; }
    }
    return { kind: 'ladder' as const, x, z, nx: -best.nx, nz: -best.nz, ground: level(x, z) - 1.5, top: ground(x + best.nx * 0.7, z + best.nz * 0.7) };
  });
}

/** Přesná maska v korytě: rastr po 4 m jinak nechá chodce plavat na dlažbě a plavce stát na dně. */
export function exactCanal(canal: Canal, river: RiverMask): void {
  river.exact = (x, z) => {
    // u okraje výřezu maska klesá k nule a nechala by přes ústí suchý pruh; tam platí rastr
    const { x0, z0 } = canal.mask, i = x0 + Math.floor((x - x0) / CELL) * CELL, j = z0 + Math.floor((z - z0) / CELL) * CELL;
    if (!inBox(CANAL_BOX, i, j) || !inBox(CANAL_BOX, i + CELL, j) || !inBox(CANAL_BOX, i, j + CELL) || !inBox(CANAL_BOX, i + CELL, j + CELL)) return undefined;
    const d = canalInset(canal, x, z);
    return d > -SPAN + 0.05 ? d > EDGE : undefined;
  };
}
