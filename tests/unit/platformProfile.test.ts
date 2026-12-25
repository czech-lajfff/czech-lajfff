import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
// @ts-expect-error Samostatný nástroj pipeline nemá TS deklaraci.
import { extractPlatforms, platformDataset } from '../../tools/extract-tram-platforms.mjs';
// @ts-expect-error Samostatný nástroj pipeline nemá TS deklaraci.
import { fetchPlatforms } from '../../tools/fetch-osm-platforms.mjs';
import type { RoadRec, RailRec } from '../../src/data/types';
import { boardingProfile, cross, partition, triangulate, type PlatformRec, type Point } from '../../src/roads/platformProfile';
import { buildRoadTile, KIND, type RoadTileInput } from '../../src/roads/roadGeometry';

const road = (id: number, t: string, w: number, ...p: number[]): RoadRec => ({ id, t, w, p: Float32Array.from(p) });
const rails: RailRec[] = [{ id: 1, p: Float32Array.of(0, 0, 40, 0), t: 'tram' }];
const edge: PlatformRec = { id: 11, p: [10, 1.4, 30, 1.4], area: false, tactile: true };
const isCar = (r: RoadRec) => r.t === 'residential';
const area = (ps: Point[]) => ps.slice(1, -1).reduce((s, p, i) => s + cross(ps[0], p, ps[i + 2]) / 2, 0);

describe('nástupní hrany', () => {
  const fixture = () => JSON.parse(readFileSync('tests/fixtures/pipeline/tram-platforms.json', 'utf8'));

  it('z Overpass out geom rozliší ostrůvek, otevřenou hranu a netramvajovou zastávku', () => {
    const osm = fixture();
    const ids = new Set([11, 12, 13, 14, 15, 16]);
    const entries = extractPlatforms(osm, ids);
    expect(entries.map(({ id }: PlatformRec) => id)).toEqual([11, 12, 16]);
    expect(entries[0]).toMatchObject({ area: true, tactile: true, surface: 'asphalt' });
    expect(entries[0].p).toEqual([-93.04, 834.23, -21.47, 834.23, -21.47, 833.12, -93.04, 833.12]);
    expect(entries[1]).toMatchObject({ area: false, tactile: false, width: 3 });
    expect(entries[1]).not.toHaveProperty('name');
    expect(entries[2].area).toBe(false);
    expect(extractPlatforms({ elements: [...osm.elements].reverse() }, ids)).toEqual(entries);
  });

  it('stáhne historický výřez uzlů i cest, bez názvů a v deterministickém pořadí', async () => {
    const osm = fixture();
    const response = { ...osm, osm3s: { timestamp_osm_base: '2026-12-11T00:00:00Z' } };
    const fetch = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json(response))
      .mockResolvedValueOnce(Response.json({ ...response, elements: [...osm.elements].reverse() }));
    try {
      const snapshot = await fetchPlatforms();
      expect(fetch).toHaveBeenCalledTimes(1);
      const request = fetch.mock.calls[0][1]!;
      expect(request.method).toBe('POST');
      expect(request.headers).toMatchObject({ 'User-Agent': 'osm-extract/1.0' });
      const query = (request.body as URLSearchParams).get('data');
      expect(query).toContain('[date:"2026-12-01T00:00:00Z"]');
      expect(query).toContain('nw["public_transport"="platform"]["tram"="yes"](50.035,14.34,50.135,14.505)');
      expect(query).toContain('nw["railway"="platform"]["tram"="yes"](50.035,14.34,50.135,14.505)');
      expect(query).toContain('nw["highway"="platform"]["tram"="yes"](50.035,14.34,50.135,14.505)');
      expect(query).toContain('out geom');
      expect(snapshot.elements[0]).toMatchObject({ type: 'node', id: 11, lat: 50.08, lon: 14.42 });
      expect(snapshot.elements[1]).toMatchObject({ type: 'way', id: 11, nodes: [1, 2, 3, 4, 1] });
      expect(JSON.stringify(snapshot)).not.toContain('Nemá být ve výstupu');
      expect(JSON.stringify(await fetchPlatforms())).toBe(JSON.stringify(snapshot));
      expect(platformDataset(snapshot, new Set([11, 12, 16]))).toEqual({
        source: '© OpenStreetMap contributors, ODbL 1.0 / Overpass API',
        snapshot: '2026-12-01T00:00:00Z',
        entries: extractPlatforms(osm, new Set([11, 12, 16])),
      });
    } finally {
      fetch.mockRestore();
    }
  });

  it('neprohlásí neúplný nebo geometricky vadný vstup za ověřený snímek', () => {
    const osm = fixture();
    const historical = { ...osm, snapshot: '2026-12-01T00:00:00Z' };
    expect(() => platformDataset(historical, new Set([11, 15, 99]))).toThrow('w15, w99');
    expect(() => platformDataset({ ...historical, remark: 'timeout' }, new Set([11]))).toThrow('úplná odpověď');
    expect(() => platformDataset(osm, new Set([11]))).toThrow('historický snímek');
    expect(() => platformDataset({ ...osm, snapshot: '2026-12-10T00:00:00Z' }, new Set([11]))).toThrow('historický snímek');
    const way = osm.elements.find((el: { type: string; id: number }) => el.type === 'way' && el.id === 11);
    expect(() => extractPlatforms({ elements: [way, way] }, new Set([11]))).toThrow('Duplicitní');
    way.geometry[1] = null;
    expect(() => extractPlatforms(osm, new Set([11]))).toThrow('w11 chybí úplná geometrie');
  });

  it('připojí souběžnou pěší cestu na správné straně, příčná jí šířku nezvětší', () => {
    const roads = [road(1, 'footway', 2, 0, 5, 40, 5), road(2, 'footway', 3, 25, 1.4, 25, 15)];
    const p = boardingProfile(edge, roads, rails, isCar)!;
    expect(p.outline).toEqual([[10, 1.4], [30, 1.4], [30, 6], [10, 6]]);
    expect(p.bands).toHaveLength(4);
    const reverse = boardingProfile({ ...edge, p: [30, 1.4, 10, 1.4] }, roads, rails, isCar)!;
    expect(reverse.outline).toEqual(p.outline.map((_, i, a) => a[i ^ 1]));
    expect(boardingProfile(edge, roads, [], isCar)).toBeUndefined();
  });

  it('u ostrůvku použije skutečný obrys včetně konkávního nosu, u linie nepohltí vedlejší jízdní pruh', () => {
    const car = road(2, 'residential', 4, 0, 6, 40, 6);
    const p = boardingProfile({ ...edge, width: 7 }, [car], rails, isCar)!;
    expect(p.outline[2][1]).toBeCloseTo(4);
    const island = { ...edge, area: true, p: [10, 1.4, 30, 1.4, 29, 3, 15, 2.8, 10, 3] };
    const exact = boardingProfile(island, [car], rails, isCar)!;
    expect(exact.outline.flat()).toEqual(island.p);
    expect(exact.boarding).toEqual([0]);
    expect(triangulate(exact.outline).reduce((s, p) => s + Math.abs(area(p)), 0)).toBeCloseTo(area(exact.outline));
  });

  it('odečte vnitřek konvexního výřezu, zachová plochu a nepřeřezává vzdálený polygon', () => {
    const source: Point[] = [[0, 0], [8, 0], [8, 6], [0, 6]];
    const cutter: Point[] = [[-1, 2], [4, 2], [4, 4], [-1, 4]];
    const split = (clip: Point[]) => partition(source, clip, v => v, ([x, z], [bx, bz], t): Point => [x + (bx - x) * t, z + (bz - z) * t]);
    const { inside, outside } = split(cutter);
    expect(area(inside)).toBeCloseTo(8);
    expect(outside.reduce((s, p) => s + area(p), 0)).toBeCloseTo(40);
    expect(split(cutter.map(([x, z]) => [x + 20, z])).outside).toEqual([source]);
  });

  it('v jediné dávce nahradí překryv pěšího pásu i vozovky, ale zachová kolej a zebru', () => {
    const roads = [road(1, 'residential', 6, 0, 0, 40, 0), road(2, 'footway', 3, 0, 3, 40, 3)];
    const input: RoadTileInput = { rect: { minX: -50, maxX: 50, minZ: -50, maxZ: 50 }, roads, rails,
      way: () => undefined, junctions: new Map(), crossings: [{ x: 20, z: 0, h: Math.PI / 2, w: 6 }],
      stops: [], height: () => 0, platforms: [edge] };
    const meshes = buildRoadTile(input).filter(g => g !== null);
    expect(meshes.length).toBe(buildRoadTile({ ...input, platforms: [] }).filter(Boolean).length);
    const triangles = meshes.flatMap(g => Array.from({ length: g.index.length / 3 }, (_, i) => {
      const ids = [...g.index.slice(3 * i, 3 * i + 3)];
      return { kind: g.road[ids[0] * 4 + 3] >> 8, code: g.road[ids[0] * 4 + 3],
        p: ids.map(j => [g.position[3 * j], g.position[3 * j + 2]] as Point) };
    }));
    const at = (p: Point) => triangles.filter(({ p: [a, b, c] }) => {
      const e = [cross(a, b, p), cross(b, c, p), cross(c, a, p)];
      return e.every(x => x > 1e-6) || e.every(x => x < -1e-6);
    });
    expect(at([18.7, 2.3]).map(t => t.kind).sort()).toEqual([KIND.sidewalk, KIND.zebra]);
    const track = at([16.7, 0.7175]).find(t => t.kind === KIND.tram)!;
    expect(track).toBeTruthy();
    expect(track.code & (64 | 128)).toBe(0);
    // pěší pás je vidět od kraje vozovky (z = 3) ven, přes vozovku neprosvítá
    expect(at([6.7, 3.4]).map(t => t.kind)).toEqual([KIND.footway]);
    for (const t of triangles.filter(t => t.kind === KIND.footway)) expect(cross(t.p[0], t.p[1], t.p[2])).toBeLessThanOrEqual(0);
    expect(at([6.7, 2.2]).some(t => t.kind === KIND.footway)).toBe(false);
  });
});
