// Osa a niveleta Letenského tunelu (tools/lib/tunnels.mjs): ověření OSM cesty, portály, staničení a profil z DMR.
import { describe, expect, it } from 'vitest';
// @ts-expect-error — sdílený JS modul pipeline
import { tunnelWay, portalNodes, profileStations, inclineGrade, modelProfile } from '../../tools/lib/tunnels.mjs';

type Point = { x: number; z: number; k?: number; station?: number; floor?: number; grade?: number; profileNode?: boolean };
type Terrain = { x0: number; z0: number; cell: number; nx: number; nz: number; heights: number[] };
type AccessWay = { pts: Point[]; acc: { car: boolean } };

const TUNNEL_ID = 28273612;
const tunnelTags = { tunnel: 'yes', layer: '-1', highway: 'secondary' };

const terrainGrid = (): Terrain => {
  const nx = 5, nz = 5, cell = 10;
  const heights: number[] = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) heights.push(100 + i * 2 + j);
  return { x0: 0, z0: 0, cell, nx, nz, heights };
};

describe('tunnels: ověřená osa a niveleta tunelu', () => {
  it('tunnelWay přijme jen ověřenou osu Letenského tunelu s průjezdnými přístupy', () => {
    expect(tunnelWay({ id: TUNNEL_ID, tags: tunnelTags })).toBe(true);
    expect(tunnelWay({ id: TUNNEL_ID, tags: { ...tunnelTags, access: 'permissive', motor_vehicle: 'designated' } })).toBe(true);
    expect(tunnelWay({ id: TUNNEL_ID, tags: { ...tunnelTags, access: 'yes', vehicle: 'yes', motorcar: 'yes' } })).toBe(true);
    expect(tunnelWay({ id: 123, tags: tunnelTags })).toBe(false);
    expect(tunnelWay({ id: TUNNEL_ID, tags: { ...tunnelTags, tunnel: 'no' } })).toBe(false);
    expect(tunnelWay({ id: TUNNEL_ID, tags: { ...tunnelTags, layer: '0' } })).toBe(false);
    expect(tunnelWay({ id: TUNNEL_ID, tags: { ...tunnelTags, highway: 'primary' } })).toBe(false);
    expect(tunnelWay({ id: TUNNEL_ID, tags: { ...tunnelTags, indoor: 'yes' } })).toBe(false);
    expect(tunnelWay({ id: TUNNEL_ID, tags: { ...tunnelTags, access: 'private' } })).toBe(false);
    expect(tunnelWay({ id: TUNNEL_ID, tags: { ...tunnelTags, motorcar: 'no' } })).toBe(false);
    expect(tunnelWay({ id: TUNNEL_ID })).toBe(false);
  });

  it('portalNodes vrátí oba ověřené konce osy s povrchovým napojením', () => {
    const nodes = [21679645, 21679646, 4073149377];
    const geometry = nodes.map((_, i) => ({ lat: 50 + i * 0.001, lon: 14.4 }));
    const els = [
      { type: 'way', id: TUNNEL_ID, tags: tunnelTags, nodes, geometry },
      { type: 'way', id: 1, tags: { highway: 'secondary' }, nodes: [100, 21679645] },
      { type: 'way', id: 2, tags: { highway: 'secondary' }, nodes: [4073149377, 200] },
    ];
    expect([...portalNodes(els)].sort()).toEqual([21679645, 4073149377]);
  });

  it('portalNodes odmítne neověřenou osu i chybějící napojení portálu', () => {
    const nodes = [21679645, 4073149377];
    const geometry = [{ lat: 50, lon: 14 }, { lat: 50.001, lon: 14 }];
    const valid = { type: 'way', id: TUNNEL_ID, tags: tunnelTags, nodes, geometry };
    const surfA = { type: 'way', id: 1, tags: { highway: 'secondary' }, nodes: [21679645, 100] };
    const surfB = { type: 'way', id: 2, tags: { highway: 'secondary' }, nodes: [4073149377, 200] };
    expect(() => portalNodes([])).toThrow('Neověřená osa Letenského tunelu');
    expect(() => portalNodes([{ ...valid, nodes: [1, 4073149377] }, surfA, surfB])).toThrow('Neověřená osa Letenského tunelu');
    expect(() => portalNodes([{ ...valid, geometry: [geometry[0]] }, surfA, surfB])).toThrow('Neověřená osa Letenského tunelu');
    expect(() => portalNodes([valid, surfB])).toThrow('Chybí povrchové napojení portálu 21679645');
    expect(() => portalNodes([valid, surfA])).toThrow('Chybí povrchové napojení portálu 4073149377');
    expect(() => portalNodes([valid, { ...surfA, tags: { highway: 'secondary', tunnel: 'yes' } }, surfB]))
      .toThrow('Chybí povrchové napojení portálu 21679645');
  });

  it('profileStations spočítá kumulativní staničení v metrech včetně kratších úseků', () => {
    const pts: Point[] = [{ x: 0, z: 0 }, { x: 3, z: 4 }, { x: 3, z: 9 }, { x: 3, z: 9 }];
    expect(profileStations(pts)).toBe(10);
    expect(pts.map(p => p.station)).toEqual([0, 5, 10, 10]);
    expect(profileStations([])).toBe(0);
  });

  it('inclineGrade čte procentuální sklon včetně znaménka a desetinné čárky', () => {
    expect(inclineGrade('5%')).toBeCloseTo(0.05, 8);
    expect(inclineGrade('+5%')).toBeCloseTo(0.05, 8);
    expect(inclineGrade('-2,5 %')).toBeCloseTo(-0.025, 8);
    expect(inclineGrade(' 10.5% ')).toBeCloseTo(0.105, 8);
    expect(inclineGrade('20%')).toBeCloseTo(0.2, 8);
    expect(inclineGrade('up')).toBeUndefined();
    expect(inclineGrade('5 % extra')).toBeUndefined();
    expect(inclineGrade('25%')).toBeUndefined();
    expect(inclineGrade('5')).toBeUndefined();
    expect(inclineGrade(undefined)).toBeUndefined();
    expect(inclineGrade(5)).toBeUndefined();
  });

  it('modelProfile sestrojí staničení, řádky po 5 m a DMR vzorky vlevo, v ose a vpravo', () => {
    const pts: Point[] = [{ x: 5, z: 5, k: 1 }, { x: 5, z: 20, k: 2 }];
    const rows = modelProfile(pts, terrainGrid(), 4, [], undefined, [], { incline: 0 });
    expect(pts[0].station).toBe(0);
    expect(pts[1].station).toBeCloseTo(15, 6);
    expect(pts[0].floor).toBeCloseTo(101.5, 6);
    expect(pts[1].floor).toBeCloseTo(103, 6);
    expect(pts[0].grade).toBe(0);
    expect(pts[1].grade).toBe(0);
    expect(rows).toHaveLength(5);
    expect(rows[0]).toBe('s_m,x_m,z_m,y_model_m,DMR_vlevo_m,DMR_osa_m,DMR_vpravo_m');
    expect(rows[1].split(',')).toEqual(['0.00', '5.00', '5.00', '101.50', '101.90', '101.50', '101.10']);
    expect(rows[4].split(',')).toEqual(['15.00', '5.00', '20.00', '103.00', '103.40', '103.00', '102.60']);
  });

  it('změna šířky v Blance posune vzorky DMR na obou okrajích bez změny nivelety', () => {
    const profile = (width: number | number[]) => modelProfile(
      [5, 15, 25].map(z => ({ x: 10, z })), terrainGrid(), width, [], undefined, [], { incline: 0 });
    const rows = profile([4, 8]);
    expect(rows[3].split(',').slice(4)).toEqual(['103.90', '103.50', '103.10']);
    expect(rows[4].split(',').slice(4)).toEqual(['104.80', '104.00', '103.20']);
    const axis = (row: string) => row.split(',').slice(0, 4);
    expect(rows.map(axis)).toEqual(profile(4).map(axis));
    expect(() => profile([4])).toThrow(/počet šířek/);
    expect(() => profile([4, NaN])).toThrow(/Neplatná šířka/);
  });

  it('modelProfile odvodí sklon portálů z průjezdných příjezdových cest', () => {
    const pts: Point[] = [{ x: 5, z: 5, k: 1 }, { x: 5, z: 20, k: 2 }];
    const ways: AccessWay[] = [
      { pts: [{ x: 5, z: 5, k: 1 }, { x: 15, z: 5, k: 9 }], acc: { car: true } },
      { pts: [{ x: 5, z: 10, k: 8 }, { x: 5, z: 20, k: 2 }], acc: { car: true } },
    ];
    modelProfile(pts, terrainGrid(), 4, ways, undefined);
    expect(pts[0].grade).toBeCloseTo(-0.2, 6);
    expect(pts[1].grade).toBeCloseTo(-0.1, 6);
    expect(() => modelProfile([{ x: 5, z: 5, k: 1 }, { x: 5, z: 20, k: 2 }], terrainGrid(), 4, [], undefined))
      .toThrow('Chybí průjezdný nájezd');
    const noCar: AccessWay[] = [{ pts: [{ x: 5, z: 5, k: 1 }, { x: 15, z: 5, k: 9 }], acc: { car: false } }];
    expect(() => modelProfile([{ x: 5, z: 5, k: 1 }, { x: 5, z: 20, k: 2 }], terrainGrid(), 4, noCar, undefined))
      .toThrow('Chybí průjezdný nájezd');
  });

  it('modelProfile vloží vnitřní lom s hloubkou a odmítne lom na konci', () => {
    const pts: Point[] = [{ x: 5, z: 5, k: 1 }, { x: 5, z: 10, k: 3 }, { x: 5, z: 20, k: 2 }];
    modelProfile(pts, terrainGrid(), 4, [], { distance: 5, depth: 2 }, [], { incline: 0 });
    expect(pts[1].station).toBeCloseTo(5, 6);
    expect(pts[1].profileNode).toBe(true);
    expect(pts[1].grade).toBe(0);
    const expected = 101.5 + 5 * 0.1 + (0 - 0.1) * 5 * (1 - 5 / 7.5) ** 2 - 2;
    expect(pts[1].floor).toBeCloseTo(expected, 6);
    expect(pts[2].floor).toBeCloseTo(103, 6);
    const bad: Point[] = [{ x: 5, z: 5 }, { x: 5, z: 20 }];
    expect(() => modelProfile(bad, terrainGrid(), 4, [], { distance: 5, depth: 2 }, [], { incline: 0 }))
      .toThrow('Neplatný vnitřní lom profilu');
  });

  it('modelProfile ukotví vnitřní uzly podle klíčů a spočítá mezi nimi sklony', () => {
    const pts: Point[] = [
      { x: 5, z: 5, k: 1 }, { x: 5, z: 10, k: 3 }, { x: 5, z: 15, k: 4 }, { x: 5, z: 20, k: 2 },
    ];
    modelProfile(pts, terrainGrid(), 4, [], undefined, [{ key: 3, y: 98 }, { key: 4, y: 99 }], { incline: 0 });
    expect(pts[1].profileNode).toBe(true);
    expect(pts[2].profileNode).toBe(true);
    expect(pts[1].grade).toBeCloseTo(-0.25, 6);
    expect(pts[2].grade).toBeCloseTo(0.5, 6);
    expect(pts[0].floor).toBeCloseTo(101.5, 6);
    expect(pts[1].floor).toBeCloseTo(98, 6);
    expect(pts[2].floor).toBeCloseTo(99, 6);
    expect(pts[3].floor).toBeCloseTo(103, 6);
    expect(() => modelProfile(
      [{ x: 5, z: 5, k: 1 }, { x: 5, z: 10, k: 3 }, { x: 5, z: 20, k: 2 }],
      terrainGrid(), 4, [], undefined, [{ key: 2, y: 100 }], { incline: 0 },
    )).toThrow(/Neplatné staničení profilu Blanky 2/);
  });

  it('modelProfile ověří délku, rozsah terénu a měřítko modelové délky', () => {
    expect(() => modelProfile([{ x: 5, z: 5 }, { x: 5, z: 5 }], terrainGrid(), 4, [], undefined, [], { incline: 0 }))
      .toThrow('Nulová délka osy tunelu');
    expect(() => modelProfile([{ x: 5, z: 5 }, { x: 5, z: 20 }], terrainGrid(), 4, [], undefined, [], { incline: 0, length: 0 }))
      .toThrow('Neplatná modelová délka tunelu');
    expect(() => modelProfile([{ x: 5, z: 5 }, { x: -5, z: 5 }], terrainGrid(), 4, [], undefined, [], { incline: 0 }))
      .toThrow('Profil mimo rozsah výškového pole');
    const pts: Point[] = [{ x: 5, z: 5, k: 1 }, { x: 5, z: 20, k: 2 }];
    const rows = modelProfile(pts, terrainGrid(), 4, [], undefined, [], { incline: 0, length: 30 });
    expect(pts[1].station).toBeCloseTo(30, 6);
    expect(rows).toHaveLength(8);
  });
});
