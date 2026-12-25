import { describe, expect, it } from 'vitest';
import { classifyBuilding } from '../../src/world/buildingClass';
import { buildingStyle, buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { FACADE_HOUSES, HALL_STYLE, MARKET_HALL_PROFILE_CODE, OFFICE_STYLE, PANEL_STYLE, STREET_FLAG, STYLE_FLAG, wallRunStyle, wallRuns } from '../../src/world/facade';
import { modernFacadeProfile, modernFacadeProfileCodes, PROFILE_FLAG } from '../../src/world/modernFacadeProfile';

// První dvě hrany se mírně lámou, třetí je pravý roh a krátké čelo.
const p = new Float32Array([0, 0, 2, 0, 4, 0.1, 4, 0.9, 0, 0.9]);

describe('místní profily pásových fasád', () => {
  it('přiděluje všem profilům fasád různé kódy', () => {
    const codes = [...modernFacadeProfileCodes(), MARKET_HALL_PROFILE_CODE];
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('použije profil jen na doloženém obrysu a nemění třídy okolních domů', () => {
    const b = { id: 1036009616, h: 17.5, p, t: 'apartments' };
    expect(classifyBuilding(b, 600)).toBe('modern-residential');
    expect(buildingStyle(b)).toMatchObject({ roofShape: 'flat', facade: '#76716b' });
    expect(classifyBuilding({ ...b, id: 49340948, t: 'commercial' }, 600)).toBe('office');
    expect(modernFacadeProfile(49340948)?.bands).toMatchObject({ lowerRows: 2, upperRows: 3 });
    expect(modernFacadeProfile(7)).toBeUndefined();
    expect(classifyBuilding({ ...b, id: 7 }, 600)).toBe('historic');
    expect(classifyBuilding({ ...b, id: 7, 'building:architecture': 'prefabricated' }, 600)).toBe('panel');
    expect(classifyBuilding({ ...b, id: 7, t: 'warehouse' }, 600)).toBe('hall');
  });

  it('spojí mírně zalomené hrany a ani za rohem neztratí profil na čele pod 1 m', () => {
    const r = wallRuns(p);
    expect(r.start[1]).toBe(2);
    expect(r.len[0]).toBe(r.len[1]);
    expect(r.start[2]).toBe(0);
    expect(r.len[2]).toBeCloseTo(0.8);
    const rec = { id: 49340948, p, h: 20, roof: 'flat' };
    const geo = buildTileGeometry([{ rec, base: 1, top: 21, streetHeight: () => 2 }], () => false)!;
    const lens = [...geo.extra].filter((_, i) => i % 4 === 2).slice(0, p.length * 2);
    expect(lens.every((len) => Math.floor(len / PROFILE_FLAG) === 2)).toBe(true);
    expect(lens[0]).toBe(lens[4]);
    expect(lens[8] % PROFILE_FLAG).toBeCloseTo(0.8, 2);
    expect(geo.extra[16]).toBe(2); // druhá hrana sdílí počátek modulu s první
    expect(-geo.extra[3]).toBe(4 * STREET_FLAG + 20 * 20); // chodník +1 m, okap +20 m
    const plain = buildTileGeometry([{ rec: { ...rec, id: 7 }, base: 1, top: 21 }], () => false)!;
    expect(geo.index.length).toBe(plain.index.length); // stejný plášť, stejná plochá střecha
  });

  it('nemění minimum 5 m pro fasády bez místního profilu', () => {
    expect(wallRunStyle(3, 4.99, false, false)).toBe(0);
    expect(wallRunStyle(3, 5, false, false)).toBe(3);
    expect(wallRunStyle(6, 8, false, false)).toBe(1);
    expect(wallRunStyle(6, 8, false, true)).toBe(6);
    expect(wallRunStyle(3, 8, true, true)).toBe(0);
    for (const style of [PANEL_STYLE, OFFICE_STYLE, HALL_STYLE] as const) {
      expect(wallRunStyle(style, 0.8, false, false)).toBe(0);
      expect(wallRunStyle(style, 5, false, false)).toBe(style);
    }
  });
  it('ponechá doložený historický štuk a nepřenese kód pláště do bloků LOD1', () => {
    const rect = new Float32Array([0, 0, 30, 0, 30, 10, 0, 10]);
    for (const [id, { style, color }] of FACADE_HOUSES) {
      const rec = { id, p: rect, h: 20 };
      const geo = buildTileGeometry([{ rec, base: 1, top: 21, orielEdge: 0 }], () => false)!;
      expect(buildingStyle(rec).facade).toBe(color);
      expect(geo.extra[2]).toBe(30);
      expect(Math.floor(geo.extra[3] / STYLE_FLAG)).toBe(style);
    }
    const b = { id: 1036009616, p: rect, h: 20 };
    const lod = buildLodGeometry([{ b, base: 1, tx: 8, tz: 9 }], undefined, true)!;
    expect(lod.index.length).toBe(30); // plochá střecha: 8 trojúhelníků stěn a 2 střechy
    expect(Array.from(lod.extra).slice(0, 3)).toEqual([8, 9, 0]); // souřadnice dlaždice, nikoli aFac LOD0
  });
});

it('průčelí tržnice má nad parterem řadu oblouků, dvě patra a nízkou řadu s římsou', () => {
  const rec = { id: 8264119, h: 27, rise: 3.5, p: Float32Array.of(0, 0, 60, 0, 60, 16, 0, 16) };
  const g = buildTileGeometry([{ rec, base: 0, top: rec.h }], () => false)!;
  const code = (i: number) => g.extra[4 * i + 2];
  expect(Math.floor(code(4) / PROFILE_FLAG)).toBe(MARKET_HALL_PROFILE_CODE);
  expect([4, 6, 10, 14].map(i => +g.extra[4 * i + 1].toFixed(1))).toEqual([6, 12, 9.9, 6.6]);
  expect([2, 6, 10, 14].map(i => Math.round(g.position[i * 3 + 1] / 23.5 * 100))).toEqual([22, 49, 87, 100]);
  expect(buildingStyle(rec).facade).toBe('#eed9af');
  expect(buildingStyle({ ...rec, h: 13 }).facade).not.toBe('#eed9af');
});
