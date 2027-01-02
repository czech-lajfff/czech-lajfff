// Okolí Prahy: projekce a rozsah okolí, napojení výšek na městský terén, kodek linií, pipeline nad fixture.
import { describe, it, expect, beforeAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { writeArrayBuffer } from 'geotiff';
import { fileURLToPath } from 'node:url';
import { REGION, REGION_CELL, REGION_TEX, AIRPORT, regionRect } from '../../src/geo/region';
// @ts-expect-error — sdílený JS modul pipeline
import * as toolsRegion from '../../tools/lib/region.mjs';
import { toLocal } from '../../src/geo/proj';
// @ts-expect-error — sdílený JS modul pipeline
import { BBOX } from '../../tools/lib/proj.mjs';
import { blendedHeight, cityWeight, REGION_BLEND } from '../../src/world/regionHeight';
import { encodeLines, decodeLines } from '../../src/data/regionCodec.mjs';
import { decodeRegionBuildings } from '../../src/data/regionBuildingsCodec.mjs';
import { decodeTerrain } from '../../src/data/worldCodec.mjs';
import type { TerrainData } from '../../src/data/types';
import type { AirportData } from '../../src/data/regionTypes';
// @ts-expect-error — sdílený JS modul pipeline
import { simplifyLine, fitPlane, planeAt, joinRings } from '../../tools/lib/regionBuild.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

describe('rozsah okolí Prahy', () => {
  it('runtime a pipeline mají stejné konstanty', () => {
    expect(toolsRegion.REGION).toEqual(REGION);
    expect(toolsRegion.REGION_CELL).toBe(REGION_CELL);
    expect(toolsRegion.REGION_TEX).toBe(REGION_TEX);
    expect(toolsRegion.AIRPORT).toEqual(AIRPORT);
  });
  it('okolí obsahuje letiště i celou herní oblast a měří zhruba 40 × 38 km', () => {
    const r = regionRect();
    const [ax, az] = toLocal(AIRPORT.lat, AIRPORT.lon);
    expect(ax).toBeGreaterThan(r.minX + 5000);
    expect(az).toBeGreaterThan(r.minZ + 5000);
    expect(az).toBeLessThan(r.maxZ - 5000);
    // letiště leží ~11,5 km západně od Staroměstského náměstí
    expect(ax).toBeLessThan(-11000);
    expect(ax).toBeGreaterThan(-12000);
    const [bx0, bz0] = toLocal(BBOX.north, BBOX.west), [bx1, bz1] = toLocal(BBOX.south, BBOX.east);
    expect(r.minX).toBeLessThan(bx0 - 10000);
    expect(r.maxX).toBeGreaterThan(bx1 + 10000);
    expect(r.minZ).toBeLessThan(bz0 - 10000);
    expect(r.maxZ).toBeGreaterThan(bz1 + 10000);
    expect((r.maxX - r.minX) / 1000).toBeCloseTo(40, 0);
    expect((r.maxZ - r.minZ) / 1000).toBeGreaterThan(37);
  });
});

function grid(x0: number, z0: number, cell: number, nx: number, nz: number, f: (x: number, z: number) => number): TerrainData {
  const heights = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) heights[j * nx + i] = f(x0 + i * cell, z0 + j * cell);
  return { x0, z0, cell, nx, nz, waterLevelAsl: 185, heights };
}

describe('napojení výšek okolí na městský terén', () => {
  const city = grid(-1000, -1000, 10, 201, 201, () => 20);
  // okolí: na okraji města stejně jako město (pipeline blendToCity), dál stoupá
  const region = grid(-5000, -5000, 50, 201, 201, (x, z) => 20 + Math.max(0, Math.max(Math.abs(x), Math.abs(z)) - 1000) * 0.05);
  it('uvnitř města platí městský terén, venku okolí', () => {
    expect(blendedHeight(city, region, 0, 0)).toBe(20);
    expect(blendedHeight(city, region, 3000, 0)).toBeCloseTo(120, 0);
    expect(blendedHeight(city, null, 3000, 0)).toBe(20);
  });
  it('na okraji městské mřížky není schod', () => {
    let prev = blendedHeight(city, region, 1000 - REGION_BLEND - 20, 0);
    for (let x = 1000 - REGION_BLEND - 20; x < 1100; x += 2) {
      const h = blendedHeight(city, region, x, 0);
      expect(Math.abs(h - prev)).toBeLessThan(0.2);
      prev = h;
    }
    expect(cityWeight(city, 0, 0)).toBe(1);
    expect(cityWeight(city, 1000, 0)).toBe(0);
  });
});

describe('kodek linií okolí', () => {
  it('zachová druhy a body (metry), dlouhé úseky rozdělí', () => {
    const lines = [{ k: 'motorway' as const, p: [0, 0, 100.4, -50.6, 40000, 10] }, { k: 'river' as const, p: [-5, -5, -5, 5] }];
    const out = decodeLines(encodeLines(lines));
    expect(out.map((l) => l.k)).toEqual(['motorway', 'river']);
    expect(Array.from(out[0].p.slice(0, 4))).toEqual([0, 0, 100, -51]);
    expect(out[0].p[out[0].p.length - 2]).toBe(40000);
    expect(out[0].p.length / 2).toBeGreaterThan(3);
  });
  it('pomocné funkce pipeline', () => {
    expect(simplifyLine([0, 0, 50, 0.5, 100, 0], 2)).toEqual([0, 0, 100, 0]);
    const pl = fitPlane([[0, 0, 10], [100, 0, 11], [0, 100, 12], [100, 100, 13]]);
    expect(planeAt(pl, 50, 50)).toBeCloseTo(11.5, 6);
    expect(pl.gx).toBeCloseTo(0.01, 6);
    const rings = joinRings([[{ lat: 0, lon: 0 }, { lat: 0, lon: 1 }], [{ lat: 1, lon: 1 }, { lat: 0, lon: 1 }], [{ lat: 1, lon: 1 }, { lat: 0, lon: 0 }]]);
    expect(rings.length).toBe(1);
  });
});

function digest(dir: string): string {
  const h = createHash('sha256');
  for (const f of readdirSync(dir).sort()) { h.update(f); h.update(readFileSync(path.join(dir, f))); }
  return h.digest('hex');
}

describe('pipeline okolí nad fixture (tests/fixtures/region)', () => {
  let a = '', b = '';
  const FX = path.join(ROOT, 'tests/fixtures/region');
  const build = (out: string) => execFileSync(process.execPath, [path.join(ROOT, 'tools/build-region.mjs'), `--raw=${FX}`, `--out=${out}`, `--city=${FX}/terrain.bin`, `--dem-asc=${FX}/dem.asc`, '--tex=256', '--cell=200'], { cwd: ROOT, stdio: 'pipe' });
  beforeAll(() => {
    a = mkdtempSync(path.join(tmpdir(), 'plr-a-'));
    b = mkdtempSync(path.join(tmpdir(), 'plr-b-'));
    build(a);
    build(b);
    return () => { rmSync(a, { recursive: true, force: true }); rmSync(b, { recursive: true, force: true }); };
  }, 60000);
  it('je deterministická', () => {
    expect(digest(path.join(a, 'region'))).toBe(digest(path.join(b, 'region')));
  });
  it('terén: napojení na město bez schodu, areál letiště v rovině', () => {
    const t = decodeTerrain(readFileSync(path.join(a, 'region/terrain.bin')));
    const city = decodeTerrain(readFileSync(path.join(FX, 'terrain.bin')));
    expect(t.waterLevelAsl).toBeCloseTo(185.2, 1);
    // uvnitř městské mřížky výšky města (20 m), na jejím okraji bez skoku
    expect(blendedHeight(city, t, 0, 0)).toBeCloseTo(20, 1);
    const edgeX = city.x0 + (city.nx - 1) * city.cell;
    expect(Math.abs(blendedHeight(city, t, edgeX - 1, 0) - blendedHeight(city, t, edgeX + 1, 0))).toBeLessThan(0.5);
    const ap: AirportData = JSON.parse(readFileSync(path.join(a, 'region/airport.json'), 'utf8'));
    const [ax, az] = toLocal(50.1035, 14.255);
    const [bx, bz] = toLocal(50.1, 14.27);
    const plane = (x: number, z: number) => ap.plane.y0 + ap.plane.gx * (x - ap.plane.x0) + ap.plane.gz * (z - ap.plane.z0);
    for (const [x, z] of [[ax, az], [bx, bz]]) expect(blendedHeight(city, t, x, z)).toBeCloseTo(plane(x, z), 0);
  });
  it('letiště: dráhy s konci a kurzy, bez travnaté dráhy, budovy jen v areálu bez jmen firem', () => {
    const ap: AirportData = JSON.parse(readFileSync(path.join(a, 'region/airport.json'), 'utf8'));
    expect(ap.runways.map((r) => r.ref)).toEqual(['06/24', '12/30']);
    const r06 = ap.runways[0];
    expect(r06.ends.map((e) => e.id)).toEqual(['06', '24']);
    expect(r06.length).toBeGreaterThan(3600);
    expect(r06.length).toBeLessThan(3800);
    // kurz přistání na 06 ≈ 060°, na 24 ≈ 240° (zeměpisný sever, ± deklinace/projekce)
    expect((r06.ends[0].course * 180) / Math.PI).toBeGreaterThan(55);
    expect((r06.ends[0].course * 180) / Math.PI).toBeLessThan(68);
    expect((r06.ends[1].course * 180) / Math.PI).toBeGreaterThan(235);
    expect(ap.taxiways.length).toBe(1);
    expect(ap.aprons.length).toBe(1);
    expect(ap.buildings.map((x) => x.k).sort()).toEqual(['hangar', 'terminal']);
    expect(ap.buildings.find((x) => x.k === 'terminal')?.name).toBe('Terminál 1');
    expect(ap.buildings.find((x) => x.k === 'hangar')?.name).toBeUndefined();
    expect(ap.stands.length).toBe(1);
  });
  it('linie: dálnice, železnice a řeka; bez tunelu, vleček a silnic uvnitř města', () => {
    const lines = decodeLines(readFileSync(path.join(a, 'region/lines.bin')));
    expect(lines.map((l) => l.k).sort()).toEqual(['motorway', 'rail', 'river']);
  });
  it('budovy okolí: mimo město a areál letiště, bez kůlen, částí budov a podzemí', () => {
    const d = decodeRegionBuildings(readFileSync(path.join(a, 'region/buildings.bin')));
    expect(d.x.length).toBe(4);
    const [bx0, bz0] = toLocal(BBOX.north, BBOX.west), [bx1, bz1] = toLocal(BBOX.south, BBOX.east);
    for (let i = 0; i < d.x.length; i++) expect(d.x[i] >= bx0 && d.x[i] <= bx1 && d.z[i] >= bz0 && d.z[i] <= bz1).toBe(false);
    // bytový dům s 8 patry: 25 m, plochá střecha; dům: sedlová střecha
    const apt = Array.from(d.h).indexOf(25);
    expect(apt).toBeGreaterThanOrEqual(0);
    expect(d.s[apt]).toBe(2);
    expect(Array.from(d.s).filter((s) => s & 1).length).toBe(1);
    expect(d.tile).toBe(1000);
  });
  it('krajinný pokryv: indexovaný PNG', () => {
    const png = readFileSync(path.join(a, 'region/landcover.png'));
    expect(png.subarray(1, 4).toString('ascii')).toBe('PNG');
    expect(png.readUInt32BE(16)).toBe(256);
    expect(png[25]).toBe(3); // color type 3 = paleta
  });
});

describe('build-region: vzorkování GeoTIFF DEM', () => {
  const FX = path.join(ROOT, 'tests/fixtures/region'), RES = 0.05, SLOPE = 200, WEST = 14.05; // m na stupeň délky
  const LAT = 49.95, LON = 14.65; // daleko od města, letiště i krajů dlaždic

  /** Terén v bodě (LAT, LON) z rampy po zeměpisné délce; `rasterType` 1 = PixelIsArea, 2 = PixelIsPoint. */
  async function heightAt(rasterType: 1 | 2): Promise<number> {
    const tmp = mkdtempSync(path.join(tmpdir(), 'plr-dem-'));
    try {
      const raw = path.join(tmp, 'raw');
      cpSync(FX, raw, { recursive: true });
      mkdirSync(path.join(raw, 'dem'), { recursive: true });
      for (const [lat, south, north] of [[49, 49.85, 50], [50, 50, 50.35]]) {
        const width = 15, height = Math.round((north - south) / RES);
        const values = new Uint8Array(width * height); // zapisovač geotiffu umí jen 8 bitů, rampa je po 10 m
        for (let i = 0; i < values.length; i++) values[i] = 50 + Math.round(SLOPE * RES) * (i % width);
        const tiff = writeArrayBuffer(values, {
          width, height, ModelPixelScale: [RES, RES, 0], ModelTiepoint: [0, 0, 0, WEST, north, 0],
          GTModelTypeGeoKey: 2, GeographicTypeGeoKey: 4326, GTRasterTypeGeoKey: rasterType,
        }) as ArrayBuffer;
        writeFileSync(path.join(raw, 'dem', `Copernicus_DSM_COG_10_N${lat}_00_E014_00_DEM.tif`), Buffer.from(tiff));
      }
      execFileSync(process.execPath, [path.join(ROOT, 'tools/build-region.mjs'), `--raw=${raw}`, `--out=${tmp}/out`, `--city=${FX}/terrain.bin`, '--tex=256', '--cell=200'], { cwd: ROOT, stdio: 'pipe' });
      const t = decodeTerrain(readFileSync(path.join(tmp, 'out/region/terrain.bin')));
      const [x, z] = toLocal(LAT, LON);
      const ix = Math.round((x - t.x0) / t.cell), iz = Math.round((z - t.z0) / t.cell);
      // výška uzlu přepočtená na délku LON po sklonu rampy
      const nodeLon = LON + (t.x0 + ix * t.cell - x) * (LON - 14.4213) / (x - toLocal(LAT, 14.4213)[0]);
      return t.heights[iz * t.nx + ix] + t.waterLevelAsl - SLOPE * (nodeLon - LON);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }

  it('PixelIsPoint bere počátek jako střed pixelu, PixelIsArea jako roh', async () => {
    const expected = 50 + SLOPE * (LON - WEST);
    expect(Math.abs(await heightAt(2) - expected)).toBeLessThan(0.3);
    expect(Math.abs(await heightAt(1) - (expected - SLOPE * RES / 2))).toBeLessThan(0.3);
  }, 120000);
});
