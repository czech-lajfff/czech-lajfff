import { describe, expect, it } from 'vitest';
import { buildLodGeometry, buildingStyle, buildTileGeometry, buildTileQuadrants, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { hiddenCapEnd, packRoofCaps } from '../../src/world/roofCapRange';
import { COVER } from '../../src/world/roofDetails';
import { FLAT_COVER, flatBoxes, flatCover } from '../../src/world/flatRoofs';

const rect = [0,0, 40,0, 40,16, 0,16];
describe('ploché střechy', () => {
  it('respektuje tvar a stáří; kancelář má štěrk, panel izolaci', () => {
    expect(flatCover('panel','hipped')).toBeUndefined();
    expect(flatCover('historic','flat')).toBeUndefined();
    expect(flatCover('office','flat')).toBe('gravel');
    expect(flatCover('panel','flat')).toBe('membrane');
  });
  it('odsadí atiku dovnitř v obou orientacích, na vily nedá VZT', () => {
    for (const p of [rect,[0,16,40,16,40,0,0,0]]) {
      const boxes = flatBoxes(p,11,'interwar');
      expect(boxes).toHaveLength(4);
      expect(boxes.every(b => b.x > 0 && b.x < 40 && b.z > 0 && b.z < 16)).toBe(true);
    }
    expect(flatBoxes(rect,11,'panel')).toHaveLength(8);
    expect(flatBoxes(rect,11,'office')).toHaveLength(7);
  });
  it('vynechá zařízení nad výřezem a na úzkém půdorysu', () => {
    expect(flatBoxes([0,0,20,0,20,20,16,20,16,4,4,4,4,20,0,20],3,'office')).toHaveLength(8);
    expect(flatBoxes([0,0,16,0,16,3,0,3],3,'panel')).toHaveLength(4);
  });
});

it('přeskočí jen horní plochy nad okem, pořadí stěn a koncové římsy nemění', () => {
  const { packed, levels } = packRoofCaps(Uint16Array.from([0,1,2, 3,4,5, 6,7,8, 9,10,11, 12,13,14]),
    [{ start: 3, end: 6, y: 12 }, { start: 9, end: 12, y: 22 }]);
  expect([...packed]).toEqual([9,10,11, 3,4,5, 0,1,2, 6,7,8, 12,13,14]);
  expect([2,12,17,22,42].map(y => hiddenCapEnd(levels,y))).toEqual([6,3,3,0,0]);
});

const office = { id: 8, h: 22, p: Float32Array.from(rect), t: 'office', roof: 'flat' };

it('v ploché střeše ponechá známou krytinu i nátěr OSM, nezávisle na nástavbách', () => {
  const b = { ...office, rm: ' Metal_sheet ', rc: 'red' };
  const make = (rec: typeof office) => buildTileGeometry([{ rec, base: 0, top: rec.h }], () => false)!;
  const inferred = make(office), tagged = make(b);
  expect(buildingStyle(b)).toMatchObject({ covering: 'metal', surface: undefined, roof: buildingStyle({ ...office, rc: 'red' }).roof });
  expect(inferred.extra[inferred.index[0] * 4 + 2]).toBe(FLAT_COVER.gravel);
  expect(tagged.extra[tagged.index[0] * 4 + 2]).toBe(COVER.metal);
  expect(tagged.flat).toEqual(inferred.flat);
  expect(tagged.flat?.length).toBeGreaterThan(0);
});

it('kvadrant má před stěnami koruny střech, za nimi římsy; LOD dávka zůstává beze změny', () => {
  const house: PlacedBuilding = {
    rec: { id: 9, h: 18, p: Float32Array.from(rect, (v, i) => i % 2 ? v + 20 : v), roof: 'hipped' },
    base: 0, top: 18, freeEdges: new Set([0]),
  };
  const list = [house, { rec: office, base: 0, top: office.h }];
  const g = buildTileGeometry(list, () => false)!;
  const q = buildTileQuadrants(list, () => false, -1, -1)[3]!;
  expect(q.capLevels).toEqual([{ y: 22, end: 6 }, { y: 18, end: 12 }]);
  expect(q.roofs?.length).toBeGreaterThan(0);
  expect(q.detail?.start).toBe(g.index.length);
  expect(q.index.length).toBeGreaterThan(g.index.length);
  expect(q.index.slice(0, q.detail!.start)).toEqual(g.index);

  const lod = buildLodGeometry(list.map(({ rec, base }) => ({ b: rec, base, tx: 0, tz: 0 })), undefined, true)!;
  expect(lod.capLevels).toBeUndefined();
  expect(lod.index[0]).toBe(0); // Nejdřív stěna prvního domu.
});
