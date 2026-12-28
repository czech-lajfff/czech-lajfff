// Úseky hladiny Vltavy mezi jezy (#31): čistá logika sdílená pipeline (tools/build-terrain.mjs) i hrou
// (src/world/Terrain.ts, Environment.ts). Bez three.js a bez DOM. Rastry jsou řídké po blocích (sparseRaster.mjs),
// plné kopie (rasterWater, labelPools) používá pipeline.
//
// Postup: vodní plochy se rastrují do masky (buňka `cell` m, středy buněk, even-odd s dírami), řezy (jezy,
// vrata plavebních komor, ručně doplněné přepážky) se do masky vypálí jako 8souvislá bariéra a z „semínek“
// jednotlivých úseků se pustí 4souvislé vyplňování. Buňky bariér a nedosažené komory (mezi vraty) pak
// převezmou úsek souseda s nejnižším indexem (= nejvýš po proudu, tedy horní voda). Voda, kam se z žádného
// semínka nedostaneme (rybníky, tůně), zůstane 0 a není součástí řeky.

import { SparseRaster } from './sparseRaster.mjs';

/** buňka rastru úseků v metrech (stejná jako maska vody ve hře, Terrain.WM_CELL) */
export const RIVER_CELL = 4;
/** hodnota buňky bariéry během výpočtu */
const BARRIER = 254;
/** max. vzdálenost (v buňkách) pohlcení bariér a komor od označené vody */
const ABSORB = 80;

/**
 * Even-odd rastrování prstenců (vnější + díry) po středech buněk: fn(index) pro každou buňku uvnitř.
 * Stejný algoritmus jako dřívější WaterMask.raster (hra) – výsledek je bit po bitu shodný.
 */
export function rasterRings(rings, bbox, cell, nx, nz, fn) {
  const X0 = bbox.minX, Z0 = bbox.minZ;
  let z0 = Infinity, z1 = -Infinity, x0 = Infinity, x1 = -Infinity;
  for (const r of rings) for (let i = 0; i < r.length; i += 2) {
    if (r[i] < x0) x0 = r[i];
    if (r[i] > x1) x1 = r[i];
    if (r[i + 1] < z0) z0 = r[i + 1];
    if (r[i + 1] > z1) z1 = r[i + 1];
  }
  const ix0 = Math.max(0, Math.floor((x0 - X0) / cell)), ix1 = Math.min(nx - 1, Math.ceil((x1 - X0) / cell));
  const iz0 = Math.max(0, Math.floor((z0 - Z0) / cell)), iz1 = Math.min(nz - 1, Math.ceil((z1 - Z0) / cell));
  // Hrany podle prvního řádku, kterého se týkají (s rezervou řádku; přesnou podmínku ověří smyčka). Řádek pak
  // prochází jen hrany ve své výšce: řeka má tisíce vrcholů a tisíce řádků.
  const starts = [];
  for (const r of rings) {
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const zi = r[i + 1], zj = r[j + 1];
      if (zi === zj) continue;
      const first = Math.max(iz0, Math.floor((Math.min(zi, zj) - Z0) / cell - 0.5));
      const last = Math.min(iz1, Math.ceil((Math.max(zi, zj) - Z0) / cell - 0.5));
      if (first <= last) (starts[first - iz0] ??= []).push({ x: r[i], z: zi, xj: r[j], zj, last });
    }
  }
  const xs = [], active = [];
  for (let iz = iz0; iz <= iz1; iz++) {
    const z = Z0 + (iz + 0.5) * cell;
    xs.length = 0;
    const added = starts[iz - iz0];
    if (added) for (const e of added) active.push(e);
    let kept = 0;
    for (let n = 0; n < active.length; n++) {
      const e = active[n];
      if (e.last < iz) continue;
      active[kept++] = e;
      if ((e.z > z) !== (e.zj > z)) xs.push(e.x + ((z - e.z) / (e.zj - e.z)) * (e.xj - e.x));
    }
    active.length = kept;
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const a0 = Math.max(ix0, Math.ceil((xs[k] - X0) / cell - 0.5));
      const a1 = Math.min(ix1, Math.floor((xs[k + 1] - X0) / cell - 0.5));
      for (let ix = a0; ix <= a1; ix++) fn(iz * nx + ix);
    }
  }
}

/** rozměry rastru pro bbox */
export function gridSize(bbox, cell) {
  return { nx: Math.ceil((bbox.maxX - bbox.minX) / cell), nz: Math.ceil((bbox.maxZ - bbox.minZ) / cell) };
}

/** Maska vody: sjednocení ploch (každá plocha even-odd se svými dírami). Řídký rastr, 1 = voda. */
export function waterRaster(bbox, cell, areas) {
  const { nx, nz } = gridSize(bbox, cell);
  const grid = new SparseRaster(nx, nz);
  for (const a of areas) rasterRings([a.p, ...(a.holes ?? [])], bbox, cell, nx, nz, (i) => grid.set(i, 1));
  return grid.trim();
}

/** Maska vody jako plné pole po řádcích (Uint8Array, 1 = voda). */
export function rasterWater(bbox, cell, areas) { return waterRaster(bbox, cell, areas).dense(); }

/** prodlouží lomenou čáru na obou koncích o `ext` metrů (řez se tak zakousne do břehu) */
export function extendLine(p, ext) {
  const n = p.length / 2;
  if (n < 2 || !ext) return Array.from(p);
  const out = Array.from(p);
  const end = (ax, az, bx, bz) => { const dx = ax - bx, dz = az - bz, l = Math.hypot(dx, dz) || 1; return [ax + (dx / l) * ext, az + (dz / l) * ext]; };
  const [sx, sz] = end(p[0], p[1], p[2], p[3]);
  const [ex, ez] = end(p[2 * n - 2], p[2 * n - 1], p[2 * n - 4], p[2 * n - 3]);
  out.unshift(sx, sz);
  out.push(ex, ez);
  return out;
}

/** vypálí lomenou čáru do rastru jako 8souvislý řetěz buněk (krok čtvrt buňky); fn(index) pro každou buňku */
export function rasterLine(p, bbox, cell, nx, nz, fn) {
  const step = cell / 4;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    let last = -1;
    for (let k = 0; k <= n; k++) {
      const x = ax + ((bx - ax) * k) / n, z = az + ((bz - az) * k) / n;
      const ix = Math.floor((x - bbox.minX) / cell), iz = Math.floor((z - bbox.minZ) / cell);
      if (ix < 0 || iz < 0 || ix >= nx || iz >= nz) continue;
      const idx = iz * nx + ix;
      if (idx !== last) { fn(idx); last = idx; }
    }
  }
}

/**
 * Označí úseky řeky v masce vody.
 * @param mask řídký rastr (nenulové = voda), nemění se
 * @param cuts řezy [{ p: [x, z, ...], ext? }] (ext = prodloužení konců v m, výchozí 6)
 * @param seeds semínka [{ x, z, pool }] (pool = index úseku od 0, seřazené po proudu)
 * @returns { grid: SparseRaster (0 = není řeka, k + 1 = úsek k), leaks: [{ a, b, x, z }], missing: number[] }
 */
export function labelRaster(mask, bbox, cell, cuts, seeds) {
  const { nx, nz } = gridSize(bbox, cell);
  const N = nx * nz;
  const lab = new SparseRaster(nx, nz);
  mask.forEach((i) => lab.set(i, 255)); // 255 = voda bez úseku
  for (const c of cuts) rasterLine(extendLine(c.p, c.ext ?? 6), bbox, cell, nx, nz, (i) => { if (lab.get(i)) lab.set(i, BARRIER); });
  const leaks = [], missing = [];
  const stack = [];
  for (const s of seeds) {
    let ix = Math.floor((s.x - bbox.minX) / cell), iz = Math.floor((s.z - bbox.minZ) / cell);
    // semínko na souši (zaokrouhlení rastru): nejbližší voda do 5 buněk
    let start = -1;
    for (let r = 0; r <= 5 && start < 0; r++)
      for (let dz = -r; dz <= r && start < 0; dz++)
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const x = ix + dx, z = iz + dz;
          if (x < 0 || z < 0 || x >= nx || z >= nz) continue;
          const v = lab.at(x, z);
          if (v === 255 || (v && v < BARRIER)) { start = z * nx + x; break; }
        }
    if (start < 0) { missing.push(s.pool); continue; }
    const id = s.pool + 1;
    const found = lab.get(start);
    if (found === id) continue;
    if (found !== 255) { leaks.push({ a: id - 1, b: found - 1, x: s.x, z: s.z }); continue; }
    stack.push(start);
    lab.set(start, id);
    while (stack.length) {
      const i = stack.pop();
      const x = i % nx;
      for (let k = 0; k < 4; k++) {
        const j = k === 0 ? (x > 0 ? i - 1 : -1) : k === 1 ? (x < nx - 1 ? i + 1 : -1) : k === 2 ? i - nx : i + nx;
        if (j < 0 || j >= N) continue;
        const v = lab.get(j);
        if (v === 255) { lab.set(j, id); stack.push(j); }
        else if (v && v !== BARRIER && v !== id && leaks.length < 20 && !leaks.some((l) => (l.a === id - 1 && l.b === v - 1) || (l.b === id - 1 && l.a === v - 1)))
          leaks.push({ a: id - 1, b: v - 1, x: bbox.minX + ((j % nx) + 0.5) * cell, z: bbox.minZ + (Math.floor(j / nx) + 0.5) * cell });
      }
    }
  }
  // bariéry a komory mezi vraty: převezmou úsek souseda s nejnižším indexem (horní voda); vlny BFS v pořadí
  // indexů → deterministické; nejvýš ABSORB buněk od řeky (komora, ne celý úsek bez semínka)
  let front = [];
  const nb = (i, f) => { const x = i % nx; if (x > 0) f(i - 1); if (x < nx - 1) f(i + 1); if (i >= nx) f(i - nx); if (i + nx < N) f(i + nx); };
  lab.forEach((i, v) => {
    if (v !== BARRIER && v !== 255) return;
    let near = false;
    nb(i, (j) => { const w = lab.get(j); if (w && w < BARRIER) near = true; });
    if (near) front.push(i);
  });
  front.sort((p, q) => p - q);
  for (let wave = 0; wave < ABSORB && front.length; wave++) {
    const upd = [];
    for (const i of front) {
      let best = 0;
      nb(i, (j) => { const w = lab.get(j); if (w && w < BARRIER && (!best || w < best)) best = w; });
      if (best) upd.push(i, best);
    }
    const next = [];
    for (let k = 0; k < upd.length; k += 2) lab.set(upd[k], upd[k + 1]);
    for (let k = 0; k < upd.length; k += 2) nb(upd[k], (j) => { const w = lab.get(j); if (w === BARRIER || w === 255) { lab.set(j, 253); next.push(j); } });
    for (const j of next) lab.set(j, 255); // dočasná značka jen kvůli duplicitám ve frontě
    next.sort((p, q) => p - q);
    front = next;
  }
  // co zbylo (rybníky, tůně, bariéry mimo řeku): není řeka
  lab.forEach((i, v) => { if (v >= BARRIER) lab.set(i, 0); });
  return { grid: lab.trim(), nx, nz, leaks, missing };
}

/** Totéž nad plnými poli po řádcích: mask i labels jsou Uint8Array. */
export function labelPools(mask, bbox, cell, cuts, seeds) {
  const { nx, nz } = gridSize(bbox, cell);
  const sparse = new SparseRaster(nx, nz);
  for (let i = 0; i < mask.length; i++) if (mask[i]) sparse.set(i, 1);
  const { grid, leaks, missing } = labelRaster(sparse, bbox, cell, cuts, seeds);
  return { labels: grid.dense(), nx, nz, leaks, missing };
}

/**
 * Úseky řeky na disku: river.json (OSM: řezy, semínka) a river-levels.json (výšky hladin z DMR 5G) jsou zvlášť,
 * protože mají jiný zdroj a licenci. Spojují se podle id úseku; když si soubory neodpovídají, vrátí null.
 */
export function joinRiver(river, levels) {
  const byId = new Map(levels.pools.map((p) => [p.id, p]));
  if (byId.size !== river.pools.length || river.pools.some((p) => !byId.has(p.id))) return null;
  return {
    datum: levels.datum,
    bbox: river.bbox,
    cell: river.cell,
    pools: river.pools.map(({ id, name, seeds }) => {
      const { level, asl, dem } = byId.get(id);
      return { id, name, level, asl, dem, seeds };
    }),
    cuts: river.cuts,
  };
}

/** opak joinRiver: obsah obou souborů (pipeline a tools/split-river.mjs) */
export function splitRiver({ datum, bbox, cell, pools, cuts }) {
  return {
    river: {
      note: 'Úseky hladiny Vltavy mezi jezy (tools/build-terrain.mjs, katalog tools/data/vltava.json). Výšky hladin jsou v river-levels.json. Data © přispěvatelé OpenStreetMap (ODbL 1.0).',
      bbox, cell,
      pools: pools.map(({ id, name, seeds }) => ({ id, name, seeds })),
      cuts,
    },
    levels: {
      note: 'Výšky hladin úseků Vltavy z river.json (tools/build-terrain.mjs). level = hladina v m nad y = 0 (datum m n. m.). Data: DMR 5G © ČÚZK (CC BY 4.0), upraveno.',
      datum,
      pools: pools.map(({ id, level, asl, dem }) => ({ id, level, asl, dem })),
    },
  };
}
