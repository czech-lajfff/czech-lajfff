// Kulatý převod binárního kodeku světa (src/data/worldCodec.mjs): dlaždice, base, lod, overview a terén.
import { describe, expect, it } from 'vitest';
import {
  encodeTile, decodeTile,
  encodeBase, decodeBase,
  encodeLod, decodeLod,
  encodeOverview, decodeOverview,
  encodeTerrain, decodeTerrain,
  AREA_KINDS, FURN_KINDS, FORMAT_VERSION, WORLD_PACKED_VERSION, MAGIC,
} from '../../src/data/worldCodec.mjs';
import type { AreaKind, PitchSport } from '../../src/data/types';

const ONE = 1 as const;
const TAU = Math.PI * 2;
const SPORTS: PitchSport[] = ['soccer', 'basketball', 'tennis', 'volleyball', 'beachvolleyball', 'futnet'];

const qdm = (v: number) => Math.round(v * 10);
const wrap = (a: number) => ((a % TAU) + TAU) % TAU;

const expectCoords = (got: ArrayLike<number>, want: readonly number[]) => {
  expect(got.length).toBe(want.length);
  for (let i = 0; i < want.length; i++) expect(qdm(got[i])).toBe(qdm(want[i]));
};

const expectAngle = (got: number, want: number) => {
  const diff = Math.abs(wrap(got) - wrap(want));
  expect(Math.min(diff, TAU - diff)).toBeLessThan(0.02);
};

const emptyTile = () => ({
  tx: 0, tz: 0,
  buildings: [], roads: [], rails: [], areas: [], pois: [], trees: [], treeInfo: [], hedges: [],
});

const makeFullTile = () => ({
  tx: -3, tz: 2,
  buildings: [
    {
      id: 1234567890123,
      p: [-1400.1, 1000.2, -1380, 1000.2, -1380, 1020.5],
      holes: [
        [-1395, 1005, -1390, 1005, -1390, 1010],
        [-1394.5, 1006, -1391.5, 1006, -1391.5, 1008],
      ],
      h: 17.3, minH: 2.4, c: '#aabbcc', rc: '#112233', rm: 'tile', built: '1920',
      roof: 'hipped', t: 'apartments', name: 'Dům U Čerta',
    },
    { id: 7, p: [-1300, 1100, -1290, 1100, -1290, 1110], h: 9, name: 'Šárka – Žižkov' },
  ],
  roads: [
    {
      id: 1, p: [-1500, 1000, -1250, 1240.7], w: 6.5, t: 'residential', name: 'Náměstí Míru',
      bridge: ONE, tunnel: ONE, tram: ONE, bp: ONE, arc: ONE, pkL: ONE, pkR: ONE, pkT: ONE, layer: -1,
    },
    { id: 2, p: [-1490, 1001, -1260, 1001], w: 3, t: 'path' },
  ],
  rails: [
    { id: 2, p: [-1500, 1010, -1000, 1010], t: 'tram', bridge: ONE, tunnel: ONE },
    { id: -3, p: [-1500, 1020, -1000, 1020], t: 'rail' },
  ],
  areas: [
    {
      id: 3, k: 'park' as const, p: [-1490, 1001, -1260, 1001, -1260, 1200],
      holes: [[-1400, 1050, -1350, 1050, -1350, 1100]], name: 'Petřín',
    },
    {
      id: 4, k: 'pitch' as const, p: [-1480, 1100, -1440, 1100, -1440, 1130, -1480, 1130], name: 'Hřiště',
      pitch: { sport: 'soccer' as const, x: 12.5, z: -3.25, h: 0.5, length: 40, width: 20 },
    },
    { id: 5, k: 'water' as const, p: [-1490, 1150, -1450, 1150, -1450, 1180] },
  ],
  pois: [
    { id: 99999999999, x: -1333.3, z: 1111.1, k: 'museum', name: 'Národní muzeum' },
    { id: 4, x: -1300, z: 1100, k: 'shop' },
    { id: 5, x: 10.5, z: -20.2, k: 'cafe', name: 'Kavárna ☕ Říp' },
  ],
  trees: [-1400, 1100, -1401.5, 1101.5, 0.1, -0.2],
  treeInfo: [4, 12.4, 255, 0, 7, 50],
  hedges: [-1400, 1100, -1396.2, 1101, 1.5, 17, 0, 0, 5, 0, 25.5, 255],
  furn: [-1390, 1105.3, 0, Math.PI / 2, -1391.2, 1104, FURN_KINDS.length - 1, -Math.PI / 2],
  cars: [-1395, 1106.2, Math.PI / 4, 0, 0, 0],
  houseNumbers: [
    { building: 0, edge: 0, u: 0.25, y: 2.15, red: '148', blue: '12a' },
    { building: 1, edge: 2, u: 0.75, y: 2.4, red: '', blue: '3a' },
  ],
});

const makeBase = () => ({
  bbox: { minX: -6100.5, minZ: -5000.5, maxX: 6100.5, maxZ: 6000.5 },
  water: [
    {
      id: 1, k: 'water' as const, p: [-5000, 0, 5000, 0, 5000, 100, -5000, 100],
      holes: [[100, 20, 200, 20, 200, 80]], name: 'Vltava',
    },
    { id: 2, k: 'park' as const, p: [10, 20, 30, 20, 30, 40], name: 'Stromovka' },
  ],
  bridges: [
    { id: 3, p: [-5000, 0, 5000, 10], w: 12, t: 'primary', name: 'Karlův most', bridge: ONE, tram: ONE, layer: 1 },
  ],
  bridgeRails: [
    { id: 4, p: [-5000, 5, 5000, 5], t: 'tram', bridge: ONE, tunnel: ONE },
  ],
  passages: [
    { id: 5, p: [0, 0, 10, 0], w: 4, t: 'footway', bp: ONE, arc: ONE, layer: -1, name: 'Průchod' },
  ],
  subwayEntrances: [
    { x: 1.5, z: -2.5, name: 'Náměstí Republiky' },
    { x: -3.4, z: 4.5 },
  ],
});

const makeLod = () => ({
  tiles: [
    {
      tx: -4, tz: 3,
      buildings: [
        { id: 0, h: 9.5, p: [0, 0, 10, 0, 10, 10], c: '#ffffff', roof: 'flat', t: 'house' },
        { id: 4294967295, h: 21.2, p: [-50.5, 20.25, -40.5, 20.25, -40.5, 30], rc: '#123456' },
      ],
    },
    {
      tx: 32767, tz: -32768,
      buildings: [
        {
          id: 123456789, h: 17.3, p: [-1400.1, 1000.2, -1380, 1000.2, -1380, 1020.5],
          rm: 'tile', built: '1890', roof: 'hipped', c: '#aabbcc', t: 'apartments',
        },
      ],
    },
  ],
});

const makeOverview = () => ({
  bbox: { minX: -12000.5, minZ: -11000.5, maxX: 12000.5, maxZ: 11000.5 },
  areas: [
    {
      id: 1, k: 'forest' as const, p: [-100, -100, 100, -100, 100, 100, -100, 100],
      holes: [[-10, -10, 10, -10, 10, 10, -10, 10]], name: 'Obora',
    },
    { id: 2, k: 'plaza' as const, p: [0, 0, 5, 0, 5, 5], name: 'Náměstí' },
  ],
  roads: [
    {
      id: 10, p: [-5000, 0, 5000, 10, 5000.1, 10], w: 12, t: 'primary', name: 'Magistrála',
      bridge: ONE, tunnel: ONE, tram: ONE, bp: ONE, arc: ONE, pkL: ONE, pkR: ONE, pkT: ONE, layer: 2,
    },
    { id: 11, p: [1, 2, 3, 4], w: 3, t: 'path' },
  ],
  rails: [{ id: 20, p: [-1500, 1010, -1000, 1010], t: 'rail', bridge: ONE, tunnel: ONE }],
});

const makeTerrain = () => ({
  x0: -10.5, z0: 20.5, cell: 2.5, nx: 3, nz: 2, waterLevelAsl: 185.2,
  heights: [0, 0.1, -0.1, 1.2, -2.5, 4.0],
});

describe('worldCodec: kulatý převod a okrajové hodnoty', () => {
  it('dlaždice: kompletní kulatý převod budov, cest, kolejí, ploch, POI, zeleně, mobiliáře, aut a adres', () => {
    const src = makeFullTile();
    const bytes = encodeTile(src);
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(dv.getUint32(0, true)).toBe(MAGIC.tile);
    expect(dv.getUint16(4, true)).toBe(WORLD_PACKED_VERSION);
    const rawV1 = encodeTile(src, { compress: false });
    const dv1 = new DataView(rawV1.buffer, rawV1.byteOffset, rawV1.byteLength);
    expect(dv1.getUint32(0, true)).toBe(MAGIC.tile);
    expect(dv1.getUint16(4, true)).toBe(FORMAT_VERSION);
    const t = decodeTile(bytes);
    expect(t).toMatchObject({ tx: -3, tz: 2 });

    expect(t.buildings).toHaveLength(2);
    expect(t.buildings[0].id).toBe(1234567890123);
    expect(t.buildings[0].h).toBeCloseTo(17.3, 4);
    expect(t.buildings[0].minH).toBeCloseTo(2.4, 4);
    expect(t.buildings[0]).toMatchObject({
      c: '#aabbcc', rc: '#112233', rm: 'tile', built: '1920', roof: 'hipped', t: 'apartments', name: 'Dům U Čerta',
    });
    expectCoords(t.buildings[0].p, [-1400.1, 1000.2, -1380, 1000.2, -1380, 1020.5]);
    expect(t.buildings[0].holes).toHaveLength(2);
    expectCoords(t.buildings[0].holes![0], [-1395, 1005, -1390, 1005, -1390, 1010]);
    expectCoords(t.buildings[0].holes![1], [-1394.5, 1006, -1391.5, 1006, -1391.5, 1008]);
    expect(t.buildings[1]).toMatchObject({ id: 7, name: 'Šárka – Žižkov' });
    expect(t.buildings[1].h).toBeCloseTo(9, 4);
    expect(t.buildings[1].minH).toBeUndefined();
    expect(t.buildings[1].rm).toBeUndefined();
    expect(t.buildings[1].built).toBeUndefined();
    expectCoords(t.buildings[1].p, [-1300, 1100, -1290, 1100, -1290, 1110]);

    expect(t.roads).toHaveLength(2);
    expect(t.roads[0]).toMatchObject({
      id: 1, w: 6.5, t: 'residential', name: 'Náměstí Míru',
      bridge: 1, tunnel: 1, tram: 1, bp: 1, arc: 1, pkL: 1, pkR: 1, pkT: 1, layer: -1,
    });
    expectCoords(t.roads[0].p, [-1500, 1000, -1250, 1240.7]);
    expect(t.roads[1]).toMatchObject({ id: 2, w: 3, t: 'path' });
    expect(t.roads[1].bridge).toBeUndefined();
    expect(t.roads[1].name).toBeUndefined();
    expect(t.roads[1].layer).toBeUndefined();
    expectCoords(t.roads[1].p, [-1490, 1001, -1260, 1001]);

    expect(t.rails).toHaveLength(2);
    expect(t.rails[0]).toMatchObject({ id: 2, t: 'tram', bridge: 1, tunnel: 1 });
    expectCoords(t.rails[0].p, [-1500, 1010, -1000, 1010]);
    expect(t.rails[1]).toMatchObject({ id: -3, t: 'rail' });
    expect(t.rails[1].bridge).toBeUndefined();
    expect(t.rails[1].tunnel).toBeUndefined();
    expectCoords(t.rails[1].p, [-1500, 1020, -1000, 1020]);

    expect(t.areas).toHaveLength(3);
    expect(t.areas[0]).toMatchObject({ id: 3, k: 'park', name: 'Petřín' });
    expectCoords(t.areas[0].p, [-1490, 1001, -1260, 1001, -1260, 1200]);
    expect(t.areas[0].holes).toHaveLength(1);
    expectCoords(t.areas[0].holes![0], [-1400, 1050, -1350, 1050, -1350, 1100]);
    expect(t.areas[0].pitch).toBeUndefined();
    expect(t.areas[1]).toMatchObject({ id: 4, k: 'pitch', name: 'Hřiště' });
    expect(t.areas[1].pitch).toEqual({ sport: 'soccer', x: 12.5, z: -3.25, h: 0.5, length: 40, width: 20 });
    expect(t.areas[2]).toMatchObject({ id: 5, k: 'water' });
    expect(t.areas[2].name).toBeUndefined();
    expect(t.areas[2].holes).toBeUndefined();
    expect(t.areas[2].pitch).toBeUndefined();

    expect(t.pois).toHaveLength(3);
    expect(t.pois[0]).toMatchObject({ id: 99999999999, k: 'museum', name: 'Národní muzeum' });
    expect(t.pois[0].x).toBeCloseTo(-1333.3, 5);
    expect(t.pois[0].z).toBeCloseTo(1111.1, 5);
    expect(t.pois[1]).toMatchObject({ id: 4, k: 'shop' });
    expect(t.pois[1].name).toBeUndefined();
    expect(t.pois[2]).toMatchObject({ k: 'cafe', name: 'Kavárna ☕ Říp' });
    expect(t.pois[2].x).toBeCloseTo(10.5, 5);
    expect(t.pois[2].z).toBeCloseTo(-20.2, 5);

    expectCoords(t.trees, src.trees);
    expect(Array.from(t.treeInfo).map(qdm)).toEqual(src.treeInfo.map(qdm));
    expect(t.treeInfo[0]).toBe(4);
    expect(t.treeInfo[2]).toBe(255);
    expect(t.treeInfo[4]).toBe(7);
    expect(t.treeInfo[1]).toBeCloseTo(12.4, 4);
    expect(t.treeInfo[3]).toBe(0);
    expect(t.treeInfo[5]).toBeCloseTo(50, 4);

    expectCoords(t.hedges.slice(0, 4), [-1400, 1100, -1396.2, 1101]);
    expect(t.hedges[4]).toBeCloseTo(1.5, 4);
    expect(t.hedges[5]).toBe(17);
    expectCoords(t.hedges.slice(6, 10), [0, 0, 5, 0]);
    expect(t.hedges[10]).toBeCloseTo(25.5, 4);
    expect(t.hedges[11]).toBe(255);

    const f = t.furn!;
    expect(f).toHaveLength(8);
    expect(Array.from(f.slice(0, 2)).map(qdm)).toEqual([-13900, 11053]);
    expect(f[2]).toBe(0);
    expectAngle(f[3], Math.PI / 2);
    expect(Array.from(f.slice(4, 6)).map(qdm)).toEqual([-13912, 11040]);
    expect(f[6]).toBe(FURN_KINDS.length - 1);
    expectAngle(f[7], -Math.PI / 2);

    const c = t.cars!;
    expect(c).toHaveLength(6);
    expect(Array.from(c.slice(0, 2)).map(qdm)).toEqual([-13950, 11062]);
    expectAngle(c[2], Math.PI / 4);
    expect(Array.from(c.slice(3, 6))).toEqual([0, 0, 0]);

    expect(t.houseNumbers).toHaveLength(2);
    expect(t.houseNumbers![0]).toMatchObject({ building: 0, edge: 0, red: '148', blue: '12a' });
    expect(t.houseNumbers![0].u).toBeCloseTo(0.25, 4);
    expect(t.houseNumbers![0].y).toBeCloseTo(2.15, 6);
    expect(t.houseNumbers![1]).toMatchObject({ building: 1, edge: 2, red: '', blue: '3a' });
    expect(t.houseNumbers![1].u).toBeCloseTo(0.75, 4);
    expect(t.houseNumbers![1].y).toBeCloseTo(2.4, 6);
  });

  it('dlaždice: prázdná dlaždice vrátí prázdné kolekce a hlavičku kodeku', () => {
    const bytes = encodeTile(emptyTile());
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(dv.getUint32(0, true)).toBe(MAGIC.tile);
    expect(dv.getUint16(4, true)).toBe(WORLD_PACKED_VERSION);
    const rawV1 = encodeTile(emptyTile(), { compress: false });
    const dv1 = new DataView(rawV1.buffer, rawV1.byteOffset, rawV1.byteLength);
    expect(dv1.getUint32(0, true)).toBe(MAGIC.tile);
    expect(dv1.getUint16(4, true)).toBe(FORMAT_VERSION);
    const t = decodeTile(bytes);
    expect(t).toMatchObject({ tx: 0, tz: 0 });
    expect(t.buildings).toEqual([]);
    expect(t.roads).toEqual([]);
    expect(t.rails).toEqual([]);
    expect(t.areas).toEqual([]);
    expect(t.pois).toEqual([]);
    expect(t.trees).toHaveLength(0);
    expect(t.treeInfo).toHaveLength(0);
    expect(t.hedges).toHaveLength(0);
    expect(t.furn).toHaveLength(0);
    expect(t.cars).toHaveLength(0);
    expect(t.houseNumbers).toBeUndefined();
  });

  it('dlaždice: všechny druhy ploch a sporty hřišť se dovezou zpět', () => {
    const kinds = AREA_KINDS as AreaKind[];
    const areas = kinds.map((k, i) => ({
      id: i + 1, k, p: [i * 2, -i, i * 2 + 1, -i, i * 2 + 1, -i + 1], name: `Plocha ${k}`,
    }));
    const t = decodeTile(encodeTile({ ...emptyTile(), areas }));
    expect(t.areas.map(a => a.k)).toEqual(kinds);
    expect(t.areas.map(a => a.name)).toEqual(kinds.map(k => `Plocha ${k}`));
    expect(t.areas.every(a => a.pitch === undefined)).toBe(true);

    const pitched = [
      { id: 99, k: 'park' as const, p: [0, 0, 1, 0, 1, 1], name: 'Bez hřiště' },
      ...SPORTS.map((sport, i) => ({
        id: 100 + i, k: 'pitch' as const, p: [10 + i, 10, 11 + i, 10, 11 + i, 11],
        name: `Hřiště ${sport}`,
        pitch: { sport, x: i + 0.5, z: -i - 0.25, h: i, length: 20 + i, width: 10 + i },
      })),
    ];
    const p = decodeTile(encodeTile({ ...emptyTile(), areas: pitched }));
    expect(p.areas).toHaveLength(1 + SPORTS.length);
    expect(p.areas[0].pitch).toBeUndefined();
    SPORTS.forEach((sport, i) => {
      expect(p.areas[i + 1].pitch).toEqual({
        sport, x: i + 0.5, z: -i - 0.25, h: i, length: 20 + i, width: 10 + i,
      });
    });
  });

  it('dlaždice: všechny druhy mobiliáře, úhly, živé ploty a stromy včetně staršího stromového dodatku', () => {
    const angles = [0, Math.PI / 2, Math.PI, -Math.PI / 2, TAU, 2 * TAU + Math.PI / 4, -TAU / 3];
    const furn: number[] = [];
    FURN_KINDS.forEach((_, i) => {
      furn.push(-10 + i, 20 - i, i, angles[i % angles.length]);
    });
    const cars = [-1.5, 2.5, 0, 100, -200, -3 * Math.PI / 4, 0, 0, TAU];
    const hedges = [-1400, 1100, -1396.2, 1101, 1.5, 0, 0, 0, 5, 0, 25.5, 255];
    const trees = [-1400, 1100, -1401.5, 1101.5];
    const treeInfo = [0, 0, 255, 12.4];
    const t = decodeTile(encodeTile({ ...emptyTile(), furn, cars, hedges, trees, treeInfo }));

    const f = t.furn!;
    expect(f).toHaveLength(FURN_KINDS.length * 4);
    FURN_KINDS.forEach((_, i) => {
      expect(qdm(f[i * 4])).toBe(qdm(-10 + i));
      expect(qdm(f[i * 4 + 1])).toBe(qdm(20 - i));
      expect(f[i * 4 + 2]).toBe(i);
      expectAngle(f[i * 4 + 3], angles[i % angles.length]);
    });

    const c = t.cars!;
    expect(c).toHaveLength(9);
    expect(qdm(c[0])).toBe(qdm(-1.5));
    expect(qdm(c[1])).toBe(qdm(2.5));
    expectAngle(c[2], 0);
    expect(qdm(c[3])).toBe(qdm(100));
    expect(qdm(c[4])).toBe(qdm(-200));
    expectAngle(c[5], -3 * Math.PI / 4);
    expectAngle(c[8], TAU);

    expectCoords(t.hedges.slice(0, 4), [-1400, 1100, -1396.2, 1101]);
    expect(t.hedges[4]).toBeCloseTo(1.5, 4);
    expect(t.hedges[5]).toBe(0);
    expectCoords(t.hedges.slice(6, 10), [0, 0, 5, 0]);
    expect(t.hedges[10]).toBeCloseTo(25.5, 4);
    expect(t.hedges[11]).toBe(255);

    expectCoords(t.trees, trees);
    expect(t.treeInfo[0]).toBe(0);
    expect(t.treeInfo[1]).toBe(0);
    expect(t.treeInfo[2]).toBe(255);
    expect(t.treeInfo[3]).toBeCloseTo(12.4, 4);

    const noInfo = decodeTile(encodeTile({ ...emptyTile(), trees, treeInfo: [] }));
    expect(Array.from(noInfo.treeInfo)).toEqual([255, 0, 255, 0]);

    const clamped = decodeTile(encodeTile({ ...emptyTile(), trees: [0, 0], treeInfo: [7, 100] }));
    expect(clamped.treeInfo[0]).toBe(7);
    expect(clamped.treeInfo[1]).toBeCloseTo(51, 4);
  });

  it('dlaždice: krajní souřadnice, vrstvy, dlouhé úseky, prázdné řetězce a krajní adresa', () => {
    const tile = {
      ...emptyTile(),
      tx: -32768, tz: 32767,
      buildings: [
        {
          id: 0, p: [-214748364.8, 214748364.7, 214748364.7, -214748364.8],
          h: 6553.4, minH: 6553.4, c: '', name: '',
        },
        { id: 1, p: [-12000, -11000, 12000, 11000], h: 0.1 },
      ],
      roads: [
        { id: 10, p: [-5000, 0, 5000, 10, 5000.1, 10], w: 6553.4, t: 'primary', layer: -128, name: '' },
        { id: 11, p: [0, 0, 0.1, 0.1], w: 0.1, t: 'path', layer: 127 },
        { id: 12, p: [0, 0, 0, 0], w: 0, t: 'path', layer: 0 },
      ],
      houseNumbers: [
        { building: 0, edge: 65535, u: 0, y: 0, red: '', blue: '1a' },
        { building: 1, edge: 0, u: 1, y: 2.55, red: '9999', blue: '' },
      ],
    };
    const t = decodeTile(encodeTile(tile));
    expect(t).toMatchObject({ tx: -32768, tz: 32767 });

    const b0 = t.buildings[0];
    expect(b0.id).toBe(0);
    expect(b0.h).toBeCloseTo(6553.4, 4);
    expect(b0.minH).toBeCloseTo(6553.4, 4);
    expect(b0.c).toBeUndefined();
    expect(b0.name).toBeUndefined();
    expect(b0.p[0]).toBe(Math.fround(-2147483648 / 10));
    expect(b0.p[1]).toBe(Math.fround(2147483647 / 10));
    expect(b0.p[2]).toBe(Math.fround(2147483647 / 10));
    expect(b0.p[3]).toBe(Math.fround(-2147483648 / 10));
    expectCoords(t.buildings[1].p, [-12000, -11000, 12000, 11000]);

    expect(t.roads).toHaveLength(3);
    expect(t.roads[0]).toMatchObject({ id: 10, w: 6553.4, t: 'primary', layer: -128 });
    expect(t.roads[0].name).toBeUndefined();
    expectCoords(t.roads[0].p, [-5000, 0, 5000, 10, 5000.1, 10]);
    expect(t.roads[1]).toMatchObject({ id: 11, w: 0.1, layer: 127 });
    expect(t.roads[2]).toMatchObject({ id: 12, w: 0 });
    expect(t.roads[2].layer).toBeUndefined();

    expect(t.houseNumbers).toHaveLength(2);
    expect(t.houseNumbers![0]).toMatchObject({ building: 0, edge: 65535, red: '', blue: '1a' });
    expect(t.houseNumbers![0].u).toBe(0);
    expect(t.houseNumbers![0].y).toBe(0);
    expect(t.houseNumbers![1]).toMatchObject({ building: 1, edge: 0, red: '9999', blue: '' });
    expect(t.houseNumbers![1].u).toBe(1);
    expect(t.houseNumbers![1].y).toBeCloseTo(2.55, 6);
  });

  it('dlaždice: velké počty budov, stromů i úsečka nad 65 534 body použije rozšířený počet', () => {
    const buildings = Array.from({ length: 260 }, (_, i) => ({
      id: i + 1, p: [i, -i, i + 1, -i, i + 1, -i + 1], h: 10,
    }));
    const trees: number[] = [];
    const treeInfo: number[] = [];
    for (let i = 0; i < 300; i++) {
      trees.push(i * 0.5, -i * 0.25);
      treeInfo.push(i % 256, 10);
    }
    const N = 65535;
    const longRoad: number[] = [];
    for (let i = 0; i < N; i++) longRoad.push(i, 0);

    const t = decodeTile(encodeTile({
      ...emptyTile(),
      buildings,
      trees,
      treeInfo,
      roads: [{ id: 99, p: longRoad, w: 4, t: 'path' }],
    }));
    expect(t.buildings).toHaveLength(260);
    expect(t.buildings[0].id).toBe(1);
    expect(t.buildings[259].id).toBe(260);
    expectCoords(t.buildings[259].p, [259, -259, 260, -259, 260, -258]);

    expect(t.trees).toHaveLength(600);
    expect(t.treeInfo).toHaveLength(600);
    expect(qdm(t.trees[598])).toBe(qdm(149.5));
    expect(qdm(t.trees[599])).toBe(qdm(-74.75));

    expect(t.roads[0].p).toHaveLength(N * 2);
    expect(t.roads[0].p[0]).toBe(0);
    expect(t.roads[0].p[2]).toBe(1);
    expect(t.roads[0].p[(N - 1) * 2]).toBe(65534);
    expect(t.roads[0].p[(N - 1) * 2 + 1]).toBe(0);
  });

  it('base: kulatý převod vodních ploch, mostů, kolejí, průchodů a vstupů metra i prázdné vrstvy', () => {
    const src = makeBase();
    const b = decodeBase(encodeBase(src));
    expect(b.bbox).toEqual(src.bbox);
    expect(b.water).toHaveLength(2);
    expect(b.water[0]).toMatchObject({ id: 1, k: 'water', name: 'Vltava' });
    expectCoords(b.water[0].p, [-5000, 0, 5000, 0, 5000, 100, -5000, 100]);
    expect(b.water[0].holes).toHaveLength(1);
    expectCoords(b.water[0].holes![0], [100, 20, 200, 20, 200, 80]);
    expect(b.water[1]).toMatchObject({ id: 2, k: 'park', name: 'Stromovka' });
    expect(b.water[1].holes).toBeUndefined();

    expect(b.bridges).toHaveLength(1);
    expect(b.bridges[0]).toMatchObject({
      id: 3, w: 12, t: 'primary', name: 'Karlův most', bridge: 1, tram: 1, layer: 1,
    });
    expect(b.bridges[0].tunnel).toBeUndefined();
    expectCoords(b.bridges[0].p, [-5000, 0, 5000, 10]);

    expect(b.bridgeRails).toHaveLength(1);
    expect(b.bridgeRails[0]).toMatchObject({ id: 4, t: 'tram', bridge: 1, tunnel: 1 });
    expectCoords(b.bridgeRails[0].p, [-5000, 5, 5000, 5]);

    expect(b.passages).toHaveLength(1);
    expect(b.passages[0]).toMatchObject({ id: 5, w: 4, t: 'footway', bp: 1, arc: 1, layer: -1, name: 'Průchod' });
    expectCoords(b.passages[0].p, [0, 0, 10, 0]);

    expect(b.subwayEntrances).toHaveLength(2);
    expect(b.subwayEntrances[0]).toMatchObject({ x: 1.5, z: -2.5, name: 'Náměstí Republiky' });
    expect(b.subwayEntrances[1].x).toBeCloseTo(-3.4, 5);
    expect(b.subwayEntrances[1].z).toBeCloseTo(4.5, 5);
    expect(b.subwayEntrances[1].name).toBeUndefined();

    const empty = decodeBase(encodeBase({
      bbox: { minX: 0, minZ: 0, maxX: 4, maxZ: 4 },
      water: [], bridges: [], bridgeRails: [], passages: [], subwayEntrances: [],
    }));
    expect(empty).toEqual({
      bbox: { minX: 0, minZ: 0, maxX: 4, maxZ: 4 },
      water: [], bridges: [], bridgeRails: [], passages: [], subwayEntrances: [],
    });
  });

  it('lod: dlaždice s krajními indexy a střešní tagy přiřazené přes společný seznam', () => {
    const l = decodeLod(encodeLod(makeLod()));
    expect(l.tiles).toHaveLength(2);
    expect(l.tiles[0]).toMatchObject({ tx: -4, tz: 3 });
    expect(l.tiles[1]).toMatchObject({ tx: 32767, tz: -32768 });

    const b00 = l.tiles[0].buildings[0];
    expect(b00).toMatchObject({ id: 0, c: '#ffffff', roof: 'flat', t: 'house' });
    expect(b00.h).toBeCloseTo(9.5, 4);
    expectCoords(b00.p, [0, 0, 10, 0, 10, 10]);

    const b01 = l.tiles[0].buildings[1];
    expect(b01.id).toBe(4294967295);
    expect(b01).toMatchObject({ rc: '#123456' });
    expect(b01.h).toBeCloseTo(21.2, 4);
    expect(b01.rm).toBeUndefined();
    expect(b01.built).toBeUndefined();
    expectCoords(b01.p, [-50.5, 20.25, -40.5, 20.25, -40.5, 30]);

    const b1 = l.tiles[1].buildings[0];
    expect(b1).toMatchObject({
      id: 123456789, rm: 'tile', built: '1890', roof: 'hipped', c: '#aabbcc', t: 'apartments',
    });
    expect(b1.h).toBeCloseTo(17.3, 4);
    expectCoords(b1.p, [-1400.1, 1000.2, -1380, 1000.2, -1380, 1020.5]);

    expect(decodeLod(encodeLod({ tiles: [] }))).toEqual({ tiles: [] });
  });

  it('overview: plochy se dírami, cesty se všemi příznaky a koleje', () => {
    const src = makeOverview();
    const o = decodeOverview(encodeOverview(src));
    expect(o.bbox).toEqual(src.bbox);
    expect(o.areas).toHaveLength(2);
    expect(o.areas[0]).toMatchObject({ id: 1, k: 'forest', name: 'Obora' });
    expectCoords(o.areas[0].p, [-100, -100, 100, -100, 100, 100, -100, 100]);
    expect(o.areas[0].holes).toHaveLength(1);
    expectCoords(o.areas[0].holes![0], [-10, -10, 10, -10, 10, 10, -10, 10]);
    expect(o.areas[1]).toMatchObject({ id: 2, k: 'plaza', name: 'Náměstí' });

    expect(o.roads).toHaveLength(2);
    expect(o.roads[0]).toMatchObject({
      id: 10, w: 12, t: 'primary', name: 'Magistrála',
      bridge: 1, tunnel: 1, tram: 1, bp: 1, arc: 1, pkL: 1, pkR: 1, pkT: 1, layer: 2,
    });
    expectCoords(o.roads[0].p, [-5000, 0, 5000, 10, 5000.1, 10]);
    expect(o.roads[1]).toMatchObject({ id: 11, w: 3, t: 'path' });
    expect(o.roads[1].name).toBeUndefined();
    expect(o.roads[1].layer).toBeUndefined();

    expect(o.rails).toHaveLength(1);
    expect(o.rails[0]).toMatchObject({ id: 20, t: 'rail', bridge: 1, tunnel: 1 });
    expectCoords(o.rails[0].p, [-1500, 1010, -1000, 1010]);
  });

  it('terén: decimetry, zaokrouhlení hlavičky a omezení krajních výšek', () => {
    const d = decodeTerrain(encodeTerrain(makeTerrain()));
    expect(d.x0).toBe(-10.5);
    expect(d.z0).toBe(20.5);
    expect(d.cell).toBe(2.5);
    expect(d.nx).toBe(3);
    expect(d.nz).toBe(2);
    expect(d.waterLevelAsl).toBe(185.2);
    expect(Array.from(d.heights).map(qdm)).toEqual([0, 1, -1, 12, -25, 40]);

    const c = decodeTerrain(encodeTerrain({
      x0: -10.46, z0: 20.44, cell: 1, nx: 2, nz: 2, waterLevelAsl: 185.24,
      heights: [5000, -5000, 3276.7, -3276.8],
    }));
    expect(c.x0).toBe(-10.5);
    expect(c.z0).toBe(20.4);
    expect(c.waterLevelAsl).toBe(185.2);
    expect(Array.from(c.heights).map(qdm)).toEqual([32767, -32767, 32767, -32767]);
  });

  it('diakritika a UTF-8 v názvech projde sdílenou tabulkou řetězců beze změny', () => {
    const tile = {
      ...emptyTile(),
      buildings: [{ id: 1, p: [0, 0, 1, 0, 1, 1], h: 10, name: 'Dům U Čerta – Praha', t: 'budova' }],
      roads: [{ id: 2, p: [0, 0, 1, 0], w: 5, t: 'ulice', name: 'Řípovská' }],
      areas: [{ id: 3, k: 'park' as const, p: [0, 0, 1, 0, 1, 1], name: 'Šárka Žižkov' }],
      pois: [{ id: 4, x: 0, z: 0, k: 'cafe', name: 'Kavárna ☕ Český Krumlov' }],
    };
    const d = decodeTile(encodeTile(tile));
    expect(d.buildings[0].name).toBe('Dům U Čerta – Praha');
    expect(d.roads[0].name).toBe('Řípovská');
    expect(d.areas[0].name).toBe('Šárka Žižkov');
    expect(d.pois[0].name).toBe('Kavárna ☕ Český Krumlov');

    const base = decodeBase(encodeBase({
      ...makeBase(),
      subwayEntrances: [{ x: 0, z: 0, name: 'Náměstí Míru – Žižkov' }],
    }));
    expect(base.subwayEntrances[0].name).toBe('Náměstí Míru – Žižkov');
  });

  it('determinismus: dva nezávisle sestavené stejné vstupy dají bajtově stejný výstup', () => {
    const same = (a: Uint8Array, b: Uint8Array) => Buffer.from(a).equals(Buffer.from(b));
    expect(same(encodeTile(makeFullTile()), encodeTile(makeFullTile()))).toBe(true);
    expect(same(encodeBase(makeBase()), encodeBase(makeBase()))).toBe(true);
    expect(same(encodeLod(makeLod()), encodeLod(makeLod()))).toBe(true);
    expect(same(encodeOverview(makeOverview()), encodeOverview(makeOverview()))).toBe(true);
    expect(same(encodeTerrain(makeTerrain()), encodeTerrain(makeTerrain()))).toBe(true);

    const tile = makeFullTile();
    const first = encodeTile(tile);
    expect(Buffer.from(first).equals(Buffer.from(encodeTile(tile)))).toBe(true);
    expect(same(first, encodeTile(makeFullTile()))).toBe(true);

    const base = makeBase();
    expect(Buffer.from(encodeBase(base)).equals(Buffer.from(encodeBase(base)))).toBe(true);
  });
});
