import { links as wingLinks } from '../../src/data/roofWingsLinks.json';
import { wings } from '../../src/data/roofWings.json';
// Kóty střech IPR mimo dlaždice (#1419, docs/VYSKY-IPR.md): soubory, převod za běhu a načtení.
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { joinRoofHeights, packIds } from '../../src/data/roofHeightsFile.mjs';
import { decodeLod, decodeTerrain, decodeTile, encodeLod, unpackTerrainSync, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { applyRoofHeights, loadRoofHeights, requestRoofHeights, ROOF_HEIGHTS_WAIT_MS, withRoofColours } from '../../src/world/roofHeights';
import { buildLodGeometry } from '../../src/world/buildingGeometry';
import { publishedHeights, raise, roofAsl } from '../lib/roof-heights';
// @ts-expect-error nástroj pipeline bez typů
import { allRoofs, heightFiles, staleRoof } from '../../tools/build-heights.mjs';

const read = (file: string) => JSON.parse(readFileSync(`public/data/${file}`, 'utf8'));
const square = (x: number, s = 10) => Float32Array.of(x, 0, x + s, 0, x + s, s, x, s);

describe('vydané soubory', () => {
  const heights = read('building-heights.json'), links = read('building-heights-links.json');

  it('drží kóty IPR a ID OSM odděleně, každý s vlastní licencí', () => {
    expect(heights).toMatchObject({ license: 'CC BY 4.0', attribution: 'datový podklad © IPR Praha' });
    expect(heights.modified).toMatch(/98\. percentil.*23\. 12\. 2026.*11\. 12\. 2026/);
    expect(links).toMatchObject({ license: 'ODbL 1.0', attribution: '© přispěvatelé OpenStreetMap' });
    expect('ids' in heights || 'asl' in links).toBe(false);
  });

  it('odpovídají katalogům a ruční kóty mají přednost', () => {
    const roofs = allRoofs() as Map<number, { roofAsl: number }>, map = publishedHeights();
    for (const [id, [asl]] of map) if (roofs.get(id)?.roofAsl !== asl) throw new Error(`${id}: ${asl}`);
    const again = heightFiles([...map]);
    expect([again.heights, again.links]).toEqual([heights, links]);
    const manual = JSON.parse(readFileSync('tools/data/surveyed-building-roofs.json', 'utf8')).entries;
    for (const [id, e] of Object.entries(manual) as [string, { roofAsl: number }][]) expect(map.get(+id)?.[0], id).toBe(e.roofAsl);
  });

  it('zachová zaměřený hřeben členitého domu ve středním LOD1 i po přidání barvy', () => {
    const tile = decodeLod(readFileSync('public/data/world/lod.bin')).tiles.find(t => t.tx === -1 && t.tz === 1)!;
    const building = tile.buildings.find(b => b.id === 86367)!;
    const mapped = joinRoofHeights(heights, links);
    const coloured = withRoofColours(mapped, new Map([[building.id, 'a']]));
    applyRoofHeights([building], coloured, 185, () => 5);
    expect(building.keepRidge).toBe(true);
    expect(building.roofColour).toBe('a');
    const drawn = buildLodGeometry([{ b: building, base: 5, tx: -1, tz: 1 }], undefined, true)!;
    const top = Math.max(...drawn.position.filter((_, i) => i % 3 === 1));
    expect(top).toBeCloseTo(mapped.get(building.id)![0] - 185, 3);
    expect(() => joinRoofHeights({ ...heights, ridgeSlots: [0, 0] }, links)).toThrow('neplatný výběr hřebenů');
  });

  it('dlaždice ani LOD kótu IPR nenesou: 16 ručně měřených domů má výšku z podlaží OSM', () => {
    const manual = JSON.parse(readFileSync('tools/data/surveyed-building-roofs.json', 'utf8')).entries as Record<string, { levels: string }>;
    const world = (f: string) => unpackWorldSync(readFileSync(`public/data/world/${f}`));
    for (const buildings of [
      readdirSync('public/data/world').filter(f => /^t_/.test(f)).flatMap(f => decodeTile(world(f)).buildings),
      decodeLod(world('lod.bin')).tiles.flatMap(t => t.buildings),
    ]) expect(buildings.flatMap(b => (manual[b.id] ? [[b.id, b.h]] : [])).sort((a, b) => a[0] - b[0]))
      .toEqual(Object.entries(manual).map(([id, e]) => [+id, Math.round((+e.levels * 3.3 + 1) * 10) / 10]));
  });

  it('střecha skončí ve stejné kótě v detailu i LOD; opakování ani zápis do LOD výšku nezmění', () => {
    const terrain = decodeTerrain(unpackTerrainSync(readFileSync('public/data/terrain.bin'))), map = publishedHeights();
    const seen = new Set<number>();
    const lower = new Map(Object.entries(wings).flatMap(([key, wing]) =>
      'lower' in wing && wing.lower ? [[wingLinks[key as keyof typeof wingLinks], wing.asl] as const] : []));
    const check = (buildings: Parameters<typeof raise>[0], where: string) => {
      raise(buildings, terrain, map);
      const once = buildings.map(b => b.h);
      const market = buildings.filter(b => b.id === 8264119);
      raise(buildings, terrain, map);
      expect(buildings.length).toBe(once.length);
      if (market.length) {
        expect(market.map(b => b.rise)).toEqual([5.6, 3.5]);
        expect(roofAsl(market[1], terrain)).toBeCloseTo(222.6, 1);
      }
      buildings.forEach((b, i) => {
        const roof = map.get(b.id);
        if (!roof) return;
        seen.add(b.id);
        const expected = b === market[1] ? 222.6 : lower.has(b.id) && b === buildings.find(v => v.id === b.id) ? lower.get(b.id)! : roof[0];
        if (Math.abs(roofAsl(b, terrain) - expected) > 0.0501 || b.h !== once[i]) throw new Error(`${where} ${b.id}: ${b.h}`);
      });
    };
    for (const f of readdirSync('public/data/world').filter(f => /^t_/.test(f)))
      check(decodeTile(unpackWorldSync(readFileSync(`public/data/world/${f}`))).buildings, f);
    expect(seen.size, 'každá kóta má dům v dlaždicích').toBe(map.size);
    const lod = decodeLod(unpackWorldSync(readFileSync('public/data/world/lod.bin')));
    for (const t of lod.tiles) check(t.buildings, `LOD ${t.tx},${t.tz}`);
    const back = decodeLod(encodeLod(lod));
    expect(back.tiles.flatMap(t => t.buildings.map(b => b.h))).toEqual(lod.tiles.flatMap(t => t.buildings.map(b => b.h)));
  }, 60000);
});

it('Staroměstská tržnice zachová dvůr, plochu a po načtení uloženého LOD obě kóty', () => {
  const terrain = decodeTerrain(unpackTerrainSync(readFileSync('public/data/terrain.bin')));
  const tile = decodeTile(unpackWorldSync(readFileSync('public/data/world/t_0_0.bin')));
  const parts = tile.buildings.filter(b => b.id === 8264119);
  const area = (p: Float32Array) => {
    let a = 0;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1];
    return Math.abs(a / 2);
  };
  const total = area(parts[0].p), yard = parts[0].holes;
  raise(parts, terrain);
  expect(parts).toHaveLength(2);
  expect(parts[0].holes).toEqual(yard);
  expect(parts[1].holes).toBeUndefined();
  expect(area(parts[0].p) + area(parts[1].p)).toBeCloseTo(total, 2);
  expect(area(parts[1].p) / total).toBeCloseTo(0.25, 1);
  const stored = decodeLod(encodeLod({ tiles: [{ tx: 0, tz: 0, buildings: parts }] }));
  const back = raise(stored.tiles[0].buildings, terrain);
  expect(back.map(b => b.rise)).toEqual([5.6, 3.5]);
  expect(roofAsl(back[0], terrain)).toBeCloseTo(208.7, 1);
  expect(roofAsl(back[1], terrain)).toBeCloseTo(222.6, 1);
});

describe('převod a formát', () => {
  it('odečte nejvyšší patu; kótu pod terénem ani neznámý dům nepoužije', () => {
    const b = [1, 2, 3].map(id => ({ id, h: 4.3, p: square(0) }));
    expect(applyRoofHeights(b, new Map([[1, [210.04, 3.5]], [2, [190, 0]]]), 185, x => x)).toBe(1);
    expect(b.map(x => x.h)).toEqual([15, 4.3, 4.3]);
    expect(b.map(x => (x as { rise?: number }).rise)).toEqual([3.5, undefined, undefined]);
    expect(applyRoofHeights(b, null, 185, () => 0)).toBe(0);
  });

  it('odmítne neshodu verzí, počtu i poškozený záznam', () => {
    const { heights, links } = heightFiles([[5, [200, 0]], [9, [210.5, null]]]);
    expect(packIds([5, 9])).toEqual([5, 4]);
    expect([...joinRoofHeights(heights, links)]).toEqual([[5, [200, 0]], [9, [210.5, null]]]);
    for (const bad of [{ version: 'jiná' }, { ids: [5] }, { ids: [5, 0] }, { format: 1 }]) expect(() => joinRoofHeights(heights, { ...links, ...bad })).toThrow();
    expect(() => joinRoofHeights({ ...heights, asl: [200, null] }, links)).toThrow();
    for (const rise of [undefined, [0], [0, -1]]) expect(() => joinRoofHeights({ ...heights, rise }, links)).toThrow();
  });

  it('nástroj vynechá dům, kterému se v OSM změnily údaje', () => {
    const e = { ruian: '7', levels: '1' }, tags = { 'ref:ruian:building': '7', 'building:levels': '1' };
    expect(staleRoof(tags, e)).toBeUndefined();
    for (const change of [{ 'ref:ruian:building': '8' }, { 'building:levels': '3' }, { height: '22' }, { min_height: '3' }, { 'building:part': 'yes' }])
      expect(staleRoof({ ...tags, ...change }, e), JSON.stringify(change)).toBeTruthy();
    expect(staleRoof(undefined, e)).toBeTruthy();
  });
});

describe('načtení', () => {
  const { heights, links } = heightFiles([[5, [200, null]]]);
  const json = (v: unknown) => new Response(JSON.stringify(v));
  beforeEach(() => { vi.useFakeTimers(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  const load = async () => {
    const p = loadRoofHeights('data/', new AbortController().signal);
    await vi.advanceTimersByTimeAsync(5000);
    return p;
  };

  it('při neshodě verzí načte oba soubory jednou znovu mimo mezipaměť', async () => {
    const fetch = vi.fn(async (url: string, o: RequestInit) => json(url.includes('links') ? links : o.cache === 'reload' ? heights : { ...heights, version: 'stará' }));
    vi.stubGlobal('fetch', fetch);
    expect((await load())?.get(5)?.[0]).toBe(200);
    expect(fetch.mock.calls.map(c => c[1].cache)).toEqual([undefined, undefined, 'reload', 'reload']);
  });

  it('výpadek jednoho souboru: přechodnou chybu zopakuje, chybějící soubor nechá OSM', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.includes('links') ? json(links) : ++calls < 3 ? new Response(null, { status: 503 }) : json(heights))));
    expect((await load())?.size).toBe(1);
    const missing = vi.fn(async (url: string) => (url.includes('links') ? new Response(null, { status: 404 }) : json(heights)));
    vi.stubGlobal('fetch', missing);
    expect(await load()).toBeNull();
    expect(missing).toHaveBeenCalledTimes(2);
  });

  it('po lhůtě platí OSM a pozdní odpověď se zahodí', async () => {
    let release = () => {};
    const gate = new Promise<void>(r => { release = r; });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => { await gate; return json(url.includes('links') ? links : heights); }));
    const result = requestRoofHeights('data/').within(ROOF_HEIGHTS_WAIT_MS);
    await vi.advanceTimersByTimeAsync(ROOF_HEIGHTS_WAIT_MS);
    release();
    await vi.advanceTimersByTimeAsync(1000);
    expect(await result).toBeNull();
  });
});
