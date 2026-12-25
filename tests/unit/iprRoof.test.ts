import { expandIprBlock } from '../../src/data/iprCompactBlock.mjs';
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { Ray, Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import polygon, { type MultiPolygon } from 'polygon-clipping';
import { ringArea } from '../../src/core/util';
import { decodeIprTile, iprDigest, isIprBuildingTile, loadBuildingIpr } from '../../src/data/ipr3d';
import { decodeTerrain, decodeTile, unpackTerrainSync } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';

import registry from '../../src/data/iprBuildingTiles.json';
import parts from '../../src/data/iprCatalogParts.json';
import { iprCatalogFiles } from '../../src/data/iprCatalogParts.mjs';
// @ts-expect-error Testovací pomocník bez deklarací
import { beforeD182 } from '../lib/ipr-before-d182.mjs';

const data = (file: string): ArrayBuffer => Uint8Array.from(readFileSync(new URL(`../../public/data/${file}`, import.meta.url))).buffer;
const rowsFor = (file: string) => registry[file as keyof typeof registry];
const idsFor = (file: string) => rowsFor(file).map(b => b.id);
const slotsFor = (file: string) => rowsFor(file).map(b => b.slot);
const pilot = 't_-4_-1.bin';
const roofFile = 'ipr-3d/t_-4_-1.bin';
const worldFile = 'world/t_-4_-1.bin';
const source = { buildings: [
  { id: 6336726, slot: 1 }, { id: 182671154, slot: 2 }, { id: 182671142, slot: 3 },
  { id: 182671150, slot: 4 }, { id: 182671133, slot: 5 }, { id: 2432482, slot: 6 },
] };

afterEach(() => vi.unstubAllGlobals());

describe('Doplněk IPR3 ve streamingu', () => {
  it('čte lokální decimetry a odmítne cizí verzi, dlaždici, délku nebo index', () => {
    const roofs = decodeIprTile(data(roofFile), -4, -1);
    expect(() => decodeIprTile(data(roofFile), 2, -2)).toThrow('IPRA');
    // Pod vrstvou IPRA (D182) beze změny původní IPRP.
    const packed = Uint8Array.from(beforeD182(readFileSync(new URL(`../../public/data/${roofFile}`, import.meta.url)))).buffer;
    expect(() => decodeIprTile(packed, 2, -2)).toThrow('IPRP');
    expect(() => decodeIprTile(packed.slice(0, -1), -4, -1)).toThrow('IPRP');
    // Původní kontroly IPR3 nad celým vloženým blokem, od hlavičky po poslední index.
    const bytes = expandIprBlock(new DataView(packed, 16, 11248)).buffer;
    expect(bytes.byteLength).toBe(new DataView(packed).getUint32(12, true));
    expect([...roofs.keys()]).toEqual(slotsFor(pilot));
    expect(rowsFor(pilot).slice(0, 6).map(({ id, slot }) => ({ id, slot }))).toEqual(source.buildings);
    expect(roofs.has(7)).toBe(false);
    expect(Math.max(...roofs.get(3)!.flatMap(f => f.points.map(p => p[1])))).toBeCloseTo(57.6);
    expect(() => decodeIprTile(bytes, 2, -2)).toThrow('hlavička');
    expect(() => decodeIprTile(bytes.slice(0, -1), -4, -1)).toThrow('objekt');
    const corrupted = new DataView(bytes.slice(0));
    corrupted.setUint16(18 + corrupted.getUint16(14, true) * 6, 65535, true);
    expect(() => decodeIprTile(corrupted.buffer, -4, -1)).toThrow('trojúhelník');
    corrupted.setUint16(4, 2, true);
    expect(() => decodeIprTile(corrupted.buffer, -4, -1)).toThrow('hlavička');
  });

  it.each(['dostupný', 'chybí', 'poškozený', 'nekompatibilní'] as const)('použije celý doplněk, pouze když je %s', async state => {
    vi.stubGlobal('crypto', webcrypto);
    const original = data(worldFile), terrain = unpackTerrainSync(data('terrain.bin'));
    const digest = await iprDigest(terrain);
    const fetch = vi.fn(async (url: string) => {
      const file = url.slice('https://priklad.test/data/'.length);
      if (state === 'chybí' && file === roofFile) return new Response(null, { status: 404 });
      if (state === 'poškozený' && file === roofFile) {
        const bytes = data(file);
        new DataView(bytes).setUint8(0, 0);
        return new Response(bytes);
      }
      return new Response(data(file));
    });
    vi.stubGlobal('fetch', fetch);
    const roofs = await loadBuildingIpr('https://priklad.test/data/', -4, -1, 185.1, state === 'nekompatibilní' ? 'jiné datum' : digest, async () => original);
    if (state === 'dostupný') expect([...roofs!.keys()]).toEqual(idsFor(pilot));
    else expect(roofs).toBeNull();
  });
});

describe('Střechy Nerudovy', () => {
  const tile = decodeTile(data(worldFile));
  const measured = decodeIprTile(data(roofFile), -4, -1);
  const terrain = decodeTerrain(data('terrain.bin'));
  const infoFor = (id: number) => {
    const rec = tile.buildings.find(b => b.id === id)!;
    const heights = Array.from({ length: rec.p.length / 2 }, (_, i) => sampleHeight(terrain, rec.p[2 * i], rec.p[2 * i + 1]));
    return { rec, base: Math.min(...heights), top: Math.max(...heights) + rec.h };
  };

  it('lícují na obrys všech šesti domů a obě LOD sdílejí okap a hlavní výšku', () => {
    for (const { id, slot } of source.buildings) {
      const info = infoFor(id);
      const roof = fitIprRoof(info.rec, measured.get(slot)!, info.base);
      expect(roof, String(id)).not.toBeNull();
      const mesh = roof!;
      const ridge = (triangles: typeof mesh.near) => Math.max(...triangles.flatMap(t => t.map(p => p[1])));
      expect(mesh.joins.length).toBeGreaterThanOrEqual(info.rec.p.length / 2);
      expect(mesh.far.length).toBeLessThanOrEqual(mesh.near.length);
      expect(Math.abs(ridge(mesh.far) - ridge(mesh.near))).toBeLessThan(0.1);
      expect(mesh.eave).toBeGreaterThan(info.base + 4);
      if (id === 182671150) expect(mesh.seamWidth).toBeLessThan(0.5);
    }
  });

  it('při nepasující geometrii vrátí stejnou dávku jako bez doplňku', () => {
    const info = infoFor(182671150);
    const roof = fitIprRoof(info.rec, measured.get(1)!, info.base);
    expect(roof).toBeNull();
    expect(buildTileGeometry([{ ...info, iprRoof: roof ?? undefined }], () => false))
      .toEqual(buildTileGeometry([info], () => false));
  });

  it('uzavře svislý styk dvou střech v různých výškách i v LOD1', () => {
    const rec = { ...infoFor(182671150).rec, p: Float32Array.of(0, 0, 10, 0, 10, 8, 0, 8) };
    const roof = fitIprRoof(rec, [
      { kind: 1, points: [[0, 12, 0], [5, 12, 8], [5, 12, 0]] },
      { kind: 1, points: [[0, 12, 0], [0, 12, 8], [5, 12, 8]] },
      { kind: 1, points: [[5, 9, 0], [10, 9, 8], [10, 9, 0]] },
      { kind: 1, points: [[5, 9, 0], [5, 9, 8], [10, 9, 8]] },
    ], 0);
    for (const risers of [roof!.risers, roof!.farRisers]) {
      expect(risers).toHaveLength(1);
      expect(risers[0]).toMatchObject({ lowA: 9, lowB: 9, nx: 1 });
      expect(risers[0].nz).toBeCloseTo(0);
      expect(risers[0].a.slice(0, 2)).toEqual([5, 12]);
      expect(risers[0].b.slice(0, 2)).toEqual([5, 12]);
    }
  });
});

describe.each([
  {
    name: 'dávka 1', tx: -3, tz: -1, slots: [8, 9, 10], ids: [6370818, 142216551, 142216544],
    ridges: [42.7, 44.3, 50.2], maxSeam: 1.6,
  },
  {
    name: 'dávka 2', tx: -3, tz: 0, slots: [12, 13, 14], ids: [30325718, 5651355, 30325726],
    ridges: [30.3, 26.5, 26.5], maxSeam: 2,
  },
  {
    name: 'dávka 3', tx: -2, tz: 0, slots: [15, 16, 17], ids: [30787754, 30787752, 30787756],
    ridges: [20.9, 17.6, 21.9], maxSeam: 0.9, checkFootprint: true,
  },
  {
    name: 'dávka 4', tx: -1, tz: 0, slots: [18, 19], ids: [30279218, 30279217],
    ridges: [29.5, 29.6], maxSeam: 0.2, checkFootprint: true,
  },
  {
    name: 'dávka 5', tx: -2, tz: -1, slots: [23, 24], ids: [511467472, 511467473],
    ridges: [29.6, 29.5], maxSeam: 0.66, checkFootprint: true,
  },
  {
    name: 'dávka 6', tx: -5, tz: 0, slots: [25], ids: [34686714],
    ridges: [112.3], maxSeam: 0.34, checkFootprint: true,
  },
])('Praha 1, $name', ({ tx, tz, slots, ids, ridges, maxSeam, checkFootprint }) => {
  const tile = `t_${tx}_${tz}.bin`;
  const batch = `ipr-3d/${tile}`;
  const [catalog, bindings] = iprCatalogFiles(parts[tile as keyof typeof parts]);
  const terrain = decodeTerrain(data('terrain.bin'));

  it.each(['dostupná', 'chybí', 'přeházené vazby', 'chybný hash doplňku', 'chybný hash OSM'])(
    'ověří dávku samostatně, když je %s', async state => {
    vi.stubGlobal('crypto', webcrypto);
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const file = url.slice('https://priklad.test/data/'.length);
      if (state === 'chybí' && file === batch) return new Response(null, { status: 404 });
      if (state === 'chybný hash doplňku' && file === 'ipr-3d/' + catalog) {
        const manifest = JSON.parse(new TextDecoder().decode(data(file)));
        manifest.tiles.find((t: { file: string }) => t.file === tile).sha256 = '0'.repeat(64);
        return Response.json(manifest);
      }
      if (['přeházené vazby', 'chybný hash OSM'].includes(state) && file === 'ipr-3d/' + bindings) {
        const links = JSON.parse(new TextDecoder().decode(data(file)));
        if (state === 'chybný hash OSM') links.sources[`world/${tile}`] = '0'.repeat(64);
        else {
          const a = links.buildings.find((b: { slot: number }) => b.slot === slots[0]);
          if (slots.length === 1) a.id = 6268801; // D6: podvržený soused místo neexistující druhé vazby
          else {
            const b = links.buildings.find((b: { slot: number }) => b.slot === slots[1]);
            [a.id, b.id] = [b.id, a.id];
          }
        }
        return Response.json(links);
      }
      return new Response(data(file));
    }));
    const sha = await iprDigest(unpackTerrainSync(data('terrain.bin')));
    const load = (tx: number, tz: number) => loadBuildingIpr('https://priklad.test/data/', tx, tz, terrain.waterLevelAsl, sha,
      async () => data(`world/t_${tx}_${tz}.bin`));
    expect(isIprBuildingTile(tile)).toBe(true);
    expect(isIprBuildingTile('t_2_-3.bin')).toBe(true); // most má oddělený střešní soubor t_2_-3.roofs.bin
    expect([...(await load(-4, -1))!.keys()]).toEqual(idsFor(pilot));
    if (tz === 0) expect([...(await load(-3, -1))!.keys()]).toEqual(idsFor('t_-3_-1.bin'));
    const newRoofs = await load(tx, tz);
    if (state === 'dostupná') expect([...newRoofs!.keys()]).toEqual(idsFor(tile));
    else expect(newRoofs).toBeNull();
    expect([...(await load(2, -3))!.keys()]).toEqual(idsFor('t_2_-3.bin'));
    expect([...(await load(2, -2))!.keys()]).toEqual([158483014, 520045812, 520045816, 179173605, 2122812]);
  });

  it('napojí schválené střechy a obě LOD udrží stejné výšky', () => {
    const { buildings } = decodeTile(data(`world/${tile}`));
    const faces = decodeIprTile(data(batch), tx, tz);
    expect([...faces.keys()]).toEqual(slotsFor(tile));
    expect(slots.map(slot => rowsFor(tile).find(row => row.slot === slot)?.id)).toEqual(ids);
    for (const [i, id] of ids.entries()) {
      const rec = buildings.find(b => b.id === id)!;
      const ground = rec.p.filter((_, n) => n % 2 === 0)
        .map((x, n) => sampleHeight(terrain, x, rec.p[n * 2 + 1]));
      const mesh = fitIprRoof(rec, faces.get(slots[i])!, Math.min(...ground))!;
      expect(mesh, String(id)).not.toBeNull();
      expect(mesh.seamWidth).toBeLessThan(maxSeam);
      const ridge = (triangles: typeof mesh.near) => Math.max(...triangles.flatMap(t => t.map(p => p[1])));
      expect(ridge(mesh.near)).toBeCloseTo(ridges[i], 0);
      expect(Math.abs(ridge(mesh.far) - ridge(mesh.near))).toBeLessThan(0.1);
      if (checkFootprint) {
        const area = (shape: MultiPolygon) => shape.reduce((sum, [outer, ...holes]) =>
          sum + Math.abs(ringArea(outer.flat())) - holes.reduce((total, h) => total + Math.abs(ringArea(h.flat())), 0), 0);
        const footprint = [rec.p, ...(rec.holes ?? [])].map(ring => {
          const parts = Array.from({ length: ring.length / 2 }, (_, n): [number, number] => [ring[n * 2], ring[n * 2 + 1]]);
          return [...parts, parts[0]];
        });
        for (const tris of [mesh.near, mesh.far]) {
          const patches = tris.map(triangle => {
            const ring = triangle.map(([x, , z]): [number, number] => [x, z]);
            return [[...ring, ring[0]]];
          });
          const covered = polygon.union(patches[0], ...patches.slice(1));
          expect(area(polygon.difference(footprint, covered))).toBeLessThan(0.01);
          expect(area(polygon.difference(covered, footprint))).toBeLessThan(0.01);
        }
      }
    }
  });
});

it('Strahov: stěny obou LOD protínají terén po obvodu i na vyšší straně svahu', () => {
  const tile = 't_-5_0.bin', terrain = decodeTerrain(data('terrain.bin'));
  const rec = decodeTile(data('world/' + tile)).buildings.find(b => b.id === 34686714)!;
  const height = (x: number, z: number) => sampleHeight(terrain, x, z);
  const corners = Array.from({ length: rec.p.length / 2 }, (_, i) => [rec.p[i * 2], rec.p[i * 2 + 1]]);
  const ground = corners.map(([x, z]) => height(x, z));
  const base = Math.min(...ground), top = Math.max(...ground) + rec.h;
  const iprRoof = fitIprRoof(rec, decodeIprTile(data('ipr-3d/' + tile), -5, 0).get(25)!, base)!;
  expect(iprRoof.eave).toBeCloseTo(109.60, 3);
  const house = { rec, base, top, streetHeight: height, iprRoof };
  const near = buildTileGeometry([house], () => false)!;
  const far = buildLodGeometry([{ b: rec, base, tx: -5, tz: 0 }], undefined, true, new Map([[rec.id, house]]))!;
  for (const mesh of [near, far]) {
    const point = (i: number) => new Vector3().fromArray(mesh.position, 3 * mesh.index[i]);
    for (const [i, [x, z]] of corners.entries()) {
      const [u, v] = corners[(i + 1) % corners.length];
      const outward = new Vector3(v - z, 0, x - u).normalize();
      for (let j = 0; j < 20; j++) {
        const f = (j + .5) / 20, px = x + (u - x) * f, pz = z + (v - z) * f;
        const y = height(px, pz);
        for (const level of [y - .02, y + .02, iprRoof.eave - .02]) {
          const wall = new Vector3(px, level, pz);
          const ray = new Ray(wall.clone().add(outward), outward.clone().negate());
          const hit = new Vector3();
          let found = false;
          for (let k = 0; k < mesh.index.length; k += 3) {
            if (ray.intersectTriangle(point(k), point(k + 1), point(k + 2), true, hit) && hit.distanceTo(wall) < .001) {
              found = true;
              break;
            }
          }
          expect(found, 'Chybí líc stěny ' + i + ' v y = ' + level).toBe(true);
        }
      }
    }
  }
});
