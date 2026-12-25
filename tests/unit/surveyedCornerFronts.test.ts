import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeLod, decodeTile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry, LOD_MIN_AREA, markShopEdges, simplifyLodList, type GeoArrays, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { modernFacadeProfile, PROFILE_FLAG } from '../../src/world/modernFacadeProfile';
import { SHOP_PACK_MIN, SHOP_PACK_TAG, SHOP_ENTRANCE } from '../../src/world/shopFrontPlan';
import { addSurveyedRoof } from '../../src/world/roofDetails';
import { CORNER_CODE, SEIFERTOVA_FRONT, surveyedCornerCode, surveyedCornerRoof } from '../../src/world/surveyedCornerFronts';

const ids = [30386870, 42148562];
const tiles = ['t_3_0.bin', 't_3_-2.bin'];
const data = (name: string) => readFileSync(new URL('../../public/data/world/' + name, import.meta.url));
const selected = ids.map((id, i) => decodeTile(data(tiles[i])).buildings.find(b => b.id === id)!);
const decodedLod = decodeLod(data('lod.bin')).tiles.flatMap(t => t.buildings.map(b => ({ b, tx: t.tx, tz: t.tz, base: 0 })));
const lod = ids.map(id => decodedLod.find(t => t.b.id === id)!);
const triangles = (g: GeoArrays) => g.index.length / 3;
const geo = (g: GeoArrays) => Array.from({ length: g.position.length / 3 }, (_, i) => ({
  x: g.position[i * 3], y: g.position[i * 3 + 1], z: g.position[i * 3 + 2],
  u: g.extra[i * 4], length: g.extra[i * 4 + 2], code: Math.floor(g.extra[i * 4 + 2] / PROFILE_FLAG),
}));

describe('doložená nároží N02 a N05', () => {
  it('omezuje výjimku na správný dům a hranu nezávisle na orientaci; dvůr ani protější dům nemění', () => {
    const [[ax, az], [bx, bz]] = SEIFERTOVA_FRONT;
    expect(modernFacadeProfile(27855033)).toBeUndefined();
    expect(modernFacadeProfile(ids[0])?.code).toBe(CORNER_CODE.seifertova);
    expect(surveyedCornerCode(CORNER_CODE.seifertova, true, bx, bz, ax, az)).toBe(CORNER_CODE.seifertova);
    expect(surveyedCornerCode(CORNER_CODE.seifertova, true, bx, bz + 1, ax, az)).toBe(0);
    expect(surveyedCornerCode(CORNER_CODE.seifertova, false, ax, az, bx, bz)).toBe(0);
    expect(surveyedCornerCode(CORNER_CODE.karlin, true, ax, az, bx, bz)).toBe(0);
    expect(surveyedCornerRoof(CORNER_CODE.seifertova, [0, 0, 5, 0, 5, 5], true)).toBeUndefined();
  });

  it.each(selected)('doložené pole $id zvítězí nad výlohou z POI, zbytek dostane běžnou šablonu', rec => {
    const info = { rec, base: 0, top: rec.h, streetHeight: () => 0 };
    const flag = modernFacadeProfile(rec.id)!.code;
    const shopEdges = new Set(Array.from({ length: rec.p.length / 2 }, (_, i) => i));
    const shopPoints = new Map(Array.from(shopEdges, i => [i, [0.1]] as [number, number[]]));
    const vertices = geo(buildTileGeometry([{ ...info, shopEdges, shopPoints }], () => false)!);
    const plain = geo(buildTileGeometry([info], () => false)!);
    const front = (v: ReturnType<typeof geo>[number]) => v.code === flag || v.code === CORNER_CODE.karlinCorner;
    expect(vertices.filter(front)).toEqual(plain.filter(front));
    expect(vertices.filter(front)).toHaveLength(rec.id === ids[0] ? 4 : 16);
    const shops = vertices.filter(v => v.length >= SHOP_PACK_MIN);
    expect(shops.some(v => {
      const packed = new Uint32Array(new Float32Array([v.length]).buffer)[0] - SHOP_PACK_TAG;
      return (packed & 0xfff) > 0 && ((packed >>> 12) & 3) === SHOP_ENTRANCE;
    })).toBe(true);
    // Plné čtyřúhelníky mají i spodní vrcholy, nikoli dělené podloubí.
    expect(vertices.filter(v => front(v) && v.y < 0)).toHaveLength(rec.id === ids[0] ? 2 : 8);
  });

  it('odvozená výloha nepřidá na zavřené čelo ani světlo a reklamní štít', () => {
    const rec = selected[0];
    const info: PlacedBuilding = { rec, base: 0, top: rec.h };
    const [a, b] = SEIFERTOVA_FRONT;
    markShopEdges([info], [{ x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2, k: 'restaurant' }]);
    expect(info.shopEdges).toBeUndefined();
    expect(info.signPois).toBeUndefined();
    markShopEdges([info], [{ x: 1898, z: 318, k: 'shop' }]);
    expect(info.shopEdges?.size).toBe(1);
    expect(info.signPois?.size).toBe(1);
  });

  it('římsa nástavce navazuje na bok bez souběžných ploch', () => {
    const [[ax, az], [bx, bz]] = SEIFERTOVA_FRONT;
    const intervals: [number, number][] = [];
    addSurveyedRoof('pediment', 0, false, points => {
      if (!points.every(([x, , z]) => Math.abs((x - ax) * (bx - ax) + (z - az) * (bz - az)) < 1e-6)) return;
      const ys = points.map(p => p[1]);
      intervals.push([Math.min(...ys), Math.max(...ys)]);
    });
    intervals.sort(([a], [b]) => a - b);
    expect(intervals).toHaveLength(2);
    expect(intervals[0][1]).toBe(intervals[1][0]);
  });

  it('dodrží geometrický rozpočet v každém LOD a zachová výšku zakončení', () => {
    const nearDelta = selected.reduce((sum, rec) => {
      const info = { rec, base: 0, top: rec.h };
      const a = buildTileGeometry([info], () => false)!;
      const b = buildTileGeometry([{ ...info, rec: { ...rec, id: -1 } }], () => false)!;
      expect(a.sphere[3]).toBeGreaterThan(0);
      return sum + triangles(a) - triangles(b);
    }, 0);
    expect(nearDelta).toBeGreaterThan(0);
    expect(nearDelta).toBeLessThanOrEqual(256);
    for (const [lv, minArea] of LOD_MIN_AREA.entries()) {
      if (!lv) continue;
      const list = lv === 1 ? lod : simplifyLodList(lod, minArea);
      const control = lod.map(t => ({ ...t, b: { ...t.b, id: -1 } }));
      const base = lv === 1 ? control : simplifyLodList(control, minArea);
      // Nad 4,5 km platí stejný plošný práh: pod 400 m² se Seifertova nekreslí.
      expect(list).toHaveLength(lv === 3 ? 1 : 2);
      const built = buildLodGeometry(list, undefined, lv === 1)!;
      const normal = buildLodGeometry(base, undefined, lv === 1)!;
      expect(triangles(built) - triangles(normal)).toBeGreaterThan(0);
      expect(triangles(built) - triangles(normal)).toBeLessThanOrEqual(48);
      for (const t of list) {
        const farPeak = Math.max(...geo(buildLodGeometry([t], undefined, lv === 1)!).map(v => v.y));
        const rec = selected.find(b => b.id === t.b.id)!;
        const nearPeak = Math.max(...geo(buildTileGeometry([{ rec, base: 0, top: rec.h }], () => false)!).map(v => v.y));
        expect(Math.abs(farPeak - nearPeak)).toBeLessThan(1.6);
      }
    }
  });
});
