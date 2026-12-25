// Pipeline úseků hladiny Vltavy (tools/lib/river.mjs): cesty z OSM, řezy a semínka, měření z DEM a river.json.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RIVER_CELL } from '../../src/world/riverPools.mjs';
// @ts-expect-error — sdílený JS modul pipeline
import { loadOsmWays, riverSetup, measurePools, poolLevels, riverJson } from '../../tools/lib/river.mjs';

type Bbox = { minX: number; minZ: number; maxX: number; maxZ: number };

describe('river: úseky hladiny Vltavy pro pipeline', () => {
  it('načte cesty s vodním nebo plavebním tagem z prvního existujícího souboru', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pl-river-ways-'));
    try {
      const first = join(dir, 'first.json');
      const second = join(dir, 'second.json');
      writeFileSync(first, JSON.stringify({ elements: [
        { type: 'node', id: 9, geometry: [{ lat: 1, lon: 2 }], tags: { waterway: 'weir' } },
        { type: 'way', id: 1, geometry: [{ lat: 10, lon: 20 }, { lat: 11, lon: 21 }], tags: { waterway: 'weir' } },
        { type: 'way', id: 2, geometry: [{ lat: 12, lon: 22 }], tags: { lock: 'yes' } },
        { type: 'way', id: 3, geometry: [{ lat: 13, lon: 23 }], tags: { highway: 'residential' } },
        { type: 'way', id: 4, tags: { waterway: 'stream' } },
      ] }));
      writeFileSync(second, JSON.stringify({ elements: [
        { type: 'way', id: 99, geometry: [{ lat: 0, lon: 0 }], tags: { waterway: 'weir' } },
      ] }));
      const r = await loadOsmWays([join(dir, 'missing.json'), '', first, second]);
      expect(r.file).toBe(first);
      expect([...r.ways.keys()]).toEqual([1, 2]);
      expect(r.ways.get(1)).toEqual([[10, 20], [11, 21]]);
      expect(r.ways.get(2)).toEqual([[12, 22]]);
      const none = await loadOsmWays([join(dir, 'missing.json')]);
      expect(none.file).toBeNull();
      expect(none.ways.size).toBe(0);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('ořízne semínka na bbox, zaokrouhlí je a řezy složí z OSM i ručních čar', () => {
    const bbox: Bbox = { minX: 0, minZ: 0, maxX: 100, maxZ: 100 };
    const toLocal = (la: number, lo: number): [number, number] => [la, lo];
    const ways = new Map<number, number[][]>([
      [10, [[20, 10.04], [30, 10.06]]],
    ]);
    const catalog = {
      pools: [
        { id: 'a', name: 'Horní', datum: true, seeds: [[10, 10], [12.36, 45.67], [0.04, 50], [102, 50], [50, 50], [-2, 50]] },
        { id: 'b', name: 'Dolní', seeds: [[120, 120]] },
      ],
      cuts: [
        { name: 'Horní jez', osm: [10], up: 190, down: 186, head: 1 },
        { name: 'Komora', kind: 'lock_gate', ext: 2, osm: [99], manual: [[[25, 10.04], [25, 40.04]]] },
        { name: 'Daleko', manual: [[[200, 200], [210, 210]]] },
      ],
    };
    const setup = riverSetup(catalog, ways, bbox, toLocal);
    expect(setup.pools).toEqual([{ id: 'a', name: 'Horní', datum: true, seeds: [[10, 10], [12.4, 45.7], [50, 50]] }]);
    expect(setup.cuts).toEqual([
      { name: 'Horní jez', kind: 'weir', ext: 6, p: [20, 10, 30, 10.1], up: 190, down: 186, head: 1 },
      { name: 'Komora', kind: 'lock_gate', ext: 2, p: [25, 10, 25, 40], up: undefined, down: undefined, head: undefined },
    ]);
    expect(setup.warnings).toEqual(['řez „Komora“: chybí cesta OSM 99 (node tools/fetch-osm-water.mjs)']);
  });

  it('označí úseky podle řezu a změří hladinu p20 ze vzorků DEM', () => {
    const bbox: Bbox = { minX: 0, minZ: 0, maxX: 40, maxZ: 80 };
    const base = { bbox, water: [{ p: [4, 0, 36, 0, 36, 80, 4, 80] }] };
    const setup = {
      pools: [
        { id: 'horni', name: 'Horní', datum: true, seeds: [[20, 20]] },
        { id: 'dolni', name: 'Dolní', datum: false, seeds: [[20, 60]] },
      ],
      cuts: [{ name: 'jez', kind: 'weir', ext: 6, p: [4, 40, 36, 40] }],
    };
    const demAt = (_x: number, z: number) => (z < 44 ? 210 : 189);
    const m = measurePools(setup, base, demAt);
    expect(RIVER_CELL).toBe(4);
    expect(m.nx).toBe(10);
    expect(m.nz).toBe(20);
    const at = (x: number, z: number) => m.labels[Math.floor(z / RIVER_CELL) * m.nx + Math.floor(x / RIVER_CELL)];
    expect(at(20, 20)).toBe(1);
    expect(at(20, 60)).toBe(2);
    expect(at(20, 41)).toBe(1);
    expect(at(0, 20)).toBe(0);
    expect(m.leaks).toEqual([]);
    expect(m.missing).toEqual([]);
    expect(m.pools[0]).toMatchObject({ id: 'horni', asl: 210, samples: 32 });
    expect(m.pools[1]).toMatchObject({ id: 'dolni', asl: 189, samples: 24 });
  });

  it('hladiny vztáhne k datu po 0,1 m, úroveň zaokrouhlí na 5 cm a NaN převezme od souseda', () => {
    const measured = { pools: [
      { id: 'a', datum: false, asl: 195.0 },
      { id: 'b', datum: true, asl: 189.14 },
      { id: 'c', datum: false, asl: NaN },
      { id: 'd', datum: false, asl: 185.02 },
    ] };
    const r = poolLevels(measured, 200);
    expect(r.datum).toBe(189.1);
    expect(r.levels[0]).toBeCloseTo(5.9, 6);
    // Datum se zaokrouhlí na 0,1 m, takže i jeho vlastní úsek má zbytek 0,04 → 0,05 m.
    expect(r.levels[1]).toBeCloseTo(0.05, 6);
    expect(r.levels[2]).toBeCloseTo(0.05, 6);
    expect(r.levels[3]).toBeCloseTo(-4.1, 6);
    const fallback = poolLevels({
      pools: [{ id: 'x', datum: false, asl: NaN }, { id: 'y', datum: false, asl: 198.03 }],
    }, 200);
    expect(fallback.datum).toBe(200);
    expect(fallback.levels[0]).toBeCloseTo(-1.95, 6);
    expect(fallback.levels[1]).toBeCloseTo(-1.95, 6);
  });

  it('sestaví river.json se zaokrouhlenou hladinou, asl, dem a řezy', () => {
    const bbox: Bbox = { minX: 0, minZ: 0, maxX: 100, maxZ: 100 };
    const setup = {
      pools: [{ id: 'a', name: 'Horní', datum: true, seeds: [[10, 10]] }],
      cuts: [{ name: 'jez', kind: 'weir', ext: 6, p: [4, 40, 36, 40] }],
    };
    const measured = { pools: [
      { id: 'a', name: 'Horní', datum: true, asl: 189.123, seeds: [[10, 10]] },
      { id: 'b', name: 'Bez vzorku', datum: false, asl: NaN, seeds: [[20, 20]] },
    ] };
    const out = riverJson(setup, measured, 189.1, [0, -1.95], bbox);
    expect(out).toMatchObject({ datum: 189.1, bbox, cell: RIVER_CELL });
    expect(out.pools).toEqual([
      { id: 'a', name: 'Horní', level: 0, asl: 189.1, dem: 189.12, seeds: [[10, 10]] },
      { id: 'b', name: 'Bez vzorku', level: -1.95, asl: 187.15, dem: null, seeds: [[20, 20]] },
    ]);
    expect(out.cuts).toEqual([{ name: 'jez', kind: 'weir', ext: 6, p: [4, 40, 36, 40] }]);
  });

  it('semínko mimo dosah vody nechá úsek bez vzorků a ohlásí missing', () => {
    const bbox: Bbox = { minX: 0, minZ: 0, maxX: 40, maxZ: 40 };
    const base = { bbox, water: [{ p: [28, 0, 36, 0, 36, 40, 28, 40] }] };
    const setup = { pools: [{ id: 'x', name: 'Mimo', datum: true, seeds: [[2, 2]] }], cuts: [] };
    const m = measurePools(setup, base, () => 200);
    expect(m.missing).toEqual([0]);
    expect(m.pools[0]).toMatchObject({ id: 'x', samples: 0 });
    expect(Number.isNaN(m.pools[0].asl)).toBe(true);
  });
});
