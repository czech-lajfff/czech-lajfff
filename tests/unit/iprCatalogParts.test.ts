import { createHash, webcrypto } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildingIprLoader } from '../../src/data/ipr3d';
import { joinIprTiles } from '../../src/data/iprTileFiles.mjs';
// @ts-expect-error Offline modul bez deklarací
import { splitIprCatalog } from '../../tools/ipr-3d/catalog-parts.mjs';
// @ts-expect-error Offline modul bez deklarací
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';

const { approved, parts, bridgeTiles } = vi.hoisted(() => ({
  approved: {
    't_1_-2.bin': [{ slot: 1, id: 101 }],
    't_2_-2.bin': [{ slot: 2, id: 102 }],
    't_3_-2.bin': [{ slot: 3, id: 103 }],
    't_4_-2.bin': [{ slot: 4, id: 104 }],
    't_1_3.bin': [{ slot: 5, id: 105 }],
  },
  parts: { 't_2_-2.bin': 'p1-01', 't_3_-2.bin': 'p1-01', 't_4_-2.bin': 'p1-02', 't_1_3.bin': 'p2-01' },
  bridgeTiles: [{ tx: 2, tz: -2, slots: [21] }],
}));
vi.mock('../../src/data/iprBuildingTiles.json', () => ({ default: approved }));
vi.mock('../../src/data/iprCatalogParts.json', () => ({ default: parts }));
vi.mock('../../src/data/iprBridgeTiles.json', () => ({ default: bridgeTiles }));
afterEach(() => vi.unstubAllGlobals());

const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const roof = 't_2_-2.roofs.bin', catalog = 'manifest.p1-01.json', bindings = 'osm-links.p1-01.json';

// Čtyři syntetické střechy, jedna nad stejným klíčem světa jako most.
function sample(count = 1) {
  let seed = 7;
  const coord = () => (seed = Math.imul(seed, 16807) >>> 0) % 4900 / 10;
  const buildings = Object.values(approved).flat();
  const filesBySlot = new Map(Object.entries(approved).flatMap(([file, rows]) => rows.map(({ slot }) => [slot, file])));
  const roofs = buildings.map(({ slot }) => {
    const file = filesBySlot.get(slot);
    if (!file) throw new Error('Chybí souřadnice syntetického slotu ' + slot);
    const match = /^t_(-?\d+)_(-?\d+)\.bin$/.exec(file);
    if (!match) throw new Error('Neplatná dlaždice syntetického slotu ' + slot);
    const x0 = Number(match[1]) * 500, z0 = Number(match[2]) * 500;
    return { slot, faces: Array.from({ length: count }, () => ({
      kind: 1, points: Array.from({ length: 3 }, () => [x0 + coord(), coord(), z0 + coord()]),
    })) };
  });
  const bridge = { slot: 21, faces: [{ kind: 3, points: [[1100, 7, -700], [1110, 8, -700], [1100, 7, -710]] }] };
  const files = joinIprTiles(encodeTiles(roofs), encodeTiles([bridge]), bridgeTiles);
  const names = ['world/base.bin', ...Object.keys(approved).map(name => 'world/' + name)];
  const world = Object.fromEntries(['terrain.bin', ...names].map(name => [name, Buffer.from(name)]));
  const manifest = {
    version: 1, license: 'CC BY 4.0', inputs: { buildings: 'A' }, waterLevelAsl: 185.1, horizontalEpsg: 5514, verticalEpsg: 5705,
    unitsPerMeter: 10, terrainSha256: digest(world['terrain.bin']),
    objects: [...buildings, bridge].map(({ slot }) => ({ slot, id: 200 + slot })),
    tiles: files.map(({ file, bytes, slots, vertices, triangles }) => ({
      file, slots, vertices, triangles, bytes: bytes.length, sha256: digest(bytes),
    })),
  };
  const links = {
    version: 1, license: 'ODbL 1.0', buildings, bridges: [{ slot: 21, ids: [121] }],
    sources: Object.fromEntries(names.map(name => [name, digest(world[name])])),
  };
  return { parts, approved, bridgeTiles, bridges: [{ slot: 21, iprId: 221, ids: [121] }], manifest, links, world, files, digest };
}

function fixture() {
  const data = sample();
  const content: Map<string, string | Uint8Array> = splitIprCatalog(data).content;
  const requests: string[] = [];
  const fail = new Map<string, number>();
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('fetch', async (url: string) => {
    const file = url.slice('/data/ipr-3d/'.length);
    requests.push(file);
    const status = fail.get(file);
    if (status) return new Response(null, { status });
    const body = content.get(file)!;
    return new Response(typeof body === 'string' ? body : Uint8Array.from(body));
  });
  const load = buildingIprLoader('/data/', 185.1, data.manifest.terrainSha256);
  const read = (x: number) => load(x, -2, async () => digest(data.world[`world/t_${x}_-2.bin`]));
  return { content, requests, fail, read, load, data };
}

describe('Oddíly katalogu IPR3', () => {
  it('oddělí licence a vazby, nikoli most od jeho původního katalogu', () => {
    const data = sample();
    const inputsByPart = { 'p1-01': { buildings: 'B' } };
    const { content, partSizes } = splitIprCatalog({ ...data, inputsByPart });
    expect(splitIprCatalog({ ...data, inputsByPart, parts: Object.fromEntries(Object.entries(parts).reverse()),
      files: [...data.files].reverse() }).content).toEqual(content);
    const json = (file: string) => JSON.parse(content.get(file));
    expect(json('manifest.json').tiles.map((t: { file: string }) => t.file)).toEqual(['t_1_-2.bin', 't_2_-2.bin']);
    expect(json('osm-links.json').bridges).toEqual(data.links.bridges);
    expect(json(catalog).objects).toEqual([{ slot: 2, id: 202 }, { slot: 3, id: 203 }]);
    expect(json('manifest.json').inputs).toEqual({ buildings: 'A' });
    expect(json(catalog).inputs).toEqual({ buildings: 'B' });
    // D189: bez vlastních listů oddíl zdroje výchozího manifestu neopakuje.
    expect(JSON.parse(splitIprCatalog(data).content.get(catalog))).not.toHaveProperty('inputs');
    expect(json(catalog).license).toBe('CC BY 4.0');
    expect(json(catalog)).not.toHaveProperty('sources');
    expect(json(bindings)).toEqual({
      version: 1, license: 'ODbL 1.0', bridges: [], buildings: data.links.buildings.slice(1, 3),
      sources: Object.fromEntries(Object.entries(data.links.sources).slice(2, 4)),
    });
    const size = [catalog, bindings, roof, 't_3_-2.bin'].reduce((n, file) =>
      n + gzipSync(content.get(file), { level: 9 }).length, 0);
    expect(partSizes[1]).toEqual({ catalog, gzipBytes: size });
  });

  it('odmítne cizí klíč, cestu a neplatný otisk před rozdělením', () => {
    const data = sample();
    expect(() => splitIprCatalog({ ...data, parts: { [roof]: 'p1' } })).toThrow('Neznámá');
    expect(() => splitIprCatalog({ ...data, parts: { 't_2_-2.bin': '../x' } })).toThrow('název');
    data.files[0].bytes[0] ^= 1;
    expect(() => splitIprCatalog(data)).toThrow('SHA-256');
  });

  it('povolí součet nad 48 KiB, ne však jediný takový oddíl ani bin nad 16 KiB gzip', () => {
    // D190: dlaždice se vydávají v obalu IPRZ, stejné meze proto vyžadují větší vzorek.
    const data = sample(900);
    const { sizes } = splitIprCatalog(data);
    expect(sizes.reduce((n: number, f: { gzipBytes: number }) => n + f.gzipBytes, 0)).toBeGreaterThan(48 * 1024);
    expect(() => splitIprCatalog({ ...data, parts: {} })).toThrow('oddílu IPR3: manifest.json');
    const all = Object.fromEntries(Object.keys(approved).map(file => [file, 'p1-01']));
    expect(() => splitIprCatalog({ ...data, parts: all })).toThrow('oddílu IPR3: ' + catalog);
    expect(() => splitIprCatalog(sample(1300))).toThrow(/rozpočet IPR3: .*\.bin/);
  });

  it('vyžádá jen správnou dvojici, při souběhu ji sdílí a pro svět ponechá logický klíč', async () => {
    const { requests, read } = fixture();
    expect(await read(5)).toBeNull();
    expect(requests).toEqual([]);
    expect((await read(1))?.has(101)).toBe(true);
    expect(requests).toEqual(['manifest.json', 'osm-links.json', 't_1_-2.bin']);
    const [a, b] = await Promise.all([read(2), read(3)]);
    expect(a?.has(102) && b?.has(103)).toBe(true);
    expect(requests.slice(3)).toEqual([catalog, bindings, roof, 't_3_-2.bin']);
  });

  it('na nové dlaždici Prahy 2 načte syntetickou budovu jen z oddílu p2-01', async () => {
    const { requests, load, data } = fixture();
    const result = await load(1, 3, async () => digest(data.world['world/t_1_3.bin']));
    expect(result?.has(105)).toBe(true);
    expect(requests).toEqual(['manifest.p2-01.json', 'osm-links.p2-01.json', 't_1_3.bin']);
  });

  it.each([catalog, bindings, roof])('po 503 opakuje jen %s, nikoli jiný oddíl', async file => {
    const { requests, read, fail } = fixture();
    fail.set(file, 503);
    await expect(read(2)).rejects.toMatchObject({ file, status: 503, temporary: true });
    expect((await read(4))?.has(104)).toBe(true);
    fail.clear();
    expect((await read(2))?.has(102)).toBe(true);
    expect((await read(4))?.has(104)).toBe(true);
    expect(requests.filter(f => f.endsWith('.json') || f === roof).sort()).toEqual(
      [catalog, bindings, roof, 'manifest.p1-02.json', 'osm-links.p1-02.json', file].sort());
  });

  it('při 404 oddílu nezkusí výchozí katalog ani fyzický soubor mostu', async () => {
    const { requests, read, fail } = fixture();
    fail.set(catalog, 404);
    expect(await read(2)).toBeNull();
    expect(await read(3)).toBeNull();
    expect(requests).toEqual([catalog, bindings]);
    expect((await read(1))?.has(101)).toBe(true);
  });

  it('odmítne duplicitu jen pro danou dlaždici a kontroluje oba otisky', async () => {
    const { content, requests, read, load } = fixture();
    const manifest = JSON.parse(String(content.get(catalog)));
    manifest.tiles.push(manifest.tiles.find((t: { file: string }) => t.file === roof));
    content.set(catalog, JSON.stringify(manifest));
    expect(await read(2)).toBeNull();
    expect(requests).not.toContain(roof);
    expect(await load(3, -2, async () => 'jiný svět')).toBeNull();
    expect((await read(3))?.has(103)).toBe(true);
    const file = 't_3_-2.bin';
    const bytes = content.get(file) as Uint8Array;
    bytes[20] ^= 1;
    expect(await read(3)).toBeNull();
  });
});
