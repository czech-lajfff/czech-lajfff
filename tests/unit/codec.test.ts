import { describe, it, expect } from 'vitest';
import { encodeTile, decodeTile, encodeTerrain, decodeTerrain, encodeBase, decodeBase, tileOf, tileKey, TILE_SIZE } from '../../src/data/worldCodec.mjs';
import { sampleHeight, WaterMask, waterLevelOf } from '../../src/world/heightfield';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { toLocal } from '../../src/geo/proj';
import type { AreaRec } from '../../src/data/types';

describe('binární kodek světa', () => {
  it('dlaždice: kódování a dekódování zachová záznamy (přesnost 0,1 m)', () => {
    const tile = {
      tx: -3, tz: 2,
      buildings: [
        { id: 12345678901, p: [-1400.1, 1000.2, -1380, 1000.2, -1380, 1020.5], holes: [[-1395, 1005, -1390, 1005, -1390, 1010]], h: 17.3, minH: 2.4, c: '#aabbcc', roof: 'hipped', t: 'apartments', name: 'Dům U Testu' },
        { id: 7, p: [-1300, 1100, -1290, 1100, -1290, 1110], h: 9 },
      ],
      roads: [{ id: 1, p: [-1500, 1000, -1250, 1240.7], w: 6.5, t: 'residential', name: 'Ulice', bridge: 1 as const, tram: 1 as const, layer: 1 }],
      rails: [{ id: 2, p: [-1500, 1010, -1000, 1010], t: 'tram', tunnel: 1 as const }],
      areas: [{ id: 3, k: 'park' as const, p: [-1490, 1001, -1260, 1001, -1260, 1200], name: 'Park' }],
      pois: [{ id: 99999999999, x: -1333.3, z: 1111.1, k: 'museum', name: 'Muzeum' }, { id: 4, x: -1300, z: 1100, k: 'shop' }],
      trees: [-1400, 1100, -1401.5, 1101.5],
      treeInfo: [4, 12.4, 255, 0],
      hedges: [-1400, 1100, -1396.2, 1101, 1.5, 17],
      furn: [-1390, 1105.3, 0, 1, -1391.2, 1104, 7, 6.2],
    };
    const t = decodeTile(encodeTile(tile));
    expect(t.tx).toBe(-3);
    expect(t.tz).toBe(2);
    expect(t.buildings[0].id).toBe(12345678901);
    expect([...t.buildings[0].p].map((v) => Math.round(v * 10) / 10)).toEqual(tile.buildings[0].p);
    expect(t.buildings[0].holes?.length).toBe(1);
    expect(t.buildings[0]).toMatchObject({ h: 17.3, minH: 2.4, c: '#aabbcc', roof: 'hipped', t: 'apartments', name: 'Dům U Testu' });
    expect(t.buildings[1].minH).toBeUndefined();
    expect(t.roads[0]).toMatchObject({ w: 6.5, t: 'residential', name: 'Ulice', bridge: 1, tram: 1, layer: 1 });
    expect(t.roads[0].tunnel).toBeUndefined();
    expect(t.rails[0]).toMatchObject({ t: 'tram', tunnel: 1 });
    expect(t.areas[0]).toMatchObject({ k: 'park', name: 'Park' });
    expect(t.pois[0]).toMatchObject({ id: 99999999999, k: 'museum', name: 'Muzeum' });
    expect(t.pois[0].x).toBeCloseTo(-1333.3, 3);
    expect(t.pois[1].name).toBeUndefined();
    expect(Array.from(t.trees)).toEqual([-1400, 1100, -1401.5, 1101.5]);
    expect(t.treeInfo[0]).toBe(4);
    expect(t.treeInfo[1]).toBeCloseTo(12.4, 4);
    expect([...t.treeInfo.slice(2)]).toEqual([255, 0]);
    expect([...t.hedges].map((v) => Math.round(v * 10) / 10)).toEqual(tile.hedges);
    const f = t.furn!;
    expect([f[0], f[1], f[2], f[6]].map((v) => Math.round(v * 10) / 10)).toEqual([-1390, 1105.3, 0, 7]);
    expect(f[3]).toBeCloseTo(1, 1);
    expect(f[7]).toBeCloseTo(6.2, 1);
    // dlaždice z doby před mobiliářem (#213) končí živými ploty
    // dlaždice z doby před zaparkovanými auty (#213) končí mobiliářem; tato má 0 aut (jen počet)
    const bytes = encodeTile(tile, { compress: false }), carBytes = 4, furnBytes = carBytes + 4 + 2 * 10;
    const noCars = decodeTile(bytes.slice(0, bytes.length - carBytes));
    expect(noCars.cars!.length).toBe(0);
    expect(noCars.furn!.length).toBe(8);
    const noFurn = decodeTile(bytes.slice(0, bytes.length - furnBytes));
    expect(noFurn.furn!.length).toBe(0);
    expect(noFurn.hedges.length).toBe(6);
    // dlaždice z doby před druhy a ploty (končí seznamem stromů) se načte také
    const old = decodeTile(bytes.slice(0, bytes.length - furnBytes - 2 * 2 - 4 - 18));
    expect([...old.treeInfo]).toEqual([255, 0, 255, 0]);
    expect(old.hedges.length).toBe(0);
    expect(old.trees.length).toBe(4);
  });

  it('dlouhé úseky (> 3,2 km) se zakódují absolutně', () => {
    const base = { bbox: { minX: -6000, minZ: -6000, maxX: 6000, maxZ: 6000 }, water: [], bridges: [{ id: 1, p: [-5000, 0, 5000, 10, 5000.1, 10], w: 12, t: 'primary' }], bridgeRails: [], passages: [], subwayEntrances: [{ x: 1, z: 2, name: 'Vstup' }] };
    const b = decodeBase(encodeBase(base));
    expect([...b.bridges[0].p].map((v) => Math.round(v * 10) / 10)).toEqual([-5000, 0, 5000, 10, 5000.1, 10]);
    expect(b.subwayEntrances[0]).toEqual({ x: 1, z: 2, name: 'Vstup' });
  });

  it('kódování je deterministické', () => {
    const t = { tx: 0, tz: 0, buildings: [{ id: 1, p: [0, 0, 10, 0, 10, 10], h: 5, name: 'Á' }], roads: [], rails: [], areas: [], pois: [], trees: [], treeInfo: [], hedges: [] };
    expect(Buffer.from(encodeTile(t)).equals(Buffer.from(encodeTile(t)))).toBe(true);
  });

  it('terén: Int16 v dm a bilineární výška', () => {
    const heights = [0, 1, 2, 3, 4.04, 5, 6, 7, 8];
    const t = decodeTerrain(encodeTerrain({ x0: -10, z0: -10, cell: 10, nx: 3, nz: 3, waterLevelAsl: 185.2, heights }));
    expect(t.nx).toBe(3);
    expect(t.waterLevelAsl).toBe(185.2);
    expect(t.heights[4]).toBeCloseTo(4, 4);
    expect(sampleHeight(t, -5, -10)).toBeCloseTo(0.5, 4);
    expect(sampleHeight(t, 0, 0)).toBeCloseTo(4, 4);
    expect(sampleHeight(t, 1e5, 1e5)).toBeCloseTo(8, 4); // mimo data drží okraj
  });

  it('dlaždice: index podle souřadnic', () => {
    expect(tileOf(-0.1, 499.9)).toEqual([-1, 0]);
    expect(tileOf(TILE_SIZE, -TILE_SIZE)).toEqual([1, -1]);
    expect(tileKey(-1, 0)).toBe('-1,0');
  });
});

describe('výškové pole a voda', () => {
  const water: AreaRec = { id: 1, k: 'water', p: new Float32Array([0, 0, 100, 0, 100, 100, 0, 100]), holes: [new Float32Array([40, 40, 60, 40, 60, 60, 40, 60])] };
  it('maska vody respektuje díry (ostrovy)', () => {
    const m = new WaterMask({ minX: -50, minZ: -50, maxX: 150, maxZ: 150 }, 4, [water]);
    expect(m.isWater(10, 10)).toBe(true);
    expect(m.isWater(50, 50)).toBe(false);
    expect(m.isWater(120, 10)).toBe(false);
    expect(m.isWater(1e4, 0)).toBe(false);
  });
  it('rybník ve svahu má vlastní hladinu, Vltava y = 0', () => {
    const flat = (h: number) => ({ x0: -100, z0: -100, cell: 10, nx: 31, nz: 31, waterLevelAsl: 185, heights: new Float32Array(31 * 31).fill(h) });
    expect(waterLevelOf(water, flat(1))).toBe(0);
    expect(waterLevelOf(water, flat(30))).toBeCloseTo(30.25, 3);
  });
  it('Petřínská rozhledna z OSM se skryje (vlastní model)', () => {
    const [x, z] = toLocal(50.08351, 14.39509);
    expect(isHiddenBuilding({ p: [x - 4, z - 4, x + 4, z - 4, x + 4, z + 4, x - 4, z + 4], h: 60 })).toBe(true);
    expect(isHiddenBuilding({ p: [x - 4, z - 4, x + 4, z - 4, x + 4, z + 4, x - 4, z + 4], h: 10 })).toBe(false);
    expect(isHiddenBuilding({ p: [0, 0, 10, 0, 10, 10], h: 60 })).toBe(false);
  });
});
