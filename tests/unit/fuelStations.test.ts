import { inStages } from '../lib/inStages';
import { beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WorldManifest } from '../../src/data/types';
import { decodeLod, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { layoutFuelStations } from '../../tools/lib/fuelLayout.mjs';
import { fuelStationModel } from '../../src/world/fuelStationModel';

const rect = (x0: number, z0: number, x1: number, z1: number) => [x0,z0,x1,z0,x1,z1,x0,z1];

it('přebírá přesný obrys s otvorem, nezduplikuje bod uvnitř plochy', () => {
  const p = rect(-13,-6,13,6), holes = [rect(-2,-2,2,2)];
  const result = layoutFuelStations([{x:0,z:0,p:rect(-14,-7,14,7)},{x:0,z:0}],
    [{ id: 8, t: 'roof', p, holes, minH: 5 }], []);
  expect(result).toHaveLength(1);
  const [rec] = result;
  expect(rec).toMatchObject({ p, holes, roof: 8, clearance: 5 });
  expect(rec.solids.length).toBeGreaterThanOrEqual(3);
  expect(rec.solids.every(({x,z}) => Math.abs(x) > 2 || Math.abs(z) > 2)).toBe(true);
  const model = fuelStationModel(rec, 5, () => 0);
  expect(model.verts).toBeGreaterThan(0);
  expect(model.verts / 3).toBeLessThan(250);
  expect(model.pos.every(Number.isFinite)).toBe(true);
});

it('nedomýšlí půdorys u POI a odmítá obrys nad chodníkem nebo pěší plochou', () => {
  const site = [{ x: 0, z: 0 }];
  const area = [{ x: 0, z: 0, p: rect(-16,-9,16,9) }];
  const roof = [{ id: 8, t: 'roof', p: rect(-13,-6,13,6) }];
  expect(layoutFuelStations(site, [], [])).toEqual([]);
  expect(layoutFuelStations(area, [], [])).toEqual([]);
  const road = { p: [-100,13,100,13], w: 12, t: 'primary' };
  expect(layoutFuelStations(site, roof, [road])).toEqual([]);
  expect(layoutFuelStations(site, roof, [{ ...road, p: [-100,17,100,17] }])).toHaveLength(1);
  expect(layoutFuelStations(site, roof, [], [{ p: rect(11,3,17,9) }])).toEqual([]);
  const service = { p: [-100,0,100,0], w: 3, t: 'service' };
  const [r] = layoutFuelStations(site, roof, [service]);
  expect(r.solids.every(({ z }) => Math.abs(z) > 2.1)).toBe(true);
});

describe.sequential('pipeline použije volitelný doplněk deterministicky a nemění nesouvisející dlaždice', () => {
  let out: string;
  beforeAll(() => {
    out = mkdtempSync(join(tmpdir(), 'pl-fuel-'));
    return () => rmSync(out, { recursive: true, force: true });
  });

  function original() {
    const fixture = 'tests/fixtures/pipeline';
    const osm = join(out, 'osm.json'), fuel = join(out, 'osm-fuel.json'), meta = join(out, 'osm-meta.json');
    const build = (...args: string[]) => execFileSync(process.execPath, ['tools/build-world.mjs', `--osm=${osm}`,
      '--bbox=50.086,14.42,50.089,14.433', `--out=${out}`, ...args], { stdio: 'pipe' });
    copyFileSync(join(fixture, 'fuel.osm.json'), osm);
    copyFileSync(join(fixture, 'fuel.osm-meta.json'), meta);
    const world = join(out, 'world'), index = join(world, 'index.json');
    const files = () => Object.fromEntries(readdirSync(world).map((f) => [f, readFileSync(join(world, f))]));
    const allTiles = (m: WorldManifest) => m.list.map(([x, z]) => decodeTile(readFileSync(join(world, tileFile(x, z)))));

    build();
    const before: WorldManifest = JSON.parse(readFileSync(index, 'utf8'));
    expect(before.fuelStations).toBeUndefined();
    const beforeTiles = allTiles(before);
    expect(beforeTiles.flatMap((t) => t.pois).filter((p) => p.k === 'fuel').map((p) => p.id)).toEqual([112]);
    expect(beforeTiles.flatMap((t) => t.buildings).map((b) => b.id)).toEqual([203, 204, 205, 206]);
    const unrelatedIndex = beforeTiles.findIndex((t) => t.buildings.some((b) => b.id === 206));
    const [ux, uz] = before.list[unrelatedIndex];
    const beforeFiles = files();
    return { fixture, osm, fuel, meta, world, index, build, files, allTiles, before, beforeFiles, ux, uz };
  }
  let base: ReturnType<typeof original>;
  const plain = () => base ??= original();
  it('bez doplňku zachová původní body a budovy', () => {
    plain();
  });

  function supplemented() {
    const { fixture, fuel, world, index, build, files, allTiles, before, beforeFiles, ux, uz } = plain();
    copyFileSync(join(fixture, 'osm-fuel.json'), fuel);
    build();
    const manifest = readFileSync(index, 'utf8');
    const m: WorldManifest = JSON.parse(manifest);
    expect(m.snapshot).toBe('2026-12-01T00:24:29.182Z');
    expect(m.snapshot).toBe(before.snapshot);
    const afterFiles = files();
    for (const file of ['base.bin', 'overview.bin', tileFile(ux, uz)]) {
      expect(afterFiles[file]).toEqual(beforeFiles[file]);
    }
    expect(m.fuelStations?.map((s) => s.roof)).toEqual([202, 205]);
    expect(m.fuelStations?.[0]).toMatchObject({ shop: 203, clearance: 4.4 });
    expect(manifest).not.toContain('Anonymizovat');
    const tiles = allTiles(m);
    const buildings = tiles.flatMap((t) => t.buildings);
    const lod = decodeLod(readFileSync(join(world, 'lod.bin'))).tiles.flatMap((t) => t.buildings);
    for (const list of [buildings, lod]) {
      expect(list.some((b) => b.id === 202 || b.id === 205)).toBe(false);
      expect(list.find((b) => b.id === 203)).toMatchObject({ c: '#b7b9b8', rc: '#818584', t: 'retail' });
      expect(list.some((b) => b.id === 204)).toBe(true);
    }
    expect(buildings.find((b) => b.id === 203)?.name).toBeFalsy();
    const points = tiles.flatMap((t) => t.pois).filter((p) => p.k === 'fuel');
    expect(points.map((p) => p.id).sort()).toEqual([112, 113, 114, 201]);
    expect(points.every((p) => !p.name)).toBe(true);
    return afterFiles;
  }
  let added: ReturnType<typeof supplemented>;
  const withFuel = () => added ??= supplemented();
  it('doplněk upraví jen správné dlaždice a obě úrovně podrobnosti', () => {
    withFuel();
  });

  inStages('obrácené pořadí dat, návrat bez doplňku a odmítnutí jiného data', 3, function* () {
    const afterFiles = withFuel();
    const { osm, fuel, meta, build, files, beforeFiles } = plain();
    const customFuel = join(out, 'vyrez.json');
    renameSync(fuel, customFuel);
    for (const file of [osm, customFuel]) {
      const input = JSON.parse(readFileSync(file, 'utf8'));
      input.elements.reverse();
      writeFileSync(file, JSON.stringify(input));
    }
    build(`--fuel=${customFuel}`);
    expect(files()).toEqual(afterFiles);
    yield;
    build();
    expect(files()).toEqual(beforeFiles);
    yield;
    writeFileSync(meta, JSON.stringify({ fetched: '2026-12-11T00:00:00Z' }));
    expect(() => build(`--fuel=${customFuel}`)).toThrow(/datum stažení hlavního výřezu neodpovídá/);
    expect(files()).toEqual(beforeFiles);
  });
});
