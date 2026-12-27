// Úseky hladiny Vltavy (#31): testy sdílené logiky riverPools.mjs nad skutečnými daty
// (public/data/river.json, world/base.bin, terrain.bin, tools/data/vltava.json) a offline testy
// npm run data:water (tools/fetch-osm-water.mjs s mockovaným Overpassem, bez sítě a data-raw).
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { Polyline } from '../../src/core/util';
import { toLocal } from '../../src/geo/proj';
import { Collision } from '../../src/world/Collision';
import { waterLevelOf } from '../../src/world/heightfield';
import { RiverMask, TROJA_CHANNEL_AXIS, type RiverData } from '../../src/world/river';
import { waterLevelBarrier } from '../../src/vehicles/paddleCraftLogic';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { RIVER_CELL, gridSize, labelPools, rasterWater } from '../../src/world/riverPools.mjs';
import { Terrain } from '../../src/world/Terrain';
// @ts-expect-error — sdílený JS modul pipeline
import { loadOsmWays, measurePools, poolLevels, riverJson } from '../../tools/lib/river.mjs';

type CatalogPool = { id: string; name: string; datum?: boolean; seeds: [number, number][] };
type CatalogCut = {
  name: string; kind?: 'weir' | 'lock'; up?: string; down?: string; ext?: number; head?: number;
  osm?: number[]; manual?: [number, number][][];
};

const dataDir = new URL('../../public/data/', import.meta.url);
const data = (file: string) => readFileSync(new URL(file, dataDir));
const river = readRiver();
const catalog = JSON.parse(
  readFileSync(new URL('../../tools/data/vltava.json', import.meta.url), 'utf8'),
) as { pools: CatalogPool[]; cuts: CatalogCut[] };
const base = decodeBase(data('world/base.bin'));
const terrainData = decodeTerrain(data('terrain.bin'));
const mask = rasterWater(river.bbox, river.cell, base.water);
const seeds = river.pools.flatMap((p, k) => p.seeds.map(([x, z]) => ({ x, z, pool: k })));
const labeled = labelPools(mask, river.bbox, river.cell, river.cuts, seeds);
const water = new RiverMask(base.water, river, base.bbox);
const terrain = new Terrain(terrainData, base.bbox, water, 1);
const round1 = (v: number) => Math.round(v * 10) / 10;
const CERT_WEIR = 'Čertovka (jez u Velkopřevorského mlýna)';

function areaWithId(id: number) {
  const area = base.water.find((a) => a.id === id);
  if (!area) throw new Error(`chybí vodní plocha ${id}`);
  return area;
}

// Pro všechny buňky jednoho řádku platí stejné průsečíky s hranami.
function inRow(z: number, p: ArrayLike<number>) {
  const crossings: number[] = [];
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1];
    if ((zi > z) !== (zj > z)) crossings.push(((xj - xi) * (z - zi)) / (zj - zi) + xi);
  }
  return (x: number) => {
    let inside = false;
    for (const edge of crossings) if (x < edge) inside = !inside;
    return inside;
  };
}

/** buňky masky vody uvnitř plochy OSM (se středem v polygonu, případně mimo díry) a jejich úsek */
function areaCells(id: number) {
  const area = areaWithId(id);
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < area.p.length; i += 2) {
    minX = Math.min(minX, area.p[i]); maxX = Math.max(maxX, area.p[i]);
    minZ = Math.min(minZ, area.p[i + 1]); maxZ = Math.max(maxZ, area.p[i + 1]);
  }
  const cell = river.cell;
  const ix0 = Math.max(0, Math.floor((minX - river.bbox.minX) / cell));
  const ix1 = Math.min(labeled.nx - 1, Math.ceil((maxX - river.bbox.minX) / cell));
  const iz0 = Math.max(0, Math.floor((minZ - river.bbox.minZ) / cell));
  const iz1 = Math.min(labeled.nz - 1, Math.ceil((maxZ - river.bbox.minZ) / cell));
  const cells: { i: number; x: number; z: number; label: number }[] = [];
  for (let iz = iz0; iz <= iz1; iz++) {
    const z = river.bbox.minZ + (iz + 0.5) * cell;
    const inside = inRow(z, area.p), holes = (area.holes ?? []).map(h => inRow(z, h));
    for (let ix = ix0; ix <= ix1; ix++) {
      const i = iz * labeled.nx + ix;
      if (!mask[i]) continue;
      const x = river.bbox.minX + (ix + 0.5) * cell;
      if (!inside(x) || holes.some(h => h(x))) continue;
      cells.push({ i, x, z, label: labeled.labels[i] });
    }
  }
  return { area, cells };
}

function findWeirSides(name: string, upIdx: number, downIdx: number) {
  for (const cut of river.cuts) {
    if (cut.name !== name) continue;
    for (let i = 0; i + 3 < cut.p.length; i += 2) {
      const ax = cut.p[i], az = cut.p[i + 1], bx = cut.p[i + 2], bz = cut.p[i + 3];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 2) continue;
      const tx = (bx - ax) / len, tz = (bz - az) / len, nx = -tz, nz = tx;
      const steps = Math.max(1, Math.floor(len / 2));
      for (let k = 0; k <= steps; k++) {
        const s = (k / steps) * len, mx = ax + tx * s, mz = az + tz * s;
        for (let d = 6; d <= 50; d += 2) {
          const a: [number, number] = [mx + nx * d, mz + nz * d];
          const b: [number, number] = [mx - nx * d, mz - nz * d];
          const pa = water.pool(a[0], a[1]), pb = water.pool(b[0], b[1]);
          if (pa === upIdx + 1 && pb === downIdx + 1) return { up: a, down: b };
          if (pa === downIdx + 1 && pb === upIdx + 1) return { up: b, down: a };
        }
      }
    }
  }
  return null;
}

describe('úseky Vltavy: katalog, river.json a monotónnost hladin', () => {
  it('hladiny po proudu klesají, y = 0 je pod Staroměstským jezem a asl odpovídá datu', () => {
    expect(river.pools).toHaveLength(5);
    expect(river.cell).toBe(RIVER_CELL);
    expect(river.pools.find((p) => p.id === 'staromestsky')?.level).toBe(0);
    expect(river.datum).toBe(terrainData.waterLevelAsl);
    expect(river.datum).toBeCloseTo(185.1, 3);
    expect(Math.abs(river.datum * 10 - Math.round(river.datum * 10))).toBeLessThan(1e-9);
    for (const [k, p] of river.pools.entries()) {
      expect(Number.isFinite(p.level)).toBe(true);
      expect(Number.isFinite(p.asl)).toBe(true);
      expect(Math.abs(p.level * 20 - Math.round(p.level * 20))).toBeLessThan(1e-9);
      expect(p.asl).toBeCloseTo(river.datum + p.level, 6);
      expect(p.dem).not.toBeNull();
      expect(Math.abs(p.asl - p.dem!)).toBeLessThan(0.1);
      if (k > 0) {
        expect(p.level).toBeLessThan(river.pools[k - 1].level);
        expect(p.asl).toBeLessThan(river.pools[k - 1].asl);
      }
    }
  });

  it('river.json odpovídá katalogu vltava.json: semínka, řezy, druhy a směry po proudu', () => {
    const ids = river.pools.map((p) => p.id);
    expect(catalog.pools.map((p) => p.id)).toEqual(ids);
    expect(catalog.pools.find((p) => p.datum)?.id).toBe(river.pools.find((p) => p.level === 0)?.id);
    for (const [k, cp] of catalog.pools.entries()) {
      const rp = river.pools[k];
      expect(rp.name).toBe(cp.name);
      expect(rp.seeds).toEqual(cp.seeds.map(([lat, lon]) => toLocal(lat, lon).map(round1)));
      for (const [x, z] of rp.seeds) {
        expect(x).toBeGreaterThanOrEqual(river.bbox.minX);
        expect(x).toBeLessThanOrEqual(river.bbox.maxX);
        expect(z).toBeGreaterThanOrEqual(river.bbox.minZ);
        expect(z).toBeLessThanOrEqual(river.bbox.maxZ);
      }
    }
    expect(new Set(river.cuts.map((c) => c.name))).toEqual(new Set(catalog.cuts.map((c) => c.name)));
    for (const cc of catalog.cuts) {
      const entries = river.cuts.filter((c) => c.name === cc.name);
      expect(entries.length).toBeGreaterThan(0);
      for (const rc of entries) {
        expect(rc.kind).toBe(cc.kind ?? 'weir');
        expect(rc.ext).toBe(cc.ext ?? 6);
        expect(rc.p.length % 2).toBe(0);
        expect(rc.p.length).toBeGreaterThanOrEqual(4);
        expect(rc.p.every(Number.isFinite)).toBe(true);
      }
      for (const manual of cc.manual ?? []) {
        const expectedP = manual.flatMap(([lat, lon]) => toLocal(lat, lon).map(round1));
        expect(
          entries.some((rc) => rc.p.length === expectedP.length && rc.p.every((v, i) => v === expectedP[i])),
          `${cc.name}: ruční řez`,
        ).toBe(true);
      }
      if (cc.up && cc.down) {
        const up = ids.indexOf(cc.up), down = ids.indexOf(cc.down);
        expect(up).toBeGreaterThanOrEqual(0);
        expect(down).toBeGreaterThan(up);
      }
    }
  });

  it('maska úseků pokrývá celé BBOX: bez průsaků, bez chybějících semínek a se všemi pěti úseky', () => {
    expect(river.bbox).toEqual({
      minX: round1(base.bbox.minX), minZ: round1(base.bbox.minZ),
      maxX: round1(base.bbox.maxX), maxZ: round1(base.bbox.maxZ),
    });
    const { nx, nz } = gridSize(river.bbox, river.cell);
    expect([labeled.nx, labeled.nz]).toEqual([nx, nz]);
    expect(labeled.leaks).toEqual([]);
    expect(labeled.missing).toEqual([]);
    const counts = new Array(river.pools.length + 1).fill(0);
    let waterCells = 0, bad = 0;
    for (let i = 0; i < mask.length; i++) {
      if (mask[i]) waterCells++;
      const v = labeled.labels[i];
      if (v > river.pools.length) bad++;
      if (v && !mask[i]) bad++;
      if (v) counts[v]++;
    }
    expect(bad).toBe(0);
    expect(waterCells).toBeGreaterThan(200_000);
    for (let k = 1; k <= river.pools.length; k++) expect(counts[k]).toBeGreaterThan(1000);
    expect(counts.slice(1).reduce((a, b) => a + b, 0)).toBeGreaterThan(200_000);
  });

  it('pokrytí celé řeky v BBOX bez děr: každá buňka vody ve spojené komponentě s řekou má úsek', () => {
    const comp = new Int32Array(mask.length).fill(-1);
    const holes: number[] = [];
    let cid = 0;
    for (let i = 0; i < mask.length; i++) {
      if (!mask[i] || comp[i] >= 0) continue;
      const stack = [i];
      comp[i] = cid;
      let labeledCells = 0, unlabeledCells = 0;
      while (stack.length) {
        const k = stack.pop()!;
        if (labeled.labels[k]) labeledCells++;
        else unlabeledCells++;
        const x = k % labeled.nx;
        const neighbors = [x > 0 ? k - 1 : -1, x < labeled.nx - 1 ? k + 1 : -1, k - labeled.nx, k + labeled.nx];
        for (const j of neighbors) {
          if (j < 0 || j >= mask.length || !mask[j] || comp[j] >= 0) continue;
          comp[j] = cid;
          stack.push(j);
        }
      }
      if (labeledCells > 0 && unlabeledCells > 0) holes.push(unlabeledCells);
      cid++;
    }
    expect(holes).toEqual([]);
  });

  it('kulatý převod river.json: měření z DEM, poolLevels, riverJson a zpět do RiverMask', () => {
    const datumId = catalog.pools.find((p) => p.datum)!.id;
    const setup = {
      pools: river.pools.map((p) => ({ id: p.id, name: p.name, datum: p.id === datumId, seeds: p.seeds })),
      cuts: river.cuts.map((c) => ({ name: c.name, kind: c.kind, ext: c.ext, p: c.p })),
    };
    const measured = measurePools(setup, { bbox: river.bbox, water: base.water }, (x: number, z: number) => {
      const ix = Math.floor((x - river.bbox.minX) / river.cell);
      const iz = Math.floor((z - river.bbox.minZ) / river.cell);
      const v = labeled.labels[iz * labeled.nx + ix];
      return v ? river.pools[v - 1].dem! : NaN;
    });
    expect(measured.leaks).toEqual([]);
    expect(measured.missing).toEqual([]);
    const { datum, levels } = poolLevels(measured, terrainData.waterLevelAsl);
    expect(datum).toBe(river.datum);
    expect(levels).toEqual(river.pools.map((p) => p.level));
    const regenerated = riverJson(setup, measured, datum, levels, river.bbox);
    expect(regenerated).toEqual(river);
    const parsed = JSON.parse(JSON.stringify(regenerated)) as RiverData;
    expect(parsed).toEqual(river);
    const remade = new RiverMask(base.water, parsed, base.bbox);
    expect(remade.labels.length).toBe(measured.labels.length);
    let diff = 0;
    for (let i = 0; i < measured.labels.length; i++) if (remade.labels[i] !== measured.labels[i]) diff++;
    expect(diff).toBe(0);
  });
});

describe('waterLevelAt na hranách jezů', () => {
  it('hladina na obou stranách hlavních jezů skočí z horního úseku na dolní', () => {
    const weirs = catalog.cuts.filter((c) => (c.kind ?? 'weir') === 'weir' && c.name !== CERT_WEIR);
    expect(weirs.map((w) => w.name)).toEqual([
      'Šítkovský jez', 'jez u Mánesa', 'Staroměstský jez', 'Helmovský jez', 'jez Troja',
    ]);
    for (const w of weirs) {
      const upIdx = river.pools.findIndex((p) => p.id === w.up);
      const downIdx = river.pools.findIndex((p) => p.id === w.down);
      expect(upIdx).toBeGreaterThanOrEqual(0);
      expect(downIdx).toBeGreaterThan(upIdx);
      const sides = findWeirSides(w.name, upIdx, downIdx);
      expect(sides, w.name).not.toBeNull();
      const upLevel = terrain.waterLevelAt(sides!.up[0], sides!.up[1]);
      const downLevel = terrain.waterLevelAt(sides!.down[0], sides!.down[1]);
      expect(upLevel).toBeCloseTo(river.pools[upIdx].level, 4);
      expect(downLevel).toBeCloseTo(river.pools[downIdx].level, 4);
      expect(upLevel - downLevel).toBeGreaterThan(0.5);
    }
  });

  // Katalog vede Čertovku jako jez up: sitkov, down: staromestsky; jižní konec nad jezem patří sitkovu.
  it('Čertovka: na hranách jezu přejde hladina ze sitkova (+1,15 m) na staroměstský (0 m)', () => {
    const upIdx = river.pools.findIndex((p) => p.id === 'sitkov');
    const downIdx = river.pools.findIndex((p) => p.id === 'staromestsky');
    const sides = findWeirSides(CERT_WEIR, upIdx, downIdx);
    expect(sides).not.toBeNull();
    expect(terrain.waterLevelAt(sides!.up[0], sides!.up[1])).toBeCloseTo(river.pools[upIdx].level, 4);
    expect(terrain.waterLevelAt(sides!.down[0], sides!.down[1])).toBeCloseTo(river.pools[downIdx].level, 4);
  });
});

describe('kontrola vodních ploch v BBOX (Štvanice, Rohanský ostrov, Libeňský přístav, Smíchov, Botič)', () => {
  it('všechny buňky řeky (OSM plochy water=river) mají úsek; cíp u Kunratického potoka je suchý břeh', () => {
    // 19221 = Vltava od Vyšehradu na sever, 94126 = Vltava u Smíchova a Modřan,
    // 26327057 = Vltava na jižním okraji BBOX; všechny mají tag water=river.
    for (const id of [19221, 94126]) {
      const { cells } = areaCells(id);
      expect(cells.length, `plocha ${id}`).toBeGreaterThan(1000);
      expect(cells.filter((c) => c.label === 0), `plocha ${id}: buňky bez úseku`).toEqual([]);
    }
    // 26327057 leží nad Šítkovským jezem; až na pět buněk cípu je celá modrany (+2,45 m).
    const south = areaCells(26327057);
    expect(south.cells.length).toBeGreaterThan(1000);
    const isSpur = (c: { x: number; z: number }) => Math.abs(c.x + 1062) < 12 && Math.abs(c.z - 5775) < 12;
    const spur = south.cells.filter(isSpur);
    const rest = south.cells.filter((c) => !isSpur(c));
    expect(spur).toHaveLength(5);
    expect(new Set(rest.map((c) => c.label))).toEqual(new Set([1]));
    // Úzký cíp OSM plochy u Kunratického potoka (x ≈ -1062, z ≈ 5775) leží na suchém
    // břehu 4,0–5,9 m nad hladinou modřan: zůstává bez úseku a se suchou kolizí.
    const collision = new Collision(terrain as never, { walls: [], parapets: [], deckAt: () => null } as never);
    const modrany = river.pools.find((p) => p.id === 'modrany')!;
    const ground = spur.map((c) => {
      const g = collision.groundAt(c.x, c.z);
      return {
        x: c.x, z: c.z, water: g.water,
        y: Math.round(g.y * 100) / 100,
        terrain: Math.round(terrain.heightAt(c.x, c.z) * 100) / 100,
      };
    });
    expect(ground, 'cíp musí mít suchou kolizi na reliéfu').toEqual(ground.map((g) => ({ ...g, water: false, y: g.terrain })));
    expect(ground.every((g) => g.terrain > modrany.level + 1)).toBe(true);
    expect(spur.every((c) => c.label === 0)).toBe(true);
    expect(water.pool(-1062, 5777)).toBe(0);
    expect(terrain.waterLevelAt(-1062, 5777)).toBe(0);
    // 19221 obsahuje všech pět úseků (po proudu modrany až troja).
    const all = areaCells(19221).cells;
    for (const k of [1, 2, 3, 4, 5]) expect(all.some((c) => c.label === k), `úsek ${river.pools[k - 1].id}`).toBe(true);
  });

  it('svah břehu pod maskou řeky je pevná zem, do hloubky se plave (Slovanský ostrov)', () => {
    const collision = new Collision(terrain as never, { walls: [], parapets: [], deckAt: () => null } as never);
    const at = (x: number) => ({ ...collision.groundAt(x, 907) });
    expect(water.pool(-655, 907)).toBe(2);
    expect(at(-655)).toMatchObject({ water: false, y: terrain.heightAt(-655, 907) }); // 35 cm pod hladinou se brodí
    expect(water.wadeLevel(-655, 907)).toBeCloseTo(1.15);
    expect(at(-661)).toMatchObject({ water: true, level: water.levelAt(-661, 907) });
  });

  it('plavidla se řídí maskou: slalom v Troji je průjezdný v celé délce a od obou půjčoven se dá odplout', () => {
    const collision = new Collision(terrain as never, { walls: [], parapets: [], deckAt: () => null } as never);
    const boat = (x: number, z: number) => ({ ...collision.groundAt(x, z, -Infinity) });
    /** krok za krokem jako VehicleManager.drive; vrátí ujeté metry */
    const sail = (points: (d: number) => [number, number], length: number) => {
      let here = boat(...points(0)), d = 0;
      while (here.water && d < length) {
        const next = boat(...points(d + 0.5));
        if (waterLevelBarrier(here, next)) break;
        here = next; d += 0.5;
      }
      return d;
    };
    const axis = new Polyline(TROJA_CHANNEL_AXIS.flatMap(([x, z]) => [x, z]));
    // start závodu je 24 m za vtokem, před ním dělí hladiny stavidlo; posledních 12 m už je v ústí
    const from = 24, length = Math.floor(axis.length - from - 12);
    for (const side of [0, -2, 2]) {
      const stuck = sail((d) => { const [x, z, h] = axis.sample(from + d); return [x + Math.cos(h) * side, z - Math.sin(h) * side]; }, length);
      expect(stuck, `odstup ${side} m`).toBeGreaterThanOrEqual(length);
    }
    for (const [x, z, level] of [[-653, 908.8, 1.15], [-492.6, 4004.3, 2.45]]) {
      expect(boat(x, z).water).toBe(true);
      expect(boat(x, z).level).toBeCloseTo(level);
      const runs = Array.from({ length: 16 }, (_, a) => sail((d) => [x + Math.cos(a * Math.PI / 8) * d, z + Math.sin(a * Math.PI / 8) * d], 30));
      expect(Math.max(...runs)).toBe(30);
    }
  });

  it('rameno u Štvanice: oba pruhy mají úsek podle Helmovského jezu a komor (staromestsky 0 m → stvanice -4,4 m)', () => {
    const { cells } = areaCells(19221);
    const štv = cells.filter((c) => c.x >= 600 && c.x <= 1750 && c.z >= -1500 && c.z <= -600);
    expect(štv.length).toBeGreaterThan(1000);
    expect(new Set(štv.map((c) => c.label))).toEqual(new Set([3, 4]));
    // vzorky v horní a dolní vodě obou ramen (západní i východní)
    const samples: [number, number, number][] = [
      [850, -720, 3], [1100, -740, 3], [850, -960, 4], [1400, -800, 4],
    ];
    for (const [x, z, pool] of samples) {
      expect(water.pool(x, z), `(${x}, ${z})`).toBe(pool);
      expect(terrain.waterLevelAt(x, z)).toBeCloseTo(river.pools[pool - 1].level, 4);
    }
  });

  it('Rohanský ostrov: jezírko v zástavbě (1213900737) není řeka a má vlastní hladinu z terénu', () => {
    const { area, cells } = areaCells(1213900737);
    expect(cells).toHaveLength(22);
    expect(cells.every((c) => c.label === 0)).toBe(true);
    // vlastní hladina = medián terénu na břehu + 0,25 m (vychází 4,15 m nad y = 0)
    const stvanice = river.pools.find((p) => p.id === 'stvanice')!;
    expect(waterLevelOf(area, terrainData, false)).toBeGreaterThan(stvanice.level + 5);
  });

  it('Libeňský přístav: všech 2252 buněk přístavu je ve stvanici (-4,4 m); okolní parkové nádrže řeka nejsou', () => {
    const { cells } = areaCells(968421241);
    expect(cells).toHaveLength(2252);
    expect(cells.every((c) => c.label === 4)).toBe(true);
    expect(terrain.waterLevelAt(3277, -2166)).toBeCloseTo(river.pools[3].level, 4);
    // malý rybníček v parku u Palmovky (1111556067) a obě nádrže v Maninách
    for (const id of [1111556067, 756232486, 756233757]) {
      const { cells: pond } = areaCells(id);
      expect(pond.length, `plocha ${id}`).toBeGreaterThan(0);
      expect(pond.every((c) => c.label === 0), `plocha ${id}`).toBe(true);
    }
  });

  it('Smíchovský přístav: marina i celá jižní Vltava (94126) patří do modřan (+2,45 m)', () => {
    const { cells } = areaCells(94126);
    expect(cells).toHaveLength(34230);
    expect(cells.every((c) => c.label === 1)).toBe(true);
    const [mx, mz] = toLocal(50.058325, 14.412374); // Smíchovský přístav (leisure=marina)
    expect(water.pool(mx, mz)).toBe(1);
    expect(terrain.waterLevelAt(mx, mz)).toBeCloseTo(river.pools[0].level, 4);
  });

  it('Botič u ústí: potok (922888093) zůstává mimo úseky Vltavy s vlastní hladinou, ústí do ní patří modřanům', () => {
    const { area, cells } = areaCells(922888093);
    expect(cells).toHaveLength(64);
    expect(cells.every((c) => c.label === 0)).toBe(true);
    // potok ve Folimance teče asi o 6,5 m výš než hladina Vltavy v místě ústí
    expect(waterLevelOf(area, terrainData, false)).toBeGreaterThan(river.pools[0].level + 4);
    // Vltava pod Vyšehradem v místě ústí Botiče je modrany
    for (const [x, z] of [[-480, 2346], [-550, 2350]] as const) {
      expect(water.pool(x, z)).toBe(1);
      expect(terrain.waterLevelAt(x, z)).toBeCloseTo(river.pools[0].level, 4);
    }
    // nádrž v botanické zahradě na Albertově (50970823) také není řeka
    const bot = areaCells(50970823);
    expect(bot.cells.every((c) => c.label === 0)).toBe(true);
  });
});

describe('npm run data:water offline: tools/fetch-osm-water.mjs', () => {
  const script = fileURLToPath(new URL('../../tools/fetch-osm-water.mjs', import.meta.url));

  it('stáhne prvky s mockovaným Overpassem, vyfiltruje tagy, zaokrouhlí, seřadí a zapíše manifest', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'pl-data-water-'));
    try {
      const callsFile = join(cwd, 'calls.json');
      const mock = join(cwd, 'mock-water.mjs');
      const elements = [
        { type: 'way', id: 20, geometry: [{ lat: 50.123456789, lon: 14.987654321 }, { lat: 50.2, lon: 14.3 }],
          tags: { lock: 'yes', operator: 'Povodí Vltavy', ignored: 'x' } },
        { type: 'node', id: 30, lat: 50.212345678, lon: 14.312345678,
          tags: { waterway: 'weir', name: 'Jez sever', ref: '1', ignored: 'ano' } },
        { type: 'node', id: 10, lat: 50.08751234567, lon: 14.42131234567,
          tags: { waterway: 'dam', name: 'Hráz', lock_name: 'Komora', wikidata: 'Q1', seamark: 'x', 'seamark:type': 'weir', ignored: 'ne' } },
        { type: 'way', id: 15, tags: { waterway: 'weir' } },
        { type: 'way', id: 5, geometry: [{ lat: 50.0, lon: 14.0 }, { lat: 50.05, lon: 14.05 }],
          tags: { waterway: 'lock_gate', lock: 'yes' } },
        { type: 'relation', id: 99, tags: { waterway: 'weir' } },
      ];
      writeFileSync(mock, `import { writeFileSync } from 'node:fs';
const timer = globalThis.setTimeout;
globalThis.setTimeout = (fn, delay, ...args) => timer(fn, delay < 200_000 ? 0 : delay, ...args);
const calls = [];
const elements = ${JSON.stringify(elements)};
globalThis.fetch = async (url, init) => {
  calls.push({ url, method: init?.method, body: init?.body, headers: init?.headers });
  writeFileSync(${JSON.stringify(callsFile)}, JSON.stringify(calls));
  if (calls.length === 1) return Response.json({ elements: [], remark: 'timeout' });
  return Response.json({ elements });
};
`);
      const res = spawnSync(process.execPath, ['--import', mock, script, '50', '14', '51', '15', '--write-manifest'], {
        cwd, encoding: 'utf8', timeout: 15_000,
      });
      expect(res.status, res.stderr || res.stdout).toBe(0);
      expect(res.stdout).toContain('[osm-water] 4 prvků');
      expect(res.stderr).toContain('[overpass-api.de] Overpass: timeout');

      const calls = JSON.parse(readFileSync(callsFile, 'utf8')) as {
        url: string; method: string; body: string; headers: Record<string, string>;
      }[];
      expect(calls.map((c) => c.url)).toEqual([
        'https://overpass-api.de/api/interpreter',
        'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
      ]);
      for (const call of calls) {
        expect(call.method).toBe('POST');
        expect(call.headers['Content-Type']).toBe('application/x-www-form-urlencoded');
        expect(call.headers['User-Agent']).toBe('prague-life-dev/0.1');
        const query = new URLSearchParams(call.body).get('data');
        expect(query).toContain('nwr["waterway"~"^(weir|dam|lock_gate)$"](50,14,51,15)');
        expect(query).toContain('way["lock"="yes"](50,14,51,15)');
        expect(query).toContain('out geom qt;');
      }

      const outPath = join(cwd, 'data-raw/osm-water.json');
      const expected = {
        elements: [
          { type: 'node', id: 10, lat: 50.0875123, lon: 14.4213123,
            tags: { waterway: 'dam', name: 'Hráz', lock_name: 'Komora', wikidata: 'Q1', 'seamark:type': 'weir' } },
          { type: 'node', id: 30, lat: 50.2123457, lon: 14.3123457,
            tags: { waterway: 'weir', name: 'Jez sever', ref: '1' } },
          { type: 'way', id: 5, tags: { waterway: 'lock_gate', lock: 'yes' },
            geometry: [{ lat: 50, lon: 14 }, { lat: 50.05, lon: 14.05 }] },
          { type: 'way', id: 20, tags: { lock: 'yes', operator: 'Povodí Vltavy' },
            geometry: [{ lat: 50.1234568, lon: 14.9876543 }, { lat: 50.2, lon: 14.3 }] },
        ],
      };
      expect(JSON.parse(readFileSync(outPath, 'utf8'))).toEqual(expected);

      const loaded = await loadOsmWays([outPath]);
      expect(loaded.file).toBe(outPath);
      expect([...loaded.ways.keys()]).toEqual([5, 20]);
      expect(loaded.ways.get(5)).toEqual([[50, 14], [50.05, 14.05]]);
      expect(loaded.ways.get(20)).toEqual([[50.1234568, 14.9876543], [50.2, 14.3]]);

      const manifest = JSON.parse(readFileSync(join(cwd, 'tools/data/data-raw.manifest.json'), 'utf8')) as {
        files: { path: string; source: string; license: string; size: number; sha256: string; dateBasis: string }[];
      };
      expect(manifest.files).toHaveLength(1);
      const bytes = readFileSync(outPath);
      expect(manifest.files[0]).toMatchObject({
        path: 'osm-water.json',
        source: 'OpenStreetMap přes Overpass API',
        license: 'ODbL 1.0',
        size: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
        dateBasis: 'mtime',
      });
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('po 12 neúspěšných pokusech na všech zrcadlech skončí chybou a nic nezapíše', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'pl-data-water-fail-'));
    try {
      const callsFile = join(cwd, 'calls.json');
      const mock = join(cwd, 'mock-fail.mjs');
      writeFileSync(mock, `import { writeFileSync } from 'node:fs';
const timer = globalThis.setTimeout;
globalThis.setTimeout = (fn, delay, ...args) => timer(fn, delay < 200_000 ? 0 : delay, ...args);
const calls = [];
globalThis.fetch = async (url) => {
  calls.push(url);
  writeFileSync(${JSON.stringify(callsFile)}, JSON.stringify(calls));
  return Response.json({ elements: [], remark: 'timeout' });
};
`);
      const res = spawnSync(process.execPath, ['--import', mock, script, '50', '14', '51', '15'], {
        cwd, encoding: 'utf8', timeout: 15_000,
      });
      expect(res.status).not.toBe(0);
      expect(res.stderr).toContain('Overpass nedostupný');
      expect(existsSync(join(cwd, 'data-raw/osm-water.json'))).toBe(false);
      const calls = JSON.parse(readFileSync(callsFile, 'utf8')) as string[];
      expect(calls).toHaveLength(12);
      expect(calls.slice(0, 4)).toEqual([
        'https://overpass-api.de/api/interpreter',
        'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
        'https://overpass.private.coffee/api/interpreter',
        'https://overpass.kumi.systems/api/interpreter',
      ]);
      expect(new Set(calls).size).toBe(4);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
});
