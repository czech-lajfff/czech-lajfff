// Okrajové případy tří nejsložitějších testovaných modulů pipeline: regionBuild.mjs.
import { describe, expect, it } from 'vitest';
// @ts-expect-error — sdílený JS modul pipeline
import { simplifyLine, lineKind, buildLines, joinRings, elementRings, pointInRing, ringArea, extractAirport, rasterRings, distanceField, rankFilter, blur, sampleGrid, smoothstep, blendToCity, fitPlane, planeAt, flattenToPlane, wcIndex, LANDCOVER_PALETTE, landcoverRaster } from '../../tools/lib/regionBuild.mjs';

type Ll = { lat: number; lon: number };
const pt = (lat: number, lon: number): Ll => ({ lat, lon });
const rectXZ = (x0: number, z0: number, x1: number, z1: number): number[] => [x0, z0, x1, z0, x1, z1, x0, z1];

const geometry = (lat0: number, lon0: number, dLat: number, dLon: number): Ll[] => [
  pt(lat0, lon0), pt(lat0, lon0 + dLon), pt(lat0 + dLat, lon0 + dLon), pt(lat0 + dLat, lon0), pt(lat0, lon0),
];

type AirportElement = {
  type: string;
  id: number;
  tags?: Record<string, string>;
  geometry?: Ll[];
  members?: { type: string; role: string; geometry: Ll[] }[];
};
const elements: AirportElement[] = [];

describe('regionBuild: linie a polygony', () => {
  it('lineKind pokryje druhy silnic, tunely, železnice i řeku', () => {
    expect(lineKind(null)).toBeNull();
    expect(lineKind({ highway: 'primary', tunnel: 'yes' })).toBeNull();
    expect(lineKind({ highway: 'secondary', tunnel: 'building_passage' })).toBeNull();
    for (const hw of ['motorway', 'trunk', 'primary', 'secondary']) {
      expect(lineKind({ highway: hw })).toBe(hw);
    }
    expect(lineKind({ highway: 'motorway_link' })).toBe('link');
    expect(lineKind({ highway: 'trunk_link' })).toBe('link');
    expect(lineKind({ highway: 'primary_link' })).toBeNull();
    expect(lineKind({ railway: 'rail' })).toBe('rail');
    expect(lineKind({ railway: 'rail', service: 'siding' })).toBeNull();
    expect(lineKind({ railway: 'tram' })).toBeNull();
    expect(lineKind({ waterway: 'river' })).toBe('river');
    expect(lineKind({ waterway: 'stream' })).toBeNull();
    expect(lineKind({ highway: 'secondary', tunnel: 'no' })).toBe('secondary');
  });

  it('simplifyLine drží mez tolerance včetně degenerovaných bodů a vrací nové pole', () => {
    const src = [0, 0, 50, 2, 100, 0];
    expect(simplifyLine(src, 2)).toEqual([0, 0, 100, 0]);
    const deviated = [0, 0, 50, 2.01, 100, 0];
    expect(simplifyLine(deviated, 2)).toEqual(deviated);
    expect(simplifyLine([5, 5, 5, 5, 5, 5], 2)).toEqual([5, 5, 5, 5]);
    const one = [7, 8];
    const out = simplifyLine(one, 2);
    expect(out).toEqual([7, 8]);
    expect(out).not.toBe(one);
    expect(simplifyLine([5, 5, 5, 5], 2)).toEqual([5, 5, 5, 5]);
  });

  it('buildLines vynechá tunely, neuzavřené způsoby i vnitřek skipRect a seřadí podle id', () => {
    const toLocal = (lat: number, lon: number): [number, number] => [lon, lat];
    const elements = [
      { type: 'node', id: 1, geometry: [pt(0, 10)] },
      { type: 'way', id: 30, tags: { highway: 'secondary' }, geometry: [pt(5, 5), pt(15, 15)] },
      { type: 'way', id: 35, tags: { highway: 'secondary' }, geometry: [pt(14, 20), pt(16, 20)] },
      { type: 'way', id: 10, tags: { highway: 'primary' }, geometry: [pt(20, 10), pt(25, 10)] },
      { type: 'way', id: 20, tags: { highway: 'motorway' }, geometry: [pt(20, 20), pt(22.5, 20), pt(25, 20)] },
      { type: 'way', id: 25, tags: { highway: 'primary', tunnel: 'yes' }, geometry: [pt(20, 25), pt(25, 25)] },
      { type: 'way', id: 40, tags: { highway: 'primary' } },
    ];
    const skipRect = { minX: 0, minZ: 0, maxX: 15, maxZ: 15 };
    expect(buildLines(elements, toLocal, { tol: 6, skipRect })).toEqual([
      { k: 'primary', p: [10, 20, 10, 25] },
      { k: 'motorway', p: [20, 20, 20, 25] },
      { k: 'secondary', p: [20, 14, 20, 16] },
    ]);
    expect(buildLines([], toLocal, { skipRect })).toEqual([]);
  });

  it('joinRings spojí i obrácené úseky, zahodí otevřené a elementRings zaokrouhlí a oddělí díry', () => {
    const A = pt(0, 0), B = pt(0, 2), C = pt(2, 2), D = pt(2, 0);
    const open = joinRings([[A, B], [B, C], [C, A], [pt(5, 5), pt(6, 6)], null, [A]]);
    expect(open).toHaveLength(1);
    expect(open[0]).toEqual([A, B, C, A]);
    const reversed = joinRings([[C, B], [A, C], [B, A]]);
    expect(reversed).toHaveLength(1);
    expect(reversed[0].length).toBe(4);
    expect(reversed[0][0]).toEqual(reversed[0][3]);

    const toLocal = (lat: number, lon: number): [number, number] => [lon, lat];
    const closedWay = {
      type: 'way', id: 1,
      geometry: [pt(0, 0), pt(0, 1.26), pt(2.34, 1.26), pt(2.34, 0), pt(0, 0)],
    };
    const way = elementRings(closedWay, toLocal);
    expect(way).toEqual({ outer: [[0, 0, 1.3, 0, 1.3, 2.3, 0, 2.3]], inner: [] });
    expect(elementRings({ ...closedWay, geometry: closedWay.geometry.slice(0, -1) }, toLocal)).toBeNull();
    expect(elementRings({ ...closedWay, geometry: [pt(0, 0), pt(1, 0), pt(0, 0)] }, toLocal)).toBeNull();
    expect(elementRings({ type: 'node', id: 9 }, toLocal)).toBeNull();

    const inner = [pt(0.5, 0.5), pt(0.5, 1.5), pt(1.5, 1.5), pt(1.5, 0.5), pt(0.5, 0.5)];
    const rel = {
      type: 'relation', id: 2,
      members: [
        { type: 'way', role: 'outer', geometry: [B, C] },
        { type: 'way', role: 'outer', geometry: [C, D] },
        { type: 'way', role: 'outer', geometry: [D, A] },
        { type: 'way', role: 'outer', geometry: [A, B] },
        { type: 'way', role: 'inner', geometry: inner },
        { type: 'node', role: 'outer', geometry: [pt(0, 0), pt(1, 0)] },
      ],
    };
    const rings = elementRings(rel, toLocal);
    expect(rings.outer).toHaveLength(1);
    expect(ringArea(rings.outer[0])).toBeCloseTo(4, 6);
    expect(rings.inner).toHaveLength(1);
    expect(ringArea(rings.inner[0])).toBeCloseTo(1, 6);
    expect(elementRings({ ...rel, members: rel.members.filter((m) => m.role === 'inner') }, toLocal)).toBeNull();
  });

  it('pointInRing a ringArea zvládnou vnořený roh, opačný směr i úsečku', () => {
    const square = [0, 0, 10, 0, 10, 10, 0, 10];
    expect(pointInRing(5, 5, square)).toBe(true);
    expect(pointInRing(-1, 5, square)).toBe(false);
    const concave = [0, 0, 10, 0, 10, 10, 5, 5, 0, 10];
    expect(pointInRing(5, 3, concave)).toBe(true);
    expect(pointInRing(5, 7, concave)).toBe(false);
    expect(ringArea(square)).toBeCloseTo(100, 8);
    expect(ringArea([0, 0, 0, 10, 10, 10, 10, 0])).toBeCloseTo(100, 8);
    expect(ringArea([0, 0, 4, 0, 0, 3])).toBeCloseTo(6, 8);
    expect(ringArea([0, 0, 1, 1, 2, 2])).toBeCloseTo(0, 8);
  });
});

describe('regionBuild: mřížky a krajinný pokryv', () => {
  it('rasterRings dodrží díru a okraje mimo mřížku ořízne', () => {
    const g = { x0: 0, z0: 0, cell: 10, nx: 4, nz: 4 };
    const mask = rasterRings([rectXZ(0, 0, 40, 40), rectXZ(15, 15, 25, 25)], g);
    expect(Array.from(mask)).toEqual([
      1, 1, 1, 1,
      1, 1, 1, 1,
      1, 1, 0, 1,
      1, 1, 1, 1,
    ]);
    const partial = rasterRings([rectXZ(30, -10, 60, 60)], g);
    expect(partial[3]).toBe(1);
    expect(partial[15]).toBe(1);
    expect(partial[0]).toBe(0);
    expect(Array.from(rasterRings([], g))).toEqual(Array(16).fill(0));
  });

  it('distanceField, rankFilter, blur a sampleGrid drží okraje a krajní hodnoty', () => {
    const mask = new Uint8Array(9);
    mask[4] = 1;
    const d = distanceField(mask, 3, 3, 10);
    expect(d[4]).toBe(0);
    expect(d[1]).toBe(10);
    expect(d[3]).toBe(10);
    expect(d[0]).toBeCloseTo(10 * Math.SQRT2, 4);
    expect(d[8]).toBeCloseTo(10 * Math.SQRT2, 4);
    const empty = distanceField(new Uint8Array(9), 3, 3, 10);
    expect(empty[0]).toBe(1e9);
    expect(empty[8]).toBe(1e9);

    const src = [5, 1, 4, 2, 9, 3, 8, 6, 7];
    expect(Array.from(rankFilter(src, 3, 3, 1, true))).toEqual([1, 1, 1, 1, 1, 1, 2, 2, 3]);
    expect(Array.from(rankFilter(src, 3, 3, 1, false))).toEqual(Array(9).fill(9));

    const zero = blur(src, 3, 3, 0);
    expect(Array.from(zero)).toEqual(src);
    expect(zero).not.toBe(src);
    const flat = Array(9).fill(5);
    for (const v of blur(flat, 3, 3, 2)) expect(v).toBeCloseTo(5, 8);

    const grid = { x0: 0, z0: 0, cell: 10, nx: 2, nz: 2, heights: [0, 10, 20, 30] };
    expect(sampleGrid(grid, 0, 0)).toBe(0);
    expect(sampleGrid(grid, 10, 10)).toBe(30);
    expect(sampleGrid(grid, 5, 5)).toBe(15);
    expect(sampleGrid(grid, 5, 0)).toBe(5);
    expect(sampleGrid(grid, 0, 5)).toBe(10);
    expect(sampleGrid(grid, -100, -100)).toBe(0);
    expect(sampleGrid(grid, 100, 100)).toBe(30);
    expect(sampleGrid(grid, 100, 0)).toBe(10);
  });

  it('fitPlane je stabilní pro degenerované vzorky a smoothstep i wcIndex mají meze', () => {
    expect(fitPlane([[0, 0, 10], [0, 0, 14], [0, 0, 18]])).toEqual({ x0: 0, z0: 0, y0: 14, gx: 0, gz: 0 });
    expect(fitPlane([[5, 7, 3]])).toEqual({ x0: 5, z0: 7, y0: 3, gx: 0, gz: 0 });
    const pl = fitPlane([[0, 0, 10], [10, 0, 12], [0, 10, 11], [10, 10, 13]]);
    expect(pl.gx).toBeCloseTo(0.2, 8);
    expect(pl.gz).toBeCloseTo(0.1, 8);
    expect(planeAt(pl, 5, 5)).toBeCloseTo(11.5, 8);
    expect(planeAt(pl, 100, -50)).toBe(10 + 0.2 * 100 + 0.1 * -50);

    expect(smoothstep(0, 10, -5)).toBe(0);
    expect(smoothstep(0, 10, 0)).toBe(0);
    expect(smoothstep(0, 10, 5)).toBe(0.5);
    expect(smoothstep(0, 10, 10)).toBe(1);
    expect(smoothstep(0, 10, 15)).toBe(1);

    expect([10, 20, 30, 40, 50, 60, 70, 80, 90, 95, 100].map(wcIndex)).toEqual([1, 2, 3, 4, 0, 5, 6, 7, 8, 8, 9]);
    expect(wcIndex(999)).toBe(3);
    expect(LANDCOVER_PALETTE).toHaveLength(12);
    expect(LANDCOVER_PALETTE.every((c: number[]) => c.length === 3 && c.every((v) => v >= 0 && v <= 255))).toBe(true);
  });

  it('blendToCity plynule napojí okraj, flattenToPlane zarovná jen pás okolo masky', () => {
    const grid = { x0: -60, z0: 0, cell: 10, nx: 8, nz: 2, heights: Array(16).fill(100) };
    const city = { x0: -10, z0: 0, cell: 10, nx: 3, nz: 2, heights: Array(6).fill(50) };
    blendToCity(grid, city, 30);
    const row = (col: number) => grid.heights[col];
    expect(row(0)).toBe(100);
    expect(row(2)).toBe(100);
    expect(row(3)).toBeCloseTo(100 - 50 * (1 - smoothstep(0, 30, 20)), 6);
    expect(row(4)).toBeCloseTo(100 - 50 * (1 - smoothstep(0, 30, 10)), 6);
    expect(row(5)).toBe(50);
    expect(row(6)).toBe(50);
    expect(grid.heights[8 + 3]).toBeCloseTo(row(3), 6);

    const target = { x0: 0, z0: 0, cell: 10, nx: 3, nz: 3, heights: Array(9).fill(100) };
    const mask = new Uint8Array(9);
    mask[4] = 1;
    const plane = { x0: 0, z0: 0, y0: 50, gx: 0, gz: 0 };
    flattenToPlane(target, mask, plane, 10);
    expect(target.heights[4]).toBe(50);
    expect(target.heights[1]).toBe(100);
    expect(target.heights[0]).toBe(100);

    const wide = { x0: 0, z0: 0, cell: 10, nx: 3, nz: 3, heights: Array(9).fill(100) };
    flattenToPlane(wide, mask, plane, 20);
    expect(wide.heights[4]).toBe(50);
    expect(wide.heights[1]).toBeCloseTo(75, 6);
    const corner = Math.SQRT2 * 10;
    expect(wide.heights[0]).toBeCloseTo(50 + 50 * smoothstep(0, 20, corner), 6);
  });

  it('landcoverRaster filtruje šum, drží paletu a mimo WorldCover dá výchozí půdu', () => {
    const wc = [30, 30, 30, 30, 80, 30, 30, 30, 30];
    const meta = { lon0: 0, lat0: 0, dLon: 1, dLat: 1, width: 3, height: 3 };
    const rect = { minX: 0, minZ: 0, maxX: 3, maxZ: 3 };
    const toLatLon = (x: number, z: number): [number, number] => [z, x];
    const first = landcoverRaster(wc, meta, rect, 3, toLatLon);
    expect(Array.from(first)).toEqual(Array(9).fill(3));
    expect(landcoverRaster(wc, meta, rect, 3, toLatLon)).toEqual(first);

    const fallback = landcoverRaster(wc, meta, { minX: 100, minZ: 100, maxX: 103, maxZ: 103 }, 3, toLatLon) as Uint8Array;
    expect(Array.from(fallback).every((v: number) => [4, 10, 11].includes(v))).toBe(true);
    expect(fallback.every((v: number) => v < LANDCOVER_PALETTE.length)).toBe(true);
  });
});

describe('regionBuild: letiště na malých vstupech', () => {
  it('odmítne chybějící nebo neuzavřený areál', () => {
    const toLocal = (lat: number, lon: number): [number, number] => [lon, -lat];
    expect(() => extractAirport([], toLocal)).toThrow('letiště: chybí aeroway=aerodrome');
    const open = { type: 'way', id: 1, tags: { aeroway: 'aerodrome' }, geometry: geometry(0, 0, 10, 10).slice(0, 4) };
    expect(() => extractAirport([open], toLocal)).toThrow('letiště: chybí aeroway=aerodrome');
    const onlyInner = {
      type: 'relation', id: 2, tags: { aeroway: 'aerodrome' },
      members: [{ type: 'way', role: 'inner', geometry: geometry(1, 1, 2, 2) }],
    };
    expect(() => extractAirport([onlyInner], toLocal)).toThrow('letiště: chybí aeroway=aerodrome');
  });

  it('spojí dráhy podle ref, vynechá trávu a cizí ref, rozliší druhy budov a stání', () => {
    const toLocal = (lat: number, lon: number): [number, number] => [lon, -lat];
    elements.length = 0;
    const rMid = 2 + 3 * Math.sin(Math.PI / 3);
    const rEnd = 2 + 6 * Math.sin(Math.PI / 3);
    elements.push(
      { type: 'way', id: 100, tags: { aeroway: 'aerodrome' }, geometry: geometry(0, 0, 10, 10) },
      { type: 'way', id: 101, tags: { aeroway: 'runway', ref: '06/24', width: '40', surface: 'asphalt' }, geometry: [pt(2, 2), pt(3.5, rMid)] },
      { type: 'way', id: 102, tags: { aeroway: 'runway', ref: '06/24', surface: 'asphalt' }, geometry: [pt(3.5, rMid), pt(5, rEnd)] },
      { type: 'way', id: 103, tags: { aeroway: 'runway', ref: '05/23', surface: 'grass' }, geometry: [pt(2, 2), pt(4, 5)] },
      { type: 'way', id: 104, tags: { aeroway: 'runway', ref: 'R1' }, geometry: [pt(2, 2), pt(4, 5)] },
      { type: 'way', id: 105, tags: { aeroway: 'runway', ref: '09/27' }, geometry: [pt(8, 2), pt(8, 8)] },
      { type: 'way', id: 120, tags: { aeroway: 'taxiway' }, geometry: [pt(1, 1), pt(1, 9)] },
      { type: 'way', id: 121, tags: { aeroway: 'taxilane' }, geometry: [pt(20, 20), pt(20, 21)] },
      { type: 'way', id: 122, tags: { aeroway: 'taxilane' }, geometry: [pt(20, 20), pt(1, 9)] },
      {
        type: 'relation', id: 131, tags: { aeroway: 'apron', type: 'multipolygon' },
        members: [
          { type: 'way', role: 'outer', geometry: geometry(1, 1, 2, 2) },
          { type: 'way', role: 'inner', geometry: geometry(1.5, 1.5, 1, 1) },
        ],
      },
      { type: 'way', id: 132, tags: { aeroway: 'blast_pad' }, geometry: [pt(1, 1), pt(2, 2)] },
      { type: 'way', id: 140, tags: { building: 'yes', aeroway: 'terminal', name: 'Terminal 1' }, geometry: geometry(4, 1, 1, 1) },
      { type: 'way', id: 141, tags: { building: 'hangar', height: '12.5' }, geometry: geometry(4, 2, 1, 1) },
      { type: 'way', id: 142, tags: { aeroway: 'tower' }, geometry: geometry(4, 3, 1, 1) },
      { type: 'way', id: 143, tags: { building: 'yes', 'building:levels': '3' }, geometry: geometry(4, 4, 1, 1) },
      { type: 'way', id: 144, tags: { building: 'yes' }, geometry: geometry(20, 20, 1, 1) },
      { type: 'way', id: 150, tags: { aeroway: 'parking_position' }, geometry: [pt(7, 5), pt(5, 5)] },
      { type: 'way', id: 151, tags: { aeroway: 'parking_position' }, geometry: [pt(5, 5), pt(20, 20)] },
    );
    const ap = extractAirport(elements, toLocal);
    expect(ringArea(ap.aerodrome)).toBeCloseTo(100, 6);
    expect(ap.runways.map((r: { ref: string }) => r.ref)).toEqual(['06/24', '09/27']);
    const r06 = ap.runways[0];
    expect(r06).toMatchObject({ ref: '06/24', w: 40, length: 6 });
    expect(r06.ends.map((e: { id: string }) => e.id)).toEqual(['06', '24']);
    expect(r06.ends[0]).toMatchObject({ x: 2, z: -2, course: 1.0472 });
    expect(r06.ends[1]).toMatchObject({ x: 7.2, z: -5, course: 4.1888 });
    const r09 = ap.runways[1];
    expect(r09).toMatchObject({ ref: '09/27', w: 45, length: 6 });
    expect(r09.ends[0]).toMatchObject({ id: '09', x: 2, z: -8, course: 1.5708 });
    expect(r09.ends[1]).toMatchObject({ id: '27', x: 8, z: -8, course: 4.7124 });

    expect(ap.taxiways).toEqual([
      { w: 23, p: [1, -1, 9, -1] },
      { w: 15, p: [20, -20, 9, -1] },
    ]);
    expect(ap.aprons).toHaveLength(1);
    expect(ap.aprons[0].holes).toHaveLength(1);
    expect(ap.aprons[0].holes![0]).toEqual([1.5, -1.5, 2.5, -1.5, 2.5, -2.5, 1.5, -2.5]);

    expect(ap.buildings.map((b: { k: string }) => b.k)).toEqual(['terminal', 'hangar', 'tower', 'building']);
    expect(ap.buildings.map((b: { h: number }) => b.h)).toEqual([15, 12.5, 30, 10.5]);
    expect(ap.buildings[0].name).toBe('Terminál 1');
    expect(ap.buildings[1].name).toBeUndefined();
    expect(ap.buildings.every((b: Record<string, unknown>) => !('id' in b))).toBe(true);
    expect(ap.stands).toEqual([{ x: 5, z: -5, h: 3.1416 }]);
  });
});
