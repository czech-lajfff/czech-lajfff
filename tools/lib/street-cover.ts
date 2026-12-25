// Zakrývá ulice místa, kde se pod ní terén nekreslí (src/world/streetCut.ts)? Nakreslí silnice dlaždic do rastru po půl metru
// a porovná je s maskou. Používá generátor výšek ulic a test nad skutečnými daty.
import { existsSync, readFileSync } from 'node:fs';
import { decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import type { TerrainData, TileData } from '../../src/data/types';
import { BANK_CROWN, BANK_EDGE, KIND, STREET_FLOOR } from '../../src/roads/roadGeometry';
import { UNDER } from '../../src/roads/cutSkirt';
import type { RoadIndex } from '../../src/roads/workerRoads';
import { surfaceHeight } from '../../src/world/heightfield';
import { CUT_BLOCK, inStreetCut } from '../../src/world/streetCut';

const T = 500, STEP = 0.5, DIR = 'public/data/world/';
/** ulice nízko pod zemí ji ještě zakryje svým odstupem (m) */
const SLIGHT = 0.03, /** okraj a koruna zídky mají zemi pod sebou aspoň o tolik níž (m) */ CLEAR = 0.03;
export interface CoverSpot { x: number; z: number; /** o kolik je země výš (m) */ over: number }
/** díra a čím ji zakrýt: výška nakreslené plochy vedle a co to je: 0 vozovka, 1 kámen (zídka), 2 dlažba (chodník, schody) */
export interface CoverHole extends CoverSpot { y: number; kind: number }
/** `holes`: v masce není nic nakresleno; `pokes`: země vyčnívá nad nakreslenou ulici; `under`: země pod ulicí, po které hra počítá, vyjde výš než to, co se kreslí */
export interface Cover { area: number; holes: CoverHole[]; pokes: CoverSpot[]; under: CoverSpot[]; /** okraj a koruna zídky: země pod nimi vyčnívá, nebo je těsně pod povrchem */ edges: CoverSpot[]; banks: number; triangles: number }

export function streetCover(terrain: TerrainData, index: RoadIndex): Cover {
  const cut = terrain.cut!, raw: TerrainData = { ...terrain, cut: undefined }, floor = { ...cut.grid, waterLevelAsl: 0 } as unknown as TerrainData, out: Cover = { area: 0, holes: [], pokes: [], under: [], edges: [], banks: 0, triangles: 0 };
  const tiles = new Map<string, TileData | null>(), tile = (x: number, z: number) => {
    const k = `${x},${z}`; let t = tiles.get(k);
    if (t === undefined) { const f = DIR + tileFile(x, z); tiles.set(k, t = existsSync(f) ? decodeTile(readFileSync(f)) : null); }
    return t;
  };
  const x0 = cut.x0, z0 = cut.z0, nx = cut.bx * CUT_BLOCK / STEP, nz = cut.bz * CUT_BLOCK / STEP, top = new Float32Array(nx * nz).fill(-Infinity), path = new Uint8Array(nx * nz), what = new Uint8Array(nx * nz), edge = new Uint8Array(nx * nz);
  for (let tx = Math.floor(x0 / T); tx * T < x0 + cut.bx * CUT_BLOCK; tx++) for (let tz = Math.floor(z0 / T); tz * T < z0 + cut.bz * CUT_BLOCK; tz++) {
    const own = tile(tx, tz); if (!own) continue;
    const beside = [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => i || j ? tile(tx + i, tz + j)?.rails ?? [] : []));
    for (const g of index.build(own, terrain, undefined, beside)) if (g) {
      const P = g.position, I = g.index;
      out.banks += (g.banks?.length ?? 0) / 7; out.triangles += I.length / 3;
      for (let k = 0; k < I.length; k += 3) {
        const a = I[k] * 3, b = I[k + 1] * 3, c = I[k + 2] * 3, d = (P[b] - P[a]) * (P[c + 2] - P[a + 2]) - (P[c] - P[a]) * (P[b + 2] - P[a + 2]);
        if (Math.abs(d) < 1e-6) continue; // svislé stěny nic nezakryjí
        // podlaha zářezu jen zavírá spáry, ulici nenahradí
        if (g.road[I[k] * 4 + 3] === STREET_FLOOR || [a, b, c].every((v) => Math.abs(P[v + 1] + UNDER - surfaceHeight(floor, P[v], P[v + 2])) < 0.002)) continue;
        const code = g.road[I[k] * 4 + 3], kind = (code >> 8) & 15, col = (v: number) => (v - x0) / STEP - 0.5, row = (v: number) => (v - z0) / STEP - 0.5;
        const i1 = Math.min(nx - 1, col(Math.max(P[a], P[b], P[c]))), j1 = Math.min(nz - 1, row(Math.max(P[a + 2], P[b + 2], P[c + 2])));
        for (let i = Math.max(0, Math.ceil(col(Math.min(P[a], P[b], P[c])))); i <= i1; i++) for (let j = Math.max(0, Math.ceil(row(Math.min(P[a + 2], P[b + 2], P[c + 2])))); j <= j1; j++) {
          const x = x0 + (i + 0.5) * STEP, z = z0 + (j + 0.5) * STEP, v = ((x - P[a]) * (P[c + 2] - P[a + 2]) - (P[c] - P[a]) * (z - P[a + 2])) / d, w = ((P[b] - P[a]) * (z - P[a + 2]) - (x - P[a]) * (P[b + 2] - P[a + 2])) / d;
          if (v < -1e-6 || w < -1e-6 || v + w > 1 + 1e-6) continue;
          const y = P[a + 1] * (1 - v - w) + P[b + 1] * v + P[c + 1] * w, n = j * nx + i;
          if (y > top[n]) { top[n] = y; edge[n] = (kind === KIND.curb && (code & 7) === BANK_CROWN) || (kind === KIND.sidewalk && (code & 7) === BANK_EDGE) ? 1 : 0; path[n] = kind === KIND.footway ? 1 : 0; what[n] = kind === KIND.carriage || kind === KIND.nonAsphalt || kind === KIND.tram ? 0 : kind === KIND.curb && (code & 7) === BANK_CROWN ? 1 : 2; }
        }
      }
    }
  }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + (i + 0.5) * STEP, z = z0 + (j + 0.5) * STEP, y = top[j * nx + i];
    if (inStreetCut(cut, x, z)) { out.area += STEP * STEP; if (y === -Infinity) out.holes.push({ x, z, over: surfaceHeight(raw, x, z) - surfaceHeight(terrain, x, z), y: 0, kind: 1 }); else { const over = surfaceHeight(terrain, x, z) - y; if (over > 0) out.under.push({ x, z, over }); } }
    else if (y > -Infinity && !path[j * nx + i]) { const over = surfaceHeight(raw, x, z) - y; if (over > SLIGHT) out.pokes.push({ x, z, over }); if (edge[j * nx + i] && over > -CLEAR) out.edges.push({ x, z, over }); }
  }
  // souvislá díra dostane výšku plochy, na kterou navazuje; sousedí-li s ulicí i korunou zídky, platí nižší z nich
  const cell = (h: CoverSpot) => Math.floor((h.z - z0) / STEP) * nx + Math.floor((h.x - x0) / STEP), left = new Map(out.holes.map((h) => [cell(h), h]));
  while (left.size) {
    const group: CoverHole[] = [], rim: { x: number; z: number; n: number }[] = [], open = [left.keys().next().value!];
    while (open.length) {
      const n = open.pop()!, h = left.get(n); if (!h) continue;
      left.delete(n); group.push(h);
      for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const m = n + j * nx + i; if (left.has(m)) open.push(m); else if (top[m] > -Infinity) rim.push({ x: h.x + i * STEP, z: h.z + j * STEP, n: m }); }
    }
    const low = Math.min(...rim.map((r) => top[r.n])), near = rim.filter((r) => top[r.n] < low + 0.6);
    for (const h of group) { const r = near.reduce((a, b) => Math.hypot(b.x - h.x, b.z - h.z) < Math.hypot(a.x - h.x, a.z - h.z) ? b : a, near[0]); if (r) { h.y = top[r.n]; h.kind = what[r.n]; } else h.y = surfaceHeight(raw, h.x, h.z); }
  }
  return out;
}

/** Spáry mezi pásy užší než rastr nahoře: je v nich vidět podlaha zářezu jako černá štěrbina. Záplaty po půl metru leží těsně pod okolím. */
export function streetSlits(terrain: TerrainData, index: RoadIndex): number[] {
  const cut = terrain.cut!, floor = { ...cut.grid, waterLevelAsl: 0 } as unknown as TerrainData, S = 0.1, N = 5, UNDER_EDGE = 0.02;
  const read = (x: number, z: number) => existsSync(DIR + tileFile(x, z)) ? decodeTile(readFileSync(DIR + tileFile(x, z))) : null;
  /** podle čtverce 0,5 m: pro každý vzorek výška nejvyšší plochy a její druh */
  const cells = new Map<string, { top: Float32Array; kind: Uint8Array }>(), x1 = cut.x0 + cut.bx * CUT_BLOCK, z1 = cut.z0 + cut.bz * CUT_BLOCK, inside = new Map<string, boolean>();
  const near = (i: number, j: number) => { const k = `${i},${j}`; let v = inside.get(k); if (v === undefined) inside.set(k, v = [-0.3, 0.8].some((a) => [-0.3, 0.8].some((b) => inStreetCut(cut, i / 2 + a, j / 2 + b))) || inStreetCut(cut, i / 2 + 0.25, j / 2 + 0.25)); return v; };
  for (let tx = Math.floor(cut.x0 / T); tx * T < x1; tx++) for (let tz = Math.floor(cut.z0 / T); tz * T < z1; tz++) {
    const own = read(tx, tz); if (!own) continue;
    for (const g of index.build(own, terrain, undefined, [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => i || j ? read(tx + i, tz + j)?.rails ?? [] : [])))) if (g) for (let k = 0; k < g.index.length; k += 3) {
      const P = g.position, a = g.index[k] * 3, b = g.index[k + 1] * 3, c = g.index[k + 2] * 3, d = (P[b] - P[a]) * (P[c + 2] - P[a + 2]) - (P[c] - P[a]) * (P[b + 2] - P[a + 2]);
      if (Math.abs(d) < 1e-6 || g.road[g.index[k] * 4 + 3] === STREET_FLOOR || [a, b, c].every((v) => Math.abs(P[v + 1] + UNDER - surfaceHeight(floor, P[v], P[v + 2])) < 0.002)) continue;
      const code = g.road[g.index[k] * 4 + 3], t = (code >> 8) & 15, kind = t === KIND.carriage || t === KIND.nonAsphalt || t === KIND.tram ? 0 : t === KIND.curb && (code & 7) === BANK_CROWN ? 1 : 2;
      const u1 = Math.floor(Math.max(P[a], P[b], P[c]) / S), v1 = Math.floor(Math.max(P[a + 2], P[b + 2], P[c + 2]) / S);
      for (let u = Math.ceil(Math.min(P[a], P[b], P[c]) / S); u <= u1; u++) for (let v = Math.ceil(Math.min(P[a + 2], P[b + 2], P[c + 2]) / S); v <= v1; v++) {
        const i = Math.floor(u / N), j = Math.floor(v / N); if (!near(i, j)) continue;
        const x = u * S, z = v * S, p = ((x - P[a]) * (P[c + 2] - P[a + 2]) - (P[c] - P[a]) * (z - P[a + 2])) / d, q = ((P[b] - P[a]) * (z - P[a + 2]) - (x - P[a]) * (P[b + 2] - P[a + 2])) / d;
        if (p < -0.002 || q < -0.002 || p + q > 1.002) continue;
        const key = `${i},${j}`; let m = cells.get(key); if (!m) cells.set(key, m = { top: new Float32Array(N * N).fill(-Infinity), kind: new Uint8Array(N * N) });
        const n = (v - j * N) * N + u - i * N, y = P[a + 1] * (1 - p - q) + P[b + 1] * p + P[c + 1] * q;
        if (y > m.top[n]) { m.top[n] = y; m.kind[n] = kind; }
      }
    }
  }
  const out: number[] = [];
  for (const [key, m] of cells) {
    const [i, j] = key.split(',').map(Number);
    let open = 0, low = Infinity, kind = 0;
    for (let n = 0; n < N * N; n++) if (m.top[n] === -Infinity) { if (inStreetCut(cut, (i * N + n % N) * S, (j * N + Math.floor(n / N)) * S)) open++; } else if (m.top[n] < low) { low = m.top[n]; kind = m.kind[n]; }
    if (open) out.push(i, j, Math.floor((low - UNDER_EDGE) * 100), kind);
  }
  return out;
}
