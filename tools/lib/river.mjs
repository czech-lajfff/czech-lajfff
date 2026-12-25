// Úseky hladiny Vltavy mezi jezy (#31) pro tools/build-terrain.mjs: katalog jezů (tools/data/vltava.json)
// + jezy a vrata komor z OSM → řezy, semínka, označení úseků v masce vody (src/world/riverPools.mjs)
// a hladina každého úseku změřená z DEM. Offline a deterministické (vstupy jsou soubory, žádná náhoda).
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { RIVER_CELL, rasterWater, labelPools, gridSize } from '../../src/world/riverPools.mjs';

const r1 = (v) => Math.round(v * 10) / 10;
const r05 = (v) => Math.round(v * 20) / 20;

/** cesty OSM (id → [lat, lon][]) z prvního existujícího souboru; uzly se ignorují */
export async function loadOsmWays(files) {
  for (const f of files) {
    if (!f || !existsSync(f)) continue;
    const { elements } = JSON.parse(await readFile(f, 'utf8'));
    const ways = new Map();
    for (const e of elements) if (e.type === 'way' && e.geometry && (e.tags?.waterway || e.tags?.lock)) ways.set(e.id, e.geometry.map((g) => [g.lat, g.lon]));
    return { file: f, ways };
  }
  return { file: null, ways: new Map() };
}

const inBox = (b, x, z, m = 0) => x >= b.minX - m && x <= b.maxX + m && z >= b.minZ - m && z <= b.maxZ + m;

/**
 * Řezy a semínka z katalogu oříznuté na bbox světa.
 * @returns { pools: [{ id, name, datum, seeds: [[x, z]] }], cuts: [{ name, kind, ext, p, up, down, head }], warnings }
 */
export function riverSetup(catalog, ways, bbox, toLocal) {
  const warnings = [];
  const pools = [];
  for (const p of catalog.pools) {
    const seeds = p.seeds.map(([la, lo]) => toLocal(la, lo)).filter(([x, z]) => inBox(bbox, x, z, -2));
    if (seeds.length) pools.push({ id: p.id, name: p.name, datum: !!p.datum, seeds: seeds.map(([x, z]) => [r1(x), r1(z)]) });
  }
  const cuts = [];
  for (const c of catalog.cuts) {
    const lines = [];
    for (const id of c.osm ?? []) {
      const g = ways.get(id);
      if (!g) { warnings.push(`řez „${c.name}“: chybí cesta OSM ${id} (node tools/fetch-osm-water.mjs)`); continue; }
      lines.push(g);
    }
    for (const m of c.manual ?? []) lines.push(m);
    for (const l of lines) {
      const p = l.flatMap(([la, lo]) => toLocal(la, lo).map(r1));
      let inside = false;
      for (let i = 0; i < p.length; i += 2) if (inBox(bbox, p[i], p[i + 1], 30)) inside = true;
      if (inside) cuts.push({ name: c.name, kind: c.kind ?? 'weir', ext: c.ext ?? 6, p, up: c.up, down: c.down, head: c.head });
    }
  }
  return { pools, cuts, warnings };
}

/**
 * Označí úseky v masce vody a změří hladinu každého úseku.
 * @param demAt (x, z) → nadmořská výška (DEM, m n. m.)
 * @returns { labels, nx, nz, cell, pools: [{ id, name, datum, seeds, asl, samples }], leaks, missing }
 */
export function measurePools(setup, base, demAt) {
  const bbox = base.bbox, cell = RIVER_CELL;
  const mask = rasterWater(bbox, cell, base.water);
  const seeds = setup.pools.flatMap((p, k) => p.seeds.map(([x, z]) => ({ x, z, pool: k })));
  const r = labelPools(mask, bbox, cell, setup.cuts, seeds);
  const { nx, nz } = gridSize(bbox, cell);
  const L = r.labels;
  // vzorky hladiny: buňky úseku, jejichž okolí ±3 buňky (12 m) je celé v tomtéž úseku (bez břehů a ostrovů)
  const vals = setup.pools.map(() => []), all = setup.pools.map(() => []);
  for (let iz = 3; iz < nz - 3; iz++) for (let ix = 3; ix < nx - 3; ix++) {
    const i = iz * nx + ix, v = L[i];
    if (!v) continue;
    const h = demAt(bbox.minX + (ix + 0.5) * cell, bbox.minZ + (iz + 0.5) * cell);
    if (!Number.isFinite(h)) continue;
    all[v - 1].push(h);
    let inner = true;
    for (let dz = -3; dz <= 3 && inner; dz++) for (let dx = -3; dx <= 3; dx++) if (L[i + dz * nx + dx] !== v) { inner = false; break; }
    if (inner) vals[v - 1].push(h);
  }
  const p20 = (a) => { const s = Float64Array.from(a).sort(); return s[Math.floor(s.length * 0.2)]; };
  const pools = setup.pools.map((p, k) => {
    const src = vals[k].length >= 50 ? vals[k] : all[k];
    return { ...p, asl: src.length ? p20(src) : NaN, samples: src.length };
  });
  return { labels: L, nx, nz, cell, pools, leaks: r.leaks, missing: r.missing };
}

/**
 * Hladiny relativně k datu (úsek s datum: true, zaokrouhleno na 0,1 m kvůli formátu terrain.bin);
 * úroveň úseku zaokrouhlená na 5 cm. Úsek bez vzorků DEM převezme hladinu souseda (varování).
 */
export function poolLevels(measured, fallbackDatum) {
  const d = measured.pools.find((p) => p.datum && Number.isFinite(p.asl));
  const datum = r1(d ? d.asl : fallbackDatum);
  const levels = measured.pools.map((p) => (Number.isFinite(p.asl) ? r05(p.asl - datum) : NaN));
  for (let k = 0; k < levels.length; k++) if (!Number.isFinite(levels[k])) levels[k] = levels[k - 1] ?? levels.find(Number.isFinite) ?? 0;
  return { datum, levels };
}

/** úseky řeky pro hru (viz src/world/river.ts); na disk jdou přes river-files.mjs do dvou souborů */
export function riverJson(setup, measured, datum, levels, bbox) {
  return {
    datum,
    bbox,
    cell: RIVER_CELL,
    pools: measured.pools.map((p, k) => ({ id: p.id, name: p.name, level: levels[k], asl: r05(datum + levels[k]), dem: Number.isFinite(p.asl) ? Math.round(p.asl * 100) / 100 : null, seeds: p.seeds })),
    cuts: setup.cuts.map((c) => ({ name: c.name, kind: c.kind, ext: c.ext, p: c.p })),
  };
}
